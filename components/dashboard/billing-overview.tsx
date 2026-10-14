'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Copy, Download, MessageCircle, Plus, TrendingUp } from 'lucide-react'
import { toast } from 'sonner'
import { createManualInvoice, recordInvoicePayment, recordPartialInvoicePayment, refundInvoicePayment, updateInvoiceDetails, voidMistakenInvoicePayment } from '@/app/actions/invoices'
import { InvoicePaymentForm } from '@/components/dashboard/invoice-payment-form'
import { initiateStaffPayment } from '@/app/actions/payments'
import { invoiceBalanceDue, stayCreditAfterShorten } from '@/lib/billing/invoice-payments'
import { BulkActionBar } from '@/components/dashboard/bulk-action-bar'
import { BulkSelectCheckbox } from '@/components/dashboard/bulk-select-checkbox'
import { TablePagination } from '@/components/dashboard/table-pagination'
import { CenteredModal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/centered-modal'
import { csvFilename, csvMoney, downloadCsv } from '@/lib/export/download-csv'
import { copyToClipboard } from '@/lib/export/entity-refs'
import { usePagination } from '@/lib/hooks/use-pagination'
import { formatGhs, formatGhsCompact, MONEY_CLASS } from '@/lib/format/money'
import { useRowSelection } from '@/lib/hooks/use-row-selection'
import {
  PAYMENT_METHOD_LABELS,
  computeInvoiceTaxesWithOption,
  defaultHotelTaxRates,
  formatTaxPercent,
  invoiceHasTaxBreakdown,
  parseTaxSnapshot,
  parseVatBase,
  type HotelTaxRates,
  type VatMode,
} from '@/lib/tax'
import { GuestSearchField } from '@/components/dashboard/guest-search-field'
import { BillToFields } from '@/components/dashboard/bill-to-fields'
import { APP_FIELD_CLASS } from '@/components/ui/form-field'
import { formatInvoiceNumber } from '@/lib/invoices/numbering'
import { InvoiceWhatsAppDialog, InvoiceWhatsAppShare } from '@/components/dashboard/invoice-whatsapp-share'
import { downloadInvoicePdf } from '@/lib/export/invoice-pdf'
import type { ExportHotelInfo, InvoiceExportRow } from '@/lib/export/types'
import type { InvoiceWithRoom } from '@/lib/data/billing'
import type { PaymentMethod } from '@/types'

const PAYMENT_METHODS: PaymentMethod[] = [
  'cash',
  'mtn_momo',
  'telecel_cash',
  'airteltigo',
  'visa',
  'mastercard',
  'bank_transfer',
]

interface BillingRow {
  id: string
  rowKey: string
  guestName: string
  roomNumber: string | number
  amount: number
  status: string
  date: string
  dueDate: string
  paymentMethod: string
  invoice?: InvoiceWithRoom
}

function formatMethod(method: string | null): string {
  if (!method) return 'Unspecified'
  return PAYMENT_METHOD_LABELS[method] ?? method.replace(/_/g, ' ')
}

function mapInvoices(invoices: InvoiceWithRoom[]): BillingRow[] {
  const todayStr = new Date().toISOString().slice(0, 10)
  return invoices.map((inv) => {
    let status = inv.payment_status ?? 'pending'
    if (status === 'pending' && inv.due_at && inv.due_at.slice(0, 10) < todayStr) {
      status = 'overdue'
    }
    const balanceDue = invoiceBalanceDue(
      inv.total_amount ?? 0,
      inv.amount_paid ?? (status === 'paid' ? inv.total_amount ?? 0 : 0),
    )
    return {
      id: formatInvoiceNumber(inv),
      rowKey: inv.id,
      guestName: inv.guest_name,
      roomNumber: inv.roomNumber ?? '—',
      amount: balanceDue > 0 && status !== 'paid' ? balanceDue : inv.total_amount ?? 0,
      status,
      date: (inv.issued_at ?? new Date().toISOString()).slice(0, 10),
      dueDate: (inv.due_at ?? inv.issued_at ?? new Date().toISOString()).slice(0, 10),
      paymentMethod: formatMethod(inv.payment_method),
      invoice: inv,
    }
  })
}

function money(value: number | null | undefined) {
  return formatGhs(value)
}

function stayPeriodCaption(inv: InvoiceWithRoom): string | null {
  const dates =
    inv.checkIn && inv.checkOut
      ? `${new Date(inv.checkIn + 'T12:00:00').toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
        })} – ${new Date(inv.checkOut + 'T12:00:00').toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })}`
      : null
  if (inv.periodLabel && dates) return `${inv.periodLabel} · ${dates}`
  return inv.periodLabel ?? dates
}

function toExportRow(inv: InvoiceWithRoom): InvoiceExportRow {
  return {
    invoiceNumber: formatInvoiceNumber(inv),
    guestName: inv.guest_name,
    billToName: inv.bill_to_name ?? null,
    guestPhone: inv.guestPhone,
    guestTaxId: inv.guest_tax_id ?? null,
    roomNumber: inv.roomNumber,
    roomCategoryName: inv.roomCategoryName ?? inv.room_category_name ?? null,
    checkIn: inv.checkIn,
    checkOut: inv.checkOut,
    nights: inv.nights,
    issuedAt: inv.issued_at,
    subtotal: inv.subtotal ?? 0,
    discountAmount: inv.discount_amount ?? 0,
    discountReason: inv.discount_reason ?? null,
    nhil: inv.nhil_amount ?? 0,
    getfund: inv.getfund_amount ?? 0,
    covid: inv.covid_levy_amount ?? 0,
    vat: inv.vat_amount ?? 0,
    elevy: inv.elevy_amount ?? 0,
    tourism: inv.tourism_levy_amount ?? 0,
    taxSnapshot: parseTaxSnapshot(inv.tax_snapshot),
    total: inv.total_amount ?? 0,
    amountPaid: inv.amount_paid ?? 0,
    paymentMethod: inv.payment_method,
    paymentStatus: inv.payment_status,
  }
}

interface BillingOverviewProps {
  invoices: InvoiceWithRoom[]
  hotel: ExportHotelInfo | null
  initialQuery?: string
  openInvoiceId?: string
  vatMode?: VatMode
  /** Hotel tax rates for manual-invoice preview (must match server create). */
  taxRates?: HotelTaxRates
  /** @deprecated Prefer canRecordPayment / canCreateInvoice / canRefund */
  readOnly?: boolean
  canRecordPayment?: boolean
  canCreateInvoice?: boolean
  canRefund?: boolean
  canVoidMistakenPayment?: boolean
  /** When true, staff can open a Paystack checkout link for open balances. */
  onlinePaymentsEnabled?: boolean
  /** Revenue / collection KPI tiles. Owner and manager only. */
  showKpis?: boolean
}

export function BillingOverview({
  invoices,
  hotel,
  initialQuery = '',
  openInvoiceId,
  vatMode = 'exclusive',
  taxRates,
  readOnly = false,
  canRecordPayment,
  canCreateInvoice,
  canRefund,
  canVoidMistakenPayment,
  onlinePaymentsEnabled = false,
  showKpis = true,
}: BillingOverviewProps) {
  const allowRecordPayment = canRecordPayment ?? !readOnly
  const allowCreateInvoice = canCreateInvoice ?? !readOnly
  const allowRefund = canRefund ?? !readOnly
  const allowVoid = canVoidMistakenPayment ?? canRecordPayment ?? !readOnly
  const previewRates = taxRates ?? defaultHotelTaxRates()
  const router = useRouter()
  const [statusFilter, setStatusFilter] = useState<string | null>(null)
  const [textFilter, setTextFilter] = useState(initialQuery)
  const [detail, setDetail] = useState<InvoiceWithRoom | null>(null)
  const [creating, setCreating] = useState(false)
  const [newGuestName, setNewGuestName] = useState('')
  const [newGuestId, setNewGuestId] = useState<string | null>(null)
  const [newDescription, setNewDescription] = useState('')
  const [newSubtotal, setNewSubtotal] = useState('')
  const [newPaymentMethod, setNewPaymentMethod] = useState<PaymentMethod>('cash')
  const [newMarkPaid, setNewMarkPaid] = useState(false)
  const [newIncludeTax, setNewIncludeTax] = useState(false)
  const [newBillToSameAsGuest, setNewBillToSameAsGuest] = useState(true)
  const [newBillToName, setNewBillToName] = useState('')
  const [editingDetails, setEditingDetails] = useState(false)
  const [editGuestName, setEditGuestName] = useState('')
  const [editBillToSame, setEditBillToSame] = useState(true)
  const [editBillToName, setEditBillToName] = useState('')
  const [editDueDate, setEditDueDate] = useState('')
  const [editIncludeTax, setEditIncludeTax] = useState(false)
  const [partialAmount, setPartialAmount] = useState('')
  const [partialMethod, setPartialMethod] = useState<PaymentMethod>('cash')
  const [voidReason, setVoidReason] = useState('')
  const [confirmVoid, setConfirmVoid] = useState(false)
  const [whatsAppInvoice, setWhatsAppInvoice] = useState<InvoiceWithRoom | null>(null)
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    setTextFilter(initialQuery)
  }, [initialQuery])

  useEffect(() => {
    if (!openInvoiceId) return
    const inv = invoices.find((i) => i.id === openInvoiceId)
    if (inv) setDetail(inv)
  }, [openInvoiceId, invoices])

  const rows: BillingRow[] = useMemo(() => mapInvoices(invoices), [invoices])

  const totalRevenue = rows.reduce((sum, inv) => sum + inv.amount, 0)
  const paidAmount = rows.filter((inv) => inv.status === 'paid').reduce((sum, inv) => sum + inv.amount, 0)
  const pendingAmount = rows
    .filter((inv) => inv.status === 'pending' || inv.status === 'overdue')
    .reduce((sum, inv) => sum + inv.amount, 0)
  const paidCount = rows.filter((inv) => inv.status === 'paid').length
  const pendingCount = rows.filter((inv) => inv.status === 'pending' || inv.status === 'overdue').length

  const filteredInvoices = useMemo(() => {
    const q = textFilter.trim().toLowerCase()
    return rows.filter((inv) => {
      const matchesStatus = !statusFilter || inv.status === statusFilter
      if (!q) return matchesStatus
      const matchesText =
        inv.id.toLowerCase().includes(q) ||
        inv.guestName.toLowerCase().includes(q) ||
        String(inv.roomNumber).toLowerCase().includes(q) ||
        (inv.invoice?.periodLabel ?? '').toLowerCase().includes(q)
      return matchesStatus && matchesText
    })
  }, [rows, statusFilter, textFilter])

  const selection = useRowSelection(
    rows.map((r) => ({ ...r, id: r.rowKey })),
    filteredInvoices.map((r) => ({ ...r, id: r.rowKey })),
  )

  const pagination = usePagination(
    filteredInvoices,
    10,
    `${statusFilter ?? ''}|${textFilter}`,
  )

  function copyInvoiceRefs() {
    const refs = selection.selected
      .map((r) => (r.invoice ? formatInvoiceNumber(r.invoice) : ''))
      .filter(Boolean)
      .join(', ')
    void copyToClipboard(
      refs,
      `Copied ${selection.selected.length} invoice ref${selection.selected.length === 1 ? '' : 's'}`,
    )
  }

  function exportSelectedCsv() {
    const header = [
      'Invoice',
      'Guest',
      'Bill to',
      'Room',
      'Date',
      'Due',
      'Status',
      'Method',
      'Total (GHS)',
      'Amount paid (GHS)',
      'Balance (GHS)',
    ]
    const csvRows = selection.selected.map((r) => {
      const inv = r.invoice
      const total = inv?.total_amount ?? 0
      const paid =
        inv?.amount_paid ??
        (r.status === 'paid' ? total : 0)
      return [
        inv ? formatInvoiceNumber(inv) : '',
        r.guestName,
        inv?.bill_to_name?.trim() || r.guestName,
        String(r.roomNumber),
        r.date,
        r.dueDate,
        r.status ? r.status.charAt(0).toUpperCase() + r.status.slice(1) : '',
        r.paymentMethod,
        csvMoney(total),
        csvMoney(paid),
        csvMoney(invoiceBalanceDue(total, paid)),
      ]
    })
    downloadCsv(csvFilename(hotel?.name ?? '', 'invoices'), [header, ...csvRows])
    toast.success(`Exported ${selection.selected.length} invoice${selection.selected.length === 1 ? '' : 's'}`)
  }

  const downloadPdf = (inv: InvoiceWithRoom, e?: React.MouseEvent) => {
    e?.stopPropagation()
    if (!hotel) return
    void downloadInvoicePdf(hotel, toExportRow(inv)).then(() => {
      toast.success('Invoice downloaded')
    })
  }

  const openWhatsApp = (inv: InvoiceWithRoom, e?: React.MouseEvent) => {
    e?.stopPropagation()
    if (!hotel) {
      toast.error('Hotel details unavailable')
      return
    }
    setWhatsAppInvoice(inv)
  }

  const newSubtotalNum = parseFloat(newSubtotal) || 0
  const newTaxPreview =
    newSubtotalNum > 0
      ? computeInvoiceTaxesWithOption(newSubtotalNum, vatMode, newIncludeTax, previewRates)
      : null
  const amountFieldLabel =
    vatMode === 'inclusive' ? 'Gross amount (includes tax)' : 'Subtotal (before tax)'

  function submitNewInvoice() {
    startTransition(async () => {
      const result = await createManualInvoice({
        guestName: newGuestName,
        guestId: newGuestId ?? undefined,
        description: newDescription || undefined,
        subtotal: newSubtotalNum,
        paymentMethod: newPaymentMethod,
        markAsPaid: newMarkPaid,
        includeTax: newIncludeTax,
        billToSameAsGuest: newBillToSameAsGuest,
        billToName: newBillToSameAsGuest ? undefined : newBillToName,
      })
      if (result.success) {
        toast.success('Invoice created')
        setCreating(false)
        setNewGuestName('')
        setNewGuestId(null)
        setNewDescription('')
        setNewIncludeTax(false)
        setNewBillToSameAsGuest(true)
        setNewBillToName('')
        router.refresh()
      } else {
        toast.error(result.error)
      }
    })
  }

  function openEditDetails(invoice: InvoiceWithRoom) {
    setEditGuestName(invoice.guest_name)
    setEditBillToSame(!invoice.bill_to_name?.trim())
    setEditBillToName(invoice.bill_to_name?.trim() ?? '')
    setEditDueDate((invoice.due_at ?? invoice.issued_at ?? '').slice(0, 10))
    setEditIncludeTax(invoiceHasTaxBreakdown(invoice) || Boolean(invoice.guest_tax_id))
    setEditingDetails(true)
  }

  function submitEditDetails(invoice: InvoiceWithRoom) {
    startTransition(async () => {
      const result = await updateInvoiceDetails({
        invoiceId: invoice.id,
        guestName: editGuestName,
        billToSameAsGuest: editBillToSame,
        billToName: editBillToSame ? undefined : editBillToName,
        dueDate: editDueDate,
        includeTax: editIncludeTax,
      })
      if (result.success) {
        toast.success('Invoice updated')
        setEditingDetails(false)
        setDetail(null)
        router.refresh()
      } else {
        toast.error(result.error)
      }
    })
  }

  function markPaid(inv: InvoiceWithRoom) {
    startTransition(async () => {
      const result = await recordInvoicePayment(inv.id, inv.payment_method ?? undefined)
      if (result.success) {
        toast.success('Payment recorded')
        setDetail(null)
        router.refresh()
      } else {
        toast.error(result.error)
      }
    })
  }

  function payOnline(inv: InvoiceWithRoom) {
    startTransition(async () => {
      const result = await initiateStaffPayment({ invoiceId: inv.id })
      if (!result.success) {
        toast.error(result.error)
        return
      }
      toast.success(result.data.reused ? 'Reopened existing checkout link' : 'Checkout link ready')
      window.open(result.data.authorizationUrl, '_blank', 'noopener,noreferrer')
      router.refresh()
    })
  }

  function submitPartialPayment(inv: InvoiceWithRoom) {
    const amount = parseFloat(partialAmount)
    if (!amount || amount <= 0) {
      toast.error('Enter a valid payment amount.')
      return
    }
    startTransition(async () => {
      const result = await recordPartialInvoicePayment({
        invoiceId: inv.id,
        amount,
        paymentMethod: partialMethod,
      })
      if (result.success) {
        toast.success('Partial payment recorded')
        setPartialAmount('')
        setDetail(null)
        router.refresh()
      } else {
        toast.error(result.error)
      }
    })
  }

  function closeDetail() {
    setConfirmVoid(false)
    setVoidReason('')
    setEditingDetails(false)
    setDetail(null)
  }

  function submitRefund(inv: InvoiceWithRoom) {
    startTransition(async () => {
      const result = await refundInvoicePayment({ invoiceId: inv.id })
      if (result.success) {
        toast.success('Refund recorded')
        closeDetail()
        router.refresh()
      } else {
        toast.error(result.error)
      }
    })
  }

  function submitVoidMistaken(inv: InvoiceWithRoom) {
    startTransition(async () => {
      const result = await voidMistakenInvoicePayment({
        invoiceId: inv.id,
        reason: voidReason.trim() || undefined,
      })
      if (result.success) {
        toast.success('Desk payment voided — balance is due again')
        closeDetail()
        router.refresh()
      } else {
        toast.error(result.error)
      }
    })
  }

  function invoiceOpenBalance(inv: InvoiceWithRoom): number {
    return invoiceBalanceDue(inv.total_amount ?? 0, inv.amount_paid ?? 0)
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'paid':
        return 'bg-amber-600 text-amber-50'
      case 'pending':
        return 'bg-amber-600 text-amber-50'
      case 'partial':
        return 'bg-blue-600 text-blue-50'
      case 'overdue':
        return 'bg-red-600 text-red-50'
      default:
        return 'bg-gray-600 text-gray-50'
    }
  }

  return (
    <>
      <BulkActionBar
        count={selection.selected.length}
        onClear={selection.clear}
        ariaLabel="Bulk invoice actions"
        actions={[
          { key: 'refs', label: 'Copy refs', icon: Copy, onClick: copyInvoiceRefs },
          { key: 'csv', label: 'Export CSV', icon: Download, onClick: exportSelectedCsv },
        ]}
      />
      {showKpis && (
      <div className="mb-8 grid grid-cols-1 items-stretch gap-4 md:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <div className="surface-card stat-tile stat-tile-emerald flex flex-col justify-between p-7 md:p-8">
          <p className="text-sm font-medium text-muted-foreground">Total revenue</p>
          <p className={`mt-4 text-4xl font-bold tracking-tight text-foreground md:text-5xl ${MONEY_CLASS}`}>{formatGhsCompact(totalRevenue)}</p>
          <div className="mt-6 flex items-center gap-2 text-sm font-medium text-amber-600">
            <TrendingUp className="h-4 w-4" />
            {new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
          </div>
        </div>

        <div className="surface-card stat-tile stat-tile-blue p-5">
          <p className="text-sm font-medium text-muted-foreground">Paid invoices</p>
          <p className={`mt-2 text-2xl font-semibold text-foreground ${MONEY_CLASS}`}>{formatGhsCompact(paidAmount)}</p>
          <p className="mt-2 text-xs text-muted-foreground">{paidCount} invoices</p>
        </div>

        <div className="surface-card stat-tile stat-tile-amber p-5">
          <p className="text-sm font-medium text-muted-foreground">Pending invoices</p>
          <p className={`mt-2 text-2xl font-semibold text-foreground ${MONEY_CLASS}`}>{formatGhsCompact(pendingAmount)}</p>
          <p className="mt-2 text-xs text-muted-foreground">{pendingCount} invoices</p>
        </div>
      </div>
      )}

      <div className="surface-card">
        <div className="surface-card-header flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-2xl font-semibold text-foreground">Invoices</h2>
            <p className="text-sm text-muted-foreground mt-1">{filteredInvoices.length} invoices</p>
          </div>
          {allowCreateInvoice && (
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="app-btn app-btn-primary flex w-full items-center justify-center gap-2 sm:w-auto"
            >
              <Plus className="h-4 w-4" />
              New Invoice
            </button>
          )}
        </div>

        {rows.length > 0 && (
          <div className="surface-card-header border-t-0 pt-0">
            <input
              type="search"
              placeholder="Filter by invoice number, guest, or room…"
              value={textFilter}
              onChange={(e) => setTextFilter(e.target.value)}
              className="app-field max-w-md"
            />
          </div>
        )}

        <div className="surface-card-header flex items-center gap-2 overflow-x-auto">
          <button
            onClick={() => setStatusFilter(null)}
            className={`filter-pill ${statusFilter === null ? 'filter-pill--active' : ''}`}
          >
            All
          </button>
          {['paid', 'pending', 'overdue'].map((status) => (
            <button
              key={status}
              onClick={() => setStatusFilter(status)}
              className={`filter-pill ${statusFilter === status ? 'filter-pill--active' : ''}`}
            >
              {status.charAt(0).toUpperCase() + status.slice(1)}
            </button>
          ))}
        </div>

        {filteredInvoices.length === 0 && (
          <p className="px-6 py-12 text-center text-sm text-muted-foreground">
            No invoices yet. Issue one from an in-house reservation, or they are created at checkout.
          </p>
        )}

        <div className="space-y-3 p-4 md:hidden">
          {pagination.paginatedItems.map((invoice) => (
            <div
              key={invoice.rowKey}
              className={`elevated-list-item flex gap-3 p-4 ${
                selection.isSelected(invoice.rowKey) ? 'ring-2 ring-primary/25' : ''
              }`}
            >
              <BulkSelectCheckbox
                checked={selection.isSelected(invoice.rowKey)}
                onChange={() => selection.toggle(invoice.rowKey)}
                aria-label={`Select invoice ${invoice.id}`}
                className="mt-1"
              />
              <button
                type="button"
                onClick={() => invoice.invoice && setDetail(invoice.invoice)}
                className="min-w-0 flex-1 text-left"
              >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-foreground">{invoice.id}</p>
                  <p className="mt-0.5 text-sm text-foreground">{invoice.guestName}</p>
                  <p className="text-xs text-muted-foreground">
                    Room {invoice.roomNumber}
                    {invoice.invoice && stayPeriodCaption(invoice.invoice)
                      ? ` · ${stayPeriodCaption(invoice.invoice)}`
                      : ''}
                  </p>
                </div>
                <span className={`shrink-0 text-xs px-2.5 py-1 rounded-full font-semibold ${getStatusColor(invoice.status)}`}>
                  {invoice.status.charAt(0).toUpperCase() + invoice.status.slice(1)}
                </span>
              </div>
              <div className="mt-3 flex items-center justify-between gap-2 text-sm">
                <div>
                  <p className="text-foreground">{new Date(invoice.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</p>
                  <p className="text-xs text-muted-foreground">{invoice.paymentMethod}</p>
                </div>
                <p className="text-lg font-bold text-foreground">{money(invoice.amount)}</p>
              </div>
              </button>
            </div>
          ))}
        </div>

        <div className="hidden data-table-wrap overflow-x-auto px-4 md:block sm:px-6">
          <table className="data-table w-full text-sm">
            <thead>
              <tr>
                <th className="w-10">
                  <BulkSelectCheckbox
                    checked={selection.allFilteredSelected}
                    onChange={selection.toggleAllFiltered}
                    aria-label="Select all visible invoices"
                  />
                </th>
                <th className="text-left font-semibold text-foreground">Invoice</th>
                <th className="text-left font-semibold text-foreground">Guest & Room</th>
                <th className="text-left font-semibold text-foreground">Date</th>
                <th className="text-left font-semibold text-foreground">Payment Method</th>
                <th className="text-right font-semibold text-foreground">Amount</th>
                <th className="text-center font-semibold text-foreground">Status</th>
                <th className="text-center font-semibold text-foreground"></th>
              </tr>
            </thead>
            <tbody>
              {pagination.paginatedItems.map((invoice) => (
                <tr
                  key={invoice.rowKey}
                  className={`${invoice.invoice ? 'cursor-pointer' : ''} ${
                    selection.isSelected(invoice.rowKey) ? 'is-selected' : ''
                  }`}
                  onClick={() => invoice.invoice && setDetail(invoice.invoice)}
                >
                  <td onClick={(e) => e.stopPropagation()}>
                    <BulkSelectCheckbox
                      checked={selection.isSelected(invoice.rowKey)}
                      onChange={() => selection.toggle(invoice.rowKey)}
                      aria-label={`Select invoice ${invoice.id}`}
                    />
                  </td>
                  <td className="py-4 px-6">
                    <p className="font-semibold text-foreground">{invoice.id}</p>
                  </td>
                  <td className="py-4 px-6">
                    <p className="text-foreground">{invoice.guestName}</p>
                    <p className="text-xs text-muted-foreground">
                    Room {invoice.roomNumber}
                    {invoice.invoice && stayPeriodCaption(invoice.invoice)
                      ? ` · ${stayPeriodCaption(invoice.invoice)}`
                      : ''}
                  </p>
                  </td>
                  <td className="py-4 px-6">
                    <p className="text-foreground">{new Date(invoice.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</p>
                    <p className="text-xs text-muted-foreground">Due: {new Date(invoice.dueDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</p>
                  </td>
                  <td className="py-4 px-6">
                    <p className="text-sm text-muted-foreground">{invoice.paymentMethod}</p>
                  </td>
                  <td className="py-4 px-6 text-right">
                    <p className="font-bold text-foreground">{money(invoice.amount)}</p>
                  </td>
                  <td className="py-4 px-6 text-center">
                    <span className={`text-xs px-3 py-1.5 rounded-full font-semibold ${getStatusColor(invoice.status)} shadow-elevation-1`}>
                      {invoice.status.charAt(0).toUpperCase() + invoice.status.slice(1)}
                    </span>
                  </td>
                  <td className="py-4 px-6 text-center">
                    <div className="inline-flex items-center gap-0.5">
                      <button
                        type="button"
                        disabled={!hotel || !invoice.invoice}
                        title={hotel ? 'Send via WhatsApp' : 'Hotel details unavailable'}
                        onClick={(e) => invoice.invoice && openWhatsApp(invoice.invoice, e)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#25D366] transition-colors hover:bg-[#25D366]/10 disabled:opacity-40"
                      >
                        <MessageCircle className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={!hotel || !invoice.invoice}
                        title={hotel ? 'Download PDF' : 'Hotel details unavailable'}
                        onClick={(e) => invoice.invoice && downloadPdf(invoice.invoice, e)}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-40"
                      >
                        <Download className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {filteredInvoices.length > 0 && (
          <TablePagination
            page={pagination.page}
            totalPages={pagination.totalPages}
            totalItems={pagination.totalItems}
            rangeStart={pagination.rangeStart}
            rangeEnd={pagination.rangeEnd}
            onPageChange={pagination.setPage}
          />
        )}
      </div>

      <CenteredModal open={!!detail} onClose={closeDetail} className="max-w-md" aria-label="Invoice details">
        {detail && (
          <>
            <ModalHeader onClose={closeDetail}>
              <h3 className="text-lg font-semibold">Invoice {formatInvoiceNumber(detail)}</h3>
              <p className="modal-panel-subtle text-sm">
                {detail.bill_to_name?.trim() || detail.guest_name}
                {detail.roomNumber ? ` · Room ${detail.roomNumber}` : ''}
                {stayPeriodCaption(detail) ? ` · ${stayPeriodCaption(detail)}` : ''}
              </p>
              {detail.bill_to_name?.trim() &&
                detail.bill_to_name.trim().toLowerCase() !== detail.guest_name.trim().toLowerCase() && (
                  <p className="modal-panel-subtle text-xs">Guest: {detail.guest_name}</p>
                )}
              {detail.guest_tax_id && (
                <p className="modal-panel-subtle text-xs">Tax ID: {detail.guest_tax_id}</p>
              )}
            </ModalHeader>
            <ModalBody className="space-y-4">
              <div className="rounded-xl surface-inset p-4">
                {invoiceHasTaxBreakdown(detail) ? (
                  <>
                    <p className="mb-3 text-xs font-medium text-muted-foreground">
                      GRA tax breakdown
                    </p>
                    <div className="space-y-2 text-sm">
                      {(detail.discount_amount ?? 0) > 0 && (
                        <>
                          <Row
                            label="Room accommodation"
                            value={money((detail.subtotal ?? 0) + (detail.discount_amount ?? 0))}
                          />
                          <Row
                            label={
                              detail.discount_reason
                                ? `Discount — ${detail.discount_reason}`
                                : 'Discount'
                            }
                            value={`-${money(detail.discount_amount)}`}
                          />
                        </>
                      )}
                      <Row
                        label={
                          (detail.discount_amount ?? 0) > 0
                            ? 'Taxable subtotal'
                            : 'Subtotal (room charges)'
                        }
                        value={money(detail.subtotal)}
                      />
                      {(() => {
                        const rates =
                          parseTaxSnapshot(detail.tax_snapshot) ?? defaultHotelTaxRates()
                        return (
                          <>
                            <Row
                              label={`NHIL (${formatTaxPercent(rates.nhil)})`}
                              value={money(detail.nhil_amount)}
                            />
                            <Row
                              label={`GETFund (${formatTaxPercent(rates.getfund)})`}
                              value={money(detail.getfund_amount)}
                            />
                            {(detail.covid_levy_amount ?? 0) > 0 && (
                              <Row
                                label={`COVID-19 levy (${formatTaxPercent(rates.covid)})`}
                                value={money(detail.covid_levy_amount)}
                              />
                            )}
                            <Row
                              label={`VAT (${formatTaxPercent(rates.vat)})`}
                              value={money(detail.vat_amount)}
                            />
                            {(detail.elevy_amount ?? 0) > 0 && (
                              <Row
                                label={`E-Levy (${formatTaxPercent(rates.elevy)})`}
                                value={money(detail.elevy_amount)}
                              />
                            )}
                            {(detail.tourism_levy_amount ?? 0) > 0 && (
                              <Row
                                label={`Tourism levy (${formatTaxPercent(rates.tourism)})`}
                                value={money(detail.tourism_levy_amount)}
                              />
                            )}
                          </>
                        )
                      })()}
                      <div className="flex justify-between border-t border-[#E9ECEF] pt-2">
                        <span className="font-semibold text-foreground">Total</span>
                        <span className="font-bold text-foreground">{money(detail.total_amount)}</span>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="space-y-2 text-sm">
                    <Row label="Amount" value={money(detail.total_amount)} />
                    <p className="text-xs text-muted-foreground">No VAT or GRA levies on this invoice.</p>
                  </div>
                )}
              </div>

              {allowCreateInvoice && detail.payment_status !== 'refunded' && (
                editingDetails ? (
                  <div className="space-y-3 rounded-xl surface-inset p-4">
                    <p className="text-xs font-medium text-muted-foreground">Edit details</p>
                    <div>
                      <label className="text-sm font-semibold" htmlFor="edit-guest-name">Guest name</label>
                      <input
                        id="edit-guest-name"
                        value={editGuestName}
                        onChange={(e) => setEditGuestName(e.target.value)}
                        className={`${APP_FIELD_CLASS} mt-1`}
                      />
                    </div>
                    <BillToFields
                      guestName={editGuestName}
                      sameAsGuest={editBillToSame}
                      onSameAsGuestChange={setEditBillToSame}
                      billToName={editBillToName}
                      onBillToNameChange={setEditBillToName}
                    />
                    <div>
                      <label className="text-sm font-semibold" htmlFor="edit-due-date">Due date</label>
                      <input
                        id="edit-due-date"
                        type="date"
                        value={editDueDate}
                        onChange={(e) => setEditDueDate(e.target.value)}
                        className={`${APP_FIELD_CLASS} mt-1`}
                      />
                    </div>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={editIncludeTax}
                        onChange={(e) => setEditIncludeTax(e.target.checked)}
                      />
                      Include VAT &amp; GRA levies
                    </label>
                    {(() => {
                      const taxedNow =
                        invoiceHasTaxBreakdown(detail) || Boolean(detail.guest_tax_id)
                      const nextTotal =
                        editIncludeTax === taxedNow
                          ? Number(detail.total_amount ?? 0)
                          : computeInvoiceTaxesWithOption(
                              Number(detail.subtotal ?? 0),
                              vatMode,
                              editIncludeTax,
                              parseTaxSnapshot(detail.tax_snapshot) ?? previewRates,
                              parseVatBase(detail.tax_snapshot),
                            ).total
                      const credit = stayCreditAfterShorten(
                        nextTotal,
                        Number(detail.amount_paid ?? 0),
                      )
                      return (
                        <p className="text-xs text-muted-foreground">
                          New total {money(nextTotal)}. Collected {money(detail.amount_paid ?? 0)} stays.
                          {credit > 0 ? ` Credit ${money(credit)}.` : ''}
                        </p>
                      )
                    })()}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => submitEditDetails(detail)}
                        className="app-btn app-btn-primary flex-1"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => setEditingDetails(false)}
                        className="app-btn app-btn-secondary flex-1"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => openEditDetails(detail)}
                    className="app-btn w-full"
                  >
                    Edit details
                  </button>
                )
              )}

              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="surface-inset rounded-xl p-3">
                  <p className="modal-panel-subtle text-xs">Payment method</p>
                  <p className="mt-1 font-semibold text-foreground">{formatMethod(detail.payment_method)}</p>
                </div>
                <div className="surface-inset rounded-xl p-3">
                  <p className="modal-panel-subtle text-xs">Status</p>
                  <p className="mt-1 font-semibold capitalize text-foreground">{detail.payment_status ?? 'pending'}</p>
                </div>
                <div className="surface-inset rounded-xl p-3">
                  <p className="modal-panel-subtle text-xs">Amount paid</p>
                  <p className="mt-1 font-semibold text-foreground">
                    {money(detail.amount_paid ?? 0)}
                  </p>
                </div>
                <div className="surface-inset rounded-xl p-3">
                  <p className="modal-panel-subtle text-xs">Balance due</p>
                  <p className="mt-1 font-semibold text-foreground">
                    {money(invoiceOpenBalance(detail))}
                  </p>
                </div>
                <div className="surface-inset rounded-xl p-3">
                  <p className="modal-panel-subtle text-xs">Issued</p>
                  <p className="mt-1 font-semibold text-foreground">
                    {detail.issued_at ? new Date(detail.issued_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}
                  </p>
                </div>
                <div className="surface-inset rounded-xl p-3">
                  <p className="modal-panel-subtle text-xs">Paid in full</p>
                  <p className="mt-1 font-semibold text-foreground">
                    {detail.paid_at ? new Date(detail.paid_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}
                  </p>
                </div>
              </div>

              {hotel && (
                <div className="flex flex-col gap-2">
                  <div className="rounded-xl border border-[#25D366]/30 bg-[#25D366]/5 p-3">
                    <InvoiceWhatsAppShare hotel={hotel} invoice={toExportRow(detail)} embedded />
                  </div>
                  <button
                    type="button"
                    onClick={() => downloadPdf(detail)}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-secondary px-4 py-2.5 text-sm font-semibold text-foreground"
                  >
                    <Download className="h-4 w-4" />
                    Download PDF
                  </button>
                </div>
              )}

              {onlinePaymentsEnabled &&
                detail.payment_status !== 'paid' &&
                detail.payment_status !== 'refunded' &&
                invoiceOpenBalance(detail) > 0 && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => payOnline(detail)}
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-primary bg-primary/5 px-4 py-2.5 text-sm font-semibold text-primary disabled:opacity-50"
                  >
                    Pay online (Paystack)
                  </button>
                )}

              {allowRecordPayment &&
                detail.payment_status !== 'paid' &&
                detail.payment_status !== 'refunded' &&
                invoiceOpenBalance(detail) > 0 && (
                <>
                  <div className="rounded-xl surface-inset p-4 space-y-3">
                    <p className="text-xs font-medium text-muted-foreground">Record payment</p>
                    <InvoicePaymentForm
                      balanceDue={invoiceOpenBalance(detail)}
                      paymentAmount={partialAmount}
                      onPaymentAmountChange={setPartialAmount}
                      paymentMethod={partialMethod}
                      onPaymentMethodChange={setPartialMethod}
                      disabled={pending}
                      amountLabel="Payment amount"
                      showSettlementSummary
                      paidSoFar={detail.amount_paid ?? 0}
                    />
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => submitPartialPayment(detail)}
                      className="w-full rounded-lg border border-primary px-4 py-2 text-sm font-semibold text-primary disabled:opacity-50"
                    >
                      Record payment
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => markPaid(detail)}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                  >
                    Record full payment
                  </button>
                </>
              )}

              {allowVoid && (detail.amount_paid ?? 0) > 0 && detail.payment_status !== 'refunded' && (
                <>
                  {confirmVoid ? (
                    <div className="space-y-3 rounded-xl surface-inset p-4">
                      <p className="text-sm font-semibold text-foreground">Void mistaken desk payment</p>
                      <p className="text-xs text-muted-foreground">
                        Clears cash or keyed MoMo flags on this bill. No money is sent. The same invoice
                        becomes collectible again. The owner is notified on their dashboard.
                        {allowRefund
                          ? ' Use refund below if a real Paystack charge must go back.'
                          : ' Ask the owner if a real Paystack charge must be refunded.'}
                      </p>
                      <label className="block text-xs font-medium text-muted-foreground">
                        Reason
                        <input
                          value={voidReason}
                          onChange={(e) => setVoidReason(e.target.value)}
                          maxLength={200}
                          placeholder="Staff marked paid without collecting"
                          className={`mt-1 ${APP_FIELD_CLASS}`}
                        />
                      </label>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => {
                            setConfirmVoid(false)
                            setVoidReason('')
                          }}
                          className="flex-1 rounded-lg bg-secondary px-4 py-2.5 text-sm font-semibold text-foreground disabled:opacity-50"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={pending || voidReason.trim().length < 3}
                          onClick={() => submitVoidMistaken(detail)}
                          className="flex-[2] rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                        >
                          {pending ? 'Voiding…' : 'Confirm void'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => setConfirmVoid(true)}
                      className="flex w-full items-center justify-center gap-2 rounded-lg bg-secondary px-4 py-2.5 text-sm font-semibold text-foreground disabled:opacity-50"
                    >
                      Void mistaken desk payment
                    </button>
                  )}
                </>
              )}
              {allowRefund && (detail.amount_paid ?? 0) > 0 && detail.payment_status !== 'refunded' && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => submitRefund(detail)}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 disabled:opacity-50"
                >
                  {onlinePaymentsEnabled ? 'Issue refund (Paystack when applicable)' : 'Issue refund'}
                </button>
              )}
            </ModalBody>
          </>
        )}
      </CenteredModal>

      {allowCreateInvoice && (
      <CenteredModal open={creating} onClose={() => setCreating(false)} className="max-w-md" aria-label="New invoice">
        <ModalHeader onClose={() => setCreating(false)}>
          <h3 className="text-lg font-semibold">New invoice</h3>
          <p className="modal-panel-subtle text-sm">Bill extras, services, or walk-in charges</p>
        </ModalHeader>
        <ModalBody className="space-y-4">
          <div>
            <label className="text-sm font-semibold">Guest name</label>
            <input
              value={newGuestName}
              onChange={(e) => {
                setNewGuestName(e.target.value)
                setNewGuestId(null)
              }}
              className="mt-1 w-full rounded-lg border border-[#E9ECEF] px-3 py-2 text-sm"
              placeholder="Guest or company name"
            />
          </div>
          <GuestSearchField
            label="Link guest (optional)"
            selectedGuestId={newGuestId}
            onSelectGuest={(g) => {
              if (g) {
                setNewGuestId(g.id)
                setNewGuestName(g.name)
              } else {
                setNewGuestId(null)
              }
            }}
          />
          <BillToFields
            guestName={newGuestName}
            sameAsGuest={newBillToSameAsGuest}
            onSameAsGuestChange={setNewBillToSameAsGuest}
            billToName={newBillToName}
            onBillToNameChange={setNewBillToName}
          />
          <div>
            <label className="text-sm font-semibold">Description (optional)</label>
            <input
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#E9ECEF] px-3 py-2 text-sm"
              placeholder="e.g. Laundry, minibar"
            />
          </div>
          <div>
            <label className="text-sm font-semibold">{amountFieldLabel} (GHS)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={newSubtotal}
              onChange={(e) => setNewSubtotal(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#E9ECEF] px-3 py-2 text-sm"
            />
            {newTaxPreview && newIncludeTax && (
              <p className="mt-1 text-xs text-muted-foreground">
                Total with GRA taxes: {money(newTaxPreview.total)}
              </p>
            )}
            {newTaxPreview && !newIncludeTax && (
              <p className="mt-1 text-xs text-muted-foreground">
                Invoice total (no tax): {money(newTaxPreview.total)}
              </p>
            )}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={newIncludeTax}
              onChange={(e) => setNewIncludeTax(e.target.checked)}
            />
            Include VAT &amp; GRA levies
          </label>
          <div>
            <label className="text-sm font-semibold">Payment method</label>
            <select
              value={newPaymentMethod}
              onChange={(e) => setNewPaymentMethod(e.target.value as PaymentMethod)}
              className="mt-1 w-full rounded-lg border border-[#E9ECEF] px-3 py-2 text-sm"
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABELS[m]}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={newMarkPaid}
              onChange={(e) => setNewMarkPaid(e.target.checked)}
            />
            Payment received now
          </label>
          {!newMarkPaid && (
            <p className="text-xs text-muted-foreground">
              Invoice will be created with balance due (unpaid).
            </p>
          )}
        </ModalBody>
        <ModalFooter>
          <button
            type="button"
            disabled={
              pending ||
              newGuestName.trim().length < 2 ||
              newSubtotalNum <= 0 ||
              (!newBillToSameAsGuest && newBillToName.trim().length < 2)
            }
            onClick={submitNewInvoice}
            className="app-btn app-btn-primary w-full"
          >
            {pending ? 'Creating…' : newMarkPaid ? 'Create & mark paid' : 'Create unpaid invoice'}
          </button>
        </ModalFooter>
      </CenteredModal>
      )}

      {hotel && whatsAppInvoice && (
        <InvoiceWhatsAppDialog
          open
          onClose={() => setWhatsAppInvoice(null)}
          hotel={hotel}
          invoice={toExportRow(whatsAppInvoice)}
        />
      )}
    </>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium text-foreground">{value}</span>
    </div>
  )
}
