import type { createAdminClient } from '@/lib/supabase/admin'
import { computeCommissionAmount, toISODate } from '@/lib/payroll/calculate'
import {
  CommissionAccrualError,
  commissionEarnerEligibility,
} from '@/lib/payroll/commissions-shared'
import type { CommissionTrigger } from '@/lib/payroll/types'
import type { HousekeepingTaskType, UserRole } from '@/types'

type AdminClient = ReturnType<typeof createAdminClient>

export {
  CommissionAccrualError,
  commissionEarnerEligibility,
  type CommissionEarnerSkip,
} from '@/lib/payroll/commissions-shared'

type SourceType = 'housekeeping_task' | 'reservation' | 'complaint'

/**
 * Accrue commission for a completed housekeeping task using active hotel rules.
 * Idempotent via unique index on (hotel, source_type, source_id, rule_id).
 */
export async function accrueHousekeepingCommissions(
  admin: AdminClient,
  input: {
    hotelId: string
    taskId: string
    taskType: HousekeepingTaskType
    earnerProfileId: string | null
    earnerRole?: UserRole | null
    roomLabel?: string | null
    roomId?: string | null
    accruedOn?: string
  },
): Promise<{ created: number; skippedReason?: string }> {
  return accrueTriggerCommissions(admin, {
    hotelId: input.hotelId,
    trigger: 'housekeeping_complete',
    sourceType: 'housekeeping_task',
    sourceId: input.taskId,
    earnerProfileId: input.earnerProfileId,
    earnerRole: input.earnerRole,
    roomId: input.roomId,
    percentBaseOverride: null,
    labelSuffix: input.roomLabel ? ` · Room ${input.roomLabel}` : '',
    taskType: input.taskType,
    accruedOn: input.accruedOn,
    failureMessage:
      'Task was marked done but the commission could not be recorded. Try again or contact the owner.',
  })
}

/** Accrue when a reservation is created (booking commission for the desk staff). */
export async function accrueReservationCommissions(
  admin: AdminClient,
  input: {
    hotelId: string
    reservationId: string
    earnerProfileId: string | null
    earnerRole?: UserRole | null
    stayTotal?: number | null
    roomLabel?: string | null
    accruedOn?: string
  },
): Promise<{ created: number; skippedReason?: string }> {
  return accrueTriggerCommissions(admin, {
    hotelId: input.hotelId,
    trigger: 'reservation_created',
    sourceType: 'reservation',
    sourceId: input.reservationId,
    earnerProfileId: input.earnerProfileId,
    earnerRole: input.earnerRole,
    percentBaseOverride: input.stayTotal ?? null,
    labelSuffix: input.roomLabel ? ` · Room ${input.roomLabel}` : '',
    accruedOn: input.accruedOn,
    failureMessage:
      'Reservation was saved but the booking commission could not be recorded.',
  })
}

/** Accrue when a complaint is resolved (maintenance labour commission). */
export async function accrueComplaintCommissions(
  admin: AdminClient,
  input: {
    hotelId: string
    complaintId: string
    earnerProfileId: string | null
    earnerRole?: UserRole | null
    labourCost?: number | null
    roomLabel?: string | null
    accruedOn?: string
  },
): Promise<{ created: number; skippedReason?: string }> {
  return accrueTriggerCommissions(admin, {
    hotelId: input.hotelId,
    trigger: 'complaint_resolved',
    sourceType: 'complaint',
    sourceId: input.complaintId,
    earnerProfileId: input.earnerProfileId,
    earnerRole: input.earnerRole,
    percentBaseOverride: input.labourCost ?? null,
    labelSuffix: input.roomLabel ? ` · Room ${input.roomLabel}` : '',
    accruedOn: input.accruedOn,
    failureMessage:
      'Complaint was resolved but the maintenance commission could not be recorded.',
  })
}

