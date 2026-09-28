'use server'

import { demoWriteBlocked } from '@/lib/demo/command'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { writeAuditLog } from '@/lib/audit/log'
import { moneyAuditContext } from '@/lib/audit/money'
import { requireAuditReason } from '@/lib/audit/reason'
import { formatGhs } from '@/lib/format/money'
import { loadVerifiedStaffProfile } from '@/lib/auth/staff-session'
import { listAssignmentsForHotel, managerAssignedToHotel } from '@/lib/data/staff-assignments'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  defaultPeriodBounds,
  formatPeriodLabel,
  roundMoney,
  sumRunTotals,
} from '@/lib/payroll/calculate'
import { selectPayRunPeople } from '@/lib/payroll/roster'
import { sumPairedAttendanceHours } from '@/lib/payroll/attendance-hours'
import { dateRangesOverlap, maskLast4, resolvePeriodBasePay } from '@/lib/payroll/period-base'
import {
  applyPayrollLine,
  payrollLabourExpense,
  shouldApplyPaye,
  shouldApplySsnit,
} from '@/lib/payroll/ssnit'
import type { PayCycle, PayType, PayeMode, SsnitMode } from '@/lib/payroll/types'
import { phoneSchema, toE164 } from '@/lib/phone'
import { notifyOwner } from '@/lib/notifications/rooms'
import { appUrl } from '@/lib/notifications/app-url'
import { smsLine, smsUrl } from '@/lib/notifications/sms-format'

export type PayrollActionResult<T = void> =
  | { success: true; data?: T }
  | { success: false; error: string }

async function requirePayrollStaff(roles: Array<'owner' | 'manager'> = ['owner', 'manager']) {
  return loadVerifiedStaffProfile({ roles })
}

async function requirePayslipViewer() {
  return loadVerifiedStaffProfile({
    roles: ['owner', 'manager', 'receptionist', 'technician'],
  })
}

function revalidatePayroll() {
  revalidatePath('/owner/payroll')
  revalidatePath('/manager/payroll')
  revalidatePath('/owner/staff')
  revalidatePath('/manager/staff')
  revalidatePath('/owner/expenses')
  revalidatePath('/manager/expenses')
  revalidatePath('/owner/dashboard')
  revalidatePath('/manager/dashboard')
}

/** Fold a new/updated pay profile into the open draft so they appear on Payroll immediately. */
async function syncDraftPayRun(hotelId: string, actorRole: string) {
  const admin = createAdminClient()
  const { data: run } = await admin
    .from('pay_runs')
    .select('id, status, pay_period_id')
    .eq('hotel_id', hotelId)
    .in('status', ['draft', 'pending_approval'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (!run) return
  if (run.status === 'pending_approval' && actorRole !== 'owner') return
  await createOrRegeneratePayRun({ periodId: run.pay_period_id })
}

const compensationSchema = z.object({
  profileId: z.string().uuid(),
  payType: z.enum(['salary', 'daily', 'hourly']),
  baseAmount: z.number().min(0),
  momoNumber: z.string().max(40).optional().nullable(),
  bankName: z.string().max(80).optional().nullable(),
  bankAccount: z.string().max(40).optional().nullable(),
  tin: z.string().max(40).optional().nullable(),
  ssnitNumber: z.string().max(40).optional().nullable(),
  hireDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),
  payrollActive: z.boolean(),
  notes: z.string().max(500).optional().nullable(),
  providentRate: z.number().min(0).max(0.165).optional(),
})

const commissionRuleSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().min(1).max(80),
  rateType: z.enum(['flat', 'percent']),
  rateValue: z.number().min(0),
  percentBaseAmount: z.number().min(0).optional(),
  percentSource: z.enum(['fixed', 'room_nightly']).optional(),
  trigger: z
    .enum(['housekeeping_complete', 'manual', 'reservation_created', 'complaint_resolved'])
    .optional(),
  taskType: z.enum(['clean', 'inspect', 'maintenance', 'restock']).nullable().optional(),
  roleFilter: z.enum(['manager', 'technician', 'receptionist']).nullable().optional(),
  active: z.boolean(),
})

const payrollSettingsSchema = z.object({
  defaultCycle: z.enum(['monthly', 'biweekly', 'weekly']),
  postExpenseOnPaid: z.boolean(),
  ssnitEmployeeRate: z.number().min(0).max(1).optional(),
  ssnitEmployerRate: z.number().min(0).max(1).optional(),
  ssnitMode: z.enum(['always', 'when_number', 'never']).optional(),
  payeMode: z.enum(['always', 'when_tin', 'never']).optional(),
  ssnitMaxInsurable: z.number().min(0).optional(),
  ssnitMinInsurable: z.number().min(0).optional(),
  requireSubmitBeforeApprove: z.boolean().optional(),
})

const runIdSchema = z.string().uuid()

const lineOverrideSchema = z.object({
  lineId: z.string().uuid(),
  basePay: z.number().min(0),
  commission: z.number().min(0),
  allowances: z.number().min(0),
  /** Other deductions only; staff SSNIT 5.5% is always added on save. */
  deductions: z.number().min(0),
  overrideReason: z.string().min(1).max(200),
  notes: z.string().max(500).optional().nullable(),
})

export async function upsertEmployeeCompensation(
  input: z.infer<typeof compensationSchema>,
): Promise<PayrollActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = compensationSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid compensation.' }
  }

  const profile = await requirePayrollStaff(['owner'])
  if (!profile?.hotel_id) return { success: false, error: 'Only owners can set pay profiles.' }

  const admin = createAdminClient()
  const hotelId = profile.hotel_id

  const { data: target } = await admin
    .from('profiles')
    .select('id, hotel_id, role, name')
    .eq('id', parsed.data.profileId)
    .maybeSingle()

  if (!target) {
    return { success: false, error: 'Staff member not found for this property.' }
  }
  const assignedHere =
    target.hotel_id === hotelId || (await managerAssignedToHotel(target.id, hotelId))
  if (!assignedHere) {
    return { success: false, error: 'Staff member not found for this property.' }
  }
  if (target.role === 'owner') {
    return { success: false, error: 'Owners are not paid through staff payroll.' }
  }

  const payload = {
    hotel_id: hotelId,
    profile_id: parsed.data.profileId,
    pay_type: parsed.data.payType as PayType,
    base_amount: roundMoney(parsed.data.baseAmount),
    momo_number: parsed.data.momoNumber?.trim() || null,
    bank_name: parsed.data.bankName?.trim() || null,
    bank_account: parsed.data.bankAccount?.trim() || null,
    tin: parsed.data.tin?.trim() || null,
    ssnit_number: parsed.data.ssnitNumber?.trim() || null,
    hire_date: parsed.data.hireDate || null,
    payroll_active: parsed.data.payrollActive,
    notes: parsed.data.notes?.trim() || null,
    provident_rate: roundMoney(parsed.data.providentRate ?? 0),
    updated_at: new Date().toISOString(),
  }

  const { error } = await admin.from('employee_compensation').upsert(payload, {
    onConflict: 'profile_id',
  })

  if (error) return { success: false, error: error.message }

  void writeAuditLog({
    hotelId,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'payroll',
    entityId: parsed.data.profileId,
    action: 'compensation_updated',
    summary: `Pay profile updated for ${target.name}`,
    details: {
      payType: parsed.data.payType,
      baseAmount: parsed.data.baseAmount,
      payrollActive: parsed.data.payrollActive,
    },
  })

  revalidatePayroll()
  await syncDraftPayRun(hotelId, profile.role)
  return { success: true }
}

const payrollOnlySchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, 'Name is required').max(80),
  role: z.string().trim().min(1, 'Role is required').max(60),
  phone: phoneSchema,
  payType: z.enum(['salary', 'daily', 'hourly']),
  baseAmount: z.number().min(0),
  momoNumber: z.string().max(40).optional().nullable(),
  bankName: z.string().max(80).optional().nullable(),
  bankAccount: z.string().max(40).optional().nullable(),
  tin: z.string().max(40).optional().nullable(),
  ssnitNumber: z.string().max(40).optional().nullable(),
  hireDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .nullable(),
  payrollActive: z.boolean(),
  notes: z.string().max(500).optional().nullable(),
  providentRate: z.number().min(0).max(0.165).optional(),
})

