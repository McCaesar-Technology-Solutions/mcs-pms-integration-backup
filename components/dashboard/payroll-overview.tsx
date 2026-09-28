'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter, usePathname, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import {
  Check,
  Download,
  Eye,
  FileText,
  Filter,
  Pencil,
  Plus,
  Search,
  Wallet,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  addManualCommission,
  addPayrollAdvance,
  approvePayRun,
  createOrRegeneratePayRun,
  deleteCommissionRule,
  deletePayrollOnlyEmployee,
  getCommissionEntriesForLine,
  getPayslipExtras,
  markPayRunPaid,
  reopenPayPeriod,
  setPayRunLineExcluded,
  submitPayRunForApproval,
  unapprovePayRun,
  updatePayRunLine,
  updatePayrollSettings,
  upsertCommissionRule,
  voidPayRun,
  voidPayrollAdvance,
} from '@/app/actions/payroll'
import { PayrollOnlyStaffDialog } from '@/components/dashboard/payroll-only-staff-dialog'
import { StaffPayProfileDialog } from '@/components/dashboard/staff-pay-profile-dialog'
import { DataEmptyState } from '@/components/dashboard/data-empty-state'
import { BulkSelectCheckbox } from '@/components/dashboard/bulk-select-checkbox'
import { FormField, APP_FIELD_CLASS } from '@/components/ui/form-field'
import {
  CenteredModal,
  ModalBody,
  ModalFooter,
  ModalHeader,
} from '@/components/ui/centered-modal'
import { csvFilename, downloadCsv } from '@/lib/export/download-csv'
import { formatPeriodLabel, percentChange, roundMoney } from '@/lib/payroll/calculate'
import { applyPayrollLine, isPayLineStatutoryStale, otherDeductionsExcludingStatutory } from '@/lib/payroll/ssnit'
import { computeChargeableIncome } from '@/lib/payroll/paye'
import { buildMoMoPaymentChecklist, buildPayRunCsv, buildPayeWithholdingCsv, buildSsnitRemittanceCsv } from '@/lib/payroll/exports'
import { downloadPayRunSummaryPdf, downloadPayslipPdf } from '@/lib/payroll/payslip'
import { formatGhs, MONEY_CLASS } from '@/lib/format/money'
import { PAY_TYPE_LABELS } from '@/lib/payroll/types'
import type {
  CommissionPercentSource,
  CommissionRuleRow,
  CommissionTrigger,
  EmployeeCompensationRow,
  PayCycle,
  PayeMode,
  PayRunLineRow,
  PayrollOverviewData,
  SsnitMode,
} from '@/lib/payroll/types'
import type { UserRole } from '@/types'

const ROLE_BADGE: Record<UserRole, { label: string; chip: string }> = {
  owner: { label: 'Owner', chip: 'bg-[var(--brand-action)] text-white' },
  manager: { label: 'Manager', chip: 'bg-[#D4A62E]/20 text-[#9a7615]' },
  receptionist: { label: 'Receptionist', chip: 'bg-teal-100 text-teal-800' },
  technician: { label: 'Technician', chip: 'bg-violet-100 text-violet-800' },
}

interface PayrollOverviewProps {
  data: PayrollOverviewData
  role: 'owner' | 'manager'
  staffInviteHref: string
}

