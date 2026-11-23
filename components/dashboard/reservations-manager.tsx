'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { ChevronRight, LogIn, LogOut, Plus, Receipt, Search, X, XCircle, CalendarPlus, CalendarMinus, ArrowRightLeft, UserX, Pencil, Unlock, Siren } from 'lucide-react'
import { issueStayInvoice } from '@/app/actions/invoices'
import { CheckoutInvoiceDialog } from '@/components/dashboard/checkout-invoice-dialog'
import { TaxPreviewLines } from '@/components/dashboard/tax-preview-lines'
import { StayInvoicesList } from '@/components/dashboard/stay-invoices-list'
import { StayHistorySplitPanel } from '@/components/dashboard/stay-history-split-panel'
import { InvoicePaymentForm } from '@/components/dashboard/invoice-payment-form'
import {
  bookAndCheckIn,
  cancelReservation,
  beginCheckoutReservation,
  completeCheckoutReservation,
  recordWalkoutReservation,
  emergencyCheckoutReservation,
  approveLateCheckoutReservation,
  createReservation,
  markChannelPrepaid,
  recordReservationPayment,
  updateReservation,
} from '@/app/actions/reservations'
import { initiateStaffDepositPayment } from '@/app/actions/payments'
import {
  beginDisputeHold,
  approveStayReductionRequest,
  cancelStayReductionRequest,
  checkInStay,
  extendStay,
  getPendingStayReductionRequest,
  reduceStay,
  rejectStayReductionRequest,
  requestStayReduction,
  markNoShow,
  moveStayRoom,
  releaseDisputeHold,
  releaseNoShowRoomHold,
} from '@/app/actions/stays'
import {
  GuestSearchField,
  guestSearchMatchIdDocument,
} from '@/components/dashboard/guest-search-field'
import {
  GuestIdDocumentFields,
  useGuestIdDocumentFields,
} from '@/components/dashboard/guest-id-document-fields'
import { BillToFields } from '@/components/dashboard/bill-to-fields'
import { APP_FIELD_CLASS, FormField } from '@/components/ui/form-field'
import { formatGhs, MONEY_CLASS } from '@/lib/format/money'
import { GuestDndBadge } from '@/components/ui/guest-dnd-badge'
import { PortalLinkPanel } from '@/components/dashboard/portal-link-panel'
import { ReservationsBulkBar } from '@/components/dashboard/reservations-bulk-bar'
import { TablePagination } from '@/components/dashboard/table-pagination'
import {
  CenteredModal,
  ModalBody,
  ModalFooter,
  ModalHeader,
} from '@/components/ui/centered-modal'
import type { InvoiceExportRow } from '@/lib/export/types'
import type { PaymentMethod, Reservation, ReservationChannel, ReservationPaymentStatus, RateType, UserRole } from '@/types'
import type { DepositDisposition } from '@/lib/billing/deposit-disposition'
import { computeDiscountAmount, type DiscountType } from '@/lib/billing/discount'
import { canApplyGuestDiscount } from '@/lib/auth/tenant-access'
import { shouldCollectAfterStayExtension } from '@/lib/billing/invoice-payments'
import {
  canCheckIn,
  canCancelReservationStatus,
  canExtendStay,
  canMoveStayRoom,
  canReduceStay,
  canUpdateReservationFields,
  getAvailableActions,
  isOccupyingReservationStatus,
  maxReduceCheckOut,
  minReduceCheckOut,
  reservationPaymentLabel,
  reservationStatusLabel,
  STAY_NOTE_MIN_LENGTH,
} from '@/lib/reservations/lifecycle'
import type { RoomOption } from '@/lib/data/dashboard'
import { addDaysISO, checkoutTimingLabel, confirmCheckoutLabel, hotelTodayISO } from '@/lib/hotel-time'
import { earlyCheckInQuote } from '@/lib/reservations/early-check-in'
import { lateCheckInQuote } from '@/lib/reservations/late-check-in'
import {
  defaultEmergencyGapCheckOut,
  maxEmergencyGapCheckOut,
} from '@/lib/reservations/emergency-gap'
import type { OccupancySpan } from '@/lib/data/occupancy'
import { roomSellBlockLabel, roomStatusBlocksAssignment } from '@/lib/rooms/sellable'
import { PAYMENT_METHOD_LABELS, type HotelTaxRates, type VatMode } from '@/lib/tax'
import { ANNUAL_PERIOD_MESSAGE, previewStayTotal, rateTypeLabel } from '@/lib/pricing/stay-totals'
import { usePagination } from '@/lib/hooks/use-pagination'
import {
  isSecuredPaymentStatus,
  RESERVATION_PAYMENT_FILTERS,
  RESERVATION_STATUS_FILTERS,
} from '@/lib/reservations/search-params'
import { compareDeskReservationList } from '@/lib/reservations/list-query'

const STATUS_FILTERS = RESERVATION_STATUS_FILTERS

const PAYMENT_FILTERS = RESERVATION_PAYMENT_FILTERS

const CHANNEL_LABELS: Record<ReservationChannel, string> = {
  airbnb: 'Airbnb',
  booking_com: 'Booking.com',
  direct: 'Direct',
  walk_in: 'Walk-in',
  other: 'Other',
  emergency_gap: 'Emergency gap',
}

const BOOKABLE_CHANNELS = (Object.keys(CHANNEL_LABELS) as ReservationChannel[]).filter(
  (c) => c !== 'emergency_gap',
)

function formatStatus(status: string) {
  return reservationStatusLabel(status)
}

function statusBadge(status: string) {
  switch (status) {
    case 'inquiry':
      return 'bg-gray-100 text-gray-700'
    case 'provisional':
      return 'bg-blue-100 text-blue-800'
    case 'confirmed':
      return 'bg-teal-100 text-teal-800'
    case 'pre_arrival':
      return 'bg-teal-200 text-teal-900'
    case 'checked_in':
      return 'bg-emerald-100 text-emerald-800'
    case 'checkout_in_progress':
      return 'bg-amber-100 text-amber-900'
    case 'checked_out':
    case 'post_stay':
    case 'archived':
    case 'released':
      return 'bg-[var(--comp-slate-soft)] text-[var(--comp-slate-ink)]'
    case 'cancelled':
    case 'no_show':
    case 'walkout':
      return 'bg-red-100 text-red-700'
    case 'overstay':
      return 'bg-red-100 text-red-800 ring-1 ring-red-300'
    case 'dispute_hold':
      return 'bg-amber-100 text-amber-800'
    default:
      return 'bg-gray-100 text-gray-700'
  }
}

function paymentBadge(status: ReservationPaymentStatus) {
  switch (status) {
    case 'paid':
      return 'bg-emerald-100 text-emerald-800'
    case 'deposit_paid':
    case 'partial':
      return 'bg-sky-100 text-sky-800'
    case 'overdue':
      return 'bg-red-100 text-red-700'
    case 'refunded':
      return 'bg-gray-100 text-gray-600'
    case 'complimentary':
      return 'bg-violet-100 text-violet-800'
    case 'pending':
    case 'unpaid':
    default:
      return 'bg-amber-100 text-amber-800'
  }
}

function formatPaymentStatus(status: ReservationPaymentStatus) {
  return reservationPaymentLabel(status)
}

function sourceBadge(source: string) {
  const colors: Record<string, string> = {
    website: 'bg-[var(--comp-sky-soft)] text-[var(--comp-sky-ink)]',
    airbnb: 'bg-[var(--comp-coral-soft)] text-[var(--comp-coral-ink)]',
    booking: 'bg-[var(--comp-slate-soft)] text-[var(--comp-slate-ink)]',
    walk_in: 'bg-[var(--comp-sand-soft)] text-[var(--comp-sand-ink)]',
    other: 'bg-gray-50 text-gray-700',
  }
  return colors[source] || colors.other
}

interface ReservationsServerPagination {
  page: number
  totalPages: number
  totalItems: number
  pageSize: number
}

interface ReservationsManagerProps {
  reservations: Reservation[]
  roomOptions: RoomOption[]
  occupancySpans: OccupancySpan[]
  initialSearch?: string
  openReservationId?: string
  initialExtendStay?: boolean
  initialExtendDate?: string
  initialGuestRequestId?: string
  initialNewFlow?: 'book' | 'check_in'
  staffRole?: UserRole
  initialCheckInDate?: string
  initialCheckOutDate?: string
  initialStatus?: (typeof STATUS_FILTERS)[number]
  initialPaymentStatus?: (typeof PAYMENT_FILTERS)[number]
  initialPaymentSecured?: boolean
  serverPagination?: ReservationsServerPagination
  onlinePaymentsEnabled?: boolean
  hotelName?: string
  checkOutTime?: string
  timezone?: string
  vatMode?: VatMode
  taxRates?: HotelTaxRates
}

function isSecuredReservationPayment(res: Reservation): boolean {
  return isSecuredPaymentStatus(res.paymentStatus, res.paidAmount)
}