export async function upsertPayrollOnlyEmployee(
  input: z.infer<typeof payrollOnlySchema>,
): Promise<PayrollActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = payrollOnlySchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payroll staff.' }
  }

  const profile = await requirePayrollStaff(['owner'])
  if (!profile?.hotel_id) return { success: false, error: 'Only owners can add payroll staff.' }

  const phone = toE164(parsed.data.phone)
  if (!phone || phone.replace(/\D/g, '').length < 9) {
    return { success: false, error: 'Enter a valid phone number.' }
  }

  const admin = createAdminClient()
  const hotelId = profile.hotel_id
  let createdId: string | undefined
  const payload = {
    hotel_id: hotelId,
    profile_id: null,
    display_name: parsed.data.name.trim(),
    job_title: parsed.data.role.trim(),
    phone,
    pay_type: parsed.data.payType as PayType,
    base_amount: roundMoney(parsed.data.baseAmount),
    momo_number: parsed.data.momoNumber?.trim() || null,
    bank_name: parsed.data.bankName?.trim() || null,
    bank_account: parsed.data.bankAccount?.trim() || null,
    tin: parsed.data.tin?.trim() || null,
    ssnit_number: parsed.data.ssnitNumber?.trim() || null,
    hire_date: parsed.data.hireDate || null,
    payroll_active: parsed.data.payrollActive,
    notes: parsed.data.notes?.trim() || null,
    provident_rate: roundMoney(parsed.data.providentRate ?? 0),
    updated_at: new Date().toISOString(),
  }

  if (parsed.data.id) {
    const { data: existing } = await admin
      .from('employee_compensation')
      .select('id, profile_id')
      .eq('id', parsed.data.id)
      .eq('hotel_id', hotelId)
      .maybeSingle()

    if (!existing) return { success: false, error: 'Payroll staff member not found.' }
    if (existing.profile_id) {
      return {
        success: false,
        error: 'This person has a software account. Edit their pay from Staff.',
      }
    }

    const { error } = await admin
      .from('employee_compensation')
      .update(payload)
      .eq('id', parsed.data.id)
      .eq('hotel_id', hotelId)

    if (error) {
      if (error.code === '23505') {
        return { success: false, error: 'A payroll staff member with this phone already exists.' }
      }
      return { success: false, error: error.message }
    }
  } else {
    const { data: created, error } = await admin
      .from('employee_compensation')
      .insert(payload)
      .select('id')
      .single()
    if (error || !created) {
      if (error?.code === '23505') {
        return { success: false, error: 'A payroll staff member with this phone already exists.' }
      }
      return { success: false, error: error?.message ?? 'Could not add payroll staff.' }
    }
    createdId = created.id
  }

  void writeAuditLog({
    hotelId,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'payroll',
    entityId: parsed.data.id ?? createdId,
    action: parsed.data.id ? 'payroll_only_updated' : 'payroll_only_created',
    summary: `${parsed.data.id ? 'Updated' : 'Added'} payroll staff ${payload.display_name} (${payload.job_title})`,
    details: {
      phone,
      payType: parsed.data.payType,
      baseAmount: parsed.data.baseAmount,
      payrollActive: parsed.data.payrollActive,
    },
  })

  revalidatePayroll()
  await syncDraftPayRun(hotelId, profile.role)
  return { success: true }
}

export async function deletePayrollOnlyEmployee(id: string): Promise<PayrollActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsedId = z.string().uuid().safeParse(id)
  if (!parsedId.success) return { success: false, error: 'Invalid payroll staff.' }

  const profile = await requirePayrollStaff(['owner'])
  if (!profile?.hotel_id) return { success: false, error: 'Only owners can remove payroll staff.' }

  const admin = createAdminClient()
  const hotelId = profile.hotel_id
  const { data: existing } = await admin
    .from('employee_compensation')
    .select('id, profile_id, display_name')
    .eq('id', parsedId.data)
    .eq('hotel_id', hotelId)
    .maybeSingle()

  if (!existing) return { success: false, error: 'Payroll staff member not found.' }
  if (existing.profile_id) {
    return { success: false, error: 'Software accounts are removed from Staff, not payroll.' }
  }

  const { error } = await admin
    .from('employee_compensation')
    .delete()
    .eq('id', parsedId.data)
    .eq('hotel_id', hotelId)

  if (error) return { success: false, error: error.message }

  void writeAuditLog({
    hotelId,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'payroll',
    entityId: parsedId.data,
    action: 'payroll_only_removed',
    summary: `Removed payroll staff ${existing.display_name ?? 'staff'}`,
  })

  revalidatePayroll()
  return { success: true }
}

export async function upsertCommissionRule(
  input: z.infer<typeof commissionRuleSchema>,
): Promise<PayrollActionResult<{ id: string }>> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = commissionRuleSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid rule.' }
  }

  const profile = await requirePayrollStaff(['owner'])
  if (!profile?.hotel_id) return { success: false, error: 'Only owners can edit commission rules.' }

  const admin = createAdminClient()
  const hotelId = profile.hotel_id
  const row = {
    hotel_id: hotelId,
    name: parsed.data.name.trim(),
    trigger: (parsed.data.trigger ?? 'housekeeping_complete') as
      | 'housekeeping_complete'
      | 'manual'
      | 'reservation_created'
      | 'complaint_resolved',
    rate_type: parsed.data.rateType,
    rate_value: roundMoney(parsed.data.rateValue),
    percent_base_amount: roundMoney(parsed.data.percentBaseAmount ?? 0),
    percent_source: parsed.data.percentSource ?? 'fixed',
    task_type: parsed.data.taskType ?? 'clean',
    role_filter: parsed.data.roleFilter ?? null,
    active: parsed.data.active,
    updated_at: new Date().toISOString(),
  }

  if (parsed.data.id) {
    const { error } = await admin
      .from('commission_rules')
      .update(row)
      .eq('id', parsed.data.id)
      .eq('hotel_id', hotelId)
    if (error) return { success: false, error: error.message }
    void writeAuditLog({
      hotelId,
      actorId: profile.id,
      actorName: profile.name,
      entityType: 'payroll',
      entityId: parsed.data.id,
      action: 'commission_rule_updated',
      summary: `Commission rule updated: ${row.name}`,
    })
    revalidatePayroll()
    return { success: true, data: { id: parsed.data.id } }
  }

  const { data, error } = await admin.from('commission_rules').insert(row).select('id').single()
  if (error || !data) return { success: false, error: error?.message ?? 'Could not create rule.' }

  void writeAuditLog({
    hotelId,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'payroll',
    entityId: data.id,
    action: 'commission_rule_created',
    summary: `Commission rule created: ${row.name}`,
  })
  revalidatePayroll()
  return { success: true, data: { id: data.id } }
}

export async function deleteCommissionRule(ruleId: string): Promise<PayrollActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsedId = runIdSchema.safeParse(ruleId)
  if (!parsedId.success) return { success: false, error: 'Invalid commission rule.' }

  const profile = await requirePayrollStaff(['owner'])
  if (!profile?.hotel_id) return { success: false, error: 'Only owners can delete commission rules.' }

  const admin = createAdminClient()
  const { error } = await admin
    .from('commission_rules')
    .delete()
    .eq('id', parsedId.data)
    .eq('hotel_id', profile.hotel_id)

  if (error) return { success: false, error: error.message }

  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'payroll',
    entityId: parsedId.data,
    action: 'commission_rule_deleted',
    summary: 'Commission rule deleted',
  })
  revalidatePayroll()
  return { success: true }
}

