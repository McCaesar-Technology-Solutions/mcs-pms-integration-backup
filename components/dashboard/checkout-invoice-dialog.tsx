'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { Download, Loader2, Printer } from 'lucide-react'
import { toast } from 'sonner'
import {
  collectStayPayment,
  getStaffInvoiceExport,
  getStayCollectContext,
  getStayPaymentHistoryForStay,
  recordInvoicePayment,
  updateDeskPaymentMethod,
} from '@/app/actions/invoices'
import { InvoicePaymentForm } from '@/components/dashboard/invoice-payment-form'
import { TaxPreviewLines } from '@/components/dashboard/tax-preview-lines'
import { StayPaymentHistoryList } from '@/components/dashboard/stay-payment-history-list'
import type { StayPaymentHistoryRow } from '@/lib/data/stay-payment-history'
import { InvoiceWhatsAppShare } from '@/components/dashboard/invoice-whatsapp-share'
import { stayInvoicePeriodDates } from '@/components/dashboard/stay-invoices-list'
import { CenteredModal, ModalBody, ModalFooter, ModalHeader } from '@/components/ui/centered-modal'
import { APP_FIELD_CLASS } from '@/components/ui/form-field'
import { downloadInvoicePdf, printInvoicePdf } from '@/lib/export/invoice-pdf'
import { invoiceHasTaxBreakdown, DESK_PAYMENT_METHODS, PAYMENT_METHOD_LABELS, type HotelTaxRates, type VatMode } from '@/lib/tax'
import { displayBillToName } from '@/lib/billing/bill-to'
import { invoiceProductLabel } from '@/lib/invoices/product-label'
import type { ExportHotelInfo, InvoiceExportRow } from '@/lib/export/types'
import type { PaymentMethod } from '@/types'

interface CheckoutInvoiceDialogProps {
  invoiceId: string
  guestName?: string
  initialInvoice?: InvoiceExportRow
  /** Override the default helper line. */
  description?: string
  /**
   * collect = pay-at-check-in settlement UI (method + amount).
   * view = print / share only (post-checkout or already paid).
   */
  mode?: 'view' | 'collect'
  /** When set, settlement uses collectStayPayment (keeps stay + invoice in sync). */
  reservationId?: string
  /** When true, reception cannot dismiss until check-in minimum is met (or manager waives). */
  requireMinimumBeforeClose?: boolean
  vatMode?: VatMode
  taxRates?: HotelTaxRates
  onClose: () => void
  onSettled?: () => void
}