export function ReservationsManager({
  reservations,
  roomOptions,
  occupancySpans,
  initialSearch = '',
  openReservationId,
  initialExtendStay = false,
  initialExtendDate,
  initialGuestRequestId,
  initialNewFlow,
  staffRole = 'receptionist',
  initialCheckInDate,
  initialCheckOutDate,
  initialStatus,
  initialPaymentStatus = 'all',
  initialPaymentSecured = false,
  hotelName = '',
  checkOutTime = '11:00 AM',
  timezone = 'Africa/Accra',
  vatMode = 'exclusive',
  taxRates,
  serverPagination,
  onlinePaymentsEnabled = false,
}: ReservationsManagerProps) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [selectedId, setSelectedId] = useState<string | null>(openReservationId ?? null)
  const [search, setSearch] = useState(initialSearch)

  useEffect(() => {
    if (openReservationId) setSelectedId(openReservationId)
  }, [openReservationId])

  useEffect(() => {
    setSearch(initialSearch)
  }, [initialSearch])

  const [statusFilter, setStatusFilter] = useState<(typeof STATUS_FILTERS)[number]>(
    initialStatus ?? 'all',
  )
  const [paymentFilter, setPaymentFilter] = useState<(typeof PAYMENT_FILTERS)[number]>(
    initialPaymentStatus,
  )
  const [checkInDateFilter, setCheckInDateFilter] = useState(initialCheckInDate ?? '')
  const [checkOutDateFilter, setCheckOutDateFilter] = useState(initialCheckOutDate ?? '')
  const [paymentSecuredFilter, setPaymentSecuredFilter] = useState(initialPaymentSecured)
  const [creating, setCreating] = useState(Boolean(initialNewFlow))
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [checkoutInvoice, setCheckoutInvoice] = useState<{
    id: string
    guestName: string
    preview?: InvoiceExportRow
    reservationId?: string
    mode?: 'view' | 'collect'
    requireMinimumBeforeClose?: boolean
  } | null>(null)

  function openStayInvoice(
    invoiceId: string,
    guestName: string,
    preview?: InvoiceExportRow,
    options?: {
      reservationId?: string
      mode?: 'view' | 'collect'
      requireMinimumBeforeClose?: boolean
    },
  ) {
    setCheckoutInvoice({
      id: invoiceId,
      guestName,
      preview,
      reservationId: options?.reservationId,
      mode: options?.mode ?? 'view',
      requireMinimumBeforeClose: options?.requireMinimumBeforeClose,
    })
    router.refresh()
  }
  const [activeGuestRequestId, setActiveGuestRequestId] = useState<string | null>(
    initialGuestRequestId ?? null,
  )

  useEffect(() => {
    setStatusFilter(initialStatus ?? 'all')
  }, [initialStatus])

  useEffect(() => {
    setPaymentFilter(initialPaymentStatus)
  }, [initialPaymentStatus])

  useEffect(() => {
    setCheckInDateFilter(initialCheckInDate ?? '')
  }, [initialCheckInDate])

  useEffect(() => {
    setCheckOutDateFilter(initialCheckOutDate ?? '')
  }, [initialCheckOutDate])

  useEffect(() => {
    setPaymentSecuredFilter(initialPaymentSecured)
  }, [initialPaymentSecured])

  useEffect(() => {
    setActiveGuestRequestId(initialGuestRequestId ?? null)
  }, [initialGuestRequestId])

  function buildListParams(overrides: Record<string, string | null | undefined> = {}) {
    const next = new URLSearchParams(searchParams.toString())
    const apply = (key: string, value: string | null | undefined) => {
      if (value == null || value === '' || value === 'all') next.delete(key)
      else next.set(key, value)
    }

    apply('q', 'q' in overrides ? overrides.q : search.trim() || null)
    apply(
      'status',
      'status' in overrides ? overrides.status : statusFilter === 'all' ? null : statusFilter,
    )
    apply(
      'pay',
      'pay' in overrides ? overrides.pay : paymentFilter === 'all' ? null : paymentFilter,
    )
    apply('checkIn', 'checkIn' in overrides ? overrides.checkIn : checkInDateFilter || null)
    apply('checkOut', 'checkOut' in overrides ? overrides.checkOut : checkOutDateFilter || null)

    if ('payment' in overrides) {
      apply('payment', overrides.payment)
    } else if (paymentSecuredFilter) {
      next.set('payment', 'secured')
    } else {
      next.delete('payment')
    }

    if ('page' in overrides) apply('page', overrides.page)
    else next.delete('page')

    return next
  }

  function pushListQuery(overrides: Record<string, string | null | undefined> = {}) {
    const next = buildListParams(overrides)
    const query = next.toString()
    router.push(query ? `${pathname}?${query}` : pathname, { scroll: false })
  }

  useEffect(() => {
    if (!serverPagination) return
    const trimmed = search.trim()
    if (trimmed === (initialSearch ?? '').trim()) return

    const timeout = window.setTimeout(() => {
      pushListQuery({ q: trimmed || null, page: null })
    }, 400)
    return () => window.clearTimeout(timeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- debounce search only
  }, [search, initialSearch, serverPagination])

  const filtered = useMemo(() => {
    if (serverPagination) return reservations

    const q = search.toLowerCase()
    const rows = reservations.filter((res) => {
      const matchesSearch =
        !q ||
        res.guestName.toLowerCase().includes(q) ||
        res.bookingRef.toLowerCase().includes(q) ||
        res.roomNumber.includes(q)
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'checked_in'
          ? isOccupyingReservationStatus(res.status)
          : res.status === statusFilter)
      const matchesPayment = paymentFilter === 'all' || res.paymentStatus === paymentFilter
      const matchesCheckIn = !checkInDateFilter || res.checkInDate === checkInDateFilter
      const matchesCheckOut = !checkOutDateFilter || res.checkOutDate === checkOutDateFilter
      const matchesSecured = !paymentSecuredFilter || isSecuredReservationPayment(res)
      return (
        matchesSearch &&
        matchesStatus &&
        matchesPayment &&
        matchesCheckIn &&
        matchesCheckOut &&
        matchesSecured
      )
    })
    if (statusFilter === 'all' && !checkInDateFilter && !checkOutDateFilter) {
      return [...rows].sort((a, b) =>
        compareDeskReservationList(
          { status: a.status, checkIn: a.checkInDate, checkOut: a.checkOutDate },
          { status: b.status, checkIn: b.checkInDate, checkOut: b.checkOutDate },
        ),
      )
    }
    return rows
  }, [
    reservations,
    search,
    statusFilter,
    paymentFilter,
    checkInDateFilter,
    checkOutDateFilter,
    paymentSecuredFilter,
    serverPagination,
  ])

  const selected = selectedId ? reservations.find((r) => r.id === selectedId) ?? null : null
  const bulkSelected = useMemo(
    () => reservations.filter((r) => selectedIds.has(r.id)),
    [reservations, selectedIds],
  )

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((r) => selectedIds.has(r.id))

  const clientPagination = usePagination(
    filtered,
    10,
    `${search}|${statusFilter}|${paymentFilter}`,
  )

  const displayReservations = serverPagination ? filtered : clientPagination.paginatedItems
  const pagination = serverPagination
    ? {
        page: serverPagination.page,
        totalPages: serverPagination.totalPages,
        totalItems: serverPagination.totalItems,
        rangeStart:
          serverPagination.totalItems === 0
            ? 0
            : (serverPagination.page - 1) * serverPagination.pageSize + 1,
        rangeEnd: Math.min(
          serverPagination.page * serverPagination.pageSize,
          serverPagination.totalItems,
        ),
        setPage: (nextPage: number) =>
          pushListQuery({ page: nextPage > 1 ? String(nextPage) : null }),
      }
    : {
        page: clientPagination.page,
        totalPages: clientPagination.totalPages,
        totalItems: clientPagination.totalItems,
        rangeStart: clientPagination.rangeStart,
        rangeEnd: clientPagination.rangeEnd,
        setPage: clientPagination.setPage,
      }

  function clearReservationDeepLink(closeReservation = false) {
    const next = new URLSearchParams(searchParams.toString())
    next.delete('extend')
    next.delete('extendDate')
    next.delete('guestRequest')
    if (closeReservation) next.delete('open')
    const query = next.toString()
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
  }

  function toggleSelected(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleSelectAllFiltered() {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (allFilteredSelected) {
        filtered.forEach((r) => next.delete(r.id))
      } else {
        filtered.forEach((r) => next.add(r.id))
      }
      return next
    })
  }

  function onStatusFilterChange(status: (typeof STATUS_FILTERS)[number]) {
    setStatusFilter(status)
    if (serverPagination) {
      pushListQuery({ status: status === 'all' ? null : status, page: null })
    }
  }

  function onPaymentFilterChange(status: (typeof PAYMENT_FILTERS)[number]) {
    setPaymentFilter(status)
    if (serverPagination) {
      pushListQuery({ pay: status === 'all' ? null : status, page: null })
    }
  }

  const listCountLabel = serverPagination
    ? `${pagination.rangeStart}–${pagination.rangeEnd} of ${pagination.totalItems} reservations`
    : `${filtered.length} of ${reservations.length} reservations`

  return (
    <>
      <ReservationsBulkBar
        selected={bulkSelected}
        onClear={() => setSelectedIds(new Set())}
        onMutated={() => router.refresh()}
        hotelName={hotelName}
      />
      <div className="surface-card overflow-hidden">
        <div className="surface-card-accent" />

        <div className="surface-card-header flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-2xl font-semibold text-foreground">All Reservations</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {listCountLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-elevation-1 transition-all hover:-translate-y-px hover:shadow-elevation-2 sm:w-auto"
          >
            <Plus className="h-4 w-4" />
            New reservation
          </button>
        </div>

        <div className="surface-card-header space-y-4">
          <div className="app-search-field">
            <Search className="h-5 w-5 shrink-0 text-muted-foreground" />
            <input
              type="search"
              aria-label="Search reservations"
              placeholder="Search guest, ref, room..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground"
            />
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {STATUS_FILTERS.map((status) => (
              <button
                key={status}
                type="button"
                aria-pressed={statusFilter === status}
                onClick={() => onStatusFilterChange(status)}
                className={`filter-pill ${statusFilter === status ? 'filter-pill--active' : ''}`}
              >
                {status === 'all' ? 'All' : formatStatus(status)}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {PAYMENT_FILTERS.map((status) => (
              <button
                key={status}
                type="button"
                aria-pressed={paymentFilter === status}
                onClick={() => onPaymentFilterChange(status)}
                className={`filter-pill filter-pill--sm ${paymentFilter === status ? 'filter-pill--active' : ''}`}
              >
                {status === 'all' ? 'Any payment' : formatPaymentStatus(status as ReservationPaymentStatus)}
              </button>
            ))}
          </div>
        </div>

        {/* Mobile cards */}
        <div className="space-y-3 p-4 md:hidden">
          {filtered.length === 0 && pagination.totalItems === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No reservations match your filters.
            </p>
          ) : (
            displayReservations.map((res) => (
              <div
                key={res.id}
                className={`elevated-list-item flex gap-3 p-4 ${
                  selectedIds.has(res.id) ? 'ring-2 ring-primary/25' : ''
                }`}
              >
                <input
                  type="checkbox"
                  checked={selectedIds.has(res.id)}
                  onChange={() => toggleSelected(res.id)}
                  aria-label={`Select ${res.guestName}`}
                  className="mt-1 h-4 w-4 shrink-0 rounded border-border text-primary"
                />
                <button
                  type="button"
                  onClick={() => setSelectedId(res.id)}
                  className="min-w-0 flex-1 text-left"
                >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-foreground inline-flex flex-wrap items-center gap-2">
                      {res.guestName}
                      {res.guestDoNotDisturb && <GuestDndBadge compact />}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {res.bookingRef} · Room {res.roomNumber}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                </div>
                <p className="mt-2 text-sm text-muted-foreground">
                  {formatDate(res.checkInDate)} → {formatDate(res.checkOutDate)}
                  <span className="text-foreground"> · {res.numberOfNights}n</span>
                </p>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-2">
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusBadge(res.status)}`}
                    >
                      {formatStatus(res.status)}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-semibold ${paymentBadge(res.paymentStatus)}`}
                    >
                      {formatPaymentStatus(res.paymentStatus)}
                    </span>
                  </div>
                  <span className={`font-semibold text-foreground ${MONEY_CLASS}`}>{formatGhs(res.totalPrice)}</span>
                </div>
                </button>
              </div>
            ))
          )}
        </div>

        {/* Desktop table */}
        <div className="hidden overflow-x-auto md:block">
          <table className="data-table w-full text-sm">
            <thead>
              <tr>
                <th className="w-10 px-4 py-4">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAllFiltered}
                    aria-label="Select all visible reservations"
                    className="h-4 w-4 rounded border-border text-primary"
                  />
                </th>
                <th className="px-4 py-4 text-left font-semibold text-foreground">Guest</th>
                <th className="px-4 py-4 text-left font-semibold text-foreground">Reference</th>
                <th className="px-4 py-4 text-left font-semibold text-foreground">Room</th>
                <th className="px-4 py-4 text-left font-semibold text-foreground">Stay</th>
                <th className="px-4 py-4 text-left font-semibold text-foreground">Status</th>
                <th className="px-4 py-4 text-left font-semibold text-foreground">Payment</th>
                <th className="px-4 py-4 text-left font-semibold text-foreground">Source</th>
                <th className="px-4 py-4 text-right font-semibold text-foreground">Amount</th>
                <th className="w-10 px-4 py-4 text-center font-semibold text-foreground" />
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && pagination.totalItems === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center text-muted-foreground">
                    No reservations match your filters.
                  </td>
                </tr>
              ) : (
                displayReservations.map((res) => (
                  <tr
                    key={res.id}
                    className={`cursor-pointer ${
                      selectedId === res.id ? 'is-selected' : ''
                    } ${selectedIds.has(res.id) ? 'is-selected' : ''}`}
                    onClick={() => setSelectedId(res.id)}
                  >
                    <td className="px-4 py-4" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selectedIds.has(res.id)}
                        onChange={() => toggleSelected(res.id)}
                        aria-label={`Select ${res.guestName}`}
                        className="h-4 w-4 rounded border-border text-primary"
                      />
                    </td>
                    <td className="px-4 py-4">
                      <p className="font-semibold text-foreground inline-flex flex-wrap items-center gap-2">
                      {res.guestName}
                      {res.guestDoNotDisturb && <GuestDndBadge compact />}
                    </p>
                      {res.guestEmail && (
                        <p className="text-xs text-muted-foreground">{res.guestEmail}</p>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <p className="font-mono text-xs font-semibold text-[var(--brand-action)]">
                        {res.bookingRef}
                      </p>
                    </td>
                    <td className="px-4 py-4 font-medium text-foreground">{res.roomNumber}</td>
                    <td className="px-4 py-4">
                      <p className="text-foreground">
                        {formatDate(res.checkInDate)} → {formatDate(res.checkOutDate)}
                      </p>
                      <p className="text-xs text-muted-foreground">{res.numberOfNights} nights</p>
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`rounded-full px-3 py-1.5 text-xs font-semibold shadow-elevation-1 ${statusBadge(res.status)}`}
                      >
                        {formatStatus(res.status)}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`rounded-full px-3 py-1.5 text-xs font-semibold ${paymentBadge(res.paymentStatus)}`}
                      >
                        {formatPaymentStatus(res.paymentStatus)}
                      </span>
                      {res.balanceDue > 0 && (
                        <p className="mt-1 text-xs text-amber-700">₵{res.balanceDue} due</p>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <span
                        className={`rounded-full px-3 py-1.5 text-xs font-medium ${sourceBadge(res.source)}`}
                      >
                        {formatStatus(res.source)}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-right">
                      <p className="font-semibold text-foreground">₵{res.totalPrice}</p>
                    </td>
                    <td className="px-4 py-4 text-center">
                      <ChevronRight className="mx-auto h-4 w-4 text-muted-foreground" />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {pagination.totalItems > 0 && (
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

      {selected && (
        <ReservationDrawer
          reservation={selected}
          roomOptions={roomOptions}
          staffRole={staffRole}
          onlinePaymentsEnabled={onlinePaymentsEnabled}
          initialExtendStay={initialExtendStay && selected.id === openReservationId}
          initialExtendDate={selected.id === openReservationId ? initialExtendDate : undefined}
          guestRequestId={selected.id === openReservationId ? activeGuestRequestId : null}
          onClose={() => {
            setSelectedId(null)
            clearReservationDeepLink(true)
          }}
          onMutated={() => {
            setSelectedId(null)
            clearReservationDeepLink(true)
            router.refresh()
          }}
          onGuestRequestHandled={() => {
            setActiveGuestRequestId(null)
            clearReservationDeepLink(true)
          }}
          onCheckoutInvoice={openStayInvoice}
          checkOutTime={checkOutTime}
          timezone={timezone}
          vatMode={vatMode}
          taxRates={taxRates}
        />
      )}

      {checkoutInvoice && (
        <CheckoutInvoiceDialog
          invoiceId={checkoutInvoice.id}
          guestName={checkoutInvoice.guestName}
          initialInvoice={checkoutInvoice.preview}
          reservationId={checkoutInvoice.reservationId}
          mode={checkoutInvoice.mode}
          requireMinimumBeforeClose={checkoutInvoice.requireMinimumBeforeClose}
          vatMode={vatMode}
          taxRates={taxRates}
          onClose={() => {
            setCheckoutInvoice(null)
            setSelectedId(null)
            router.refresh()
          }}
          onSettled={() => {
            router.refresh()
          }}
        />
      )}

      {creating && (
        <ReservationFormModal
          roomOptions={roomOptions}
          occupancySpans={occupancySpans}
          staffRole={staffRole}
          initialFlowMode={initialNewFlow === 'check_in' ? 'check_in_now' : 'book_later'}
          onClose={() => setCreating(false)}
          onDone={() => {
            setCreating(false)
            router.refresh()
          }}
          onCheckoutInvoice={openStayInvoice}
          vatMode={vatMode}
          taxRates={taxRates}
        />
      )}
    </>
  )
}

function formatDate(value: string) {
  return new Date(value + 'T12:00:00').toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  })
}

function discountNeedsReason(type: DiscountType, reason: string) {
  return type !== 'none' && reason.trim().length < STAY_NOTE_MIN_LENGTH
}

function DiscountFields({
  type,
  value,
  reason,
  stayTotal,
  onTypeChange,
  onValueChange,
  onReasonChange,
}: {
  type: DiscountType
  value: string
  reason: string
  stayTotal: number
  onTypeChange: (type: DiscountType) => void
  onValueChange: (value: string) => void
  onReasonChange: (reason: string) => void
}) {
  const computed = computeDiscountAmount(stayTotal, type, Number(value || 0))
  return (
    <div className="space-y-2 rounded-xl surface-inset p-3">
      <p className="text-xs font-medium text-muted-foreground">Guest discount (before tax)</p>
      <div className="grid grid-cols-2 gap-2">
        <select
          value={type}
          onChange={(e) => onTypeChange(e.target.value as DiscountType)}
          className={APP_FIELD_CLASS}
        >
          <option value="none">No discount</option>
          <option value="percent">Percent %</option>
          <option value="fixed">Fixed ₵</option>
        </select>
        <input
          type="number"
          min={0}
          max={type === 'percent' ? 100 : undefined}
          step="0.01"
          disabled={type === 'none'}
          value={value}
          onChange={(e) => onValueChange(e.target.value)}
          placeholder={type === 'percent' ? 'e.g. 10' : 'e.g. 50'}
          className={APP_FIELD_CLASS}
        />
      </div>
      {type !== 'none' && (
        <>
          <input
            type="text"
            value={reason}
            onChange={(e) => onReasonChange(e.target.value)}
            placeholder="Reason (required)"
            maxLength={200}
            className={APP_FIELD_CLASS}
          />
          <p className="text-xs text-muted-foreground">
            Applies ₵{computed.toLocaleString()} off the stay base
            {stayTotal > 0 ? ` (of ₵${stayTotal.toLocaleString()})` : ''}.
          </p>
        </>
      )}
    </div>
  )
}

interface ReservationDrawerProps {
  reservation: Reservation
  roomOptions: RoomOption[]
  staffRole: UserRole
  onlinePaymentsEnabled?: boolean
  initialExtendStay?: boolean
  initialExtendDate?: string
  guestRequestId?: string | null
  onClose: () => void
  onMutated: () => void
  onCheckoutInvoice?: (
    invoiceId: string,
    guestName: string,
    preview?: InvoiceExportRow,
    options?: {
      reservationId?: string
      mode?: 'view' | 'collect'
      requireMinimumBeforeClose?: boolean
    },
  ) => void
  onGuestRequestHandled?: () => void
  checkOutTime?: string
  timezone?: string
  vatMode?: VatMode
  taxRates?: HotelTaxRates
}

const PAYMENT_METHODS: PaymentMethod[] = [
  'cash',
  'mtn_momo',
  'telecel_cash',
  'airteltigo',
  'visa',
  'mastercard',
  'bank_transfer',
]

function ReservationDrawer({
  reservation,
  roomOptions,
  staffRole,
  onlinePaymentsEnabled = false,
  initialExtendStay = false,
  initialExtendDate,
  guestRequestId,
  onClose,
  onMutated,
  onCheckoutInvoice,
  onGuestRequestHandled,
  checkOutTime = '11:00 AM',
  timezone = 'Africa/Accra',
  vatMode = 'exclusive',
  taxRates,
}: ReservationDrawerProps) {
  const checkoutLabel = checkoutTimingLabel({
    checkOutDate: reservation.checkOutDate,
    checkOutTime,
    timezone,
  })
  const confirmLabel = confirmCheckoutLabel({
    checkOutDate: reservation.checkOutDate,
    checkOutTime,
    timezone,
  })
  const earlyArrival = earlyCheckInQuote({
    bookedCheckIn: reservation.checkInDate,
    checkOut: reservation.checkOutDate,
    hotelToday: hotelTodayISO(timezone),
    rateType: reservation.rateType,
    nightlyRate: reservation.nightlyRate,
    weeklyRate: reservation.weeklyRate,
    monthlyRate: reservation.monthlyRate,
    annualRate: reservation.annualRate,
  })
  const lateArrival = lateCheckInQuote({
    bookedCheckIn: reservation.checkInDate,
    checkOut: reservation.checkOutDate,
    hotelToday: hotelTodayISO(timezone),
    rateType: reservation.rateType,
    nightlyRate: reservation.nightlyRate,
    weeklyRate: reservation.weeklyRate,
    monthlyRate: reservation.monthlyRate,
    annualRate: reservation.annualRate,
  })
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const [checkingOut, setCheckingOut] = useState(false)
  const [checkingIn, setCheckingIn] = useState(false)
  const [editing, setEditing] = useState(false)
  const [extending, setExtending] = useState(false)
  const [reducing, setReducing] = useState(false)
  const [moving, setMoving] = useState(false)
  const [emergencyMode, setEmergencyMode] = useState(false)
  const [emergencyReason, setEmergencyReason] = useState('')
  const [lateMode, setLateMode] = useState(false)
  const [lateReason, setLateReason] = useState('')
  const [lateUntil, setLateUntil] = useState('')
  const [noShowPrompt, setNoShowPrompt] = useState(false)
  const [noShowReason, setNoShowReason] = useState('')
  const [gapName, setGapName] = useState('')
  const [gapPhone, setGapPhone] = useState('')
  const [gapCheckOut, setGapCheckOut] = useState('')
  const [holdMode, setHoldMode] = useState<'start' | 'release' | null>(null)
  const [holdNote, setHoldNote] = useState('')
  const [voidDialog, setVoidDialog] = useState<'cancel' | 'no_show' | null>(null)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash')
  const [paymentAmountInput, setPaymentAmountInput] = useState('')
  const [recordingPayment, setRecordingPayment] = useState(false)
  const [earlyCheckout, setEarlyCheckout] = useState(false)
  const [checkoutPaymentAmount, setCheckoutPaymentAmount] = useState('')
  const [includeTax, setIncludeTax] = useState(false)
  const [phone, setPhone] = useState(reservation.guestPhone)
  const [email, setEmail] = useState(reservation.guestEmail)
  const idFields = useGuestIdDocumentFields({
    type: reservation.guestIdDocumentType ?? null,
    number: reservation.guestIdDocumentNumber ?? null,
    country: reservation.guestIdDocumentCountry ?? null,
  })
  const [guestName, setGuestName] = useState(reservation.guestName)
  const [editGuestName, setEditGuestName] = useState(reservation.guestName)
  const [editRoomId, setEditRoomId] = useState(reservation.roomId)
  const [editCheckIn, setEditCheckIn] = useState(reservation.checkInDate)
  const [editCheckOut, setEditCheckOut] = useState(reservation.checkOutDate)
  const [editChannel, setEditChannel] = useState<ReservationChannel>(reservation.channel)
  const [editRateType, setEditRateType] = useState<RateType>(reservation.rateType)
  const [editNightlyRate, setEditNightlyRate] = useState(String(reservation.nightlyRate))
  const [editWeeklyRate, setEditWeeklyRate] = useState(String(reservation.weeklyRate))
  const [editMonthlyRate, setEditMonthlyRate] = useState(String(reservation.monthlyRate))
  const [editAnnualRate, setEditAnnualRate] = useState(String(reservation.annualRate ?? 0))
  const [editDiscountType, setEditDiscountType] = useState<DiscountType>(
    reservation.discountType ?? 'none',
  )
  const [editDiscountValue, setEditDiscountValue] = useState(
    String(reservation.discountValue ?? 0),
  )
  const [editDiscountReason, setEditDiscountReason] = useState(
    reservation.discountReason ?? '',
  )
  const [issueDiscountType, setIssueDiscountType] = useState<DiscountType>(
    reservation.discountType ?? 'none',
  )
  const [issueDiscountValue, setIssueDiscountValue] = useState(
    String(reservation.discountValue ?? 0),
  )
  const [issueDiscountReason, setIssueDiscountReason] = useState(
    reservation.discountReason ?? '',
  )
  const [selectedGuestId, setSelectedGuestId] = useState<string | null>(
    reservation.guestId || null,
  )
  const [portalUrl, setPortalUrl] = useState<string | null>(null)
  const [portalPin, setPortalPin] = useState<string | null>(null)
  const [newCheckOut, setNewCheckOut] = useState(() => {
    if (initialExtendDate && initialExtendDate > reservation.checkOutDate) return initialExtendDate
    return addDaysISO(reservation.checkOutDate, 1)
  })
  const minExtendDate = addDaysISO(reservation.checkOutDate, 1)
  const [reduceCheckOut, setReduceCheckOut] = useState(() =>
    maxReduceCheckOut(reservation.checkOutDate),
  )
  const [pendingStayReduction, setPendingStayReduction] = useState<{
    eventId: string
    requestedCheckOut: string
    currentCheckOut: string
    requestedAt: string
    requestedByMe: boolean
  } | null>(null)
  const [rejectionMode, setRejectionMode] = useState(false)
  const [rejectionReason, setRejectionReason] = useState('')
  const [newRoomId, setNewRoomId] = useState(reservation.roomId)
  const [billToSameAsGuest, setBillToSameAsGuest] = useState(
    !reservation.invoiceBillToName?.trim(),
  )
  const [billToName, setBillToName] = useState(reservation.invoiceBillToName ?? '')

  useEffect(() => {
    const existing = reservation.invoiceBillToName?.trim() || ''
    setBillToSameAsGuest(!existing)
    setBillToName(existing)
  }, [reservation.id, reservation.invoiceBillToName])

  useEffect(() => {
    let active = true
    void getPendingStayReductionRequest(reservation.id).then((result) => {
      if (active && result.success) setPendingStayReduction(result.data ?? null)
    })
    return () => {
      active = false
    }
  }, [reservation.id])

  useEffect(() => {
    if (initialExtendStay) {
      setNewCheckOut((current) =>
        current > reservation.checkOutDate ? current : minExtendDate,
      )
      setExtending(true)
    }
  }, [initialExtendStay, minExtendDate, reservation.checkOutDate])

  function openExtendPanel() {
    setReducing(false)
    setNewCheckOut((current) => (current > reservation.checkOutDate ? current : minExtendDate))
    setExtending(true)
  }

  function openReducePanel() {
    setExtending(false)
    setEmergencyMode(false)
    setReduceCheckOut(maxReduceCheckOut(reservation.checkOutDate))
    setReducing(true)
  }

  function openEmergencyPanel() {
    setCheckingOut(false)
    setExtending(false)
    setReducing(false)
    setMoving(false)
    setHoldMode(null)
    setGapName('')
    setGapPhone('')
    setGapCheckOut(defaultEmergencyGapCheckOut(today))
    setEmergencyReason('')
    setEmergencyMode(true)
  }

  function submitEmergencyCheckout() {
    setError(null)
    startTransition(async () => {
      const result = await emergencyCheckoutReservation({
        reservationId: reservation.id,
        gapName,
        gapPhone,
        gapCheckOut: gapCheckOut || undefined,
        paymentMethod,
        includeTax,
        reason: emergencyReason.trim(),
        ...idFields.payload,
      })
      if (!result.success) {
        setError(result.error ?? 'Emergency checkout failed.')
        toast.error(result.error ?? 'Emergency checkout failed.')
        return
      }
      toast.success('Emergency checkout done — gap guest is in-house. Collect gap stay payment when ready.')
      setEmergencyMode(false)
      onMutated()
      onClose()
    })
  }

  function run(
    action: () => Promise<{
      success: boolean
      error?: string
      invoiceId?: string
      invoicePreview?: InvoiceExportRow
    }>,
    onSuccess?: () => void,
  ) {
    setError(null)
    startTransition(async () => {
      const result = await action()
      if (result.success) {
        if (result.invoiceId && onCheckoutInvoice) {
          toast.success('Checked out')
          setCheckingOut(false)
          onCheckoutInvoice(result.invoiceId, reservation.guestName, result.invoicePreview, {
            reservationId: reservation.id,
            mode: 'view',
          })
        } else {
          toast.success('Saved')
          if (onSuccess) onSuccess()
          else onMutated()
        }
      } else {
        setError(result.error ?? 'Something went wrong.')
        toast.error(result.error ?? 'Something went wrong.')
      }
    })
  }

  function submitExtension() {
    setError(null)
    startTransition(async () => {
      const result = await extendStay(reservation.id, newCheckOut)
      if (!result.success) {
        setError(result.error ?? 'Something went wrong.')
        toast.error(result.error ?? 'Something went wrong.')
        return
      }

      const collect = shouldCollectAfterStayExtension({
        invoiceId: result.data?.invoiceId,
        balanceDue: result.data?.balanceDue ?? 0,
        invoiceError: result.data?.invoiceError,
      })

      setExtending(false)

      if (result.data?.invoiceError) {
        toast.error(`Stay extended, but invoice failed: ${result.data.invoiceError}`)
        onMutated()
        if (guestRequestId) onGuestRequestHandled?.()
        return
      }

      if (collect && result.data?.invoiceId && onCheckoutInvoice) {
        toast.success(
          guestRequestId
            ? 'Stay extended. Collect the extra nights, then mark the guest request completed.'
            : 'Stay extended — collect extra nights at the desk.',
        )
        onCheckoutInvoice(result.data.invoiceId, reservation.guestName, result.data.invoicePreview, {
          reservationId: reservation.id,
          mode: 'collect',
          requireMinimumBeforeClose: staffRole === 'receptionist',
        })
        onMutated()
        if (guestRequestId) onGuestRequestHandled?.()
        return
      }

      toast.success(
        guestRequestId
          ? 'Stay extended. Mark the guest request as completed.'
          : 'Stay extended.',
      )
      onMutated()
      if (guestRequestId) onGuestRequestHandled?.()
    })
  }

  function submitReduction() {
    setError(null)
    startTransition(async () => {
      if (staffRole === 'receptionist') {
        const requested = await requestStayReduction(reservation.id, reduceCheckOut)
        if (!requested.success) {
          setError(requested.error ?? 'Could not submit the request.')
          toast.error(requested.error ?? 'Could not submit the request.')
          return
        }
        setReducing(false)
        toast.success('Manager approval requested. The stay and bill are unchanged until approval.')
        setPendingStayReduction({
          eventId: requested.data!.requestEventId,
          requestedCheckOut: reduceCheckOut,
          currentCheckOut: reservation.checkOutDate,
          requestedAt: new Date().toISOString(),
          requestedByMe: true,
        })
        onMutated()
        return
      }

      const result = await reduceStay(reservation.id, reduceCheckOut)
      if (!result.success) {
        setError(result.error ?? 'Something went wrong.')
        toast.error(result.error ?? 'Something went wrong.')
        return
      }

      setReducing(false)

      if (result.data?.invoiceError) {
        toast.error(`Stay shortened, but invoice failed: ${result.data.invoiceError}`)
        onMutated()
        return
      }

      const credit = result.data?.creditAmount ?? 0
      if (credit > 0.009) {
        toast.success(
          `Stay shortened. ₵${credit.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} credit remains — refunds are owner-only.`,
        )
      } else {
        toast.success('Stay shortened.')
      }
      onMutated()
    })
  }

  function approvePendingReduction() {
    if (!pendingStayReduction) return
    setError(null)
    startTransition(async () => {
      const result = await approveStayReductionRequest(reservation.id, pendingStayReduction.eventId)
      if (!result.success) {
        setError(result.error ?? 'Could not approve the request.')
        toast.error(result.error ?? 'Could not approve the request.')
        return
      }
      setPendingStayReduction(null)
      setRejectionMode(false)
      const credit = result.data?.creditAmount ?? 0
      toast.success(
        credit > 0.009
          ? `Stay shortened. ₵${credit.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} credit remains.`
          : 'Stay-shortening request approved.',
      )
      onMutated()
    })
  }

  function rejectPendingReduction() {
    if (!pendingStayReduction) return
    setError(null)
    startTransition(async () => {
      const result = await rejectStayReductionRequest(
        reservation.id,
        pendingStayReduction.eventId,
        rejectionReason,
      )
      if (!result.success) {
        setError(result.error ?? 'Could not reject the request.')
        toast.error(result.error ?? 'Could not reject the request.')
        return
      }
      setPendingStayReduction(null)
      setRejectionMode(false)
      setRejectionReason('')
      toast.success('Stay-shortening request rejected.')
      onMutated()
    })
  }

  function cancelPendingReduction() {
    if (!pendingStayReduction) return
    setError(null)
    startTransition(async () => {
      const result = await cancelStayReductionRequest(reservation.id, pendingStayReduction.eventId)
      if (!result.success) {
        setError(result.error ?? 'Could not cancel the request.')
        toast.error(result.error ?? 'Could not cancel the request.')
        return
      }
      setPendingStayReduction(null)
      toast.success('Stay-shortening request cancelled.')
      onMutated()
    })
  }

  function submitReleaseHold() {
    setError(null)
    startTransition(async () => {
      const result = await releaseDisputeHold(reservation.id, holdNote)
      if (!result.success) {
        setError(result.error ?? 'Could not release hold.')
        toast.error(result.error ?? 'Could not release hold.')
        return
      }
      toast.success('Dispute hold released')
      setHoldMode(null)
      setHoldNote('')
      onMutated()
    })
  }

  function submitStartHold() {
    setError(null)
    startTransition(async () => {
      const result = await beginDisputeHold(reservation.id, holdNote)
      if (!result.success) {
        setError(result.error ?? 'Could not start hold.')
        toast.error(result.error ?? 'Could not start hold.')
        return
      }
      toast.success('Dispute hold started')
      setHoldMode(null)
      setHoldNote('')
      onMutated()
    })
  }

  const balance = reservation.balanceDue
  const stayInvoiceRows = reservation.stayInvoices ?? []
  const splitBills = stayInvoiceRows.length > 1
  const taxableStay = Math.max(
    0,
    reservation.totalPrice -
      (canApplyGuestDiscount(staffRole)
        ? computeDiscountAmount(
            reservation.totalPrice,
            issueDiscountType,
            Number(issueDiscountValue || 0),
          )
        : (reservation.discountAmount ?? 0)),
  )
  const taxPreviewAmount = splitBills ? balance : taxableStay
  const hasStayInvoice = stayInvoiceRows.length > 0 || Boolean(reservation.invoiceId)
  const hasCollectedDeposit = reservation.paidAmount > 0.009
  const canRefundDeposit = staffRole === 'owner'
  const canDiscount = canApplyGuestDiscount(staffRole)
  const canRecordPayment =
    (reservation.status === 'confirmed' ||
      reservation.status === 'pre_arrival' ||
      reservation.status === 'checked_in' ||
      reservation.status === 'provisional') &&
    balance > 0 &&
    !reservation.invoiceId
  const canMarkChannelPrepaid =
    canRecordPayment &&
    (reservation.channel === 'airbnb' || reservation.channel === 'booking_com')
  const today = new Date().toISOString().slice(0, 10)
  const canNoShow =
    (reservation.status === 'confirmed' || reservation.status === 'pre_arrival') &&
    reservation.checkInDate <= today
  const canCancel = canCancelReservationStatus(reservation.status)
  const canEdit = canUpdateReservationFields(reservation.status)
  const canCheckInNow =
    canCheckIn(reservation.status) &&
    (reservation.status !== 'no_show' || Boolean(lateArrival))
  const canExtendNow = canExtendStay(reservation.status)
  const canReduceNow = canReduceStay(
    reservation.status,
    reservation.checkOutDate,
    today,
    reservation.checkInDate,
  )
  const minReduceDate = minReduceCheckOut(today, reservation.checkInDate)
  const maxReduceDate = maxReduceCheckOut(reservation.checkOutDate)
  const lifecycleActions = getAvailableActions(reservation.status, staffRole)
  const canMoveNow = canMoveStayRoom(reservation.status)
  const canDisputeHold = lifecycleActions.includes('dispute_hold')
  const canReleaseHold = lifecycleActions.includes('release_dispute_hold')
  const canCheckoutFromHold = lifecycleActions.includes('begin_checkout')
  const canWalkoutFromHold = lifecycleActions.includes('record_walkout')
  const canReleaseNoShowRoom =
    lifecycleActions.includes('release_no_show_room') && Boolean(reservation.roomHeldUntil)
  const canEmergencyCheckout =
    (staffRole === 'owner' || staffRole === 'manager') &&
    (reservation.status === 'checked_in' ||
      reservation.status === 'overstay' ||
      reservation.status === 'checkout_in_progress' ||
      reservation.status === 'dispute_hold')
  const gapMinOut = defaultEmergencyGapCheckOut(today)
  const gapMaxOut = maxEmergencyGapCheckOut(today)
  const editDatesValid = editCheckOut > editCheckIn
  const editNights = Math.max(
    1,
    Math.round(
      (new Date(editCheckOut + 'T00:00:00').getTime() -
        new Date(editCheckIn + 'T00:00:00').getTime()) /
        (24 * 60 * 60 * 1000),
    ),
  )
  const editTotal = previewStayTotal(
    editRateType,
    editCheckIn,
    editCheckOut,
    Number(editNightlyRate || 0),
    Number(editMonthlyRate || 0),
    Number(editWeeklyRate || 0),
    Number(editAnnualRate || 0),
  )

  function openStayCollectFlow() {
    if (!onCheckoutInvoice) return
    setError(null)
    startTransition(async () => {
      const requireMinimum = staffRole === 'receptionist'
      if (reservation.invoiceId && balance <= 0.009) {
        onCheckoutInvoice(reservation.invoiceId, reservation.guestName, undefined, {
          reservationId: reservation.id,
          mode: 'view',
        })
        return
      }

      let invoiceId = reservation.invoiceId
      let preview: InvoiceExportRow | undefined

      if (!invoiceId) {
        const result = await issueStayInvoice({
          reservationId: reservation.id,
          paymentMethod,
          markAsPaid: false,
          includeTax,
          billToSameAsGuest,
          billToName: billToSameAsGuest ? undefined : billToName,
          ...(canDiscount
            ? {
                discountType: issueDiscountType,
                discountValue: Number(issueDiscountValue || 0),
                discountReason: issueDiscountReason,
              }
            : {}),
        })
        if (!result.success) {
          setError(result.error)
          toast.error(result.error)
          return
        }
        invoiceId = result.invoiceId
        preview = result.invoicePreview
        onMutated()
      }

      onCheckoutInvoice(invoiceId!, reservation.guestName, preview, {
        reservationId: reservation.id,
        mode: 'collect',
        requireMinimumBeforeClose: requireMinimum,
      })
    })
  }

  useEffect(() => {
    if (checkingOut && balance > 0) {
      setCheckoutPaymentAmount(balance.toFixed(2))
    }
  }, [checkingOut, balance])

  return (
    <CenteredModal
      open
      onClose={onClose}
      className="max-w-md overflow-hidden p-0"
      panelClassName="p-0"
      aria-label="Reservation details"
    >
      <div className="flex max-h-[90dvh] flex-col overflow-hidden bg-white">
        <div className="gradient-primary shrink-0 px-6 py-5 text-white">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-mono text-xs font-medium text-white/70">{reservation.bookingRef}</p>
              <h3 className="mt-1 text-xl font-bold inline-flex flex-wrap items-center gap-2">
                {reservation.guestName}
                {reservation.guestDoNotDisturb && <GuestDndBadge />}
              </h3>
              <p className="mt-1 text-sm text-white/80">Room {reservation.roomNumber}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/80"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold ${statusBadge(reservation.status)}`}
            >
              {formatStatus(reservation.status)}
            </span>
            <span
              className={`rounded-full px-3 py-1 text-xs font-medium ${sourceBadge(reservation.source)}`}
            >
              {formatStatus(reservation.source)}
            </span>
            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold ${paymentBadge(reservation.paymentStatus)}`}
            >
              {formatPaymentStatus(reservation.paymentStatus)}
            </span>
          </div>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-6">
          <div className="grid grid-cols-2 gap-3">
            <div className="surface-inset rounded-xl p-3">
              <p className="text-xs font-medium text-muted-foreground">
                Check-in
              </p>
              <p className="mt-1 text-sm font-semibold text-foreground">
                {new Date(reservation.checkInDate + 'T12:00:00').toLocaleDateString('en-US', {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                })}
              </p>
            </div>
            <div className="surface-inset rounded-xl p-3">
              <p className="text-xs font-medium text-muted-foreground">
                Check-out
              </p>
              <p className="mt-1 text-sm font-semibold text-foreground">
                {new Date(reservation.checkOutDate + 'T12:00:00').toLocaleDateString('en-US', {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                })}
              </p>
            </div>
          </div>

          <div className="surface-inset rounded-xl p-4">
            <p className="mb-3 text-xs font-medium text-muted-foreground">Payment</p>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">
                  {rateTypeLabel(reservation.rateType)} · {reservation.numberOfNights}n
                </span>
                <span className="font-bold text-foreground">₵{reservation.totalPrice}</span>
              </div>
              {reservation.folioSubtotal > 0 && !hasStayInvoice && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Folio (unbilled)</span>
                  <span className="font-semibold text-foreground">₵{reservation.folioSubtotal}</span>
                </div>
              )}
              {hasStayInvoice && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    {stayInvoiceRows.length > 1 ? 'Stay total (informational)' : 'Stay invoice total'}
                  </span>
                  <span className="font-bold text-foreground">₵{reservation.estimatedTotal}</span>
                </div>
              )}
              {!hasStayInvoice &&
                (reservation.folioSubtotal > 0 || (reservation.discountAmount ?? 0) > 0) && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Estimated total</span>
                  <span className="font-bold text-foreground">₵{reservation.estimatedTotal}</span>
                </div>
              )}
              {(reservation.discountAmount ?? 0) > 0 && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    {reservation.discountReason
                      ? `Discount — ${reservation.discountReason}`
                      : 'Discount'}
                  </span>
                  <span className="font-semibold text-foreground">
                    -₵{reservation.discountAmount}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted-foreground">Paid</span>
                <span className="font-semibold text-foreground">₵{reservation.paidAmount}</span>
              </div>
              {balance > 0 && (
                <div className="flex justify-between border-t border-[#E9ECEF] pt-2">
                  <span className="font-medium text-amber-800">Outstanding</span>
                  <span className="font-bold text-amber-800">₵{balance}</span>
                </div>
              )}
              {reservation.paymentMethod && (
                <p className="pt-1 text-xs text-muted-foreground">
                  Method: {PAYMENT_METHOD_LABELS[reservation.paymentMethod]}
                </p>
              )}
            </div>

            <div className="mt-3">
              {staffRole !== 'receptionist' && (
              <StayHistorySplitPanel
                reservationId={reservation.id}
                onSplit={(invoiceId) => {
                  onMutated()
                  if (onCheckoutInvoice) {
                    onCheckoutInvoice(invoiceId, reservation.guestName, undefined, {
                      reservationId: reservation.id,
                      mode: reservation.balanceDue > 0.009 ? 'collect' : 'view',
                    })
                  }
                }}
              />
              )}
            </div>

            {(reservation.status === 'confirmed' ||
              reservation.status === 'pre_arrival' ||
              reservation.status === 'provisional' ||
              reservation.status === 'checked_in' ||
              reservation.status === 'overstay' ||
              reservation.status === 'checkout_in_progress') && (
              <div className="mt-4 flex flex-col gap-2">
                {canDiscount && (
                  <DiscountFields
                    type={issueDiscountType}
                    value={issueDiscountValue}
                    reason={issueDiscountReason}
                    stayTotal={reservation.totalPrice}
                    onTypeChange={setIssueDiscountType}
                    onValueChange={setIssueDiscountValue}
                    onReasonChange={setIssueDiscountReason}
                  />
                )}
                <label className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    checked={includeTax}
                    onChange={(e) => setIncludeTax(e.target.checked)}
                  />
                  Include Ghana tax
                </label>
                <TaxPreviewLines
                  amount={taxPreviewAmount}
                  includeTax={includeTax}
                  vatMode={vatMode}
                  taxRates={taxRates}
                  splitBills={splitBills}
                />
                <BillToFields
                  guestName={reservation.guestName}
                  sameAsGuest={billToSameAsGuest}
                  onSameAsGuestChange={setBillToSameAsGuest}
                  billToName={billToName}
                  onBillToNameChange={setBillToName}
                />
                {stayInvoiceRows.length > 0 && onCheckoutInvoice && (
                  <StayInvoicesList
                    invoices={stayInvoiceRows}
                    onView={(invoiceId, invoiceMode) =>
                      onCheckoutInvoice(invoiceId, reservation.guestName, undefined, {
                        reservationId: reservation.id,
                        mode: invoiceMode,
                        requireMinimumBeforeClose:
                          invoiceMode === 'collect' && staffRole === 'receptionist',
                      })
                    }
                  />
                )}
                <button
                  type="button"
                  disabled={
                    pending ||
                    (!billToSameAsGuest && billToName.trim().length < 2) ||
                    (canDiscount && discountNeedsReason(issueDiscountType, issueDiscountReason))
                  }
                  onClick={openStayCollectFlow}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-white py-2.5 text-sm font-semibold text-foreground shadow-elevation-1 transition-all hover:shadow-elevation-2 disabled:opacity-50"
                >
                  <Receipt className="h-4 w-4" />
                  {pending
                    ? 'Opening…'
                    : reservation.invoiceId
                      ? balance > 0.009
                        ? 'Collect payment'
                        : 'View invoice'
                      : reservation.status === 'checked_in' ||
                          reservation.status === 'overstay' ||
                          reservation.status === 'checkout_in_progress'
                        ? 'Issue invoice & collect'
                        : 'Collect payment before check-in'}
                </button>
              </div>
            )}

            {canRecordPayment && !recordingPayment && (
              <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => setRecordingPayment(true)}
                  className="flex-1 rounded-xl bg-white py-2.5 text-sm font-semibold text-foreground shadow-elevation-1 transition-all hover:shadow-elevation-2 disabled:opacity-50"
                >
                  Record payment
                </button>
                {canMarkChannelPrepaid && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() =>
                      run(() =>
                        markChannelPrepaid({
                          reservationId: reservation.id,
                          paymentMethod: 'bank_transfer',
                        }),
                      )
                    }
                    className="flex-1 rounded-xl bg-[var(--brand-action)]/10 py-2.5 text-sm font-semibold text-[var(--brand-action)] transition-all hover:bg-[var(--brand-action)]/15 disabled:opacity-50"
                  >
                    Channel prepaid
                  </button>
                )}
              </div>
            )}

            {canRecordPayment && recordingPayment && (
              <div className="mt-4 space-y-3 border-t border-[#E9ECEF] pt-4">
                <FormField label={`Amount (max ₵${balance})`}>
                  <input
                    type="number"
                    min={0.01}
                    max={balance}
                    step={0.01}
                    value={paymentAmountInput}
                    onChange={(e) => setPaymentAmountInput(e.target.value)}
                    className={APP_FIELD_CLASS}
                    placeholder="0.00"
                  />
                </FormField>
                <FormField label="Payment method">
                  <select
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                    className={APP_FIELD_CLASS}
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {PAYMENT_METHOD_LABELS[m]}
                      </option>
                    ))}
                  </select>
                </FormField>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => {
                      setRecordingPayment(false)
                      setPaymentAmountInput('')
                    }}
                    className="flex-1 rounded-xl bg-secondary py-2.5 text-sm font-semibold text-foreground"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={pending || !paymentAmountInput || Number(paymentAmountInput) <= 0}
                    onClick={() =>
                      run(
                        () =>
                          recordReservationPayment({
                            reservationId: reservation.id,
                            amount: Number(paymentAmountInput),
                            paymentMethod,
                          }),
                        () => {
                          setRecordingPayment(false)
                          setPaymentAmountInput('')
                        },
                      )
                    }
                    className="flex-1 rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                  >
                    Save payment
                  </button>
                </div>
                {onlinePaymentsEnabled && (
                  <button
                    type="button"
                    disabled={pending || !paymentAmountInput || Number(paymentAmountInput) <= 0}
                    onClick={() => {
                      setError(null)
                      startTransition(async () => {
                        const result = await initiateStaffDepositPayment({
                          reservationId: reservation.id,
                          amount: Number(paymentAmountInput),
                        })
                        if (!result.success) {
                          setError(result.error)
                          toast.error(result.error)
                          return
                        }
                        window.open(
                          result.data.authorizationUrl,
                          '_blank',
                          'noopener,noreferrer',
                        )
                        toast.success(
                          result.data.reused
                            ? 'Reopened existing payment checkout'
                            : 'Payment checkout link ready — complete on the guest device',
                        )
                        setRecordingPayment(false)
                        setPaymentAmountInput('')
                      })
                    }}
                    className="w-full rounded-xl border border-primary bg-primary/5 py-2.5 text-sm font-semibold text-primary disabled:opacity-50"
                  >
                    Pay online
                  </button>
                )}
              </div>
            )}
          </div>

          {portalUrl && (
            <PortalLinkPanel
              loginUrl={portalUrl}
              portalPin={portalPin}
              guestName={reservation.guestName}
              guestPhone={phone || reservation.guestPhone}
              roomNumber={reservation.roomNumber}
            />
          )}

          {error && (
            <p className="rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</p>
          )}

          {reservation.status !== 'checked_out' &&
            reservation.status !== 'post_stay' &&
            reservation.status !== 'archived' &&
            reservation.status !== 'cancelled' &&
            reservation.status !== 'released' && (
            <div className="space-y-2">
              {canEdit && !checkingIn && !editing && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => setEditing(true)}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-white py-3 text-sm font-semibold text-foreground shadow-elevation-1 transition-all hover:shadow-elevation-2 disabled:opacity-50"
                >
                  <Pencil className="h-4 w-4" />
                  Edit reservation
                </button>
              )}

              {canEdit && editing && (
                <div className="space-y-3 rounded-xl surface-inset p-4">
                  <p className="text-sm font-semibold text-foreground">Edit reservation</p>
                  <FormField label="Guest name">
                    <input
                      value={editGuestName}
                      onChange={(e) => setEditGuestName(e.target.value)}
                      className={APP_FIELD_CLASS}
                    />
                  </FormField>
                  <FormField label="Room">
                    <select
                      value={editRoomId}
                      onChange={(e) => {
                        const nextId = e.target.value
                        setEditRoomId(nextId)
                        const room = roomOptions.find((r) => r.id === nextId)
                        if (room) {
                          setEditNightlyRate(String(room.nightlyRate))
                          setEditWeeklyRate(String(room.weeklyRate))
                          setEditMonthlyRate(String(room.monthlyRate))
                          setEditAnnualRate(String(room.annualRate ?? 0))
                        }
                      }}
                      className={APP_FIELD_CLASS}
                    >
                      {roomOptions.map((r) => (
                        <option key={r.id} value={r.id}>
                          Room {r.number}
                          {roomSellBlockLabel(r.status) ? ` · ${roomSellBlockLabel(r.status)}` : ''}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <div className="grid grid-cols-2 gap-3">
                    <FormField label="Check-in">
                      <input
                        type="date"
                        value={editCheckIn}
                        onChange={(e) => setEditCheckIn(e.target.value)}
                        className={APP_FIELD_CLASS}
                      />
                    </FormField>
                    <FormField label="Check-out">
                      <input
                        type="date"
                        value={editCheckOut}
                        onChange={(e) => setEditCheckOut(e.target.value)}
                        className={APP_FIELD_CLASS}
                      />
                    </FormField>
                  </div>
                  <FormField label="Channel">
                    <select
                      value={editChannel}
                      onChange={(e) => setEditChannel(e.target.value as ReservationChannel)}
                      className={APP_FIELD_CLASS}
                    >
                      {(
                        editChannel === 'emergency_gap'
                          ? (Object.keys(CHANNEL_LABELS) as ReservationChannel[])
                          : BOOKABLE_CHANNELS
                      ).map((c) => (
                        <option key={c} value={c}>{CHANNEL_LABELS[c]}</option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Rate type">
                    <select
                      value={editRateType}
                      onChange={(e) => setEditRateType(e.target.value as RateType)}
                      className={APP_FIELD_CLASS}
                    >
                      <option value="nightly">Nightly</option>
                      <option value="weekly">Weekly (prorated)</option>
                      <option value="monthly">Monthly (prorated)</option>
              <option value="annual">Annual</option>
                    </select>
                  </FormField>
                  {editRateType === 'nightly' ? (
                    <FormField label="Nightly rate (₵)">
                      <input
                        type="number"
                        min={0}
                        value={editNightlyRate}
                        onChange={(e) => setEditNightlyRate(e.target.value)}
                        className={APP_FIELD_CLASS}
                      />
                    </FormField>
                  ) : editRateType === 'weekly' ? (
                    <FormField label="Weekly rate (₵)">
                      <input
                        type="number"
                        min={0}
                        value={editWeeklyRate}
                        onChange={(e) => setEditWeeklyRate(e.target.value)}
                        className={APP_FIELD_CLASS}
                      />
                    </FormField>
                  ) : editRateType === 'monthly' ? (
                    <FormField label="Monthly rate (₵)">
                      <input
                        type="number"
                        min={0}
                        value={editMonthlyRate}
                        onChange={(e) => setEditMonthlyRate(e.target.value)}
                        className={APP_FIELD_CLASS}
                      />
                    </FormField>
                  ) : (
                    <FormField label="Annual rate (₵)">
                      <input
                        type="number"
                        min={0}
                        value={editAnnualRate}
                        onChange={(e) => setEditAnnualRate(e.target.value)}
                        className={APP_FIELD_CLASS}
                      />
                    </FormField>
                  )}
                  {canDiscount && (
                    <DiscountFields
                      type={editDiscountType}
                      value={editDiscountValue}
                      reason={editDiscountReason}
                      stayTotal={editTotal ?? 0}
                      onTypeChange={setEditDiscountType}
                      onValueChange={setEditDiscountValue}
                      onReasonChange={setEditDiscountReason}
                    />
                  )}
                  <div className="flex items-center justify-between rounded-xl bg-white px-3 py-2 text-sm shadow-elevation-1">
                    <span className="text-muted-foreground">{editNights} nights</span>
                    <span className="font-bold">
                      {editTotal == null
                        ? ANNUAL_PERIOD_MESSAGE
                        : `₵${Math.max(
                            0,
                            editTotal -
                              (canDiscount
                                ? computeDiscountAmount(
                                    editTotal,
                                    editDiscountType,
                                    Number(editDiscountValue || 0),
                                  )
                                : Number(reservation.discountAmount ?? 0)),
                          ).toLocaleString()}`}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => setEditing(false)}
                      className="flex-1 rounded-xl bg-white py-2.5 text-sm font-semibold shadow-elevation-1"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={
                        pending ||
                        !editDatesValid ||
                        !editGuestName.trim() ||
                        (editRateType === 'weekly' && Number(editWeeklyRate) <= 0) ||
                        (editRateType === 'monthly' && Number(editMonthlyRate) <= 0) ||
                        (editRateType === 'annual' && Number(editAnnualRate) <= 0) ||
                        (canDiscount && discountNeedsReason(editDiscountType, editDiscountReason))
                      }
                      onClick={() =>
                        run(
                          () =>
                            updateReservation(reservation.id, {
                              guestName: editGuestName,
                              roomId: editRoomId,
                              checkIn: editCheckIn,
                              checkOut: editCheckOut,
                              channel: editChannel,
                              rateType: editRateType,
                              nightlyRate: Number(editNightlyRate || 0),
                              weeklyRate: Number(editWeeklyRate || 0),
                              monthlyRate: Number(editMonthlyRate || 0),
                              annualRate: Number(editAnnualRate || 0),
                              ...(canDiscount
                                ? {
                                    discountType: editDiscountType,
                                    discountValue: Number(editDiscountValue || 0),
                                    discountReason: editDiscountReason,
                                  }
                                : {}),
                            }),
                          () => {
                            setEditing(false)
                            onMutated()
                          },
                        )
                      }
                      className="flex-[2] rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground"
                    >
                      {pending ? 'Saving…' : 'Save changes'}
                    </button>
                  </div>
                </div>
              )}

              {canCheckInNow && !checkingIn && !editing && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => setCheckingIn(true)}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#D4A62E] py-3 text-sm font-semibold text-gray-900 shadow-elevation-1 transition-all hover:shadow-elevation-2 disabled:opacity-50"
                >
                  <LogIn className="h-4 w-4" />
                  Check in guest
                </button>
              )}

              {canCheckInNow && checkingIn && (
                <div className="space-y-3 rounded-xl surface-inset p-4">
                  <p className="text-sm font-semibold text-foreground">Guest check-in</p>
                  <FormField label="Guest name">
                    <input value={guestName} onChange={(e) => {
                      setGuestName(e.target.value)
                      setSelectedGuestId(null)
                    }} className={APP_FIELD_CLASS} />
                  </FormField>
                  <FormField label="Phone (required)">
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+233 XX XXX XXXX"
                      className={APP_FIELD_CLASS}
                    />
                  </FormField>
                  <FormField label="Email (optional)">
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className={APP_FIELD_CLASS}
                    />
                  </FormField>
                  <GuestIdDocumentFields
                    state={idFields.state}
                    onChange={idFields.setState}
                    allowNone
                  />
                  <GuestSearchField
                    label="Find returning guest"
                    selectedGuestId={selectedGuestId}
                    onSelectGuest={(g) => {
                      if (g) {
                        setSelectedGuestId(g.id)
                        setGuestName(g.name)
                        setPhone(g.phone ?? '')
                        setEmail(g.email ?? '')
                        idFields.applyDocument(guestSearchMatchIdDocument(g))
                      } else {
                        setSelectedGuestId(null)
                      }
                    }}
                  />
                  <label className="flex items-start gap-2 text-sm text-foreground">
                    <input
                      type="checkbox"
                      checked={includeTax}
                      onChange={(e) => setIncludeTax(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      Include Ghana tax on stay invoice
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        Optional — VAT &amp; GRA levies. Leave unchecked for an untaxed invoice.
                      </span>
                    </span>
                  </label>
                  <TaxPreviewLines
                    amount={Math.max(
                      0,
                      taxPreviewAmount +
                        (earlyArrival?.addedAmount ?? 0) -
                        (lateArrival?.removedAmount ?? 0),
                    )}
                    includeTax={includeTax}
                    vatMode={vatMode}
                    taxRates={taxRates}
                    splitBills={splitBills}
                  />
                  <BillToFields
                    guestName={guestName}
                    sameAsGuest={billToSameAsGuest}
                    onSameAsGuestChange={setBillToSameAsGuest}
                    billToName={billToName}
                    onBillToNameChange={setBillToName}
                  />
                  {earlyArrival && (
                    <p className="text-sm text-foreground">
                      This guest is early. The stay starts today ({earlyArrival.effectiveCheckIn}
                      ), adding {earlyArrival.extraNights} night
                      {earlyArrival.extraNights === 1 ? '' : 's'} ({formatGhs(earlyArrival.addedAmount)}
                      ). Check-out stays {reservation.checkOutDate}. The previous guest must already be checked out.
                    </p>
                  )}
                  {lateArrival && (
                    <p className="text-sm text-foreground">
                      This guest is late. The stay starts today ({lateArrival.effectiveCheckIn}
                      ), dropping {lateArrival.droppedNights} night
                      {lateArrival.droppedNights === 1 ? '' : 's'} ({formatGhs(lateArrival.removedAmount)}
                      ). Check-out stays {reservation.checkOutDate}. Extra already collected stays as credit.
                    </p>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => setCheckingIn(false)}
                      className="flex-1 rounded-xl bg-white py-2.5 text-sm font-semibold text-muted-foreground shadow-elevation-1"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      disabled={pending || !phone.trim() || !guestName.trim() || (!billToSameAsGuest && billToName.trim().length < 2)}
                      onClick={() => {
                        setError(null)
                        startTransition(async () => {
                          const result = await checkInStay(reservation.id, {
                            phone,
                            email,
                            guestId: selectedGuestId ?? undefined,
                            guestName,
                            ...idFields.payload,
                            includeTax,
                            billToSameAsGuest,
                            billToName: billToSameAsGuest ? undefined : billToName,
                          })
                          if (result.success && result.data) {
                            setPortalUrl(result.data.loginUrl)
                            setPortalPin(result.data.portalPin)
                            setCheckingIn(false)
                            if (result.data.invoiceError) {
                              toast.error(
                                `Checked in, but invoice failed: ${result.data.invoiceError}`,
                              )
                              onMutated()
                            } else if (result.data.invoiceId && onCheckoutInvoice) {
                              toast.success('Checked in — collect payment at the desk')
                              // Open collect before closing the drawer so payment is not lost.
                              onCheckoutInvoice(
                                result.data.invoiceId,
                                guestName,
                                result.data.invoicePreview,
                                {
                                  reservationId: reservation.id,
                                  mode: 'collect',
                                  requireMinimumBeforeClose: staffRole === 'receptionist',
                                },
                              )
                              onMutated()
                            } else {
                              toast.success('Checked in')
                              onMutated()
                            }
                          } else if (!result.success) {
                            setError(result.error ?? 'Check-in failed.')
                          }
                        })
                      }}
                      className="flex-[2] rounded-xl bg-[#D4A62E] py-2.5 text-sm font-semibold text-gray-900"
                    >
                      {pending ? 'Checking in…' : 'Complete check-in'}
                    </button>
                  </div>
                </div>
              )}

              {pendingStayReduction && (
                <section
                  aria-live="polite"
                  className="space-y-3 rounded-xl bg-amber-50 p-4 text-amber-950 shadow-elevation-1"
                >
                  <div>
                    <p className="text-sm font-semibold">
                      {staffRole === 'receptionist'
                        ? 'Manager approval requested'
                        : 'Stay-shortening approval needed'}
                    </p>
                    <p className="mt-1 text-xs text-amber-950/85">
                      Requested check-out: <strong>{pendingStayReduction.requestedCheckOut}</strong>.
                      The current stay and bill remain unchanged until a manager approves it.
                    </p>
                  </div>
                  {staffRole === 'receptionist' && pendingStayReduction.requestedByMe && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={cancelPendingReduction}
                      className="min-h-11 rounded-xl bg-white px-3 py-2 text-sm font-semibold text-amber-950 shadow-elevation-1 disabled:opacity-50"
                    >
                      {pending ? 'Saving…' : 'Cancel request'}
                    </button>
                  )}
                  {(staffRole === 'manager' || staffRole === 'owner') && !rejectionMode && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={pending}
                        onClick={approvePendingReduction}
                        className="min-h-11 flex-1 rounded-xl bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                      >
                        {pending ? 'Saving…' : 'Approve & shorten stay'}
                      </button>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => setRejectionMode(true)}
                        className="min-h-11 flex-1 rounded-xl bg-white px-3 py-2 text-sm font-semibold text-amber-950 shadow-elevation-1 disabled:opacity-50"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                  {(staffRole === 'manager' || staffRole === 'owner') && rejectionMode && (
                    <div className="space-y-2">
                      <FormField label="Reason for rejecting this request">
                        <input
                          value={rejectionReason}
                          onChange={(event) => setRejectionReason(event.target.value)}
                          className={APP_FIELD_CLASS}
                          minLength={3}
                          maxLength={200}
                          aria-describedby="stay-shorten-rejection-help"
                        />
                      </FormField>
                      <p id="stay-shorten-rejection-help" className="text-xs text-amber-950/85">
                        This reason is recorded with the decision before reception submits another request.
                      </p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => setRejectionMode(false)}
                          className="min-h-11 flex-1 rounded-xl bg-white px-3 py-2 text-sm font-semibold text-amber-950 shadow-elevation-1 disabled:opacity-50"
                        >
                          Back
                        </button>
                        <button
                          type="button"
                          disabled={pending || rejectionReason.trim().length < 3}
                          onClick={rejectPendingReduction}
                          className="min-h-11 flex-1 rounded-xl bg-amber-800 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                        >
                          {pending ? 'Saving…' : 'Confirm rejection'}
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              )}

              {canExtendNow &&
                reservation.status !== 'checkout_in_progress' &&
                !checkingOut &&
                !extending &&
                !reducing &&
                !moving &&
                !emergencyMode &&
                holdMode === null && (
                <>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() =>
                      run(
                        () => beginCheckoutReservation(reservation.id),
                        () => {
                          onMutated()
                          setCheckingOut(true)
                        },
                      )
                    }
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand-action)] py-3 text-sm font-semibold text-white shadow-elevation-1 transition-all hover:shadow-elevation-2 disabled:opacity-50"
                  >
                    <LogOut className="h-4 w-4" />
                    {checkoutLabel}
                  </button>
                  {(reservation.status === 'overstay' ||
                    (reservation.status === 'checked_in' && checkoutLabel === 'Late checkout')) &&
                    !lateMode && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        setLateReason('')
                        setLateUntil('')
                        setLateMode(true)
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-50 py-3 text-sm font-semibold text-amber-950 ring-1 ring-amber-200"
                    >
                      Approve late checkout
                    </button>
                  )}
                  {lateMode && (
                    <div className="space-y-3 rounded-xl surface-inset p-4">
                      <p className="text-sm font-semibold">Approve late checkout</p>
                      <p className="text-xs text-muted-foreground">
                        Waives overstay until the time below, or the end of today if you leave it blank.
                        This does not add a night. Use Extend stay if they remain overnight.
                      </p>
                      <input
                        value={lateUntil}
                        onChange={(e) => setLateUntil(e.target.value)}
                        maxLength={20}
                        placeholder="Until (optional, e.g. 2:00 PM)"
                        className={APP_FIELD_CLASS}
                        aria-label="Late checkout until"
                      />
                      <input
                        value={lateReason}
                        onChange={(e) => setLateReason(e.target.value)}
                        maxLength={200}
                        placeholder="Reason"
                        className={APP_FIELD_CLASS}
                        aria-label="Reason for late checkout"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => setLateMode(false)}
                          className="flex-1 rounded-xl bg-white py-2.5 text-sm font-semibold shadow-elevation-1"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={pending || lateReason.trim().length < STAY_NOTE_MIN_LENGTH}
                          onClick={() =>
                            run(
                              () =>
                                approveLateCheckoutReservation(
                                  reservation.id,
                                  lateUntil.trim() || undefined,
                                  lateReason.trim(),
                                ),
                              () => setLateMode(false),
                            )
                          }
                          className="flex-[2] rounded-xl bg-amber-50 py-2.5 text-sm font-semibold text-amber-950"
                        >
                          Approve
                        </button>
                      </div>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => openExtendPanel()}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-white py-3 text-sm font-semibold text-foreground shadow-elevation-1"
                  >
                    <CalendarPlus className="h-4 w-4" />
                    Extend stay
                  </button>
                  {canReduceNow && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => openReducePanel()}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-white py-3 text-sm font-semibold text-foreground shadow-elevation-1"
                    >
                      <CalendarMinus className="h-4 w-4" />
                      Shorten stay
                    </button>
                  )}
                  {canMoveNow && (
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => setMoving(true)}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-white py-3 text-sm font-semibold text-foreground shadow-elevation-1"
                  >
                    <ArrowRightLeft className="h-4 w-4" />
                    Move room
                  </button>
                  )}
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => {
                      if (
                        !window.confirm(
                          'Record walkout? Guest left without paying. An invoice with balance due will be created and the room released.',
                        )
                      ) {
                        return
                      }
                      run(() => recordWalkoutReservation(reservation.id, paymentMethod, earlyCheckout, includeTax, {
                        billToSameAsGuest,
                        billToName: billToSameAsGuest ? undefined : billToName,
                      }))
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 py-3 text-sm font-semibold text-red-800"
                  >
                    <UserX className="h-4 w-4" />
                    Record walkout
                  </button>
                  {canEmergencyCheckout && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => openEmergencyPanel()}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-orange-50 py-3 text-sm font-semibold text-orange-950"
                    >
                      <Siren className="h-4 w-4" />
                      Emergency checkout
                    </button>
                  )}
                  {canDisputeHold && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        setHoldNote('')
                        setHoldMode('start')
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-50 py-3 text-sm font-semibold text-amber-950"
                    >
                      Dispute hold
                    </button>
                  )}
                </>
              )}

              {reservation.status === 'dispute_hold' &&
                !checkingOut &&
                !extending &&
                !reducing &&
                !moving &&
                !emergencyMode &&
                holdMode === null && (
                <>
                  <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-950">
                    {canReleaseHold
                      ? 'Billing dispute hold — guest stays in the room. Release the hold to resume the stay, or check out / record walkout when the bill is settled.'
                      : 'Billing dispute hold — guest stays in the room. Ask a manager or owner to release the hold, check out, or record a walkout.'}
                  </p>
                  {canReleaseHold && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        setHoldNote('')
                        setHoldMode('release')
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-white py-3 text-sm font-semibold text-foreground shadow-elevation-1"
                    >
                      <Unlock className="h-4 w-4" />
                      Release hold
                    </button>
                  )}
                  {canCheckoutFromHold && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() =>
                        run(
                          () => beginCheckoutReservation(reservation.id),
                          () => {
                            onMutated()
                            setCheckingOut(true)
                          },
                        )
                      }
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand-action)] py-3 text-sm font-semibold text-white shadow-elevation-1"
                    >
                      <LogOut className="h-4 w-4" />
                      {checkoutLabel}
                    </button>
                  )}
                  {canWalkoutFromHold && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        if (
                          !window.confirm(
                            'Record walkout? Guest left without paying. An invoice with balance due will be created and the room released.',
                          )
                        ) {
                          return
                        }
                        run(() => recordWalkoutReservation(reservation.id, paymentMethod, earlyCheckout, includeTax, {
                          billToSameAsGuest,
                          billToName: billToSameAsGuest ? undefined : billToName,
                        }))
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 py-3 text-sm font-semibold text-red-800"
                    >
                      <UserX className="h-4 w-4" />
                      Record walkout
                    </button>
                  )}
                  {canEmergencyCheckout && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => openEmergencyPanel()}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-orange-50 py-3 text-sm font-semibold text-orange-950"
                    >
                      <Siren className="h-4 w-4" />
                      Emergency checkout
                    </button>
                  )}
                </>
              )}

              {holdMode === 'start' && canDisputeHold && (
                <div className="space-y-3 rounded-xl surface-inset p-4">
                  <p className="text-sm font-semibold">Start dispute hold</p>
                  <p className="text-xs text-muted-foreground">
                    {reservation.status === 'checkout_in_progress'
                      ? 'Checkout pauses and the folio unlocks so charges can still be posted. The guest stays in the room.'
                      : 'The guest stays in the room. Checkout is paused until a manager releases the hold.'}
                  </p>
                  <FormField label="Reason">
                    <textarea
                      value={holdNote}
                      onChange={(e) => setHoldNote(e.target.value)}
                      rows={3}
                      maxLength={200}
                      placeholder="Why is checkout paused?"
                      className={APP_FIELD_CLASS}
                    />
                  </FormField>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setHoldMode(null)
                        setHoldNote('')
                      }}
                      className="flex-1 rounded-xl bg-white py-2.5 text-sm font-semibold shadow-elevation-1"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={pending || holdNote.trim().length < STAY_NOTE_MIN_LENGTH}
                      onClick={submitStartHold}
                      className="flex-[2] rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                    >
                      {pending ? 'Saving…' : 'Start hold'}
                    </button>
                  </div>
                </div>
              )}

              {holdMode === 'release' && reservation.status === 'dispute_hold' && (
                <div className="space-y-3 rounded-xl surface-inset p-4">
                  <p className="text-sm font-semibold">Release dispute hold</p>
                  <p className="text-xs text-muted-foreground">
                    Returns the stay to in-house (or overstay if the booked check-out has passed).
                  </p>
                  <FormField label="Resolution note">
                    <textarea
                      value={holdNote}
                      onChange={(e) => setHoldNote(e.target.value)}
                      rows={3}
                      maxLength={200}
                      placeholder="How was the dispute settled?"
                      className={APP_FIELD_CLASS}
                    />
                  </FormField>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setHoldMode(null)
                        setHoldNote('')
                      }}
                      className="flex-1 rounded-xl bg-white py-2.5 text-sm font-semibold shadow-elevation-1"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={pending || holdNote.trim().length < STAY_NOTE_MIN_LENGTH}
                      onClick={submitReleaseHold}
                      className="flex-[2] rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                    >
                      {pending ? 'Saving…' : 'Release hold'}
                    </button>
                  </div>
                </div>
              )}

              {reservation.status === 'checkout_in_progress' &&
                !checkingOut &&
                !extending &&
                !reducing &&
                !moving &&
                !emergencyMode &&
                holdMode === null && (
                <>
                  <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-950">
                    Checkout in progress — folio is locked. Post any final charges before completing, or record a walkout if the guest left without paying.
                  </p>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => setCheckingOut(true)}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand-action)] py-3 text-sm font-semibold text-white shadow-elevation-1"
                  >
                    <LogOut className="h-4 w-4" />
                    {checkoutLabel}
                  </button>
                  {canExtendNow && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => openExtendPanel()}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-white py-3 text-sm font-semibold text-foreground shadow-elevation-1"
                    >
                      <CalendarPlus className="h-4 w-4" />
                      Extend stay
                    </button>
                  )}
                  {canReduceNow && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => openReducePanel()}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-white py-3 text-sm font-semibold text-foreground shadow-elevation-1"
                    >
                      <CalendarMinus className="h-4 w-4" />
                      Shorten stay
                    </button>
                  )}
                  {canMoveNow && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => setMoving(true)}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-white py-3 text-sm font-semibold text-foreground shadow-elevation-1"
                    >
                      <ArrowRightLeft className="h-4 w-4" />
                      Move room
                    </button>
                  )}
                  {canDisputeHold && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        setHoldNote('')
                        setHoldMode('start')
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-50 py-3 text-sm font-semibold text-amber-950"
                    >
                      Dispute hold
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => {
                      if (
                        !window.confirm(
                          'Record walkout? Guest left without paying. An invoice with balance due will be created and the room released.',
                        )
                      ) {
                        return
                      }
                      run(() => recordWalkoutReservation(reservation.id, paymentMethod, earlyCheckout, includeTax, {
                        billToSameAsGuest,
                        billToName: billToSameAsGuest ? undefined : billToName,
                      }))
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-50 py-3 text-sm font-semibold text-red-800"
                  >
                    <UserX className="h-4 w-4" />
                    Record walkout
                  </button>
                  {canEmergencyCheckout && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => openEmergencyPanel()}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-orange-50 py-3 text-sm font-semibold text-orange-950"
                    >
                      <Siren className="h-4 w-4" />
                      Emergency checkout
                    </button>
                  )}
                </>
              )}

              {emergencyMode && canEmergencyCheckout && (
                <div className="space-y-3 rounded-xl surface-inset p-4">
                  <p className="text-sm font-semibold">Emergency checkout</p>
                  <p className="text-xs text-muted-foreground">
                    Releases {reservation.guestName} without collecting balance (full stay still
                    owed), then checks in a temporary gap guest on room {reservation.roomNumber}.
                    Payment for the gap stay is collected later at normal checkout.
                  </p>
                  <FormField label="Gap guest name">
                    <input
                      value={gapName}
                      onChange={(e) => setGapName(e.target.value)}
                      className={APP_FIELD_CLASS}
                      placeholder="Who is filling the room?"
                    />
                  </FormField>
                  <FormField label="Gap guest phone">
                    <input
                      value={gapPhone}
                      onChange={(e) => setGapPhone(e.target.value)}
                      className={APP_FIELD_CLASS}
                      placeholder="Phone for access / contact"
                    />
                  </FormField>
                  <FormField label="Gap check-out">
                    <input
                      type="date"
                      value={gapCheckOut || gapMinOut}
                      min={gapMinOut}
                      max={gapMaxOut}
                      onChange={(e) => setGapCheckOut(e.target.value)}
                      className={APP_FIELD_CLASS}
                    />
                  </FormField>
                  <GuestIdDocumentFields state={idFields.state} onChange={idFields.setState} />
                  <label className="block text-xs font-medium text-muted-foreground">
                    Reason
                    <input
                      value={emergencyReason}
                      onChange={(e) => setEmergencyReason(e.target.value)}
                      maxLength={200}
                      placeholder="Why this checkout cannot wait"
                      className={`mt-1 ${APP_FIELD_CLASS}`}
                    />
                  </label>
                  {error && <p className="text-sm text-destructive">{error}</p>}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setEmergencyMode(false)}
                      className="flex-1 rounded-xl bg-white py-2.5 text-sm font-semibold shadow-elevation-1"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={
                        pending ||
                        gapName.trim().length < 2 ||
                        gapPhone.trim().length < 8 ||
                        emergencyReason.trim().length < STAY_NOTE_MIN_LENGTH
                      }
                      onClick={submitEmergencyCheckout}
                      className="flex-[2] rounded-xl bg-orange-700 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      {pending ? 'Working…' : 'Release & put gap guest in'}
                    </button>
                  </div>
                </div>
              )}

              {extending && (
                <div className="space-y-3 rounded-xl surface-inset p-4">
                  <p className="text-sm font-semibold">Extend stay</p>
                  <p className="text-xs text-muted-foreground">
                    Adds nights and issues a unique invoice for the extra nights. The original stay
                    invoice stays as issued and stays printable. Room total and portal access update.
                    Restores in-house when the new check-out is after today.
                    {reservation.status === 'checkout_in_progress'
                      ? ' Checkout is cancelled and the folio unlocks.'
                      : ''}
                  </p>
                  {guestRequestId && (
                    <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-950">
                      This extension came from a guest request. After saving the new date, go back and mark the request as completed.
                    </p>
                  )}
                  <FormField label="New check-out date">
                    <input
                      type="date"
                      value={newCheckOut}
                      min={minExtendDate}
                      onChange={(e) => setNewCheckOut(e.target.value)}
                      className={APP_FIELD_CLASS}
                    />
                  </FormField>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setExtending(false)} className="flex-1 rounded-xl bg-white py-2.5 text-sm font-semibold shadow-elevation-1">
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={pending || newCheckOut <= reservation.checkOutDate}
                      onClick={submitExtension}
                      className="flex-[2] rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground"
                    >
                      {pending ? 'Saving…' : 'Extend'}
                    </button>
                  </div>
                </div>
              )}

              {reducing && (
                <div className="space-y-3 rounded-xl surface-inset p-4">
                  <p className="text-sm font-semibold">
                    {staffRole === 'receptionist' ? 'Request a shorter stay' : 'Shorten stay'}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {staffRole === 'receptionist'
                      ? 'A manager must approve before the dates, invoices, credit, or guest access change.'
                      : 'Returns unused nights from tomorrow onward, latest extension invoice first. Nights already started stay billed. Extra already collected stays as credit — refunds are owner-only.'}
                    {reservation.status === 'checkout_in_progress'
                      ? ' Checkout is cancelled and the folio unlocks.'
                      : ''}
                  </p>
                  <FormField label="New check-out date">
                    <input
                      type="date"
                      value={reduceCheckOut}
                      min={minReduceDate}
                      max={maxReduceDate}
                      onChange={(e) => setReduceCheckOut(e.target.value)}
                      className={APP_FIELD_CLASS}
                    />
                  </FormField>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setReducing(false)} className="flex-1 rounded-xl bg-white py-2.5 text-sm font-semibold shadow-elevation-1">
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={
                        pending ||
                        reduceCheckOut < minReduceDate ||
                        reduceCheckOut > maxReduceDate ||
                        reduceCheckOut >= reservation.checkOutDate
                      }
                      onClick={submitReduction}
                      className="flex-[2] rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                    >
                      {pending
                        ? 'Saving…'
                        : staffRole === 'receptionist'
                          ? 'Request approval'
                          : 'Shorten'}
                    </button>
                  </div>
                </div>
              )}

              {moving && (
                <div className="space-y-3 rounded-xl surface-inset p-4">
                  <p className="text-sm font-semibold">Move to another room</p>
                  <FormField label="New room">
                    <select value={newRoomId} onChange={(e) => setNewRoomId(e.target.value)} className={APP_FIELD_CLASS}>
                      {roomOptions.map((r) => (
                        <option key={r.id} value={r.id}>
                          Room {r.number}
                          {roomSellBlockLabel(r.status) ? ` · ${roomSellBlockLabel(r.status)}` : ''}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setMoving(false)} className="flex-1 rounded-xl bg-white py-2.5 text-sm font-semibold shadow-elevation-1">
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={pending || newRoomId === reservation.roomId}
                      onClick={() => {
                        setError(null)
                        startTransition(async () => {
                          const result = await moveStayRoom(reservation.id, newRoomId)
                          if (!result.success) {
                            setError(result.error)
                            toast.error(result.error)
                            return
                          }
                          if (result.data?.invoiceError) {
                            toast.error(
                              `Guest moved, but stay bills were not updated: ${result.data.invoiceError}`,
                            )
                          } else {
                            toast.success('Guest moved')
                          }
                          setMoving(false)
                          onMutated()
                        })
                      }}
                      className="flex-[2] rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground"
                    >
                      {pending ? 'Moving…' : 'Move guest'}
                    </button>
                  </div>
                </div>
              )}

              {reservation.status === 'checkout_in_progress' && checkingOut && (
                <div className="space-y-3 rounded-xl surface-inset p-4">
                  <div>
                    <p className="text-sm font-semibold text-foreground">
                      {balance > 0 ? 'Collect remaining & check out' : 'Complete checkout'}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {balance > 0
                        ? 'Stay was billed at check-in. Collect any unpaid folio balance, then release the room. Use Walkout if the guest left without paying.'
                        : 'Stay invoice already settled at check-in. Refresh folio if needed, then release the room.'}
                    </p>
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={includeTax}
                      onChange={(e) => setIncludeTax(e.target.checked)}
                    />
                    Include VAT &amp; GRA levies on invoice refresh
                  </label>
                  <TaxPreviewLines
                    amount={taxPreviewAmount}
                    includeTax={includeTax}
                    vatMode={vatMode}
                    taxRates={taxRates}
                    splitBills={splitBills}
                  />
                  <BillToFields
                    guestName={reservation.guestName}
                    sameAsGuest={billToSameAsGuest}
                    onSameAsGuestChange={setBillToSameAsGuest}
                    billToName={billToName}
                    onBillToNameChange={setBillToName}
                  />
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={earlyCheckout}
                      onChange={(e) => setEarlyCheckout(e.target.checked)}
                    />
                    Early checkout (full stay still charged; room waits for housekeeping)
                  </label>
                  {balance > 0 && (
                    <InvoicePaymentForm
                      balanceDue={balance}
                      paymentAmount={checkoutPaymentAmount}
                      onPaymentAmountChange={setCheckoutPaymentAmount}
                      paymentMethod={paymentMethod}
                      onPaymentMethodChange={setPaymentMethod}
                      disabled={pending}
                      amountLabel="Remaining balance to collect"
                      showSettlementSummary
                      paidSoFar={reservation.paidAmount}
                    />
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => setCheckingOut(false)}
                      className="flex-1 rounded-xl bg-white py-2.5 text-sm font-semibold text-muted-foreground shadow-elevation-1 transition-all hover:shadow-elevation-2 disabled:opacity-50"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      disabled={
                        pending ||
                        (balance > 0 && !checkoutPaymentAmount) ||
                        (!billToSameAsGuest && billToName.trim().length < 2)
                      }
                      onClick={() =>
                        run(() =>
                          completeCheckoutReservation(
                            reservation.id,
                            paymentMethod,
                            earlyCheckout,
                            includeTax,
                            {
                              billToSameAsGuest,
                              billToName: billToSameAsGuest ? undefined : billToName,
                              paymentAmount:
                                balance > 0 ? Number(checkoutPaymentAmount) : undefined,
                              payFullBalance: balance > 0,
                            },
                          ),
                        )
                      }
                      className="flex flex-[2] items-center justify-center gap-2 rounded-xl bg-[var(--brand-action)] py-2.5 text-sm font-semibold text-white shadow-elevation-1 transition-all hover:shadow-elevation-2 disabled:opacity-50"
                    >
                      <LogOut className="h-4 w-4" />
                      {pending ? 'Checking out…' : confirmLabel}
                    </button>
                  </div>
                </div>
              )}

              {!checkingOut &&
                !checkingIn &&
                !extending &&
                !reducing &&
                !moving &&
                !emergencyMode &&
                !editing && (
                <>
                  {voidDialog && (
                    <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
                      <p className="text-sm font-semibold text-amber-950">
                        ₵{reservation.paidAmount} collected
                      </p>
                      <p className="text-xs text-amber-900">
                        Choose how to handle the deposit before{' '}
                        {voidDialog === 'cancel' ? 'cancelling' : 'marking no-show'}.
                      </p>
                      {voidDialog === 'no_show' && (
                        <input
                          value={noShowReason}
                          onChange={(e) => setNoShowReason(e.target.value)}
                          maxLength={200}
                          placeholder="Reason for the no-show"
                          className={APP_FIELD_CLASS}
                          aria-label="Reason for the no-show"
                        />
                      )}
                      <div className="flex flex-col gap-2">
                        <button
                          type="button"
                          disabled={pending || (voidDialog === 'no_show' && noShowReason.trim().length < STAY_NOTE_MIN_LENGTH)}
                          onClick={() =>
                            run(
                              () =>
                                voidDialog === 'cancel'
                                  ? cancelReservation(reservation.id, {
                                      depositDisposition: 'forfeit' as DepositDisposition,
                                    })
                                  : markNoShow(reservation.id, {
                                      depositDisposition: 'forfeit' as DepositDisposition,
                                      reason: noShowReason.trim(),
                                    }),
                              () => setVoidDialog(null),
                            )
                          }
                          className="rounded-xl bg-white py-2.5 text-sm font-semibold text-foreground shadow-elevation-1"
                        >
                          Forfeit deposit (hotel keeps)
                        </button>
                        {canRefundDeposit ? (
                          <button
                            type="button"
                            disabled={pending || (voidDialog === 'no_show' && noShowReason.trim().length < STAY_NOTE_MIN_LENGTH)}
                            onClick={() =>
                              run(
                                () =>
                                  voidDialog === 'cancel'
                                    ? cancelReservation(reservation.id, {
                                        depositDisposition: 'refund' as DepositDisposition,
                                      })
                                    : markNoShow(reservation.id, {
                                        depositDisposition: 'refund' as DepositDisposition,
                                        reason: noShowReason.trim(),
                                      }),
                                () => setVoidDialog(null),
                              )
                            }
                            className="rounded-xl bg-[var(--brand-action)] py-2.5 text-sm font-semibold text-white"
                          >
                            Refund deposit
                          </button>
                        ) : (
                          <p className="text-center text-xs text-amber-800">
                            Refunds require the property owner.
                          </p>
                        )}
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => setVoidDialog(null)}
                          className="text-sm font-medium text-muted-foreground"
                        >
                          Back
                        </button>
                      </div>
                    </div>
                  )}

                  {!voidDialog && noShowPrompt && (
                    <div className="space-y-3 rounded-xl surface-inset p-4">
                      <p className="text-sm font-semibold">Mark no-show</p>
                      <input
                        value={noShowReason}
                        onChange={(e) => setNoShowReason(e.target.value)}
                        maxLength={200}
                        placeholder="Reason for the no-show"
                        className={APP_FIELD_CLASS}
                        aria-label="Reason for the no-show"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => setNoShowPrompt(false)}
                          className="flex-1 rounded-xl bg-white py-2.5 text-sm font-semibold shadow-elevation-1"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={pending || noShowReason.trim().length < STAY_NOTE_MIN_LENGTH}
                          onClick={() =>
                            run(
                              () => markNoShow(reservation.id, { reason: noShowReason.trim() }),
                              () => setNoShowPrompt(false),
                            )
                          }
                          className="flex-[2] rounded-xl bg-amber-50 py-2.5 text-sm font-semibold text-amber-800"
                        >
                          Confirm no-show
                        </button>
                      </div>
                    </div>
                  )}
                  {!voidDialog && !noShowPrompt && canNoShow ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        setNoShowReason('')
                        if (hasCollectedDeposit) {
                          setVoidDialog('no_show')
                          return
                        }
                        setNoShowPrompt(true)
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-50 py-3 text-sm font-semibold text-amber-800 shadow-elevation-1"
                    >
                      <UserX className="h-4 w-4" />
                      Mark no-show
                    </button>
                  ) : null}
                  {!voidDialog && canReleaseNoShowRoom ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        if (
                          !window.confirm(
                            'Release the room hold? The room will become available for new bookings.',
                          )
                        ) {
                          return
                        }
                        run(() => releaseNoShowRoomHold(reservation.id))
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-50 py-3 text-sm font-semibold text-emerald-900 ring-1 ring-emerald-200"
                    >
                      Release room hold
                    </button>
                  ) : null}
                  {!voidDialog && canCancel ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        if (hasCollectedDeposit) {
                          setVoidDialog('cancel')
                          return
                        }
                        if (
                          !window.confirm(
                            'Cancel this reservation? This cannot be undone.',
                          )
                        ) {
                          return
                        }
                        run(() => cancelReservation(reservation.id))
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-white py-3 text-sm font-semibold text-red-600 shadow-elevation-1 transition-all hover:shadow-elevation-2 disabled:opacity-50"
                    >
                      <XCircle className="h-4 w-4" />
                      Cancel reservation
                    </button>
                  ) : null}
                  {reservation.status === 'checked_in' && (
                    <p className="text-center text-xs text-muted-foreground">
                      In-house guests must use Check out to settle payment and release the room.
                    </p>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </CenteredModal>
  )
}

interface ReservationFormModalProps {
  roomOptions: RoomOption[]
  occupancySpans: OccupancySpan[]
  staffRole: UserRole
  initialFlowMode?: 'book_later' | 'check_in_now'
  onClose: () => void
  onDone: () => void
  onCheckoutInvoice?: (
    invoiceId: string,
    guestName: string,
    preview?: InvoiceExportRow,
    options?: {
      reservationId?: string
      mode?: 'view' | 'collect'
      requireMinimumBeforeClose?: boolean
    },
  ) => void
  vatMode?: VatMode
  taxRates?: HotelTaxRates
}

function ReservationFormModal({
  roomOptions,
  occupancySpans,
  staffRole,
  initialFlowMode = 'book_later',
  onClose,
  onDone,
  onCheckoutInvoice,
  vatMode = 'exclusive',
  taxRates,
}: ReservationFormModalProps) {
  const canDiscount = canApplyGuestDiscount(staffRole)
  const today = new Date().toISOString().slice(0, 10)
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10)

  const [flowMode, setFlowMode] = useState<'book_later' | 'check_in_now'>(initialFlowMode)
  const [guestName, setGuestName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const idFields = useGuestIdDocumentFields()
  const [roomId, setRoomId] = useState(roomOptions[0]?.id ?? '')
  const [checkIn, setCheckIn] = useState(today)
  const [checkOut, setCheckOut] = useState(tomorrow)
  const [channel, setChannel] = useState<ReservationChannel>(
    flowMode === 'check_in_now' ? 'walk_in' : 'direct',
  )
  const [rateType, setRateType] = useState<RateType>('nightly')
  const [nightlyRate, setNightlyRate] = useState(String(roomOptions[0]?.nightlyRate ?? 0))
  const [weeklyRate, setWeeklyRate] = useState(String(roomOptions[0]?.weeklyRate ?? 0))
  const [monthlyRate, setMonthlyRate] = useState(String(roomOptions[0]?.monthlyRate ?? 0))
  const [annualRate, setAnnualRate] = useState(String(roomOptions[0]?.annualRate ?? 0))
  const [discountType, setDiscountType] = useState<DiscountType>('none')
  const [discountValue, setDiscountValue] = useState('0')
  const [discountReason, setDiscountReason] = useState('')
  const [includeTax, setIncludeTax] = useState(false)
  const [billToSameAsGuest, setBillToSameAsGuest] = useState(true)
  const [billToName, setBillToName] = useState('')
  const [selectedGuestId, setSelectedGuestId] = useState<string | null>(null)
  const [portalUrl, setPortalUrl] = useState<string | null>(null)
  const [portalPin, setPortalPin] = useState<string | null>(null)
  const [checkInInvoice, setCheckInInvoice] = useState<{
    id: string
    reservationId: string
    preview?: InvoiceExportRow
  } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    const room = roomOptions.find((r) => r.id === roomId)
    if (room) {
      setNightlyRate(String(room.nightlyRate))
      setWeeklyRate(String(room.weeklyRate))
      setMonthlyRate(String(room.monthlyRate))
      setAnnualRate(String(room.annualRate ?? 0))
    }
  }, [roomId, roomOptions])

  useEffect(() => {
    if (flowMode === 'check_in_now') {
      setChannel('walk_in')
      setCheckIn(today)
    }
  }, [flowMode, today])

  const datesValid = checkOut > checkIn

  const occupiedRoomIds = useMemo(() => {
    const set = new Set<string>()
    if (!datesValid) return set
    for (const span of occupancySpans) {
      if (!span.roomId) continue
      const overlaps = span.checkIn < checkOut && span.checkOut > checkIn
      if (overlaps) set.add(span.roomId)
    }
    return set
  }, [occupancySpans, checkIn, checkOut, datesValid])

  const unsellableRoomIds = useMemo(() => {
    const set = new Set<string>()
    for (const room of roomOptions) {
      if (roomStatusBlocksAssignment(room.status)) set.add(room.id)
    }
    return set
  }, [roomOptions])

  const availableRooms = useMemo(
    () => roomOptions.filter((r) => !occupiedRoomIds.has(r.id) && !unsellableRoomIds.has(r.id)),
    [roomOptions, occupiedRoomIds, unsellableRoomIds],
  )

  const selectedRoomClashes = datesValid && occupiedRoomIds.has(roomId)
  const selectedRoomUnsellable = unsellableRoomIds.has(roomId)
  const suggestions = availableRooms.slice(0, 5)

  const nights = Math.max(
    1,
    Math.round(
      (new Date(checkOut + 'T00:00:00').getTime() - new Date(checkIn + 'T00:00:00').getTime()) /
        (24 * 60 * 60 * 1000),
    ),
  )
  const total = previewStayTotal(
    rateType,
    checkIn,
    checkOut,
    Number(nightlyRate || 0),
    Number(monthlyRate || 0),
    Number(weeklyRate || 0),
    Number(annualRate || 0),
  )

  function submit() {
    setError(null)
    startTransition(async () => {
      const basePayload = {
        guestName,
        roomId,
        checkIn,
        checkOut,
        channel,
        rateType,
        nightlyRate: Number(nightlyRate || 0),
        weeklyRate: Number(weeklyRate || 0),
        monthlyRate: Number(monthlyRate || 0),
        annualRate: Number(annualRate || 0),
        guestId: selectedGuestId ?? undefined,
        ...(canDiscount
          ? {
              discountType,
              discountValue: Number(discountValue || 0),
              discountReason,
            }
          : {}),
      }

      if (flowMode === 'check_in_now') {
        const result = await bookAndCheckIn({
          ...basePayload,
          phone: phone.trim(),
          email: email.trim() || undefined,
          ...idFields.payload,
          includeTax,
          billToSameAsGuest,
          billToName: billToSameAsGuest ? undefined : billToName,
        })
        if (result.success) {
          setPortalUrl(result.data.loginUrl)
          setPortalPin(result.data.portalPin)
          if (result.data.invoiceError) {
            toast.error(`Checked in, but invoice failed: ${result.data.invoiceError}`)
          } else if (result.data.invoiceId) {
            setCheckInInvoice({
              id: result.data.invoiceId,
              reservationId: result.data.reservationId,
              preview: result.data.invoicePreview,
            })
            toast.success('Checked in — stay invoice ready; collect payment')
            if (onCheckoutInvoice) {
              onCheckoutInvoice(
                result.data.invoiceId,
                guestName.trim(),
                result.data.invoicePreview,
                {
                  reservationId: result.data.reservationId,
                  mode: 'collect',
                },
              )
            }
          } else {
            toast.success('Checked in')
          }
        } else {
          setError(result.error)
          if (result.suggestions && result.suggestions.length > 0) {
            setRoomId(result.suggestions[0].id)
          }
        }
        return
      }

      const result = await createReservation(basePayload)
      if (result.success) {
        onDone()
      } else {
        setError(result.error)
        if (result.suggestions && result.suggestions.length > 0) {
          setRoomId(result.suggestions[0].id)
        }
      }
    })
  }

  const canSubmit =
    roomOptions.length > 0 &&
    !selectedRoomClashes &&
    datesValid &&
    guestName.trim().length >= 2 &&
    (flowMode !== 'check_in_now' || phone.trim().length > 0) &&
    (flowMode !== 'check_in_now' || billToSameAsGuest || billToName.trim().length >= 2) &&
    (rateType !== 'weekly' || Number(weeklyRate) > 0) &&
    (rateType !== 'monthly' || Number(monthlyRate) > 0) &&
    (rateType !== 'annual' || (Number(annualRate) > 0 && total != null)) &&
    (!canDiscount || !discountNeedsReason(discountType, discountReason))

  if (portalUrl) {
    return (
      <CenteredModal open onClose={onClose} aria-label="Guest checked in">
        <ModalHeader onClose={onDone}>
          <h3 className="text-lg font-semibold text-foreground">Guest checked in</h3>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Payment is taken at check-in. Collect now, then share the portal link.
          </p>
        </ModalHeader>
        <ModalBody className="space-y-4">
          {checkInInvoice && onCheckoutInvoice && (
            <button
              type="button"
              onClick={() => {
                onCheckoutInvoice(checkInInvoice.id, guestName.trim(), checkInInvoice.preview, {
                  reservationId: checkInInvoice.reservationId,
                  mode: 'collect',
                })
                onDone()
              }}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#D4A62E] py-3 text-sm font-semibold text-gray-900 shadow-elevation-1"
            >
              <Receipt className="h-4 w-4" />
              Collect payment
            </button>
          )}
          <PortalLinkPanel
            loginUrl={portalUrl}
            portalPin={portalPin}
            guestName={guestName.trim()}
            guestPhone={phone.trim()}
            roomNumber={roomOptions.find((r) => r.id === roomId)?.number}
          />
        </ModalBody>
        <ModalFooter>
          <button
            type="button"
            onClick={onDone}
            className="rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-elevation-1"
          >
            Done
          </button>
        </ModalFooter>
      </CenteredModal>
    )
  }

  return (
    <CenteredModal open onClose={onClose} className="max-w-lg" aria-label="New reservation">
      <ModalHeader onClose={onClose}>
        <h3 className="text-lg font-semibold text-foreground">New reservation</h3>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Book for a future stay or check a guest in now.
        </p>
      </ModalHeader>

      <ModalBody className="space-y-4">
        <div className="rooms-view-toggle w-full" role="tablist" aria-label="Reservation flow">
          <button
            type="button"
            role="tab"
            aria-selected={flowMode === 'book_later'}
            onClick={() => setFlowMode('book_later')}
            className={`rooms-view-toggle__btn flex-1 justify-center py-2.5 ${
              flowMode === 'book_later' ? 'rooms-view-toggle__btn--active' : ''
            }`}
          >
            Book for later
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={flowMode === 'check_in_now'}
            onClick={() => setFlowMode('check_in_now')}
            className={`rooms-view-toggle__btn flex-1 justify-center py-2.5 ${
              flowMode === 'check_in_now' ? 'rooms-view-toggle__btn--active' : ''
            }`}
          >
            Check in now
          </button>
        </div>
        <FormField label="Guest name">
          <input
            value={guestName}
            onChange={(e) => {
              setGuestName(e.target.value)
              setSelectedGuestId(null)
            }}
            placeholder="Full name"
            className={APP_FIELD_CLASS}
          />
        </FormField>

        <GuestSearchField
          label="Find existing guest (optional)"
          selectedGuestId={selectedGuestId}
          onSelectGuest={(g) => {
            if (g) {
              setSelectedGuestId(g.id)
              setGuestName(g.name)
              setPhone(g.phone ?? '')
              setEmail(g.email ?? '')
              idFields.applyDocument(guestSearchMatchIdDocument(g))
            } else {
              setSelectedGuestId(null)
            }
          }}
        />

        <FormField label="Room">
          {roomOptions.length === 0 ? (
            <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
              No rooms available. Add a room first.
            </p>
          ) : (
            <select
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
              className={APP_FIELD_CLASS}
            >
              {roomOptions.map((room) => {
                const booked = occupiedRoomIds.has(room.id)
                const held = roomSellBlockLabel(room.status)
                return (
                  <option key={room.id} value={room.id}>
                    Room {room.number}
                    {booked ? ' · booked these dates' : held ? ` · ${held}` : ''}
                  </option>
                )
              })}
            </select>
          )}

          {selectedRoomUnsellable && (
            <div className="mt-2 rounded-xl bg-amber-50 px-3 py-3 text-sm">
              <p className="font-semibold text-amber-800">
                This room is not ready to sell until housekeeping finishes.
              </p>
            </div>
          )}

          {selectedRoomClashes && (
            <div className="mt-2 rounded-xl bg-amber-50 px-3 py-3 text-sm">
              <p className="font-semibold text-amber-800">
                This room is already booked for these dates.
              </p>
              {suggestions.length > 0 ? (
                <>
                  <p className="mt-1 text-xs text-amber-700">Available rooms for this period:</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {suggestions.map((room) => (
                      <button
                        key={room.id}
                        type="button"
                        onClick={() => setRoomId(room.id)}
                        className="rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-[var(--brand-action)] shadow-elevation-1 transition-all hover:-translate-y-px hover:shadow-elevation-2"
                      >
                        Room {room.number}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <p className="mt-1 text-xs text-amber-700">
                  No other rooms are free in this period. Try different dates.
                </p>
              )}
            </div>
          )}
        </FormField>

        <div className="grid grid-cols-2 gap-3">
          <FormField label="Check-in">
            <input
              type="date"
              value={checkIn}
              onChange={(e) => setCheckIn(e.target.value)}
              disabled={flowMode === 'check_in_now'}
              className={APP_FIELD_CLASS}
            />
          </FormField>
          <FormField label="Check-out">
            <input
              type="date"
              value={checkOut}
              onChange={(e) => setCheckOut(e.target.value)}
              className={APP_FIELD_CLASS}
            />
          </FormField>
        </div>

        {flowMode === 'check_in_now' && (
          <>
            <FormField label="Phone (required)">
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+233 XX XXX XXXX"
                className={APP_FIELD_CLASS}
              />
            </FormField>
            <FormField label="Email (optional)">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={APP_FIELD_CLASS}
              />
            </FormField>
            <GuestIdDocumentFields
              state={idFields.state}
              onChange={idFields.setState}
              allowNone
            />
            <label className="flex items-start gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={includeTax}
                onChange={(e) => setIncludeTax(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Include Ghana tax on stay invoice
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  Optional — VAT &amp; GRA levies. Leave unchecked for an untaxed invoice.
                </span>
              </span>
            </label>
            <TaxPreviewLines
              amount={
                total == null
                  ? 0
                  : Math.max(
                      0,
                      total -
                        (canDiscount
                          ? computeDiscountAmount(total, discountType, Number(discountValue || 0))
                          : 0),
                    )
              }
              includeTax={includeTax}
              vatMode={vatMode}
              taxRates={taxRates}
            />
            <BillToFields
              guestName={guestName}
              sameAsGuest={billToSameAsGuest}
              onSameAsGuestChange={setBillToSameAsGuest}
              billToName={billToName}
              onBillToNameChange={setBillToName}
            />
          </>
        )}

        <div className="grid grid-cols-2 gap-3">
          <FormField label="Channel">
            <select
              value={channel}
              onChange={(e) => setChannel(e.target.value as ReservationChannel)}
              disabled={flowMode === 'check_in_now'}
              className={APP_FIELD_CLASS}
            >
              {BOOKABLE_CHANNELS.map((c) => (
                <option key={c} value={c}>
                  {CHANNEL_LABELS[c]}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Rate type">
            <select
              value={rateType}
              onChange={(e) => setRateType(e.target.value as RateType)}
              className={APP_FIELD_CLASS}
            >
              <option value="nightly">Nightly</option>
              <option value="weekly">Weekly (prorated)</option>
              <option value="monthly">Monthly (prorated)</option>
              <option value="annual">Annual</option>
            </select>
          </FormField>
        </div>

        {rateType === 'nightly' ? (
          <FormField label="Nightly rate (₵)">
            <input
              type="number"
              value={nightlyRate}
              onChange={(e) => setNightlyRate(e.target.value)}
              min={0}
              className={APP_FIELD_CLASS}
            />
          </FormField>
        ) : rateType === 'weekly' ? (
          <FormField label="Weekly rate (₵)">
            <input
              type="number"
              value={weeklyRate}
              onChange={(e) => setWeeklyRate(e.target.value)}
              min={0}
              className={APP_FIELD_CLASS}
            />
          </FormField>
        ) : rateType === 'monthly' ? (
          <FormField label="Monthly rate (₵)">
            <input
              type="number"
              value={monthlyRate}
              onChange={(e) => setMonthlyRate(e.target.value)}
              min={0}
              className={APP_FIELD_CLASS}
            />
          </FormField>
        ) : (
          <FormField label="Annual rate (₵)">
            <input
              type="number"
              value={annualRate}
              onChange={(e) => setAnnualRate(e.target.value)}
              min={0}
              className={APP_FIELD_CLASS}
            />
          </FormField>
        )}

        {canDiscount && (
          <DiscountFields
            type={discountType}
            value={discountValue}
            reason={discountReason}
            stayTotal={total ?? 0}
            onTypeChange={setDiscountType}
            onValueChange={setDiscountValue}
            onReasonChange={setDiscountReason}
          />
        )}

        <div className="flex items-center justify-between rounded-xl surface-inset px-4 py-3 text-sm">
          <span className="text-muted-foreground">
            {nights} night{nights > 1 ? 's' : ''} · {rateTypeLabel(rateType)}
          </span>
          <span className="font-bold text-foreground">
            {total == null
              ? ANNUAL_PERIOD_MESSAGE
              : `₵${Math.max(
                  0,
                  total -
                    (canDiscount
                      ? computeDiscountAmount(total, discountType, Number(discountValue || 0))
                      : 0),
                ).toLocaleString()}`}
          </span>
        </div>

        {error && (
          <p className="rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-700">{error}</p>
        )}
      </ModalBody>

      <ModalFooter className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          disabled={pending}
          className="rounded-xl px-4 py-2.5 text-sm font-semibold text-muted-foreground transition-colors hover:bg-secondary disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={pending || !canSubmit}
          className="rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-elevation-1 transition-all hover:shadow-elevation-2 disabled:opacity-50"
        >
          {pending
            ? flowMode === 'check_in_now'
              ? 'Checking in…'
              : 'Creating…'
            : flowMode === 'check_in_now'
              ? 'Book & check in'
              : 'Create reservation'}
        </button>
      </ModalFooter>
    </CenteredModal>
  )
}