export async function updatePayrollSettings(
  input: z.infer<typeof payrollSettingsSchema>,
): Promise<PayrollActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = payrollSettingsSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid settings.' }
  }

  const profile = await requirePayrollStaff(['owner'])
  if (!profile?.hotel_id) return { success: false, error: 'Only owners can update payroll settings.' }

  const admin = createAdminClient()
  const { error } = await admin.from('payroll_settings').upsert(
    {
      hotel_id: profile.hotel_id,
      default_cycle: parsed.data.defaultCycle,
      post_expense_on_paid: parsed.data.postExpenseOnPaid,
      ssnit_employee_rate: parsed.data.ssnitEmployeeRate ?? 0.055,
      ssnit_employer_rate: parsed.data.ssnitEmployerRate ?? 0.13,
      ssnit_mode: parsed.data.ssnitMode ?? 'when_number',
      paye_mode: parsed.data.payeMode ?? 'when_tin',
      ssnit_max_insurable: parsed.data.ssnitMaxInsurable ?? 69000,
      ssnit_min_insurable: parsed.data.ssnitMinInsurable ?? 587.8,
      require_submit_before_approve: parsed.data.requireSubmitBeforeApprove ?? false,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'hotel_id' },
  )

  if (error) return { success: false, error: error.message }
  revalidatePayroll()
  return { success: true }
}