function TrendPill({ value }: { value: number | null }) {
  if (value == null) {
    return (
      <span className="inline-flex rounded-full bg-secondary px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
        vs last period
      </span>
    )
  }
  const up = value >= 0
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
        up ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
      }`}
    >
      {up ? '↑' : '↓'} {Math.abs(value)}% vs last period
    </span>
  )
}

function roleChip(role: string) {
  const known = ROLE_BADGE[role as UserRole]
  if (known) return known
  return { label: role || 'Staff', chip: 'bg-secondary text-foreground' }
}

function initials(name: string) {
  return name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

export function PayrollOverview({ data, role, staffInviteHref }: PayrollOverviewProps) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [pending, startTransition] = useTransition()
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'unpaid'>('all')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [editLine, setEditLine] = useState<PayRunLineRow | null>(null)
  const [viewLine, setViewLine] = useState<PayRunLineRow | null>(null)
  const [commissionDetail, setCommissionDetail] = useState<
    Array<{ id: string; description: string; amount: number; accruedOn: string }>
  >([])
  const [ruleOpen, setRuleOpen] = useState(false)
  const [editingRule, setEditingRule] = useState<CommissionRuleRow | null>(null)
  const [payrollOnlyOpen, setPayrollOnlyOpen] = useState(false)
  const [editingPayrollOnly, setEditingPayrollOnly] = useState<EmployeeCompensationRow | null>(null)
  const [editingLoginPay, setEditingLoginPay] = useState<EmployeeCompensationRow | null>(null)
  const [manualCommissionOpen, setManualCommissionOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [advanceOpen, setAdvanceOpen] = useState(false)
  const [payslipExtras, setPayslipExtras] = useState<{
    momoLast4: string | null
    bankName: string | null
    bankLast4: string | null
    ytdNet: number
  } | null>(null)

  const offSystemStaff = data.compensation.filter((row) => row.offSystem)
  const loginPayStaff = data.compensation.filter((row) => Boolean(row.profileId))

  const canManageRates = role === 'owner'
  const canApprove = role === 'owner'
  const canEditLines = role === 'owner'
  const canExportDisbursement = role === 'owner'
  const run = data.currentRun
  const period = data.currentPeriod
  const needsNextPeriod = period?.status === 'closed' || run?.status === 'paid'
  const canRegenerate =
    Boolean(run) &&
    (run?.status === 'draft' || (run?.status === 'pending_approval' && role === 'owner'))
  const createDisabled =
    pending ||
    run?.status === 'approved' ||
    (Boolean(run) && !canRegenerate && !needsNextPeriod)

  const periodLabel =
    period?.periodStart && period?.periodEnd
      ? formatPeriodLabel(period.periodStart, period.periodEnd)
      : 'Current period'

  const netDelta = percentChange(run?.totalNet ?? 0, data.previousRun?.totalNet ?? 0)
  const commissionDelta = percentChange(
    run?.totalCommission ?? 0,
    data.previousRun?.totalCommission ?? 0,
  )
  const unpaidDelta = percentChange(data.unpaidNet, data.previousRun?.totalNet ?? 0)

  const filteredLines = useMemo(() => {
    const q = search.trim().toLowerCase()
    return data.lines.filter((l) => {
      if (statusFilter !== 'all' && l.status !== statusFilter) return false
      if (!q) return true
      return (
        l.staffName.toLowerCase().includes(q) ||
        l.staffRole.toLowerCase().includes(q) ||
        (l.staffSpecialty ?? '').toLowerCase().includes(q)
      )
    })
  }, [data.lines, search, statusFilter])

  const payCycle: PayCycle = run?.cycle ?? data.settings.defaultCycle

  const ssnitNeedsRefresh = useMemo(
    () =>
      Boolean(
        run &&
          (run.status === 'draft' || run.status === 'pending_approval') &&
          data.lines.some((line) => isPayLineStatutoryStale(line, payCycle)),
      ),
    [run, data.lines, payCycle],
  )

  const periodSelectValue = searchParams.get('periodId')
    || (period?.id ? period.id : 'current')

  function selectPeriod(value: string) {
    const params = new URLSearchParams(searchParams.toString())
    if (value === 'current') params.set('periodId', 'current')
    else params.set('periodId', value)
    router.push(`${pathname}?${params.toString()}`)
  }

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function runAction(fn: () => Promise<{ success: boolean; error?: string }>, okMsg: string) {
    startTransition(async () => {
      const result = await fn()
      if (!result.success) {
        toast.error(result.error ?? 'Something went wrong.')
        return
      }
      toast.success(okMsg)
      router.refresh()
    })
  }

  function handleCreateRun() {
    // After a paid/closed period, open the current calendar window (no periodId)
    const startNextWindow = needsNextPeriod && !canRegenerate
    startTransition(async () => {
      const result = await createOrRegeneratePayRun(
        startNextWindow || !period
          ? { cycle: data.settings.defaultCycle }
          : {
              periodStart: period.periodStart,
              periodEnd: period.periodEnd,
              cycle: period.cycle,
              periodId: period.id || undefined,
            },
      )
      if (!result.success) {
        toast.error(result.error ?? 'Something went wrong.')
        return
      }
      toast.success(canRegenerate ? 'Pay run regenerated' : 'Pay run created')
      if (startNextWindow && result.data?.periodId) {
        router.push(`${pathname}?periodId=${result.data.periodId}`)
        return
      }
      router.refresh()
    })
  }

  function handleExportCsv() {
    if (!run) {
      toast.error('Create a pay run first.')
      return
    }
    downloadCsv(
      csvFilename(data.hotelName, `payroll-${period?.periodStart ?? 'export'}`),
      buildPayRunCsv({ hotelName: data.hotelName, run, lines: data.lines }),
    )
    toast.success('CSV exported')
  }

  function handleExportMoMo() {
    if (!canExportDisbursement) {
      toast.error('Only owners can export the MoMo / bank checklist.')
      return
    }
    if (!run) {
      toast.error('Create a pay run first.')
      return
    }
    downloadCsv(
      csvFilename(data.hotelName, `payroll-momo-${period?.periodStart ?? 'export'}`),
      buildMoMoPaymentChecklist({ hotelName: data.hotelName, run, lines: data.lines }),
    )
    toast.success('Payment checklist exported')
  }

  function handleExportPaye() {
    if (!canExportDisbursement || !run) {
      toast.error('Only owners can export PAYE for a paid run.')
      return
    }
    downloadCsv(
      csvFilename(data.hotelName, `payroll-paye-${period?.periodStart ?? 'export'}`),
      buildPayeWithholdingCsv({ hotelName: data.hotelName, run, lines: data.lines }),
    )
    toast.success('PAYE withholding CSV exported')
  }

  function handleExportSsnit() {
    if (!canExportDisbursement || !run) {
      toast.error('Only owners can export SSNIT remittance.')
      return
    }
    downloadCsv(
      csvFilename(data.hotelName, `payroll-ssnit-${period?.periodStart ?? 'export'}`),
      buildSsnitRemittanceCsv({ hotelName: data.hotelName, run, lines: data.lines }),
    )
    toast.success('SSNIT remittance CSV exported')
  }

  function handleExportPdf() {
    if (!run) {
      toast.error('Create a pay run first.')
      return
    }
    downloadPayRunSummaryPdf({ hotel: data.hotel, hotelName: data.hotelName, run, lines: data.lines })
  }

  async function openView(line: PayRunLineRow) {
    setViewLine(line)
    setCommissionDetail([])
    setPayslipExtras(null)
    const [commResult, extrasResult] = await Promise.all([
      getCommissionEntriesForLine(line.id),
      getPayslipExtras(line.id),
    ])
    if (commResult.success && commResult.data) {
      setCommissionDetail(commResult.data)
    }
    if (extrasResult.success && extrasResult.data) {
      setPayslipExtras(extrasResult.data)
    }
  }

  function handlePayslip(line: PayRunLineRow) {
    if (!run) return
    void downloadPayslipPdf({
      hotel: data.hotel,
      hotelName: data.hotelName,
      run,
      line,
      commissions: commissionDetail.map((c) => ({
        id: c.id,
        hotelId: line.hotelId,
        profileId: line.profileId ?? '',
        ruleId: null,
        sourceType: 'manual' as const,
        sourceId: null,
        description: c.description,
        amount: c.amount,
        accruedOn: c.accruedOn,
        payPeriodId: null,
        payRunLineId: line.id,
        status: 'included' as const,
      })),
      momoLast4: payslipExtras?.momoLast4,
      bankName: payslipExtras?.bankName,
      bankLast4: payslipExtras?.bankLast4,
      ytdNet: payslipExtras?.ytdNet ?? null,
    })
  }

  return (
    <div className="space-y-6">
      {/* Header actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="payroll-period">
              Period
            </label>
            <select
              id="payroll-period"
              value={periodSelectValue}
              onChange={(e) => selectPeriod(e.target.value)}
              className={`${APP_FIELD_CLASS} w-auto min-w-[12rem] py-1.5`}
            >
              <option value="current">Current ({data.settings.defaultCycle})</option>
              {data.periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {formatPeriodLabel(p.periodStart, p.periodEnd)}
                  {p.status === 'closed' ? ' · closed' : ''}
                </option>
              ))}
            </select>
          </div>
          <p className="text-sm text-muted-foreground">{periodLabel}</p>
          {run && (
            <p className="mt-0.5 text-xs font-medium capitalize text-foreground">
              Run status: <span className="text-primary">{run.status.replace('_', ' ')}</span>
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportPdf}
            className="app-btn app-btn-secondary inline-flex items-center gap-1.5"
          >
            <FileText className="h-4 w-4" />
            Export
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="app-btn app-btn-secondary inline-flex items-center gap-1.5"
          >
            <Download className="h-4 w-4" />
            CSV
          </button>
          <button
            type="button"
            onClick={handleCreateRun}
            disabled={createDisabled}
            className="app-btn app-btn-primary inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Wallet className="h-4 w-4" />
            {canRegenerate
              ? 'Regenerate draft'
              : needsNextPeriod
                ? 'Start next period'
                : run?.status === 'approved'
                  ? 'Approved'
                  : 'Run payroll'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="surface-card flex flex-col p-4">
          <p className="text-xs font-medium text-muted-foreground">Total employees</p>
          <p className={`mt-2 text-2xl font-bold text-foreground ${MONEY_CLASS}`}>
            {data.payrollActiveCount} / {data.activeStaffCount}
          </p>
          <Link
            href={staffInviteHref}
            className="mt-auto pt-3 text-xs font-semibold text-primary hover:underline"
          >
            {data.exceptionsCount > 0
              ? `${data.exceptionsCount} missing pay profiles →`
              : 'Manage staff pay →'}
          </Link>
        </div>
        <div className="surface-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Period payroll</p>
          <p className={`mt-2 text-2xl font-bold text-foreground ${MONEY_CLASS}`}>
            {formatGhs(run?.totalNet ?? 0)}
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">Staff take-home after SSNIT and PAYE</p>
          <div className="mt-2">
            <TrendPill value={netDelta} />
          </div>
        </div>
        <div className="surface-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Commission</p>
          <p className={`mt-2 text-2xl font-bold text-foreground ${MONEY_CLASS}`}>
            {formatGhs(run?.totalCommission ?? 0)}
          </p>
          <div className="mt-2">
            <TrendPill value={commissionDelta} />
          </div>
        </div>
        <div className="surface-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Upcoming payouts</p>
          <p className={`mt-2 text-2xl font-bold text-foreground ${MONEY_CLASS}`}>
            {formatGhs(data.unpaidNet)}
          </p>
          <div className="mt-2">
            <TrendPill value={unpaidDelta} />
          </div>
        </div>
      </div>

      {run && (
        <div className="soft-panel grid gap-3 px-4 py-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-xs font-medium text-muted-foreground">Staff SSNIT 5.5%</p>
            <p className={`mt-1 text-lg font-semibold text-foreground ${MONEY_CLASS}`}>
              {formatGhs(run.totalSsnitEmployee)}
            </p>
            <p className="text-[11px] text-muted-foreground">Deducted from take-home</p>
          </div>
          <div>
            <p className="text-xs font-medium text-muted-foreground">Employer SSNIT 13%</p>
            <p className={`mt-1 text-lg font-semibold text-foreground ${MONEY_CLASS}`}>
              {formatGhs(run.totalSsnitEmployer)}
            </p>
            <p className="text-[11px] text-muted-foreground">Hotel cost — not paid to staff</p>
          </div>
          <div>
            <p className="text-xs font-medium text-muted-foreground">PAYE</p>
            <p className={`mt-1 text-lg font-semibold text-foreground ${MONEY_CLASS}`}>
              {formatGhs(run.totalPaye)}
            </p>
            <p className="text-[11px] text-muted-foreground">GRA 2026 bands after SSNIT</p>
          </div>
          <div>
            <p className="text-xs font-medium text-muted-foreground">SSNIT remittance 18.5%</p>
            <p className={`mt-1 text-lg font-semibold text-foreground ${MONEY_CLASS}`}>
              {formatGhs(roundMoney(run.totalSsnitEmployee + run.totalSsnitEmployer))}
            </p>
            <p className="text-[11px] text-muted-foreground">Due to SSNIT on basic pay</p>
          </div>
        </div>
      )}

      {ssnitNeedsRefresh && (
        <div className="soft-panel px-4 py-3">
          <p className="text-sm font-medium text-foreground">SSNIT or PAYE not applied on this draft</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Lines still use take-home from before statutory deductions, or amounts no longer match
            5.5% SSNIT and GRA PAYE.
            {canRegenerate
              ? ' Use Regenerate draft to apply SSNIT and PAYE. Approved or paid runs are left as stored.'
              : ' Ask the owner to regenerate this draft. Approved or paid runs are left as stored.'}
          </p>
        </div>
      )}

      {/* Run workflow */}
      {run && (
        <div className="soft-panel flex flex-wrap items-center gap-2 px-4 py-3">
          <span className="text-sm text-muted-foreground">Actions:</span>
          {(run.status === 'draft' || run.status === 'pending_approval') && (
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                runAction(() => submitPayRunForApproval(run.id), 'Submitted for approval')
              }
              className="app-btn app-btn-secondary text-xs"
            >
              Submit for approval
            </button>
          )}
          {canApprove && (run.status === 'draft' || run.status === 'pending_approval') && (
            <button
              type="button"
              disabled={pending}
              onClick={() => runAction(() => approvePayRun(run.id), 'Pay run approved')}
              className="app-btn app-btn-secondary inline-flex items-center gap-1 text-xs"
            >
              <Check className="h-3.5 w-3.5" />
              Approve
            </button>
          )}
          {canApprove && run.status === 'approved' && (
            <button
              type="button"
              disabled={pending}
              onClick={() => runAction(() => unapprovePayRun(run.id), 'Returned to draft')}
              className="app-btn app-btn-secondary text-xs"
            >
              Unapprove
            </button>
          )}
          {canApprove && run.status !== 'paid' && run.status !== 'void' && (
            <button
              type="button"
              disabled={pending}
              onClick={() => runAction(() => markPayRunPaid(run.id), 'Marked as paid')}
              className="app-btn app-btn-primary text-xs"
            >
              Mark paid
            </button>
          )}
          {canApprove && run.status !== 'paid' && run.status !== 'void' && (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (
                  !window.confirm(
                    'Void this pay run? Commissions go back to accrued so you can include them in a new draft.',
                  )
                ) {
                  return
                }
                runAction(() => voidPayRun(run.id), 'Pay run voided')
              }}
              className="app-btn app-btn-secondary text-xs text-rose-700"
            >
              Void run
            </button>
          )}
          {canExportDisbursement && (
            <button
              type="button"
              onClick={handleExportMoMo}
              className="app-btn app-btn-secondary text-xs"
            >
              MoMo / bank checklist
            </button>
          )}
          {canExportDisbursement && run?.status === 'paid' && (
            <>
              <button
                type="button"
                onClick={handleExportPaye}
                className="app-btn app-btn-secondary text-xs"
              >
                PAYE CSV
              </button>
              <button
                type="button"
                onClick={handleExportSsnit}
                className="app-btn app-btn-secondary text-xs"
              >
                SSNIT CSV
              </button>
            </>
          )}
        </div>
      )}

      {/* Commission rules (owner) */}
      {canManageRates && (
        <div className="surface-card">
          <div className="surface-card-header flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Payroll settings</h3>
              <p className="text-xs text-muted-foreground">
                Default cycle, SSNIT rates, and when to apply SSNIT / PAYE.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="app-btn app-btn-secondary text-xs"
            >
              Edit settings
            </button>
          </div>
          <div className="grid gap-3 px-4 pb-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="text-xs text-muted-foreground">Default cycle</p>
              <p className="text-sm font-medium capitalize text-foreground">
                {data.settings.defaultCycle}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">SSNIT staff / employer</p>
              <p className="text-sm font-medium text-foreground">
                {(data.settings.ssnitEmployeeRate * 100).toFixed(1)}% /{' '}
                {(data.settings.ssnitEmployerRate * 100).toFixed(1)}%
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">SSNIT when</p>
              <p className="text-sm font-medium text-foreground">
                {data.settings.ssnitMode === 'when_number'
                  ? 'Has SSNIT number'
                  : data.settings.ssnitMode}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">PAYE when</p>
              <p className="text-sm font-medium text-foreground">
                {data.settings.payeMode === 'when_tin' ? 'Has TIN' : data.settings.payeMode}
              </p>
            </div>
          </div>
        </div>
      )}

      {canManageRates && (
        <div className="surface-card">
          <div className="surface-card-header flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Salary advances</h3>
              <p className="text-xs text-muted-foreground">
                Open advances recover as deductions on the next draft regenerate.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {period?.id && period.status === 'closed' && run?.status !== 'paid' && (
                <button
                  type="button"
                  onClick={() =>
                    runAction(() => reopenPayPeriod(period.id), 'Pay period reopened')
                  }
                  className="app-btn app-btn-secondary text-xs"
                >
                  Reopen period
                </button>
              )}
              <button
                type="button"
                onClick={() => setAdvanceOpen(true)}
                className="app-btn app-btn-primary text-xs"
              >
                Add advance
              </button>
            </div>
          </div>
          {data.openAdvances.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted-foreground">No open advances.</p>
          ) : (
            <ul className="soft-list px-4 pb-4">
              {data.openAdvances.map((adv) => (
                <li
                  key={adv.id}
                  className="soft-list-item flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="text-sm font-medium text-foreground">
                      {adv.workerName} · {formatGhs(adv.amount)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {adv.issuedOn} · {adv.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="text-xs font-semibold text-destructive hover:underline"
                    onClick={() => runAction(() => voidPayrollAdvance(adv.id), 'Advance voided')}
                  >
                    Void
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Commission rules (owner) */}
      {canManageRates && (
        <div className="surface-card">
          <div className="surface-card-header flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Commission rules</h3>
              <p className="text-xs text-muted-foreground">
                Accrue on housekeeping, booking, or maintenance. Add a one-off bonus below.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setManualCommissionOpen(true)}
                className="app-btn app-btn-secondary inline-flex items-center gap-1.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Manual commission
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingRule(null)
                  setRuleOpen(true)
                }}
                className="app-btn app-btn-primary inline-flex items-center gap-1.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Add rule
              </button>
            </div>
          </div>
          {data.commissionRules.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted-foreground">
              No rules yet. Add a flat fee per clean to start accruing commission.
            </p>
          ) : (
            <ul className="soft-list px-4 pb-4">
              {data.commissionRules.map((rule) => (
                <li
                  key={rule.id}
                  className="soft-list-item flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="text-sm font-medium text-foreground">{rule.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {rule.rateType === 'flat'
                        ? `${formatGhs(rule.rateValue)} flat`
                        : rule.percentSource === 'room_nightly'
                          ? `${rule.rateValue}% of room nightly rate`
                          : `${rule.rateValue}% of ${formatGhs(rule.percentBaseAmount)}`}
                      {rule.taskType ? ` · ${rule.taskType}` : ''}
                      {rule.roleFilter ? ` · ${rule.roleFilter}` : ''}
                      {!rule.active ? ' · inactive' : ''}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="text-xs font-semibold text-primary hover:underline"
                      onClick={() => {
                        setEditingRule(rule)
                        setRuleOpen(true)
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="text-xs font-semibold text-destructive hover:underline"
                      onClick={() =>
                        runAction(() => deleteCommissionRule(rule.id), 'Rule deleted')
                      }
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {loginPayStaff.length > 0 && (
        <div className="surface-card">
          <div className="surface-card-header">
            <h3 className="text-sm font-semibold text-foreground">Staff pay profiles</h3>
            <p className="text-xs text-muted-foreground">
              {canManageRates
                ? 'Owner can edit pay, MoMo/bank, TIN, and SSNIT here. Run or regenerate payroll to refresh the period sheet.'
                : 'Saved from Staff → Set pay. Ask the owner to change rates. Run payroll to add them to the period table.'}
            </p>
          </div>
          <ul className="soft-list px-4 pb-4">
            {loginPayStaff.map((person) => (
              <li
                key={person.id}
                className="soft-list-item flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="text-sm font-medium text-foreground">
                    {person.staffName ?? 'Staff'}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {person.staffSpecialty || person.staffRole}
                    {!person.payrollActive ? ' · not in runs' : ''}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <p className={`text-sm font-semibold text-foreground ${MONEY_CLASS}`}>
                    {formatGhs(person.baseAmount)}
                    <span className="ml-2 text-[11px] font-normal text-muted-foreground">
                      {PAY_TYPE_LABELS[person.payType]}
                    </span>
                  </p>
                  {canManageRates && person.profileId && (
                    <button
                      type="button"
                      className="text-xs font-semibold text-primary hover:underline"
                      onClick={() => setEditingLoginPay(person)}
                    >
                      Edit
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {(canManageRates || offSystemStaff.length > 0) && (
        <div className="surface-card">
          <div className="surface-card-header flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-sm font-semibold text-foreground">Payroll staff without a login</h3>
              <p className="text-xs text-muted-foreground">
                Name, role, and phone only. They are paid here and are not invited into the software.
              </p>
            </div>
            {canManageRates && (
              <button
                type="button"
                onClick={() => {
                  setEditingPayrollOnly(null)
                  setPayrollOnlyOpen(true)
                }}
                className="app-btn app-btn-primary inline-flex items-center gap-1.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Add payroll staff
              </button>
            )}
          </div>
          {offSystemStaff.length === 0 ? (
            <p className="px-4 py-6 text-sm text-muted-foreground">
              No payroll-only staff yet. Use this for cooks, security, and anyone who should be paid
              without a login.
            </p>
          ) : (
            <ul className="soft-list px-4 pb-4">
              {offSystemStaff.map((person) => (
                <li
                  key={person.id}
                  className="soft-list-item flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="text-sm font-medium text-foreground">{person.staffName}</p>
                    <p className="text-xs text-muted-foreground">
                      {person.jobTitle || person.staffRole}
                      {person.phone ? ` · ${person.phone}` : ''}
                      {!person.payrollActive ? ' · not in runs' : ''}
                    </p>
                  </div>
                  {canManageRates && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="text-xs font-semibold text-primary hover:underline"
                        onClick={() => {
                          setEditingPayrollOnly(person)
                          setPayrollOnlyOpen(true)
                        }}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="text-xs font-semibold text-destructive hover:underline"
                        onClick={() => {
                          if (
                            !window.confirm(
                              `Remove ${person.staffName ?? 'this person'} from payroll? Past pay runs keep their name.`,
                            )
                          ) {
                            return
                          }
                          runAction(
                            () => deletePayrollOnlyEmployee(person.id),
                            'Removed from payroll',
                          )
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Employee table */}
      <div className="surface-card">
        <div className="surface-card-header flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="app-search-field max-w-sm flex-1">
            <Search className="h-4 w-4 text-muted-foreground" />
            <input
              type="search"
              placeholder="Search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="flex-1 bg-transparent text-sm outline-none"
              aria-label="Search staff pay"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="surface-inset inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs">
              <Filter className="h-3.5 w-3.5 text-muted-foreground" />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                className="bg-transparent outline-none"
                aria-label="Filter by status"
              >
                <option value="all">All</option>
                <option value="paid">Paid</option>
                <option value="unpaid">Unpaid</option>
              </select>
            </div>
            <Link
              href={staffInviteHref}
              className="app-btn app-btn-secondary inline-flex items-center gap-1.5 text-xs"
            >
              Set pay profile
            </Link>
            {canManageRates && (
              <button
                type="button"
                onClick={() => {
                  setEditingPayrollOnly(null)
                  setPayrollOnlyOpen(true)
                }}
                className="app-btn app-btn-primary inline-flex items-center gap-1.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Add payroll staff
              </button>
            )}
          </div>
        </div>

        {!run || filteredLines.length === 0 ? (
          <DataEmptyState
            borderless
            icon={Wallet}
            title={run ? 'No matching staff' : 'No pay run yet'}
            message={
              run
                ? 'Try a different search or status filter.'
                : loginPayStaff.length > 0 || offSystemStaff.length > 0
                  ? 'Pay profiles are saved. Run payroll to put them on this period’s sheet.'
                  : 'Create a pay run to calculate base pay and accrued commissions for this period.'
            }
            action={
              !run ? (
                <button
                  type="button"
                  onClick={handleCreateRun}
                  disabled={pending}
                  className="app-btn app-btn-primary"
                >
                  Run payroll
                </button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="hidden data-table-wrap overflow-x-auto px-4 md:block">
              <table className="data-table w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr>
                    <th>
                      <span className="sr-only">Select</span>
                    </th>
                    <th>Staff member</th>
                    <th>Role</th>
                    <th>Base pay</th>
                    <th>Commission</th>
                    <th>Total payout</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLines.map((line) => {
                    const badge = roleChip(line.staffRole)
                    const selectedRow = selected.has(line.id)
                    return (
                      <tr
                        key={line.id}
                        className={selectedRow ? 'is-selected' : undefined}
                      >
                        <td className="px-4 py-3">
                          <BulkSelectCheckbox
                            checked={selectedRow}
                            onChange={() => toggleSelect(line.id)}
                            aria-label={`Select ${line.staffName}`}
                          />
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <div className="gradient-primary flex h-8 w-8 items-center justify-center rounded-full text-[10px] font-bold text-white">
                              {initials(line.staffName)}
                            </div>
                            <span className="font-medium text-foreground">{line.staffName}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badge.chip}`}
                          >
                            {line.staffSpecialty || badge.label}
                          </span>
                        </td>
                        <td className={`px-4 py-3 ${MONEY_CLASS}`}>{formatGhs(line.basePay)}</td>
                        <td className={`px-4 py-3 text-emerald-700 ${MONEY_CLASS}`}>
                          + {formatGhs(line.commission)}
                        </td>
                        <td className={`px-4 py-3 font-semibold ${MONEY_CLASS}`}>
                          {formatGhs(line.netPay)}
                          {line.ssnitEmployee > 0 || line.paye > 0 ? (
                            <p className="text-[10px] font-normal text-muted-foreground">
                              {line.ssnitEmployee > 0 ? `SSNIT ${formatGhs(line.ssnitEmployee)}` : ''}
                              {line.ssnitEmployee > 0 && line.paye > 0 ? ' · ' : ''}
                              {line.paye > 0 ? `PAYE ${formatGhs(line.paye)}` : ''}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={
                              line.status === 'paid'
                                ? 'font-semibold text-emerald-600'
                                : line.status === 'excluded'
                                  ? 'font-semibold text-muted-foreground'
                                  : 'font-semibold text-rose-500'
                            }
                          >
                            {line.status === 'paid'
                              ? 'Paid'
                              : line.status === 'excluded'
                                ? 'Excluded'
                                : 'Unpaid'}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            {canManageRates && line.profileId && (
                              <button
                                type="button"
                                onClick={() => {
                                  const profile = data.compensation.find(
                                    (row) => row.profileId === line.profileId,
                                  )
                                  if (profile) setEditingLoginPay(profile)
                                }}
                                className="rounded-lg px-2 py-1 text-[11px] font-semibold text-muted-foreground hover:bg-secondary hover:text-foreground"
                              >
                                Pay
                              </button>
                            )}
                            {canEditLines &&
                              (run.status === 'draft' || run.status === 'pending_approval') && (
                              <button
                                type="button"
                                onClick={() => setEditLine(line)}
                                className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                                aria-label="Edit"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                            )}
                            {canEditLines &&
                              (run.status === 'draft' || run.status === 'pending_approval') && (
                              <button
                                type="button"
                                disabled={pending}
                                onClick={() =>
                                  runAction(
                                    () =>
                                      setPayRunLineExcluded(line.id, line.status !== 'excluded'),
                                    line.status === 'excluded'
                                      ? 'Line included'
                                      : 'Line excluded',
                                  )
                                }
                                className="rounded-lg px-2 py-1 text-[11px] font-semibold text-muted-foreground hover:bg-secondary hover:text-foreground"
                              >
                                {line.status === 'excluded' ? 'Include' : 'Exclude'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void openView(line)}
                              className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                              aria-label="View"
                            >
                              <Eye className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <div className="space-y-3 p-4 md:hidden">
              {filteredLines.map((line) => (
                <div key={line.id} className="elevated-list-item p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="gradient-primary flex h-9 w-9 items-center justify-center rounded-full text-[10px] font-bold text-white">
                        {initials(line.staffName)}
                      </div>
                      <div>
                        <p className="font-semibold text-foreground">{line.staffName}</p>
                        <p className="text-xs text-muted-foreground">
                          {line.staffSpecialty || roleChip(line.staffRole).label}
                        </p>
                      </div>
                    </div>
                    <span
                      className={
                        line.status === 'paid'
                          ? 'text-xs font-semibold text-emerald-600'
                          : line.status === 'excluded'
                            ? 'text-xs font-semibold text-muted-foreground'
                            : 'text-xs font-semibold text-rose-500'
                      }
                    >
                      {line.status === 'paid'
                        ? 'Paid'
                        : line.status === 'excluded'
                          ? 'Excluded'
                          : 'Unpaid'}
                    </span>
                  </div>
                  <div className={`mt-3 grid grid-cols-3 gap-2 text-xs ${MONEY_CLASS}`}>
                    <div>
                      <p className="text-muted-foreground">Base</p>
                      <p className="font-semibold">{formatGhs(line.basePay)}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Comm.</p>
                      <p className="font-semibold text-emerald-700">
                        {formatGhs(line.commission)}
                      </p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Net</p>
                      <p className="font-semibold">{formatGhs(line.netPay)}</p>
                      {line.ssnitEmployee > 0 || line.paye > 0 ? (
                        <p className="text-[10px] font-normal text-muted-foreground">
                          {line.ssnitEmployee > 0 ? `SSNIT ${formatGhs(line.ssnitEmployee)}` : ''}
                          {line.ssnitEmployee > 0 && line.paye > 0 ? ' · ' : ''}
                          {line.paye > 0 ? `PAYE ${formatGhs(line.paye)}` : ''}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <div className="mt-3 flex gap-2">
                    {canManageRates && line.profileId && (
                      <button
                        type="button"
                        onClick={() => {
                          const profile = data.compensation.find(
                            (row) => row.profileId === line.profileId,
                          )
                          if (profile) setEditingLoginPay(profile)
                        }}
                        className="app-btn app-btn-secondary flex-1 text-xs"
                      >
                        Pay
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void openView(line)}
                      className="app-btn app-btn-secondary flex-1 text-xs"
                    >
                      View
                    </button>
                    {canEditLines &&
                      (run.status === 'draft' || run.status === 'pending_approval') && (
                      <button
                        type="button"
                        onClick={() => setEditLine(line)}
                        className="app-btn app-btn-secondary flex-1 text-xs"
                      >
                        Edit
                      </button>
                    )}
                    {canEditLines &&
                      (run.status === 'draft' || run.status === 'pending_approval') && (
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() =>
                          runAction(
                            () => setPayRunLineExcluded(line.id, line.status !== 'excluded'),
                            line.status === 'excluded' ? 'Line included' : 'Line excluded',
                          )
                        }
                        className="app-btn app-btn-secondary flex-1 text-xs"
                      >
                        {line.status === 'excluded' ? 'Include' : 'Exclude'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Edit line modal */}
      {editLine && (
        <EditLineModal
          line={editLine}
          cycle={payCycle}
          settings={data.settings}
          pending={pending}
          onClose={() => setEditLine(null)}
          onSave={(values) => {
            runAction(
              () =>
                updatePayRunLine({
                  lineId: editLine.id,
                  ...values,
                }),
              'Pay line updated',
            )
            setEditLine(null)
          }}
        />
      )}

      {/* View / payslip modal */}
      {viewLine && (
        <CenteredModal open onClose={() => setViewLine(null)} className="max-w-md" aria-label="Pay line detail">
          <ModalHeader onClose={() => setViewLine(null)}>
            <h3 className="text-lg font-semibold text-foreground">{viewLine.staffName}</h3>
          </ModalHeader>
          <ModalBody className="space-y-3">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-xs text-muted-foreground">Base pay</p>
                <p className={`font-semibold ${MONEY_CLASS}`}>{formatGhs(viewLine.basePay)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Commission</p>
                <p className={`font-semibold text-emerald-700 ${MONEY_CLASS}`}>
                  {formatGhs(viewLine.commission)}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Allowances</p>
                <p className={`font-semibold ${MONEY_CLASS}`}>{formatGhs(viewLine.allowances)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">SSNIT staff 5.5%</p>
                <p className={`font-semibold ${MONEY_CLASS}`}>{formatGhs(viewLine.ssnitEmployee)}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Chargeable income</p>
                <p className={`font-semibold ${MONEY_CLASS}`}>
                  {formatGhs(
                    computeChargeableIncome(
                      roundMoney(
                        viewLine.basePay + viewLine.commission + viewLine.allowances,
                      ),
                      viewLine.ssnitEmployee,
                    ),
                  )}
                </p>
                <p className="text-[11px] text-muted-foreground">Gross less staff SSNIT</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">SSNIT employer 13%</p>
                <p className={`font-semibold ${MONEY_CLASS}`}>{formatGhs(viewLine.ssnitEmployer)}</p>
                <p className="text-[11px] text-muted-foreground">Hotel cost — not paid to staff</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">PAYE</p>
                <p className={`font-semibold ${MONEY_CLASS}`}>{formatGhs(viewLine.paye)}</p>
                <p className="text-[11px] text-muted-foreground">After SSNIT, GRA 2026 bands</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Other deductions</p>
                <p className={`font-semibold ${MONEY_CLASS}`}>
                  {formatGhs(
                    otherDeductionsExcludingStatutory(
                      viewLine.deductions,
                      viewLine.ssnitEmployee,
                      viewLine.paye,
                    ),
                  )}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">Net payout</p>
                <p className={`font-semibold ${MONEY_CLASS}`}>{formatGhs(viewLine.netPay)}</p>
              </div>
            </div>
            {commissionDetail.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-semibold text-muted-foreground">Commission detail</p>
                <ul className="space-y-1.5">
                  {commissionDetail.map((c) => (
                    <li
                      key={c.id}
                      className="flex justify-between gap-2 text-xs text-foreground"
                    >
                      <span>
                        {c.accruedOn} · {c.description}
                      </span>
                      <span className={MONEY_CLASS}>{formatGhs(c.amount)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {payslipExtras && (
              <div className="grid gap-2 sm:grid-cols-2">
                {payslipExtras.momoLast4 && (
                  <div>
                    <p className="text-xs text-muted-foreground">MoMo</p>
                    <p className="text-sm font-medium text-foreground">{payslipExtras.momoLast4}</p>
                  </div>
                )}
                {payslipExtras.bankLast4 && (
                  <div>
                    <p className="text-xs text-muted-foreground">Bank</p>
                    <p className="text-sm font-medium text-foreground">
                      {payslipExtras.bankName
                        ? `${payslipExtras.bankName} ${payslipExtras.bankLast4}`
                        : payslipExtras.bankLast4}
                    </p>
                  </div>
                )}
                <div>
                  <p className="text-xs text-muted-foreground">YTD net (calendar year)</p>
                  <p className={`text-sm font-semibold ${MONEY_CLASS}`}>
                    {formatGhs(payslipExtras.ytdNet)}
                  </p>
                </div>
              </div>
            )}
            {viewLine.overrideReason && (
              <p className="text-xs text-muted-foreground">
                Override: {viewLine.overrideReason}
              </p>
            )}
          </ModalBody>
          <ModalFooter>
            <button
              type="button"
              className="app-btn app-btn-secondary"
              onClick={() => setViewLine(null)}
            >
              Close
            </button>
            <button
              type="button"
              className="app-btn app-btn-primary"
              onClick={() => handlePayslip(viewLine)}
            >
              Download payslip
            </button>
          </ModalFooter>
        </CenteredModal>
      )}

      {payrollOnlyOpen && (
        <PayrollOnlyStaffDialog
          key={editingPayrollOnly?.id ?? 'new'}
          open
          initial={editingPayrollOnly}
          onClose={() => {
            setPayrollOnlyOpen(false)
            setEditingPayrollOnly(null)
          }}
        />
      )}

      {editingLoginPay?.profileId && (
        <StaffPayProfileDialog
          key={editingLoginPay.id}
          open
          member={{
            id: editingLoginPay.profileId,
            name: editingLoginPay.staffName ?? 'Staff',
          }}
          initial={editingLoginPay}
          onClose={() => setEditingLoginPay(null)}
        />
      )}

      {ruleOpen && (
        <CommissionRuleModal
          rule={editingRule}
          pending={pending}
          onClose={() => setRuleOpen(false)}
          onSave={(values) => {
            runAction(
              () =>
                upsertCommissionRule({
                  id: editingRule?.id,
                  ...values,
                }),
              editingRule ? 'Rule updated' : 'Rule created',
            )
            setRuleOpen(false)
          }}
        />
      )}

      {manualCommissionOpen && (
        <ManualCommissionModal
          staff={data.compensation.filter((c) => Boolean(c.profileId) && c.staffActive !== false)}
          pending={pending}
          onClose={() => setManualCommissionOpen(false)}
          onSave={(values) => {
            runAction(
              () => addManualCommission(values),
              'Manual commission added — regenerate the draft to include it',
            )
            setManualCommissionOpen(false)
          }}
        />
      )}

      {settingsOpen && (
        <PayrollSettingsModal
          settings={data.settings}
          pending={pending}
          onClose={() => setSettingsOpen(false)}
          onSave={(values) => {
            runAction(() => updatePayrollSettings(values), 'Payroll settings saved')
            setSettingsOpen(false)
          }}
        />
      )}

      {advanceOpen && (
        <AdvanceModal
          staff={data.compensation.filter((c) => c.payrollActive)}
          pending={pending}
          onClose={() => setAdvanceOpen(false)}
          onSave={(values) => {
            runAction(() => addPayrollAdvance(values), 'Advance recorded')
            setAdvanceOpen(false)
          }}
        />
      )}
    </div>
  )
}

function EditLineModal({
  line,
  cycle,
  settings,
  pending,
  onClose,
  onSave,
}: {
  line: PayRunLineRow
  cycle: PayCycle
  settings: PayrollOverviewData['settings']
  pending: boolean
  onClose: () => void
  onSave: (v: {
    basePay: number
    commission: number
    allowances: number
    deductions: number
    overrideReason: string
    notes: string | null
  }) => void
}) {
  const [basePay, setBasePay] = useState(String(line.basePay))
  const [commission, setCommission] = useState(String(line.commission))
  const [allowances, setAllowances] = useState(String(line.allowances))
  const [deductions, setDeductions] = useState(
    String(otherDeductionsExcludingStatutory(line.deductions, line.ssnitEmployee, line.paye)),
  )
  const [reason, setReason] = useState(line.overrideReason ?? '')
  const [notes, setNotes] = useState(line.notes ?? '')
  const applySsnit =
    settings.ssnitMode === 'never'
      ? false
      : settings.ssnitMode === 'always'
        ? true
        : Boolean(line.ssnitNumber?.trim())
  const applyPaye =
    settings.payeMode === 'never'
      ? false
      : settings.payeMode === 'always'
        ? true
        : Boolean(line.tin?.trim())
  const preview = applyPayrollLine({
    basePay: Number(basePay) || 0,
    commission: Number(commission) || 0,
    allowances: Number(allowances) || 0,
    otherDeductions: Number(deductions) || 0,
    cycle,
    applySsnit,
    applyPaye,
    ssnitEmployeeRate: settings.ssnitEmployeeRate,
    ssnitEmployerRate: settings.ssnitEmployerRate,
  })

  return (
    <CenteredModal open onClose={onClose} className="max-w-md" aria-label="Edit pay line">
      <ModalHeader onClose={onClose}>
        <h3 className="text-lg font-semibold text-foreground">Edit · {line.staffName}</h3>
      </ModalHeader>
      <ModalBody className="grid gap-3 sm:grid-cols-2">
        <FormField label="Base pay">
          <input
            type="number"
            min={0}
            step="0.01"
            className={APP_FIELD_CLASS}
            value={basePay}
            onChange={(e) => setBasePay(e.target.value)}
          />
        </FormField>
        <FormField label="Commission">
          <input
            type="number"
            min={0}
            step="0.01"
            className={APP_FIELD_CLASS}
            value={commission}
            onChange={(e) => setCommission(e.target.value)}
          />
        </FormField>
        <FormField label="Allowances">
          <input
            type="number"
            min={0}
            step="0.01"
            className={APP_FIELD_CLASS}
            value={allowances}
            onChange={(e) => setAllowances(e.target.value)}
          />
        </FormField>
        <FormField label="Other deductions">
          <input
            type="number"
            min={0}
            step="0.01"
            className={APP_FIELD_CLASS}
            value={deductions}
            onChange={(e) => setDeductions(e.target.value)}
          />
        </FormField>
        <div className="surface-inset rounded-xl p-3 sm:col-span-2">
          <p className="text-xs font-medium text-muted-foreground">Statutory (read-only)</p>
          <div className="mt-2 grid grid-cols-2 gap-3 text-sm">
            <div>
              <p className="text-[11px] text-muted-foreground">Staff SSNIT 5.5%</p>
              <p className={`font-semibold ${MONEY_CLASS}`}>{formatGhs(preview.ssnitEmployee)}</p>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground">Employer SSNIT 13% (not paid to staff)</p>
              <p className={`font-semibold ${MONEY_CLASS}`}>{formatGhs(preview.ssnitEmployer)}</p>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground">Chargeable income</p>
              <p className={`font-semibold ${MONEY_CLASS}`}>{formatGhs(preview.chargeableIncome)}</p>
            </div>
            <div>
              <p className="text-[11px] text-muted-foreground">PAYE</p>
              <p className={`font-semibold ${MONEY_CLASS}`}>{formatGhs(preview.paye)}</p>
            </div>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            SSNIT and PAYE are added to other deductions on save. Estimated net{' '}
            <span className={`font-semibold text-foreground ${MONEY_CLASS}`}>
              {formatGhs(preview.netPay)}
            </span>
            .
          </p>
        </div>
        <div className="sm:col-span-2">
          <FormField label="Reason for change">
            <input
              className={APP_FIELD_CLASS}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Required"
            />
          </FormField>
        </div>
        <div className="sm:col-span-2">
          <FormField label="Notes">
            <input
              className={APP_FIELD_CLASS}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </FormField>
        </div>
      </ModalBody>
      <ModalFooter>
        <button type="button" className="app-btn app-btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          disabled={pending || reason.trim().length < 3}
          className="app-btn app-btn-primary disabled:opacity-50"
          onClick={() =>
            onSave({
              basePay: Number(basePay) || 0,
              commission: Number(commission) || 0,
              allowances: Number(allowances) || 0,
              deductions: Number(deductions) || 0,
              overrideReason: reason.trim(),
              notes: notes.trim() || null,
            })
          }
        >
          Save
        </button>
      </ModalFooter>
    </CenteredModal>
  )
}

function CommissionRuleModal({
  rule,
  pending,
  onClose,
  onSave,
}: {
  rule: CommissionRuleRow | null
  pending: boolean
  onClose: () => void
  onSave: (v: {
    name: string
    rateType: 'flat' | 'percent'
    rateValue: number
    percentBaseAmount: number
    percentSource: CommissionPercentSource
    trigger: CommissionTrigger
    taskType: 'clean' | 'inspect' | 'maintenance' | 'restock' | null
    roleFilter: 'manager' | 'technician' | 'receptionist' | null
    active: boolean
  }) => void
}) {
  const [name, setName] = useState(rule?.name ?? 'Housekeeping clean')
  const [trigger, setTrigger] = useState<CommissionTrigger>(
    rule?.trigger ?? 'housekeeping_complete',
  )
  const [rateType, setRateType] = useState<'flat' | 'percent'>(rule?.rateType ?? 'flat')
  const [rateValue, setRateValue] = useState(String(rule?.rateValue ?? 20))
  const [percentBase, setPercentBase] = useState(String(rule?.percentBaseAmount ?? 100))
  const [percentSource, setPercentSource] = useState<CommissionPercentSource>(
    rule?.percentSource ?? 'fixed',
  )
  const [taskType, setTaskType] = useState(rule?.taskType ?? 'clean')
  const [roleFilter, setRoleFilter] = useState(rule?.roleFilter ?? '')
  const [active, setActive] = useState(rule?.active ?? true)

  return (
    <CenteredModal open onClose={onClose} className="max-w-md" aria-label="Commission rule">
      <ModalHeader onClose={onClose}>
        <h3 className="text-lg font-semibold text-foreground">
          {rule ? 'Edit commission rule' : 'New commission rule'}
        </h3>
      </ModalHeader>
      <ModalBody className="space-y-3">
        <FormField label="Name">
          <input className={APP_FIELD_CLASS} value={name} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField label="When to accrue">
          <select
            className={APP_FIELD_CLASS}
            value={trigger}
            onChange={(e) => setTrigger(e.target.value as CommissionTrigger)}
          >
            <option value="housekeeping_complete">Housekeeping task complete</option>
            <option value="reservation_created">Reservation created (booking)</option>
            <option value="complaint_resolved">Complaint resolved (maintenance)</option>
            <option value="manual">Manual only</option>
          </select>
        </FormField>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Rate type">
            <select
              className={APP_FIELD_CLASS}
              value={rateType}
              onChange={(e) => setRateType(e.target.value as 'flat' | 'percent')}
            >
              <option value="flat">Flat (GHS)</option>
              <option value="percent">Percent</option>
            </select>
          </FormField>
          <FormField label={rateType === 'flat' ? 'Amount (GHS)' : 'Percent'}>
            <input
              type="number"
              min={0}
              step="0.01"
              className={APP_FIELD_CLASS}
              value={rateValue}
              onChange={(e) => setRateValue(e.target.value)}
            />
          </FormField>
        </div>
        {rateType === 'percent' && (
          <>
            <FormField label="Percent of">
              <select
                className={APP_FIELD_CLASS}
                value={percentSource}
                onChange={(e) => setPercentSource(e.target.value as CommissionPercentSource)}
              >
                <option value="fixed">Fixed base amount</option>
                <option value="room_nightly">Room nightly rate</option>
              </select>
            </FormField>
            {percentSource === 'fixed' && (
              <FormField label="Percent base amount (GHS)">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className={APP_FIELD_CLASS}
                  value={percentBase}
                  onChange={(e) => setPercentBase(e.target.value)}
                />
              </FormField>
            )}
          </>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Task type">
            <select
              className={APP_FIELD_CLASS}
              value={taskType ?? 'clean'}
              onChange={(e) => setTaskType(e.target.value as typeof taskType)}
            >
              <option value="clean">Clean</option>
              <option value="inspect">Inspect</option>
              <option value="restock">Restock</option>
              <option value="maintenance">Maintenance</option>
            </select>
          </FormField>
          <FormField label="Role filter (optional)">
            <select
              className={APP_FIELD_CLASS}
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
            >
              <option value="">Any role</option>
              <option value="technician">Technician</option>
              <option value="receptionist">Receptionist</option>
              <option value="manager">Manager</option>
            </select>
          </FormField>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
            className="rounded border-border"
          />
          Active
        </label>
      </ModalBody>
      <ModalFooter>
        <button type="button" className="app-btn app-btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          disabled={pending || !name.trim()}
          className="app-btn app-btn-primary disabled:opacity-50"
          onClick={() =>
            onSave({
              name: name.trim(),
              rateType,
              rateValue: Number(rateValue) || 0,
              percentBaseAmount: Number(percentBase) || 0,
              percentSource,
              trigger,
              taskType: taskType || 'clean',
              roleFilter: (roleFilter || null) as
                | 'manager'
                | 'technician'
                | 'receptionist'
                | null,
              active,
            })
          }
        >
          Save rule
        </button>
      </ModalFooter>
    </CenteredModal>
  )
}

function PayrollSettingsModal({
  settings,
  pending,
  onClose,
  onSave,
}: {
  settings: PayrollOverviewData['settings']
  pending: boolean
  onClose: () => void
  onSave: (v: {
    defaultCycle: PayCycle
    postExpenseOnPaid: boolean
    ssnitEmployeeRate: number
    ssnitEmployerRate: number
    ssnitMode: SsnitMode
    payeMode: PayeMode
    ssnitMaxInsurable: number
    ssnitMinInsurable: number
    requireSubmitBeforeApprove: boolean
  }) => void
}) {
  const [defaultCycle, setDefaultCycle] = useState<PayCycle>(settings.defaultCycle)
  const [postExpenseOnPaid, setPostExpenseOnPaid] = useState(settings.postExpenseOnPaid)
  const [ssnitEmployeePct, setSsnitEmployeePct] = useState(
    String(roundMoney(settings.ssnitEmployeeRate * 100)),
  )
  const [ssnitEmployerPct, setSsnitEmployerPct] = useState(
    String(roundMoney(settings.ssnitEmployerRate * 100)),
  )
  const [ssnitMode, setSsnitMode] = useState<SsnitMode>(settings.ssnitMode)
  const [payeMode, setPayeMode] = useState<PayeMode>(settings.payeMode)
  const [ssnitMax, setSsnitMax] = useState(String(settings.ssnitMaxInsurable ?? 69000))
  const [ssnitMin, setSsnitMin] = useState(String(settings.ssnitMinInsurable ?? 587.8))
  const [requireSubmit, setRequireSubmit] = useState(
    settings.requireSubmitBeforeApprove ?? false,
  )

  return (
    <CenteredModal open onClose={onClose} className="max-w-md" aria-label="Payroll settings">
      <ModalHeader onClose={onClose}>
        <h3 className="text-lg font-semibold text-foreground">Payroll settings</h3>
      </ModalHeader>
      <ModalBody className="space-y-3">
        <FormField label="Default pay cycle">
          <select
            className={APP_FIELD_CLASS}
            value={defaultCycle}
            onChange={(e) => setDefaultCycle(e.target.value as PayCycle)}
          >
            <option value="monthly">Monthly</option>
            <option value="biweekly">Biweekly</option>
            <option value="weekly">Weekly</option>
          </select>
        </FormField>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="SSNIT staff (%)">
            <input
              type="number"
              min={0}
              max={100}
              step="0.1"
              className={APP_FIELD_CLASS}
              value={ssnitEmployeePct}
              onChange={(e) => setSsnitEmployeePct(e.target.value)}
            />
          </FormField>
          <FormField label="SSNIT employer (%)">
            <input
              type="number"
              min={0}
              max={100}
              step="0.1"
              className={APP_FIELD_CLASS}
              value={ssnitEmployerPct}
              onChange={(e) => setSsnitEmployerPct(e.target.value)}
            />
          </FormField>
        </div>
        <FormField label="Apply SSNIT">
          <select
            className={APP_FIELD_CLASS}
            value={ssnitMode}
            onChange={(e) => setSsnitMode(e.target.value as SsnitMode)}
          >
            <option value="always">Always</option>
            <option value="when_number">Only when SSNIT number on file</option>
            <option value="never">Never</option>
          </select>
        </FormField>
        <FormField label="Apply PAYE">
          <select
            className={APP_FIELD_CLASS}
            value={payeMode}
            onChange={(e) => setPayeMode(e.target.value as PayeMode)}
          >
            <option value="always">Always</option>
            <option value="when_tin">Only when TIN on file</option>
            <option value="never">Never</option>
          </select>
        </FormField>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="SSNIT max insurable (monthly GHS)">
            <input
              type="number"
              min={0}
              step="0.01"
              className={APP_FIELD_CLASS}
              value={ssnitMax}
              onChange={(e) => setSsnitMax(e.target.value)}
            />
          </FormField>
          <FormField label="SSNIT min insurable (monthly GHS)">
            <input
              type="number"
              min={0}
              step="0.01"
              className={APP_FIELD_CLASS}
              value={ssnitMin}
              onChange={(e) => setSsnitMin(e.target.value)}
            />
          </FormField>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={postExpenseOnPaid}
            onChange={(e) => setPostExpenseOnPaid(e.target.checked)}
            className="rounded border-border"
          />
          Post labour expense when marked paid
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={requireSubmit}
            onChange={(e) => setRequireSubmit(e.target.checked)}
            className="rounded border-border"
          />
          Require submit before approve (dual approval)
        </label>
        <p className="text-xs text-muted-foreground">
          PAYE bands stay at 2026 GRA rates in code. Overlapping pay periods are rejected.
        </p>
      </ModalBody>
      <ModalFooter>
        <button type="button" className="app-btn app-btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          disabled={pending}
          className="app-btn app-btn-primary disabled:opacity-50"
          onClick={() =>
            onSave({
              defaultCycle,
              postExpenseOnPaid,
              ssnitEmployeeRate: Math.min(1, Math.max(0, (Number(ssnitEmployeePct) || 0) / 100)),
              ssnitEmployerRate: Math.min(1, Math.max(0, (Number(ssnitEmployerPct) || 0) / 100)),
              ssnitMode,
              payeMode,
              ssnitMaxInsurable: Math.max(0, Number(ssnitMax) || 69000),
              ssnitMinInsurable: Math.max(0, Number(ssnitMin) || 587.8),
              requireSubmitBeforeApprove: requireSubmit,
            })
          }
        >
          Save settings
        </button>
      </ModalFooter>
    </CenteredModal>
  )
}

function ManualCommissionModal({
  staff,
  pending,
  onClose,
  onSave,
}: {
  staff: EmployeeCompensationRow[]
  pending: boolean
  onClose: () => void
  onSave: (v: {
    profileId: string
    amount: number
    description: string
    accruedOn?: string
  }) => void
}) {
  const eligible = staff.filter((s) => s.profileId && s.staffRole !== 'owner')
  const [profileId, setProfileId] = useState(eligible[0]?.profileId ?? '')
  const [amount, setAmount] = useState('')
  const [description, setDescription] = useState('')
  const [accruedOn, setAccruedOn] = useState(new Date().toISOString().slice(0, 10))

  return (
    <CenteredModal open onClose={onClose} className="max-w-md" aria-label="Manual commission">
      <ModalHeader onClose={onClose}>
        <h3 className="text-lg font-semibold text-foreground">Manual commission</h3>
      </ModalHeader>
      <ModalBody className="space-y-3">
        <p className="text-sm text-muted-foreground">
          One-off bonus for a software account. Regenerate the draft pay run to include it.
        </p>
        {eligible.length === 0 ? (
          <p className="text-sm text-rose-600">No staff with a login and pay profile yet.</p>
        ) : (
          <>
            <FormField label="Staff">
              <select
                className={APP_FIELD_CLASS}
                value={profileId}
                onChange={(e) => setProfileId(e.target.value)}
              >
                {eligible.map((s) => (
                  <option key={s.profileId!} value={s.profileId!}>
                    {s.staffName ?? 'Staff'}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Amount (GHS)">
              <input
                type="number"
                min={0.01}
                step="0.01"
                className={APP_FIELD_CLASS}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </FormField>
            <FormField label="Description">
              <input
                className={APP_FIELD_CLASS}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. Extra clean weekend"
                maxLength={200}
              />
            </FormField>
            <FormField label="Accrued on">
              <input
                type="date"
                className={APP_FIELD_CLASS}
                value={accruedOn}
                onChange={(e) => setAccruedOn(e.target.value)}
              />
            </FormField>
          </>
        )}
      </ModalBody>
      <ModalFooter>
        <button type="button" className="app-btn app-btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          disabled={
            pending ||
            !profileId ||
            !description.trim() ||
            !(Number(amount) > 0) ||
            eligible.length === 0
          }
          className="app-btn app-btn-primary disabled:opacity-50"
          onClick={() =>
            onSave({
              profileId,
              amount: Number(amount),
              description: description.trim(),
              accruedOn: accruedOn || undefined,
            })
          }
        >
          Add commission
        </button>
      </ModalFooter>
    </CenteredModal>
  )
}

function AdvanceModal({
  staff,
  pending,
  onClose,
  onSave,
}: {
  staff: EmployeeCompensationRow[]
  pending: boolean
  onClose: () => void
  onSave: (v: {
    profileId?: string | null
    compensationId?: string | null
    amount: number
    description: string
    issuedOn?: string
  }) => void
}) {
  const [selected, setSelected] = useState(staff[0]?.id ?? '')
  const [amount, setAmount] = useState('100')
  const [description, setDescription] = useState('Salary advance')
  const [issuedOn, setIssuedOn] = useState(new Date().toISOString().slice(0, 10))
  const row = staff.find((c) => c.id === selected)

  return (
    <CenteredModal open onClose={onClose} className="max-w-md" aria-label="Salary advance">
      <ModalHeader onClose={onClose}>
        <h3 className="text-lg font-semibold text-foreground">Record salary advance</h3>
      </ModalHeader>
      <ModalBody className="space-y-3">
        <FormField label="Staff">
          <select
            className={APP_FIELD_CLASS}
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
          >
            {staff.map((c) => (
              <option key={c.id} value={c.id}>
                {c.staffName ?? c.jobTitle ?? 'Staff'}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="Amount (GHS)">
          <input
            type="number"
            min={0.01}
            step="0.01"
            className={APP_FIELD_CLASS}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </FormField>
        <FormField label="Description">
          <input
            className={APP_FIELD_CLASS}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </FormField>
        <FormField label="Issued on">
          <input
            type="date"
            className={APP_FIELD_CLASS}
            value={issuedOn}
            onChange={(e) => setIssuedOn(e.target.value)}
          />
        </FormField>
      </ModalBody>
      <ModalFooter>
        <button type="button" className="app-btn app-btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          disabled={pending || !selected || !(Number(amount) > 0) || !description.trim()}
          className="app-btn app-btn-primary disabled:opacity-50"
          onClick={() =>
            onSave({
              profileId: row?.profileId ?? null,
              compensationId: row?.profileId ? null : row?.id ?? null,
              amount: Number(amount),
              description: description.trim(),
              issuedOn: issuedOn || undefined,
            })
          }
        >
          Save advance
        </button>
      </ModalFooter>
    </CenteredModal>
  )
}