function money(value: number | null | undefined) {
  return `₵${(value ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function formatMethod(method: string | null | undefined) {
  if (!method) return 'Unspecified'
  return PAYMENT_METHOD_LABELS[method] ?? method.replace(/_/g, ' ')
}

function isPaidStatus(status: string | null | undefined) {
  return status === 'paid' || status === 'refunded'
}

export function CheckoutInvoiceDialog({
  invoiceId,
  guestName,
  initialInvoice,
  description,
  mode = 'view',
  reservationId,
  requireMinimumBeforeClose = false,
  vatMode = 'exclusive',
  taxRates,
  onClose,
  onSettled,
}: CheckoutInvoiceDialogProps) {
  const [loadingExport, setLoadingExport] = useState(!initialInvoice)
  const [error, setError] = useState<string | null>(null)
  const [hotel, setHotel] = useState<ExportHotelInfo | null>(null)
  const [invoice, setInvoice] = useState<InvoiceExportRow | null>(initialInvoice ?? null)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(() => {
    const method = initialInvoice?.paymentMethod as PaymentMethod | undefined
    return method ? method : 'cash'
  })
  const [includeTax, setIncludeTax] = useState(() =>
    initialInvoice ? invoiceHasTaxBreakdown(initialInvoice) : false,
  )
  const [paymentAmount, setPaymentAmount] = useState('')
  const [waiveMinimum, setWaiveMinimum] = useState(false)
  const [waiveReason, setWaiveReason] = useState('')
  const [collectContext, setCollectContext] = useState<Awaited<
    ReturnType<typeof getStayCollectContext>
  > | null>(null)
  const [paymentHistory, setPaymentHistory] = useState<StayPaymentHistoryRow[]>([])
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [pending, startTransition] = useTransition()
  const [activeInvoiceId, setActiveInvoiceId] = useState(invoiceId)
  const [alignedCollect, setAlignedCollect] = useState(false)

  useEffect(() => {
    setActiveInvoiceId(invoiceId)
    setAlignedCollect(false)
  }, [invoiceId])

  const stayInvoices = collectContext?.success ? collectContext.data.stayInvoices : []
  const stayRemaining = collectContext?.success ? collectContext.data.stayBalance : null
  const alreadyPaid = isPaidStatus(invoice?.paymentStatus)
  const stayStillOpen = stayRemaining != null ? stayRemaining > 0.009 : !alreadyPaid
  const showCollect = mode === 'collect' && stayStillOpen
  const taxLockedOn = invoice ? invoiceHasTaxBreakdown(invoice) : false

  const balanceDue = useMemo(() => {
    if (!invoice) return 0
    return Math.max(0, Math.round((invoice.total - (invoice.amountPaid ?? 0)) * 100) / 100)
  }, [invoice])
  const formBalanceDue =
    stayRemaining != null && stayInvoices.length > 1 ? stayRemaining : balanceDue
  const activeStayInvoice = stayInvoices.find((row) => row.id === activeInvoiceId)

  const requiredMinimum = collectContext?.success ? collectContext.data.requiredMinimum : 0
  const minimumShortfall = Math.max(
    0,
    Math.round(
      (requiredMinimum -
        (collectContext?.success
          ? collectContext.data.amountPaid
          : (invoice?.amountPaid ?? 0))) *
        100,
    ) / 100,
  )
  const canWaiveMinimum = collectContext?.success ? collectContext.data.canWaiveMinimum : false
  const minimumAlreadyMet = collectContext?.success ? collectContext.data.minimumAlreadyMet : false

  useEffect(() => {
    if (mode !== 'collect') return
    setPaymentAmount(formBalanceDue > 0 ? formBalanceDue.toFixed(2) : '')
  }, [activeInvoiceId, formBalanceDue, mode])

  useEffect(() => {
    let cancelled = false
    setLoadingExport(true)
    if (!initialInvoice) setError(null)

    void getStaffInvoiceExport(activeInvoiceId).then((result) => {
      if (cancelled) return
      if (!result.success) {
        if (!initialInvoice) setError(result.error)
        setLoadingExport(false)
        return
      }
      setHotel(result.data.hotel)
      setInvoice(result.data.invoice)
      const method = result.data.invoice.paymentMethod as PaymentMethod | null
      if (method) {
        setPaymentMethod(method as PaymentMethod)
      }
      if (invoiceHasTaxBreakdown(result.data.invoice)) {
        setIncludeTax(true)
      }
      const due = Math.max(
        0,
        Math.round(
          (result.data.invoice.total - (result.data.invoice.amountPaid ?? 0)) * 100,
        ) / 100,
      )
      setPaymentAmount(due > 0 ? due.toFixed(2) : '')
      setLoadingExport(false)
    })

    return () => {
      cancelled = true
    }
  }, [activeInvoiceId, initialInvoice])

  useEffect(() => {
    if (!reservationId) {
      setCollectContext(null)
      return
    }
    let cancelled = false
    void getStayCollectContext(reservationId).then((result) => {
      if (cancelled) return
      setCollectContext(result)
    })
    return () => {
      cancelled = true
    }
  }, [reservationId, invoice?.amountPaid])

  useEffect(() => {
    if (alignedCollect || mode !== 'collect' || !collectContext?.success) return
    const collectId = collectContext.data.collectInvoiceId
    setAlignedCollect(true)
    if (!collectId || collectContext.data.stayBalance <= 0.009) return
    const current = collectContext.data.stayInvoices.find((row) => row.id === activeInvoiceId)
    if (current && current.balanceDue <= 0.009) {
      setActiveInvoiceId(collectId)
    }
  }, [alignedCollect, mode, collectContext, activeInvoiceId])

  const blockDismiss =
    requireMinimumBeforeClose &&
    showCollect &&
    formBalanceDue > 0.009 &&
    (collectContext === null ||
      (collectContext.success && !collectContext.data.minimumAlreadyMet))

  function requestClose() {
    if (pending) return
    if (blockDismiss) {
      toast.error('Collect at least the check-in minimum before closing.')
      return
    }
    onClose()
  }

  const newestFirst = [...paymentHistory].reverse()
  const latestOnInvoice = newestFirst.find(
    (row) => row.provider === 'manual' && row.invoiceId === activeInvoiceId,
  )
  const latestOverall = newestFirst[0]
  const latestDeskPayment =
    latestOnInvoice ??
    (latestOverall?.provider === 'manual' && !latestOverall.invoiceId ? latestOverall : null)

  function correctMethod(paymentRecordId: string, method: PaymentMethod) {
    setError(null)
    const previousHistory = paymentHistory
    setPaymentHistory((rows) =>
      rows.map((row) =>
        row.id === paymentRecordId
          ? {
              ...row,
              paymentMethodCode: method,
              paymentMethod: PAYMENT_METHOD_LABELS[method] ?? method,
            }
          : row,
      ),
    )
    startTransition(async () => {
      const result = await updateDeskPaymentMethod({
        paymentRecordId,
        paymentMethod: method,
      })
      if (!result.success) {
        setPaymentHistory(previousHistory)
        setError(result.error)
        return
      }
      toast.success('Payment method updated')
      const refreshed = await getStaffInvoiceExport(activeInvoiceId)
      if (refreshed.success) {
        setHotel(refreshed.data.hotel)
        setInvoice(refreshed.data.invoice)
      }
      if (reservationId) {
        const history = await getStayPaymentHistoryForStay(reservationId, activeInvoiceId)
        if (history.success) setPaymentHistory(history.data)
      }
      onSettled?.()
    })
  }

  useEffect(() => {
    if (!reservationId) {
      setPaymentHistory([])
      return
    }
    let cancelled = false
    setLoadingHistory(true)
    void getStayPaymentHistoryForStay(reservationId, activeInvoiceId).then((result) => {
      if (cancelled) return
      setPaymentHistory(result.success ? result.data : [])
      setLoadingHistory(false)
    })
    return () => {
      cancelled = true
    }
  }, [reservationId, activeInvoiceId, invoice?.amountPaid, invoice?.paymentMethod])

  async function handleDownload() {
    if (!hotel || !invoice) {
      toast.error('Preparing invoice for download…')
      return
    }
    await downloadInvoicePdf(hotel, invoice)
    toast.success('Invoice downloaded')
  }

  async function handlePrint() {
    if (!hotel || !invoice) {
      toast.error('Preparing invoice for print…')
      return
    }
    await printInvoicePdf(hotel, invoice)
    toast.success('Opening print dialog…')
  }

  function handleCollect(skipPayment = false) {
    setError(null)
    startTransition(async () => {
      if (reservationId) {
        const parsedAmount = parseFloat(paymentAmount)
        const payFullBalance =
          !skipPayment &&
          Number.isFinite(parsedAmount) &&
          parsedAmount + 0.009 >= formBalanceDue

        const result = await collectStayPayment({
          reservationId,
          paymentMethod,
          includeTax: includeTax || taxLockedOn,
          skipPayment,
          waiveMinimum: skipPayment && waiveMinimum,
          waiveReason: skipPayment && waiveMinimum ? waiveReason.trim() : undefined,
          payFullBalance: payFullBalance && !skipPayment,
          paymentAmount: skipPayment ? 0 : parsedAmount,
        })

        if (!result.success) {
          setError(result.error)
          return
        }

        if (result.invoicePreview && result.invoiceId === activeInvoiceId) {
          setInvoice(result.invoicePreview)
        } else {
          const refreshed = await getStaffInvoiceExport(activeInvoiceId)
          if (refreshed.success) {
            setHotel(refreshed.data.hotel)
            setInvoice(refreshed.data.invoice)
          }
        }
        if (reservationId) {
          const [history, ctx] = await Promise.all([
            getStayPaymentHistoryForStay(reservationId, activeInvoiceId),
            getStayCollectContext(reservationId),
          ])
          if (history.success) setPaymentHistory(history.data)
          setCollectContext(ctx)
        }
        if (skipPayment) {
          toast.message('Continued without payment — collect the balance when you can.')
        } else if (result.amountApplied > 0) {
          toast.success(
            result.balanceDue <= 0.009
              ? 'Payment recorded — stay settled'
              : `Payment recorded — ${money(result.balanceDue)} still due`,
          )
        } else {
          toast.success('Minimum already met — no new payment recorded')
        }
        onSettled?.()
        if (result.balanceDue <= 0.009 || skipPayment) requestClose()
        return
      }

      const result = await recordInvoicePayment(activeInvoiceId, paymentMethod)
      if (!result.success) {
        setError(result.error)
        return
      }
      toast.success('Payment recorded')
      const refreshed = await getStaffInvoiceExport(activeInvoiceId)
      if (refreshed.success) {
        setHotel(refreshed.data.hotel)
        setInvoice(refreshed.data.invoice)
      }
      onSettled?.()
    })
  }

  const showTax = invoice ? invoiceHasTaxBreakdown(invoice) : false
  const pdfReady = Boolean(hotel && invoice)

  return (
    <CenteredModal
      open
      onClose={requestClose}
      className="max-w-md"
      aria-label={showCollect ? 'Collect stay payment' : 'Guest invoice'}
    >
      <ModalHeader onClose={requestClose}>
        <h3 className="text-lg font-semibold">
          {showCollect ? 'Collect payment' : 'Guest invoice'}
        </h3>
        <p className="modal-panel-subtle text-sm">
          {description ??
            (showCollect
              ? `${displayBillToName(guestName ?? invoice?.guestName ?? 'Guest', invoice?.billToName)} — collect this invoice. Each stay or extension has its own bill.`
              : `${displayBillToName(guestName ?? invoice?.guestName ?? 'Guest', invoice?.billToName)} — print, download, or send via WhatsApp.`)}
        </p>
      </ModalHeader>

      <ModalBody className="space-y-4">
        {loadingExport && !invoice && (
          <p className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            Loading invoice…
          </p>
        )}

        {error && (
          <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </p>
        )}

        {invoice && (
          <>
            {stayInvoices.length > 1 && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-muted-foreground">
                  {showCollect
                    ? 'View or print any invoice. Payment still applies to the oldest unpaid bill first.'
                    : 'Choose invoice to print'}
                </p>
                <ul className="soft-list">
                  {stayInvoices.map((row) => {
                    const selected = row.id === activeInvoiceId
                    return (
                      <li key={row.id}>
                        <button
                          type="button"
                          onClick={() => setActiveInvoiceId(row.id)}
                          className={`soft-list-item flex w-full items-start justify-between gap-3 px-3 py-2.5 text-left ${
                            selected ? 'bg-primary/5 ring-2 ring-primary/25' : ''
                          }`}
                        >
                          <span>
                            <span className="block text-sm font-semibold">{row.label}</span>
                            <span className="font-mono text-xs text-muted-foreground">
                              {row.invoiceNumber ?? 'Invoice'}
                              {stayInvoicePeriodDates(row.periodStart, row.periodEnd)
                                ? ` · ${stayInvoicePeriodDates(row.periodStart, row.periodEnd)}`
                                : ''}
                            </span>
                          </span>
                          <span className="shrink-0 text-xs font-medium text-muted-foreground">
                            {row.balanceDue > 0.009
                              ? `${money(row.balanceDue)} due`
                              : row.total <= 0.009
                                ? 'No charge'
                                : 'Paid'}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}

            <div className="rounded-xl surface-inset p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-xs text-muted-foreground">{invoice.invoiceNumber}</p>
                  <p className="mt-1 text-lg font-bold text-foreground">{invoice.guestName}</p>
                  {invoice.guestTaxId && (
                    <p className="text-sm text-muted-foreground">Tax ID: {invoice.guestTaxId}</p>
                  )}
                  {invoice.roomNumber && (
                    <p className="text-sm text-muted-foreground">Room {invoice.roomNumber}</p>
                  )}
                </div>
                <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold capitalize text-primary">
                  {invoice.paymentStatus ?? 'pending'}
                </span>
              </div>

              {invoice.checkIn && invoice.checkOut && (
                <p className="mt-3 text-sm text-muted-foreground">
                  {new Date(invoice.checkIn + 'T12:00:00').toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                  })}
                  {' – '}
                  {new Date(invoice.checkOut + 'T12:00:00').toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                  {invoice.nights != null &&
                    ` · ${invoice.nights} night${invoice.nights === 1 ? '' : 's'}`}
                </p>
              )}
            </div>

            {collectContext?.success && stayInvoices.length > 1 && (
                <div className="space-y-1 rounded-xl surface-inset p-3 text-sm">
                  <p className="text-xs font-medium text-muted-foreground">
                    Stay total (informational)
                    {activeStayInvoice
                      ? ` · showing ${activeStayInvoice.label.toLowerCase()}`
                      : collectContext.data.periodLabel
                        ? ` · this invoice is ${collectContext.data.periodLabel.toLowerCase()}`
                        : ''}
                  </p>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Stay</span>
                    <span className="font-medium">{money(collectContext.data.stayTotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Paid on stay</span>
                    <span className="font-medium">{money(collectContext.data.stayPaid)}</span>
                  </div>
                  <div className="flex justify-between font-semibold">
                    <span>Stay remaining</span>
                    <span>{money(collectContext.data.stayBalance)}</span>
                  </div>
                </div>
              )}

            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">
                  {invoiceProductLabel({
                    roomNumber: invoice.roomNumber,
                    nights: invoice.nights,
                    roomCategoryName: invoice.roomCategoryName,
                    periodLabel: activeStayInvoice?.label,
                  })}
                </span>
                <span className="font-medium">
                  {money(
                    (invoice.discountAmount ?? 0) > 0
                      ? invoice.subtotal + (invoice.discountAmount ?? 0)
                      : invoice.subtotal,
                  )}
                </span>
              </div>
              {(invoice.discountAmount ?? 0) > 0 && (
                <>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">
                      {invoice.discountReason
                        ? `Discount — ${invoice.discountReason}`
                        : 'Discount'}
                    </span>
                    <span className="font-medium">-{money(invoice.discountAmount)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Taxable subtotal</span>
                    <span className="font-medium">{money(invoice.subtotal)}</span>
                  </div>
                </>
              )}
              {showTax && (
                <>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">NHIL + GETFund</span>
                    <span className="font-medium">
                      {money(invoice.nhil + invoice.getfund)}
                    </span>
                  </div>
                  {(invoice.covid > 0) && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">COVID-19 levy (historical)</span>
                      <span className="font-medium">{money(invoice.covid)}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">VAT</span>
                    <span className="font-medium">{money(invoice.vat)}</span>
                  </div>
                  {(invoice.elevy ?? 0) > 0 && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">E-Levy</span>
                      <span className="font-medium">{money(invoice.elevy)}</span>
                    </div>
                  )}
                  {(invoice.tourism ?? 0) > 0 && (
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Tourism levy</span>
                      <span className="font-medium">{money(invoice.tourism)}</span>
                    </div>
                  )}
                </>
              )}
              <div className="flex justify-between border-t border-border pt-2">
                <span className="font-semibold text-foreground">Total</span>
                <span className="text-lg font-bold text-foreground">{money(invoice.total)}</span>
              </div>
              {(invoice.amountPaid ?? 0) > 0 && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Already paid</span>
                  <span className="font-medium">{money(invoice.amountPaid)}</span>
                </div>
              )}
              {showCollect && formBalanceDue > 0 && (
                <div className="flex justify-between font-semibold text-foreground">
                  <span>{stayInvoices.length > 1 ? 'Stay remaining' : 'Balance due'}</span>
                  <span>{money(formBalanceDue)}</span>
                </div>
              )}
              {!showCollect && (
                <div className="flex items-center justify-between gap-3 pt-1">
                  <span className="text-muted-foreground">Payment method</span>
                  {latestDeskPayment ? (
                    <select
                      value={latestDeskPayment.paymentMethodCode ?? ''}
                      disabled={pending}
                      onChange={(event) =>
                        correctMethod(latestDeskPayment.id, event.target.value as PaymentMethod)
                      }
                      className="rounded-lg bg-white px-2 py-1 text-sm font-medium text-foreground shadow-elevation-1"
                    >
                      {latestDeskPayment.paymentMethodCode ? null : (
                        <option value="" disabled>
                          Choose method
                        </option>
                      )}
                      {DESK_PAYMENT_METHODS.map((method) => (
                        <option key={method} value={method}>
                          {PAYMENT_METHOD_LABELS[method]}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="font-medium">{formatMethod(invoice.paymentMethod)}</span>
                  )}
                </div>
              )}
              {!showCollect && reservationId && (loadingHistory || paymentHistory.length > 0) && (
                <StayPaymentHistoryList
                  rows={paymentHistory}
                  loading={loadingHistory}
                  disabled={pending}
                  onMethodChange={correctMethod}
                />
              )}
            </div>

            {showCollect && (
              <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/80 p-4">
                <p className="text-sm font-semibold text-amber-950">Pay before enter</p>
                {reservationId && (
                  <StayPaymentHistoryList
                    rows={paymentHistory}
                    loading={loadingHistory}
                    disabled={pending}
                    onMethodChange={correctMethod}
                  />
                )}
                <InvoicePaymentForm
                  balanceDue={formBalanceDue}
                  paymentAmount={paymentAmount}
                  onPaymentAmountChange={setPaymentAmount}
                  paymentMethod={paymentMethod}
                  onPaymentMethodChange={setPaymentMethod}
                  disabled={pending}
                  showMinimumHints={Boolean(reservationId && collectContext?.success)}
                  showSettlementSummary
                  paidSoFar={invoice?.amountPaid ?? (collectContext?.success ? collectContext.data.amountPaid : 0)}
                  requiredMinimum={requiredMinimum}
                  minimumShortfall={minimumShortfall}
                  policyLabel={collectContext?.success ? collectContext.data.policyLabel : undefined}
                  channelPrepaid={collectContext?.success ? collectContext.data.channelPrepaid : false}
                />
                <label className="flex items-start gap-2 text-sm text-amber-950">
                  <input
                    type="checkbox"
                    checked={includeTax || taxLockedOn}
                    onChange={(e) => setIncludeTax(e.target.checked)}
                    disabled={pending || taxLockedOn}
                    className="mt-0.5"
                  />
                  <span>
                    Include Ghana tax
                    <span className="mt-0.5 block text-xs text-amber-900/80">
                      {taxLockedOn
                        ? 'This invoice already includes GRA tax — it will stay on.'
                        : 'Optional — VAT & GRA levies for a tax invoice.'}
                    </span>
                  </span>
                </label>
                <TaxPreviewLines
                  amount={stayInvoices.length > 1 ? formBalanceDue : (invoice?.subtotal ?? 0)}
                  includeTax={includeTax && !taxLockedOn}
                  vatMode={vatMode}
                  taxRates={taxRates}
                  splitBills={stayInvoices.length > 1}
                />
                {canWaiveMinimum && (
                  <label className="flex items-start gap-2 text-sm text-amber-950">
                    <input
                      type="checkbox"
                      checked={waiveMinimum}
                      onChange={(e) => setWaiveMinimum(e.target.checked)}
                      disabled={pending}
                      className="mt-0.5"
                    />
                    <span>
                      Waive check-in minimum
                      <span className="mt-0.5 block text-xs text-amber-900/80">
                        For prepaid channels or manager-approved exceptions only. A reason is required.
                      </span>
                    </span>
                  </label>
                )}
                {canWaiveMinimum && waiveMinimum && (
                  <input
                    value={waiveReason}
                    onChange={(e) => setWaiveReason(e.target.value)}
                    maxLength={200}
                    placeholder="Reason for waiving the minimum"
                    className={APP_FIELD_CLASS}
                    aria-label="Reason for waiving the check-in minimum"
                  />
                )}
                <button
                  type="button"
                  disabled={pending || (formBalanceDue > 0 && !paymentAmount && !minimumAlreadyMet)}
                  onClick={() => handleCollect(false)}
                  className="flex w-full items-center justify-center rounded-xl bg-[#D4A62E] py-3 text-sm font-semibold text-gray-900 disabled:opacity-50"
                >
                  {pending ? 'Saving…' : formBalanceDue <= 0 ? 'Confirm' : 'Record payment'}
                </button>
                {canWaiveMinimum && (
                  <button
                    type="button"
                    disabled={pending || (waiveMinimum && waiveReason.trim().length < 3)}
                    onClick={() => handleCollect(true)}
                    className="flex w-full items-center justify-center rounded-xl bg-white/80 py-2.5 text-sm font-semibold text-amber-950 disabled:opacity-50"
                  >
                    Continue without payment
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-col gap-2">
                {hotel && (
                  <div className="rounded-xl bg-[#25D366]/5 p-3">
                    <InvoiceWhatsAppShare hotel={hotel} invoice={invoice} embedded />
                  </div>
                )}
                <div className="flex flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => void handlePrint()}
                    disabled={!pdfReady && loadingExport}
                    className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-60"
                  >
                    <Printer className="h-4 w-4" />
                    {pdfReady ? 'Print invoice' : 'Preparing…'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownload()}
                    disabled={!pdfReady && loadingExport}
                    className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-secondary px-4 py-2.5 text-sm font-semibold text-foreground disabled:opacity-60"
                  >
                    <Download className="h-4 w-4" />
                    {pdfReady ? 'Download PDF' : 'Preparing…'}
                  </button>
                </div>
              </div>
          </>
        )}
      </ModalBody>

      <ModalFooter>
        <button
          type="button"
          disabled={pending}
          onClick={requestClose}
          className="w-full rounded-xl bg-white py-2.5 text-sm font-semibold text-muted-foreground shadow-elevation-1 disabled:opacity-50"
        >
          {showCollect ? (blockDismiss ? 'Collect minimum to continue' : 'Close') : 'Done'}
        </button>
      </ModalFooter>
    </CenteredModal>
  )
}