export async function createOrRegeneratePayRun(input?: {
  periodStart?: string
  periodEnd?: string
  cycle?: PayCycle
  periodId?: string
}): Promise<PayrollActionResult<{ runId: string; periodId: string }>> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const profile = await requirePayrollStaff(['owner', 'manager'])
  if (!profile?.hotel_id) return { success: false, error: 'Not authorized.' }

  const admin = createAdminClient()
  const hotelId = profile.hotel_id

  const { data: settings } = await admin
    .from('payroll_settings')
    .select(
      'default_cycle, ssnit_employee_rate, ssnit_employer_rate, ssnit_mode, paye_mode, ssnit_max_insurable, ssnit_min_insurable',
    )
    .eq('hotel_id', hotelId)
    .maybeSingle()

  const cycle = (input?.cycle ?? settings?.default_cycle ?? 'monthly') as PayCycle
  let payCycle = cycle
  const bounds =
    input?.periodStart && input?.periodEnd
      ? { periodStart: input.periodStart, periodEnd: input.periodEnd }
      : defaultPeriodBounds(cycle)

  let periodId = input?.periodId ?? null
  let periodStart = bounds.periodStart
  let periodEnd = bounds.periodEnd

  if (periodId) {
    const { data: existingPeriod } = await admin
      .from('pay_periods')
      .select('id, status, period_start, period_end, cycle')
      .eq('id', periodId)
      .eq('hotel_id', hotelId)
      .maybeSingle()
    if (!existingPeriod) return { success: false, error: 'Pay period not found.' }
    periodStart = existingPeriod.period_start
    periodEnd = existingPeriod.period_end
    payCycle = existingPeriod.cycle as PayCycle
  } else {
    const { data: existingPeriod } = await admin
      .from('pay_periods')
      .select('id, cycle')
      .eq('hotel_id', hotelId)
      .eq('period_start', bounds.periodStart)
      .eq('period_end', bounds.periodEnd)
      .maybeSingle()

    if (existingPeriod) {
      periodId = existingPeriod.id
      payCycle = existingPeriod.cycle as PayCycle
    } else {
      const { data: otherPeriods } = await admin
        .from('pay_periods')
        .select('period_start, period_end')
        .eq('hotel_id', hotelId)

      const overlaps = (otherPeriods ?? []).some((p) =>
        dateRangesOverlap(periodStart, periodEnd, p.period_start, p.period_end),
      )
      if (overlaps) {
        return {
          success: false,
          error: 'This date range overlaps another pay period. Choose dates that do not overlap.',
        }
      }

      const { data: created, error } = await admin
        .from('pay_periods')
        .insert({
          hotel_id: hotelId,
          cycle: payCycle,
          period_start: periodStart,
          period_end: periodEnd,
          status: 'open',
        })
        .select('id')
        .single()
      if (error || !created) {
        const message = error?.message?.includes('pay_periods_no_overlap')
          ? 'This date range overlaps another pay period. Choose dates that do not overlap.'
          : (error?.message ?? 'Could not create period.')
        return { success: false, error: message }
      }
      periodId = created.id
    }
  }

  const { data: existingRun } = await admin
    .from('pay_runs')
    .select('id, status')
    .eq('pay_period_id', periodId)
    .eq('hotel_id', hotelId)
    .neq('status', 'void')
    .maybeSingle()

  if (existingRun && (existingRun.status === 'paid' || existingRun.status === 'approved')) {
    return {
      success: false,
      error:
        'This period already has an approved or paid run. Start the next pay period from the period picker.',
    }
  }

  if (existingRun?.status === 'pending_approval' && profile.role !== 'owner') {
    return {
      success: false,
      error: 'Only owners can regenerate a run that is awaiting approval.',
    }
  }

  let runId = existingRun?.id ?? null

  // Unlink commissions BEFORE reading accruals so regenerate keeps included amounts
  if (runId) {
    const { data: oldLines } = await admin
      .from('pay_run_lines')
      .select('id')
      .eq('pay_run_id', runId)

    const oldLineIds = (oldLines ?? []).map((l) => l.id)
    if (oldLineIds.length) {
      await admin
        .from('commission_entries')
        .update({
          pay_run_line_id: null,
          pay_period_id: null,
          status: 'accrued',
          updated_at: new Date().toISOString(),
        })
        .in('pay_run_line_id', oldLineIds)
        .eq('hotel_id', hotelId)

      await admin
        .from('payroll_advances')
        .update({
          status: 'open',
          recovered_pay_run_line_id: null,
          updated_at: new Date().toISOString(),
        })
        .in('recovered_pay_run_line_id', oldLineIds)
        .eq('hotel_id', hotelId)
        .eq('status', 'recovered')
    }

    await admin.from('pay_run_lines').delete().eq('pay_run_id', runId).eq('hotel_id', hotelId)
    await admin
      .from('pay_runs')
      .update({
        status: 'draft',
        updated_at: new Date().toISOString(),
      })
      .eq('id', runId)
  } else {
    const { data: createdRun, error } = await admin
      .from('pay_runs')
      .insert({
        hotel_id: hotelId,
        pay_period_id: periodId,
        status: 'draft',
        created_by: profile.id,
      })
      .select('id')
      .single()
    if (error || !createdRun) return { success: false, error: error?.message ?? 'Could not create run.' }
    runId = createdRun.id
  }

  // Active pay profiles, including people who are not software users.
  const { data: comps } = await admin
    .from('employee_compensation')
    .select('*')
    .eq('hotel_id', hotelId)
    .eq('payroll_active', true)

  const linkedProfileIds = (comps ?? [])
    .map((c) => c.profile_id)
    .filter((id): id is string => Boolean(id))

  const { data: staffProfiles } = linkedProfileIds.length
    ? await admin
        .from('profiles')
        .select('id, hotel_id, is_active, name, role, phone')
        .in('id', linkedProfileIds)
    : {
        data: [] as Array<{
          id: string
          hotel_id: string | null
          is_active: boolean | null
          name: string
          role: string
          phone: string | null
        }>,
      }

  const assignedIds = new Set(
    (await listAssignmentsForHotel(hotelId)).map((row) => row.profile_id),
  )

  const activeIds = new Set(
    (staffProfiles ?? [])
      .filter((p) => p.is_active !== false && p.role !== 'owner')
      .filter((p) => p.hotel_id === hotelId || assignedIds.has(p.id))
      .map((p) => p.id),
  )

  // Accrued commissions in period (after unlink so regenerate includes them)
  const { data: commissions } = await admin
    .from('commission_entries')
    .select('*')
    .eq('hotel_id', hotelId)
    .eq('status', 'accrued')
    .gte('accrued_on', periodStart)
    .lte('accrued_on', periodEnd)

  const commissionByProfile = new Map<string, number>()
  for (const entry of commissions ?? []) {
    commissionByProfile.set(
      entry.profile_id,
      roundMoney((commissionByProfile.get(entry.profile_id) ?? 0) + Number(entry.amount)),
    )
  }

  const people = selectPayRunPeople({
    compensation: (comps ?? []).map((c) => ({
      id: c.id,
      profileId: c.profile_id,
      payrollActive: c.payroll_active,
      baseAmount: Number(c.base_amount),
    })),
    activeProfileIds: activeIds,
    commissionByProfile,
  }).filter((person) => {
    if (!person.profileId) return true
    const staff = (staffProfiles ?? []).find((p) => p.id === person.profileId)
    return !staff || staff.role !== 'owner'
  })

  if (people.length === 0) {
    return {
      success: false,
      error:
        'No payroll-active staff or accrued commissions for this period. Add payroll staff or set pay profiles first.',
    }
  }

  const profileById = new Map((staffProfiles ?? []).map((p) => [p.id, p]))
  const missingNameIds = people
    .map((person) => person.profileId)
    .filter((id): id is string => Boolean(id && !profileById.has(id)))
  if (missingNameIds.length) {
    const { data: extraProfiles } = await admin
      .from('profiles')
      .select('id, hotel_id, is_active, name, role, phone')
      .in('id', missingNameIds)
    for (const extra of extraProfiles ?? []) profileById.set(extra.id, extra)
  }

  const compById = new Map((comps ?? []).map((c) => [c.id, c]))

  const hourlyProfileIds = people
    .map((person) => {
      const comp = person.compensationId ? compById.get(person.compensationId) : undefined
      if (comp?.pay_type === 'hourly' && person.profileId) return person.profileId
      return null
    })
    .filter((id): id is string => Boolean(id))

  const hoursByProfile = new Map<string, number>()
  if (hourlyProfileIds.length) {
    const periodEndExclusive = new Date(`${periodEnd}T23:59:59.999Z`).toISOString()
    const { data: punches } = await admin
      .from('attendance_records')
      .select('profile_id, event_type, occurred_at')
      .eq('hotel_id', hotelId)
      .in('profile_id', hourlyProfileIds)
      .gte('occurred_at', `${periodStart}T00:00:00.000Z`)
      .lte('occurred_at', periodEndExclusive)
      .in('event_type', ['clock_in', 'clock_out'])
      .order('occurred_at', { ascending: true })

    const byProfile = new Map<string, Array<{ event_type: string; occurred_at: string }>>()
    for (const punch of punches ?? []) {
      if (!punch.profile_id) continue
      const list = byProfile.get(punch.profile_id) ?? []
      list.push({ event_type: punch.event_type, occurred_at: punch.occurred_at })
      byProfile.set(punch.profile_id, list)
    }
    for (const [pid, list] of byProfile) {
      hoursByProfile.set(pid, sumPairedAttendanceHours(list))
    }
  }

  const ssnitMode = (settings?.ssnit_mode as SsnitMode | undefined) ?? 'when_number'
  const payeMode = (settings?.paye_mode as PayeMode | undefined) ?? 'when_tin'
  const ssnitEmployeeRate = Number(settings?.ssnit_employee_rate ?? 0.055)
  const ssnitEmployerRate = Number(settings?.ssnit_employer_rate ?? 0.13)
  const ssnitMaxInsurable = Number(settings?.ssnit_max_insurable ?? 69000)
  const ssnitMinInsurable = Number(settings?.ssnit_min_insurable ?? 587.8)

  const { data: openAdvances } = await admin
    .from('payroll_advances')
    .select('id, profile_id, compensation_id, amount')
    .eq('hotel_id', hotelId)
    .eq('status', 'open')

  const advanceByKey = new Map<string, { ids: string[]; amount: number }>()
  for (const adv of openAdvances ?? []) {
    const key = adv.profile_id
      ? `p:${adv.profile_id}`
      : adv.compensation_id
        ? `c:${adv.compensation_id}`
        : null
    if (!key) continue
    const existing = advanceByKey.get(key) ?? { ids: [], amount: 0 }
    existing.ids.push(adv.id)
    existing.amount = roundMoney(existing.amount + Number(adv.amount))
    advanceByKey.set(key, existing)
  }

  const recoveredAdvanceIds: string[] = []
  const linePayloads = people.map((person) => {
    const comp = person.compensationId ? compById.get(person.compensationId) : undefined
    const staff = person.profileId ? profileById.get(person.profileId) : undefined
    const payType = (comp?.pay_type as PayType | undefined) ?? 'salary'
    const resolved = resolvePeriodBasePay({
      payType,
      baseAmount: person.baseAmount,
      periodStart,
      periodEnd,
      hireDate: comp?.hire_date ?? null,
      attendanceHours: person.profileId ? hoursByProfile.get(person.profileId) ?? 0 : 0,
    })
    const advanceKey = person.profileId
      ? `p:${person.profileId}`
      : person.compensationId
        ? `c:${person.compensationId}`
        : null
    const advance = advanceKey ? advanceByKey.get(advanceKey) : undefined
    if (advance) recoveredAdvanceIds.push(...advance.ids)

    const applySsnit = shouldApplySsnit(ssnitMode, comp?.ssnit_number)
    const applyPaye = shouldApplyPaye(payeMode, comp?.tin)
    const line = applyPayrollLine({
      basePay: resolved.basePay,
      commission: person.commission,
      allowances: 0,
      otherDeductions: advance?.amount ?? 0,
      cycle: payCycle,
      applySsnit,
      applyPaye,
      ssnitEmployeeRate,
      ssnitEmployerRate,
      ssnitMaxInsurableMonthly: ssnitMaxInsurable,
      ssnitMinInsurableMonthly: ssnitMinInsurable,
      providentRate: Number(comp?.provident_rate ?? 0),
    })
    return {
      hotel_id: hotelId,
      pay_run_id: runId!,
      profile_id: person.profileId,
      compensation_id: person.compensationId,
      worker_name: comp?.display_name || staff?.name || 'Staff',
      worker_role: comp?.job_title || staff?.role || 'Staff',
      worker_phone: comp?.phone || staff?.phone || null,
      base_pay: line.basePay,
      commission: line.commission,
      allowances: line.allowances,
      deductions: line.deductions,
      ssnit_employee: line.ssnitEmployee,
      ssnit_employer: line.ssnitEmployer,
      paye: line.paye,
      net_pay: line.netPay,
      status: 'unpaid' as const,
    }
  })

  const { data: insertedLines, error: lineError } = await admin
    .from('pay_run_lines')
    .insert(linePayloads)
    .select('id, profile_id, compensation_id')

  if (lineError) return { success: false, error: lineError.message }

  const lineByProfile = new Map(
    (insertedLines ?? [])
      .filter((line) => line.profile_id)
      .map((line) => [line.profile_id as string, line.id]),
  )
  const lineByCompensation = new Map(
    (insertedLines ?? [])
      .filter((line) => line.compensation_id)
      .map((line) => [line.compensation_id as string, line.id]),
  )

  for (const entry of commissions ?? []) {
    const lineId = lineByProfile.get(entry.profile_id)
    if (!lineId) continue
    await admin
      .from('commission_entries')
      .update({
        pay_run_line_id: lineId,
        pay_period_id: periodId,
        status: 'included',
        updated_at: new Date().toISOString(),
      })
      .eq('id', entry.id)
      .eq('hotel_id', hotelId)
  }

  for (const adv of openAdvances ?? []) {
    if (!recoveredAdvanceIds.includes(adv.id)) continue
    const lineId = adv.profile_id
      ? lineByProfile.get(adv.profile_id)
      : adv.compensation_id
        ? lineByCompensation.get(adv.compensation_id)
        : undefined
    if (!lineId) continue
    await admin
      .from('payroll_advances')
      .update({
        status: 'recovered',
        recovered_pay_run_line_id: lineId,
        updated_at: new Date().toISOString(),
      })
      .eq('id', adv.id)
      .eq('hotel_id', hotelId)
  }

  const totals = sumRunTotals(
    linePayloads.map((l) => ({
      basePay: l.base_pay,
      commission: l.commission,
      allowances: l.allowances,
      deductions: l.deductions,
      netPay: l.net_pay,
      status: l.status,
      ssnitEmployee: l.ssnit_employee,
      ssnitEmployer: l.ssnit_employer,
      paye: l.paye,
    })),
  )

  await admin
    .from('pay_runs')
    .update({
      ...{
        total_base: totals.totalBase,
        total_commission: totals.totalCommission,
        total_allowances: totals.totalAllowances,
        total_deductions: totals.totalDeductions,
        total_net: totals.totalNet,
        total_ssnit_employee: totals.totalSsnitEmployee,
        total_ssnit_employer: totals.totalSsnitEmployer,
        total_paye: totals.totalPaye,
        employee_count: totals.employeeCount,
      },
      updated_at: new Date().toISOString(),
    })
    .eq('id', runId)

  void writeAuditLog({
    hotelId,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'payroll',
    entityId: runId,
    action: existingRun ? 'pay_run_regenerated' : 'pay_run_created',
    summary: `Pay run ${existingRun ? 'regenerated' : 'created'} for ${formatPeriodLabel(periodStart, periodEnd)}`,
    details: totals,
  })

  revalidatePayroll()
  return { success: true, data: { runId, periodId } }
}