async function accrueTriggerCommissions(
  admin: AdminClient,
  input: {
    hotelId: string
    trigger: CommissionTrigger
    sourceType: SourceType
    sourceId: string
    earnerProfileId: string | null
    earnerRole?: UserRole | null
    roomId?: string | null
    percentBaseOverride: number | null
    labelSuffix: string
    taskType?: HousekeepingTaskType
    accruedOn?: string
    failureMessage: string
  },
): Promise<{ created: number; skippedReason?: string }> {
  if (!input.earnerProfileId) return { created: 0, skippedReason: 'no_earner' }

  const { data: earner, error: earnerError } = await admin
    .from('profiles')
    .select('id, role, is_active, hotel_id')
    .eq('id', input.earnerProfileId)
    .maybeSingle()

  if (earnerError) {
    throw new CommissionAccrualError('Could not verify who earned this commission.')
  }

  const eligibility = commissionEarnerEligibility(earner, input.hotelId)
  if (eligibility !== 'ok') {
    return { created: 0, skippedReason: eligibility }
  }

  const earnerRole = (earner!.role as UserRole) ?? input.earnerRole ?? null

  const { data: rules } = await admin
    .from('commission_rules')
    .select(
      'id, name, trigger, rate_type, rate_value, percent_base_amount, percent_source, task_type, role_filter, active',
    )
    .eq('hotel_id', input.hotelId)
    .eq('active', true)
    .eq('trigger', input.trigger)

  if (!rules?.length) return { created: 0 }

  let roomNightly: number | null = null
  if (
    input.roomId &&
    rules.some((r) => r.rate_type === 'percent' && r.percent_source === 'room_nightly')
  ) {
    roomNightly = await resolveRoomNightlyRate(admin, input.hotelId, input.roomId)
  }

  const accruedOn = input.accruedOn ?? toISODate(new Date())
  let created = 0

  for (const rule of rules) {
    if (input.taskType && rule.task_type && rule.task_type !== input.taskType) continue
    if (rule.role_filter && earnerRole && rule.role_filter !== earnerRole) continue
    if (rule.role_filter && !earnerRole) continue

    let percentBase = Number(rule.percent_base_amount)
    if (rule.rate_type === 'percent') {
      if (rule.percent_source === 'room_nightly') {
        percentBase = roomNightly ?? 0
      } else if (input.percentBaseOverride != null && input.percentBaseOverride > 0) {
        percentBase = input.percentBaseOverride
      }
    }

    const amount = computeCommissionAmount(
      rule.rate_type as 'flat' | 'percent',
      Number(rule.rate_value),
      percentBase,
    )
    if (amount <= 0) continue

    const description = `${rule.name}${input.labelSuffix}`

    const { error } = await admin.from('commission_entries').insert({
      hotel_id: input.hotelId,
      profile_id: input.earnerProfileId,
      rule_id: rule.id,
      source_type: input.sourceType,
      source_id: input.sourceId,
      description,
      amount,
      accrued_on: accruedOn,
      status: 'accrued',
    })

    if (error) {
      if (error.code === '23505') continue
      console.error('[payroll] commission accrual failed', {
        hotelId: input.hotelId,
        sourceId: input.sourceId,
        trigger: input.trigger,
        ruleId: rule.id,
        message: error.message,
        code: error.code,
      })
      throw new CommissionAccrualError(input.failureMessage)
    }
    created += 1
  }

  return { created }
}

async function resolveRoomNightlyRate(
  admin: AdminClient,
  hotelId: string,
  roomId: string,
): Promise<number> {
  const { data: room } = await admin
    .from('rooms')
    .select('nightly_rate, category_id')
    .eq('id', roomId)
    .eq('hotel_id', hotelId)
    .maybeSingle()

  if (!room) return 0
  if (room.nightly_rate != null && Number(room.nightly_rate) > 0) {
    return Number(room.nightly_rate)
  }
  if (!room.category_id) return 0
  const { data: category } = await admin
    .from('room_categories')
    .select('default_nightly_rate')
    .eq('id', room.category_id)
    .maybeSingle()
  return Number(category?.default_nightly_rate ?? 0)
}