export async function updatePayRunLine(
  input: z.infer<typeof lineOverrideSchema>,
): Promise<PayrollActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = lineOverrideSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid line.' }
  }

  const overrideReason = requireAuditReason(
    parsed.data.overrideReason,
    'Add a short reason for the pay-line edit.',
  )
  if (!overrideReason.ok) return { success: false, error: overrideReason.error }

  // Amount overrides are owner-only (managers prepare drafts; owners set rates)
  const profile = await requirePayrollStaff(['owner'])
  if (!profile?.hotel_id) return { success: false, error: 'Only owners can edit pay amounts.' }

  const admin = createAdminClient()
  const hotelId = profile.hotel_id

  const { data: existing } = await admin
    .from('pay_run_lines')
    .select('id, pay_run_id, compensation_id')
    .eq('id', parsed.data.lineId)
    .eq('hotel_id', hotelId)
    .maybeSingle()

  if (!existing) return { success: false, error: 'Pay line not found.' }

  const { data: run } = await admin
    .from('pay_runs')
    .select('id, status, pay_period_id')
    .eq('id', existing.pay_run_id)
    .maybeSingle()

  if (!run || (run.status !== 'draft' && run.status !== 'pending_approval')) {
    return { success: false, error: 'Only draft runs can be edited.' }
  }

  const [{ data: period }, { data: settings }, { data: comp }] = await Promise.all([
    admin.from('pay_periods').select('cycle').eq('id', run.pay_period_id).maybeSingle(),
    admin
      .from('payroll_settings')
      .select('ssnit_employee_rate, ssnit_employer_rate, ssnit_mode, paye_mode')
      .eq('hotel_id', hotelId)
      .maybeSingle(),
    existing.compensation_id
      ? admin
          .from('employee_compensation')
          .select('tin, ssnit_number')
          .eq('id', existing.compensation_id)
          .eq('hotel_id', hotelId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ])

  const ssnitMode = (settings?.ssnit_mode as SsnitMode | undefined) ?? 'when_number'
  const payeMode = (settings?.paye_mode as PayeMode | undefined) ?? 'when_tin'

  const amounts = applyPayrollLine({
    basePay: parsed.data.basePay,
    commission: parsed.data.commission,
    allowances: parsed.data.allowances,
    otherDeductions: parsed.data.deductions,
    cycle: (period?.cycle as PayCycle | undefined) ?? 'monthly',
    applySsnit: shouldApplySsnit(ssnitMode, comp?.ssnit_number),
    applyPaye: shouldApplyPaye(payeMode, comp?.tin),
    ssnitEmployeeRate: Number(settings?.ssnit_employee_rate ?? 0.055),
    ssnitEmployerRate: Number(settings?.ssnit_employer_rate ?? 0.13),
  })

  const { error } = await admin
    .from('pay_run_lines')
    .update({
      base_pay: amounts.basePay,
      commission: amounts.commission,
      allowances: amounts.allowances,
      deductions: amounts.deductions,
      ssnit_employee: amounts.ssnitEmployee,
      ssnit_employer: amounts.ssnitEmployer,
      paye: amounts.paye,
      net_pay: amounts.netPay,
      override_reason: overrideReason.reason,
      notes: parsed.data.notes?.trim() || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', parsed.data.lineId)
    .eq('hotel_id', hotelId)

  if (error) return { success: false, error: error.message }

  const refreshed = await refreshRunTotals(admin, hotelId, existing.pay_run_id)
  if (!refreshed.ok) return { success: false, error: refreshed.error }

  void writeAuditLog({
    hotelId,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'payroll',
    entityId: parsed.data.lineId,
    action: 'pay_line_overridden',
    summary: `Pay line edited to ${formatGhs(amounts.netPay)}: ${overrideReason.reason}`,
    details: {
      ...moneyAuditContext({
        actorRole: profile.role,
        amount: amounts.netPay,
      }),
      reason: overrideReason.reason,
      netPay: amounts.netPay,
      ssnitEmployee: amounts.ssnitEmployee,
      ssnitEmployer: amounts.ssnitEmployer,
      paye: amounts.paye,
    },
  })

  revalidatePayroll()
  return { success: true }
}

async function loadRunTotals(
  admin: ReturnType<typeof createAdminClient>,
  hotelId: string,
  runId: string,
) {
  const { data: lines, error } = await admin
    .from('pay_run_lines')
    .select('base_pay, commission, allowances, deductions, net_pay, status, ssnit_employee, ssnit_employer, paye')
    .eq('pay_run_id', runId)
    .eq('hotel_id', hotelId)

  if (error) return { ok: false as const, error: error.message }

  const totals = sumRunTotals(
    (lines ?? []).map((l) => ({
      basePay: Number(l.base_pay),
      commission: Number(l.commission),
      allowances: Number(l.allowances),
      deductions: Number(l.deductions),
      netPay: Number(l.net_pay),
      status: l.status,
      ssnitEmployee: Number(l.ssnit_employee ?? 0),
      ssnitEmployer: Number(l.ssnit_employer ?? 0),
      paye: Number(l.paye ?? 0),
    })),
  )
  return { ok: true as const, totals }
}

type PayRunStatusPayload = {
  ok?: boolean
  error?: string
  id?: string
  status?: string
  pay_period_id?: string
  expense_id?: string | null
  total_net?: number | string
  total_deductions?: number | string
  total_ssnit_employee?: number | string
  total_ssnit_employer?: number | string
  total_paye?: number | string
  employee_count?: number
}

async function applyPayRunStatus(
  admin: ReturnType<typeof createAdminClient>,
  input: {
    runId: string
    hotelId: string
    status: 'approved' | 'paid'
    actorId: string
    expenseId?: string | null
  },
) {
  const { data, error } = await admin.rpc('apply_pay_run_status', {
    p_run_id: input.runId,
    p_hotel_id: input.hotelId,
    p_status: input.status,
    p_actor_id: input.actorId,
    p_expense_id: input.expenseId ?? null,
  })
  if (error) return { ok: false as const, error: error.message }
  const payload = (data ?? {}) as PayRunStatusPayload
  if (!payload.ok) {
    return { ok: false as const, error: payload.error ?? 'status_failed', payload }
  }
  return { ok: true as const, payload }
}

function payRunTotalsRow(totals: ReturnType<typeof sumRunTotals>) {
  return {
    total_base: totals.totalBase,
    total_commission: totals.totalCommission,
    total_allowances: totals.totalAllowances,
    total_deductions: totals.totalDeductions,
    total_net: totals.totalNet,
    total_ssnit_employee: totals.totalSsnitEmployee,
    total_ssnit_employer: totals.totalSsnitEmployer,
    total_paye: totals.totalPaye,
    employee_count: totals.employeeCount,
  }
}

async function refreshRunTotals(
  admin: ReturnType<typeof createAdminClient>,
  hotelId: string,
  runId: string,
) {
  const loaded = await loadRunTotals(admin, hotelId, runId)
  if (!loaded.ok) return loaded

  const { error } = await admin
    .from('pay_runs')
    .update({
      ...payRunTotalsRow(loaded.totals),
      updated_at: new Date().toISOString(),
    })
    .eq('id', runId)
    .eq('hotel_id', hotelId)

  if (error) return { ok: false as const, error: error.message }
  return loaded
}

export async function submitPayRunForApproval(runId: string): Promise<PayrollActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsedId = runIdSchema.safeParse(runId)
  if (!parsedId.success) return { success: false, error: 'Invalid pay run.' }

  const profile = await requirePayrollStaff(['owner', 'manager'])
  if (!profile?.hotel_id) return { success: false, error: 'Not authorized.' }

  const admin = createAdminClient()
  const { data: run } = await admin
    .from('pay_runs')
    .select('id, status, total_net, pay_period_id')
    .eq('id', parsedId.data)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!run) return { success: false, error: 'Pay run not found.' }
  if (run.status !== 'draft') return { success: false, error: 'Only draft runs can be submitted.' }

  const { error } = await admin
    .from('pay_runs')
    .update({ status: 'pending_approval', updated_at: new Date().toISOString() })
    .eq('id', parsedId.data)

  if (error) return { success: false, error: error.message }

  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'payroll',
    entityId: parsedId.data,
    action: 'pay_run_submitted',
    summary: 'Pay run submitted for approval',
  })

  if (profile.role === 'manager') {
    const { data: period } = await admin
      .from('pay_periods')
      .select('period_start, period_end')
      .eq('id', run.pay_period_id)
      .maybeSingle()
    const label =
      period?.period_start && period?.period_end
        ? formatPeriodLabel(period.period_start, period.period_end)
        : 'current period'
    void notifyOwner({
      hotelId: profile.hotel_id,
      templateKey: 'payroll_submitted',
      smsBody: smsLine(
        'MOJO: Payroll awaiting approval',
        `${profile.name} submitted ${label}`,
        `Net ${formatGhs(Number(run.total_net ?? 0))}`,
        smsUrl('/owner/payroll'),
      ),
      email: {
        subject: 'Payroll draft awaiting your approval',
        preview: `${profile.name} submitted a pay run for ${label}.`,
        lines: [
          `${profile.name} submitted a payroll draft for ${label}.`,
          `Net take-home: ${formatGhs(Number(run.total_net ?? 0))}`,
          'Review, approve, then mark paid when disbursement is done.',
        ],
        actionUrl: appUrl('/owner/payroll'),
        actionLabel: 'Open payroll',
      },
    }).catch((err) => console.error('[payroll] owner notify failed', err))
  }

  revalidatePayroll()
  return { success: true }
}

export async function approvePayRun(runId: string): Promise<PayrollActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsedId = runIdSchema.safeParse(runId)
  if (!parsedId.success) return { success: false, error: 'Invalid pay run.' }

  const profile = await requirePayrollStaff(['owner'])
  if (!profile?.hotel_id) return { success: false, error: 'Only owners can approve payroll.' }

  const admin = createAdminClient()
  const { data: run } = await admin
    .from('pay_runs')
    .select('id, status')
    .eq('id', parsedId.data)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!run) return { success: false, error: 'Pay run not found.' }
  if (run.status !== 'draft' && run.status !== 'pending_approval') {
    return { success: false, error: 'This run cannot be approved.' }
  }

  const { data: settings } = await admin
    .from('payroll_settings')
    .select('require_submit_before_approve')
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (settings?.require_submit_before_approve && run.status === 'draft') {
    return {
      success: false,
      error: 'Submit for approval first (dual-approval is on for this property).',
    }
  }

  const approved = await applyPayRunStatus(admin, {
    runId: parsedId.data,
    hotelId: profile.hotel_id,
    status: 'approved',
    actorId: profile.id,
  })
  if (!approved.ok) {
    return {
      success: false,
      error:
        approved.error === 'not_approvable' || approved.error === 'not_found'
          ? 'Could not approve (status changed).'
          : approved.error,
    }
  }

  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'payroll',
    entityId: parsedId.data,
    action: 'pay_run_approved',
    summary: 'Pay run approved',
  })

  revalidatePayroll()
  return { success: true }
}

export async function markPayRunPaid(runId: string): Promise<PayrollActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsedId = runIdSchema.safeParse(runId)
  if (!parsedId.success) return { success: false, error: 'Invalid pay run.' }

  const profile = await requirePayrollStaff(['owner'])
  if (!profile?.hotel_id) return { success: false, error: 'Only owners can mark payroll paid.' }

  const admin = createAdminClient()
  const hotelId = profile.hotel_id
  const now = new Date().toISOString()

  const { data: run } = await admin
    .from('pay_runs')
    .select('*')
    .eq('id', parsedId.data)
    .eq('hotel_id', hotelId)
    .maybeSingle()

  if (!run) return { success: false, error: 'Pay run not found.' }
  if (run.status === 'paid') return { success: false, error: 'This run is already paid.' }
  if (run.status === 'void') return { success: false, error: 'This run was voided.' }

  // Inline approve recomputes totals in the same update as the status change.
  if (run.status === 'draft' || run.status === 'pending_approval') {
    const approved = await applyPayRunStatus(admin, {
      runId: parsedId.data,
      hotelId,
      status: 'approved',
      actorId: profile.id,
    })
    if (!approved.ok) {
      return { success: false, error: 'Could not approve this run (it may have changed).' }
    }

    void writeAuditLog({
      hotelId,
      actorId: profile.id,
      actorName: profile.name,
      entityType: 'payroll',
      entityId: parsedId.data,
      action: 'pay_run_approved',
      summary: 'Pay run approved',
    })
  }

  const preview = await loadRunTotals(admin, hotelId, parsedId.data)
  if (!preview.ok) return { success: false, error: preview.error }

  const [{ data: settings }, { data: period }] = await Promise.all([
    admin.from('payroll_settings').select('post_expense_on_paid').eq('hotel_id', hotelId).maybeSingle(),
    admin
      .from('pay_periods')
      .select('period_start, period_end')
      .eq('id', run.pay_period_id)
      .maybeSingle(),
  ])

  let expenseId: string | null = run.expense_id
  if (settings?.post_expense_on_paid !== false && !expenseId) {
    const label =
      period?.period_start && period?.period_end
        ? formatPeriodLabel(period.period_start, period.period_end)
        : 'Payroll'
    const { data: expense } = await admin
      .from('expenses')
      .insert({
        hotel_id: hotelId,
        category: 'Payroll',
        description: `Payroll – ${label} (gross + employer SSNIT 13%)`,
        amount: payrollLabourExpense(
          preview.totals.totalNet,
          preview.totals.totalDeductions,
          preview.totals.totalSsnitEmployer,
        ),
        expense_date: period?.period_end ?? now.slice(0, 10),
        vendor: 'Staff payroll',
        payment_status: 'paid',
        created_by: profile.id,
      })
      .select('id')
      .single()
    expenseId = expense?.id ?? null
  }

  const paid = await applyPayRunStatus(admin, {
    runId: parsedId.data,
    hotelId,
    status: 'paid',
    actorId: profile.id,
    expenseId,
  })

  if (!paid.ok) {
    if (expenseId && expenseId !== run.expense_id) {
      await admin.from('expenses').delete().eq('id', expenseId).eq('hotel_id', hotelId)
    }
    return {
      success: false,
      error:
        paid.error === 'not_approved'
          ? 'Approve the run before marking paid.'
          : 'Could not mark paid (already paid or status changed).',
    }
  }

  const paidNet = Number(paid.payload.total_net ?? 0)
  const paidDeductions = Number(paid.payload.total_deductions ?? 0)
  const paidSsnitEmployer = Number(paid.payload.total_ssnit_employer ?? 0)
  if (expenseId && expenseId !== run.expense_id) {
    await admin
      .from('expenses')
      .update({
        amount: payrollLabourExpense(paidNet, paidDeductions, paidSsnitEmployer),
      })
      .eq('id', expenseId)
      .eq('hotel_id', hotelId)
  }

  await admin
    .from('pay_run_lines')
    .update({ status: 'paid', updated_at: now })
    .eq('pay_run_id', parsedId.data)
    .eq('hotel_id', hotelId)
    .neq('status', 'excluded')

  await admin
    .from('pay_periods')
    .update({ status: 'closed', updated_at: now })
    .eq('id', run.pay_period_id)
    .eq('hotel_id', hotelId)

  void writeAuditLog({
    hotelId,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'payroll',
    entityId: parsedId.data,
    action: 'pay_run_paid',
    summary: `Pay run marked paid (₵${paidNet.toLocaleString()} take-home)`,
    details: {
      expenseId,
      totalNet: paidNet,
      totalSsnitEmployee: Number(paid.payload.total_ssnit_employee ?? 0),
      totalSsnitEmployer: paidSsnitEmployer,
      totalPaye: Number(paid.payload.total_paye ?? 0),
      expenseAmount: payrollLabourExpense(paidNet, paidDeductions, paidSsnitEmployer),
    },
  })

  revalidatePayroll()
  return { success: true }
}

export async function unapprovePayRun(runId: string): Promise<PayrollActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = z.string().uuid().safeParse(runId)
  if (!parsed.success) return { success: false, error: 'Invalid pay run.' }

  const profile = await requirePayrollStaff(['owner'])
  if (!profile?.hotel_id) return { success: false, error: 'Only owners can unapprove payroll.' }

  const admin = createAdminClient()
  const hotelId = profile.hotel_id
  const now = new Date().toISOString()

  const { data: updated, error } = await admin
    .from('pay_runs')
    .update({
      status: 'draft',
      approved_by: null,
      approved_at: null,
      updated_at: now,
    })
    .eq('id', parsed.data)
    .eq('hotel_id', hotelId)
    .eq('status', 'approved')
    .select('id')
    .maybeSingle()

  if (error) return { success: false, error: error.message }
  if (!updated) {
    return { success: false, error: 'Only an approved (not paid) run can be sent back to draft.' }
  }

  void writeAuditLog({
    hotelId,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'payroll',
    entityId: parsed.data,
    action: 'pay_run_unapproved',
    summary: 'Pay run returned to draft',
  })

  revalidatePayroll()
  return { success: true }
}

export async function voidPayRun(runId: string): Promise<PayrollActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = z.string().uuid().safeParse(runId)
  if (!parsed.success) return { success: false, error: 'Invalid pay run.' }

  const profile = await requirePayrollStaff(['owner'])
  if (!profile?.hotel_id) return { success: false, error: 'Only owners can void payroll.' }

  const admin = createAdminClient()
  const hotelId = profile.hotel_id
  const now = new Date().toISOString()

  const { data: run } = await admin
    .from('pay_runs')
    .select('id, status')
    .eq('id', parsed.data)
    .eq('hotel_id', hotelId)
    .maybeSingle()

  if (!run) return { success: false, error: 'Pay run not found.' }
  if (run.status === 'paid') return { success: false, error: 'Paid runs cannot be voided.' }
  if (run.status === 'void') return { success: false, error: 'This run is already void.' }

  const { data: lines } = await admin
    .from('pay_run_lines')
    .select('id')
    .eq('pay_run_id', parsed.data)
    .eq('hotel_id', hotelId)

  const lineIds = (lines ?? []).map((l) => l.id)
  if (lineIds.length) {
    await admin
      .from('commission_entries')
      .update({
        pay_run_line_id: null,
        pay_period_id: null,
        status: 'accrued',
        updated_at: now,
      })
      .in('pay_run_line_id', lineIds)
      .eq('hotel_id', hotelId)

    await admin
      .from('payroll_advances')
      .update({
        status: 'open',
        recovered_pay_run_line_id: null,
        updated_at: now,
      })
      .in('recovered_pay_run_line_id', lineIds)
      .eq('hotel_id', hotelId)
      .eq('status', 'recovered')
  }

  const { data: voided, error } = await admin
    .from('pay_runs')
    .update({
      status: 'void',
      updated_at: now,
    })
    .eq('id', parsed.data)
    .eq('hotel_id', hotelId)
    .in('status', ['draft', 'pending_approval', 'approved'])
    .select('id')
    .maybeSingle()

  if (error) return { success: false, error: error.message }
  if (!voided) return { success: false, error: 'Could not void this run (status changed).' }

  void writeAuditLog({
    hotelId,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'payroll',
    entityId: parsed.data,
    action: 'pay_run_voided',
    summary: 'Pay run voided; commissions returned to accrued',
  })

  revalidatePayroll()
  return { success: true }
}

export async function setPayRunLineExcluded(
  lineId: string,
  excluded: boolean,
): Promise<PayrollActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = z
    .object({ lineId: z.string().uuid(), excluded: z.boolean() })
    .safeParse({ lineId, excluded })
  if (!parsed.success) return { success: false, error: 'Invalid pay line.' }

  const profile = await requirePayrollStaff(['owner'])
  if (!profile?.hotel_id) return { success: false, error: 'Only owners can exclude pay lines.' }

  const admin = createAdminClient()
  const hotelId = profile.hotel_id
  const now = new Date().toISOString()

  const { data: line } = await admin
    .from('pay_run_lines')
    .select('id, pay_run_id, status')
    .eq('id', parsed.data.lineId)
    .eq('hotel_id', hotelId)
    .maybeSingle()

  if (!line) return { success: false, error: 'Pay line not found.' }

  const { data: run } = await admin
    .from('pay_runs')
    .select('id, status')
    .eq('id', line.pay_run_id)
    .eq('hotel_id', hotelId)
    .maybeSingle()

  if (!run || (run.status !== 'draft' && run.status !== 'pending_approval')) {
    return { success: false, error: 'Only draft runs can change line inclusion.' }
  }

  if (parsed.data.excluded) {
    await admin
      .from('commission_entries')
      .update({
        pay_run_line_id: null,
        pay_period_id: null,
        status: 'accrued',
        updated_at: now,
      })
      .eq('pay_run_line_id', parsed.data.lineId)
      .eq('hotel_id', hotelId)
  }

  const nextStatus = parsed.data.excluded ? 'excluded' : 'unpaid'
  const { error } = await admin
    .from('pay_run_lines')
    .update({ status: nextStatus, updated_at: now })
    .eq('id', parsed.data.lineId)
    .eq('hotel_id', hotelId)

  if (error) return { success: false, error: error.message }

  const refreshed = await refreshRunTotals(admin, hotelId, line.pay_run_id)
  if (!refreshed.ok) return { success: false, error: refreshed.error }

  void writeAuditLog({
    hotelId,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'payroll',
    entityId: parsed.data.lineId,
    action: parsed.data.excluded ? 'pay_line_excluded' : 'pay_line_included',
    summary: parsed.data.excluded ? 'Pay line excluded from run' : 'Pay line included in run',
  })

  revalidatePayroll()
  return { success: true }
}

export async function getCommissionEntriesForLine(
  lineId: string,
): Promise<PayrollActionResult<Array<{
  id: string
  description: string
  amount: number
  accruedOn: string
}>>> {
  const parsedId = runIdSchema.safeParse(lineId)
  if (!parsedId.success) return { success: false, error: 'Invalid pay line.' }

  const profile = await requirePayrollStaff(['owner', 'manager'])
  if (!profile?.hotel_id) return { success: false, error: 'Not authorized.' }

  const admin = createAdminClient()
  const { data } = await admin
    .from('commission_entries')
    .select('id, description, amount, accrued_on')
    .eq('hotel_id', profile.hotel_id)
    .eq('pay_run_line_id', parsedId.data)
    .order('accrued_on', { ascending: true })

  return {
    success: true,
    data: (data ?? []).map((e) => ({
      id: e.id,
      description: e.description,
      amount: Number(e.amount),
      accruedOn: e.accrued_on,
    })),
  }
}

/** Last-4 disbursement masks + calendar-year paid net for payslip PDF. */
export async function getPayslipExtras(
  lineId: string,
): Promise<
  PayrollActionResult<{
    momoLast4: string | null
    bankName: string | null
    bankLast4: string | null
    ytdNet: number
  }>
> {
  const parsedId = runIdSchema.safeParse(lineId)
  if (!parsedId.success) return { success: false, error: 'Invalid pay line.' }

  const profile = await requirePayslipViewer()
  if (!profile?.hotel_id) return { success: false, error: 'Not authorized.' }

  const admin = createAdminClient()
  const hotelId = profile.hotel_id

  const { data: line } = await admin
    .from('pay_run_lines')
    .select('id, profile_id, compensation_id, net_pay, pay_run_id')
    .eq('id', parsedId.data)
    .eq('hotel_id', hotelId)
    .maybeSingle()

  if (!line) return { success: false, error: 'Pay line not found.' }

  if (
    (profile.role === 'receptionist' || profile.role === 'technician') &&
    line.profile_id !== profile.id
  ) {
    return { success: false, error: 'You can only view your own payslip.' }
  }

  const { data: run } = await admin
    .from('pay_runs')
    .select('pay_period_id')
    .eq('id', line.pay_run_id)
    .eq('hotel_id', hotelId)
    .maybeSingle()

  const { data: period } = run?.pay_period_id
    ? await admin
        .from('pay_periods')
        .select('period_end')
        .eq('id', run.pay_period_id)
        .maybeSingle()
    : { data: null }

  const year = (period?.period_end ?? new Date().toISOString().slice(0, 10)).slice(0, 4)
  const yearStart = `${year}-01-01`
  const yearEnd = `${year}-12-31`

  let momoLast4: string | null = null
  let bankName: string | null = null
  let bankLast4: string | null = null

  if (line.compensation_id) {
    const { data: comp } = await admin
      .from('employee_compensation')
      .select('momo_number, bank_name, bank_account')
      .eq('id', line.compensation_id)
      .eq('hotel_id', hotelId)
      .maybeSingle()
    momoLast4 = maskLast4(comp?.momo_number)
    bankName = comp?.bank_name?.trim() || null
    bankLast4 = maskLast4(comp?.bank_account)
  }

  const { data: paidRuns } = await admin
    .from('pay_runs')
    .select('id, pay_period_id')
    .eq('hotel_id', hotelId)
    .eq('status', 'paid')

  const paidRunIds = (paidRuns ?? []).map((r) => r.id)
  let ytdNet = 0

  if (paidRunIds.length) {
    const periodIds = [...new Set((paidRuns ?? []).map((r) => r.pay_period_id).filter(Boolean))]
    const { data: periodsInYear } = periodIds.length
      ? await admin
          .from('pay_periods')
          .select('id')
          .eq('hotel_id', hotelId)
          .in('id', periodIds)
          .gte('period_end', yearStart)
          .lte('period_end', yearEnd)
      : { data: [] }

    const yearPeriodIds = new Set((periodsInYear ?? []).map((p) => p.id))
    const yearRunIds = (paidRuns ?? [])
      .filter((r) => yearPeriodIds.has(r.pay_period_id))
      .map((r) => r.id)

    if (yearRunIds.length) {
      let query = admin
        .from('pay_run_lines')
        .select('net_pay')
        .eq('hotel_id', hotelId)
        .in('pay_run_id', yearRunIds)
        .eq('status', 'paid')

      if (line.profile_id) {
        query = query.eq('profile_id', line.profile_id)
      } else if (line.compensation_id) {
        query = query.eq('compensation_id', line.compensation_id)
      }

      const { data: ytdLines } = await query
      ytdNet = roundMoney(
        (ytdLines ?? []).reduce((sum, row) => sum + Number(row.net_pay ?? 0), 0),
      )
    }
  }

  return {
    success: true,
    data: { momoLast4, bankName, bankLast4, ytdNet },
  }
}

export async function addManualCommission(input: {
  profileId: string
  amount: number
  description: string
  accruedOn?: string
}): Promise<PayrollActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const schema = z.object({
    profileId: z.string().uuid(),
    amount: z.number().positive(),
    description: z.string().min(1).max(200),
    accruedOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
  })
  const parsed = schema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid commission.' }
  }

  const profile = await requirePayrollStaff(['owner'])
  if (!profile?.hotel_id) return { success: false, error: 'Only owners can add manual commissions.' }

  const admin = createAdminClient()
  const { data: target } = await admin
    .from('profiles')
    .select('id, hotel_id, role, is_active')
    .eq('id', parsed.data.profileId)
    .maybeSingle()

  if (!target || target.hotel_id !== profile.hotel_id) {
    return { success: false, error: 'Staff member not found for this property.' }
  }
  if (target.role === 'owner') {
    return { success: false, error: 'Cannot add commission for the property owner.' }
  }
  if (target.is_active === false) {
    return { success: false, error: 'Staff member is inactive.' }
  }

  const { error } = await admin.from('commission_entries').insert({
    hotel_id: profile.hotel_id,
    profile_id: parsed.data.profileId,
    source_type: 'manual',
    description: parsed.data.description.trim(),
    amount: roundMoney(parsed.data.amount),
    accrued_on: parsed.data.accruedOn ?? new Date().toISOString().slice(0, 10),
    status: 'accrued',
  })

  if (error) return { success: false, error: error.message }

  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'payroll',
    entityId: parsed.data.profileId,
    action: 'manual_commission_added',
    summary: `Manual commission ₵${parsed.data.amount}: ${parsed.data.description}`,
  })

  revalidatePayroll()
  return { success: true }
}

export async function addPayrollAdvance(input: {
  profileId?: string | null
  compensationId?: string | null
  amount: number
  description: string
  issuedOn?: string
}): Promise<PayrollActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const schema = z
    .object({
      profileId: z.string().uuid().optional().nullable(),
      compensationId: z.string().uuid().optional().nullable(),
      amount: z.number().positive(),
      description: z.string().min(1).max(200),
      issuedOn: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
    })
    .refine((v) => Boolean(v.profileId || v.compensationId), {
      message: 'Pick a staff member.',
    })
  const parsed = schema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid advance.' }
  }

  const profile = await requirePayrollStaff(['owner'])
  if (!profile?.hotel_id) return { success: false, error: 'Only owners can record advances.' }

  const admin = createAdminClient()
  const hotelId = profile.hotel_id

  const { error } = await admin.from('payroll_advances').insert({
    hotel_id: hotelId,
    profile_id: parsed.data.profileId ?? null,
    compensation_id: parsed.data.compensationId ?? null,
    amount: roundMoney(parsed.data.amount),
    description: parsed.data.description.trim(),
    issued_on: parsed.data.issuedOn ?? new Date().toISOString().slice(0, 10),
    status: 'open',
    created_by: profile.id,
  })

  if (error) return { success: false, error: error.message }

  void writeAuditLog({
    hotelId,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'payroll',
    entityId: parsed.data.profileId ?? parsed.data.compensationId ?? hotelId,
    action: 'payroll_advance_added',
    summary: `Salary advance ₵${parsed.data.amount}: ${parsed.data.description}`,
  })

  revalidatePayroll()
  return { success: true }
}

export async function voidPayrollAdvance(advanceId: string): Promise<PayrollActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsedId = runIdSchema.safeParse(advanceId)
  if (!parsedId.success) return { success: false, error: 'Invalid advance.' }

  const profile = await requirePayrollStaff(['owner'])
  if (!profile?.hotel_id) return { success: false, error: 'Only owners can void advances.' }

  const admin = createAdminClient()
  const { data: updated, error } = await admin
    .from('payroll_advances')
    .update({ status: 'void', updated_at: new Date().toISOString() })
    .eq('id', parsedId.data)
    .eq('hotel_id', profile.hotel_id)
    .eq('status', 'open')
    .select('id')
    .maybeSingle()

  if (error) return { success: false, error: error.message }
  if (!updated) return { success: false, error: 'Advance not found or already recovered.' }

  revalidatePayroll()
  return { success: true }
}

export async function reopenPayPeriod(periodId: string): Promise<PayrollActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsedId = runIdSchema.safeParse(periodId)
  if (!parsedId.success) return { success: false, error: 'Invalid pay period.' }

  const profile = await requirePayrollStaff(['owner'])
  if (!profile?.hotel_id) return { success: false, error: 'Only owners can reopen periods.' }

  const admin = createAdminClient()
  const hotelId = profile.hotel_id

  const { data: paidRun } = await admin
    .from('pay_runs')
    .select('id')
    .eq('pay_period_id', parsedId.data)
    .eq('hotel_id', hotelId)
    .eq('status', 'paid')
    .maybeSingle()

  if (paidRun) {
    return {
      success: false,
      error: 'Cannot reopen a period with a paid run. Void is not available after paid.',
    }
  }

  const { data: updated, error } = await admin
    .from('pay_periods')
    .update({ status: 'open', updated_at: new Date().toISOString() })
    .eq('id', parsedId.data)
    .eq('hotel_id', hotelId)
    .eq('status', 'closed')
    .select('id')
    .maybeSingle()

  if (error) return { success: false, error: error.message }
  if (!updated) return { success: false, error: 'Period not found or already open.' }

  void writeAuditLog({
    hotelId,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'payroll',
    entityId: parsedId.data,
    action: 'pay_period_reopened',
    summary: 'Closed pay period reopened',
  })

  revalidatePayroll()
  return { success: true }
}
