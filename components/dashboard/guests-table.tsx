'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import QRCode from 'qrcode'
import {
  Search,
  Mail,
  Phone,
  BedDouble,
  CalendarDays,
  Copy,
  Check,
  MessageCircle,
  Link2,
  RefreshCw,
  Ban,
  KeyRound,
  LogOut,
  Trash2,
  FileText,
  Receipt,
  CalendarPlus,
  CalendarMinus,
} from 'lucide-react'
import { CenteredModal, ModalBody, ModalHeader } from '@/components/ui/centered-modal'
import { GuestDndBadge } from '@/components/ui/guest-dnd-badge'
import { regenerateGuestAccess, revokeGuestAccess, checkOutGuest, updateGuest } from '@/app/actions/guest'
import {
  cancelStayReductionRequest,
  extendStay,
  getPendingStayReductionRequest,
  reduceStay,
  requestStayReduction,
} from '@/app/actions/stays'
import {
  deleteGuest,
  getGuestDeleteEligibility,
} from '@/app/actions/guest-privacy'
import { issueStayInvoice } from '@/app/actions/invoices'
import { CheckoutInvoiceDialog } from '@/components/dashboard/checkout-invoice-dialog'
import { TaxPreviewLines } from '@/components/dashboard/tax-preview-lines'
import { StayInvoicesList } from '@/components/dashboard/stay-invoices-list'
import { StayHistorySplitPanel } from '@/components/dashboard/stay-history-split-panel'
import { GuestFolioPanel } from '@/components/dashboard/guest-folio-panel'
import { GuestsBulkBar } from '@/components/dashboard/guests-bulk-bar'
import { TablePagination } from '@/components/dashboard/table-pagination'
import { hasPhoneNumber, guestPortalWhatsAppMessage, whatsAppHref } from '@/lib/phone'
import { usePagination } from '@/lib/hooks/use-pagination'
import { toast } from 'sonner'
import { addDaysISO, checkoutTimingLabel, confirmCheckoutLabel } from '@/lib/hotel-time'
import { todayISO } from '@/lib/stays/helpers'
import { canReduceStay, maxReduceCheckOut, minReduceCheckOut, statusAfterStayExtension } from '@/lib/reservations/lifecycle'
import { shouldCollectAfterStayExtension } from '@/lib/billing/invoice-payments'
import { PAYMENT_METHOD_LABELS, type HotelTaxRates, type VatMode } from '@/lib/tax'
import { BillToFields } from '@/components/dashboard/bill-to-fields'
import { APP_FIELD_CLASS, FormField } from '@/components/ui/form-field'
import {
  GuestIdDocumentFields,
  useGuestIdDocumentFields,
} from '@/components/dashboard/guest-id-document-fields'
import { formatGuestIdDocument } from '@/lib/guests/id-document'
import type { InvoiceExportRow } from '@/lib/export/types'
import type { PaymentMethod } from '@/types'
import { canEraseGuestData } from '@/lib/auth/tenant-access'
import {
  DIRECTORY_FILTERS,
  DIRECTORY_FILTER_LABEL,
  guestMatchesDirectoryFilter,
  guestRoomLabel,
  LOYALTY_LABEL,
  OCCUPANCY_LABEL,
  sortGuestDirectory,
  type GuestDirectoryFilter,
  type GuestLoyalty,
  type GuestOccupancy,
  type GuestRow,
} from '@/lib/guests/guest-directory'
import type { ReservationChannel, UserRole } from '@/types'

interface GuestsServerPagination {
  page: number
  totalPages: number
  totalItems: number
  pageSize: number
}

interface GuestsTableProps {
  guests: GuestRow[]
  initialSearch?: string
  openGuestId?: string
  readOnly?: boolean
  /** When set, erase/delete is shown only for manager+ roles. */
  staffRole?: UserRole
  serverPagination?: GuestsServerPagination
  initialStatus?: GuestDirectoryFilter | null
  hotelName?: string
  checkOutTime?: string
  timezone?: string
  vatMode?: VatMode
  taxRates?: HotelTaxRates
}

function occupancyClass(occupancy: GuestOccupancy) {
  switch (occupancy) {
    case 'overstay':
      return 'bg-red-700 text-white'
    case 'dispute_hold':
      return 'bg-amber-700 text-amber-50'
    case 'checking_out':
      return 'bg-orange-600 text-white'
    case 'in_house':
      return 'bg-amber-600 text-amber-50'
    case 'upcoming':
      return 'bg-sky-700 text-white'
    case 'departed':
      return 'bg-gray-500 text-gray-50'
    default:
      return 'bg-gray-200 text-gray-700'
  }
}

function loyaltyClass(loyalty: GuestLoyalty) {
  switch (loyalty) {
    case 'vip':
      return 'bg-[var(--brand-action)] text-white'
    case 'returning':
      return 'bg-blue-600 text-blue-50'
    default:
      return 'bg-gray-500 text-gray-50'
  }
}

function GuestDirectoryBadges({ guest, compact = false }: { guest: GuestRow; compact?: boolean }) {
  const pill = compact ? 'text-xs px-2.5 py-1 rounded-full font-semibold' : 'text-xs px-3 py-1.5 rounded-full font-semibold shadow-elevation-1'
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-1">
      {guest.occupancy !== 'none' && (
        <span className={`${pill} ${occupancyClass(guest.occupancy)}`}>
          {OCCUPANCY_LABEL[guest.occupancy]}
        </span>
      )}
      <span className={`${pill} ${loyaltyClass(guest.loyalty)}`}>{LOYALTY_LABEL[guest.loyalty]}</span>
    </span>
  )
}

const SOURCE_LABEL: Record<ReservationChannel, string> = {
  airbnb: 'Airbnb',
  booking_com: 'Booking.com',
  direct: 'Direct',
  walk_in: 'Walk-in',
  other: 'Other',
  emergency_gap: 'Emergency gap',
}

function formatDate(value: string | null) {
  if (!value) return '—'
  return new Date(value + 'T12:00:00').toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: '2-digit',
  })
}

function getSourceColor(source: ReservationChannel) {
  switch (source) {
    case 'direct':
      return 'bg-blue-100 text-blue-700'
    case 'airbnb':
      return 'bg-orange-100 text-orange-700'
    case 'booking_com':
      return 'bg-yellow-100 text-yellow-700'
    case 'walk_in':
      return 'bg-green-100 text-green-700'
    case 'emergency_gap':
      return 'bg-orange-100 text-orange-800'
    default:
      return 'bg-gray-100 text-gray-700'
  }
}

export function GuestsTable({
  guests,
  initialSearch = '',
  openGuestId,
  readOnly = false,
  staffRole,
  serverPagination,
  initialStatus = null,
  hotelName = '',
  checkOutTime = '11:00 AM',
  timezone = 'Africa/Accra',
  vatMode = 'exclusive',
  taxRates,
}: GuestsTableProps) {
  const canErase = canEraseGuestData(staffRole)
  const router = useRouter()
  const [searchQuery, setSearchQuery] = useState(initialSearch)
  const [selectedStatus, setSelectedStatus] = useState<GuestDirectoryFilter | null>(initialStatus)
  const [selectedGuest, setSelectedGuest] = useState<GuestRow | null>(null)
  const [stayDatePanel, setStayDatePanel] = useState<'extend' | 'reduce' | null>(null)
  const [stayInvoice, setStayInvoice] = useState<{
    id: string
    guestName: string
    reservationId: string
    preview?: InvoiceExportRow
    mode?: 'view' | 'collect'
  } | null>(null)

  useEffect(() => {
    if (!selectedGuest) return
    const next = guests.find((guest) => guest.id === selectedGuest.id)
    if (!next) return
    setSelectedGuest((current) =>
      current && current.id === next.id
        ? { ...current, stayInvoices: next.stayInvoices, invoiceBillToName: next.invoiceBillToName }
        : current,
    )
  }, [guests, selectedGuest?.id])

  useEffect(() => {
    setSearchQuery(initialSearch)
  }, [initialSearch])

  useEffect(() => {
    setSelectedStatus(initialStatus)
  }, [initialStatus])

  useEffect(() => {
    if (!serverPagination) return
    const trimmed = searchQuery.trim()
    if (trimmed === initialSearch.trim() && selectedStatus === initialStatus) return

    const timeout = window.setTimeout(() => {
      const params = new URLSearchParams()
      if (trimmed) params.set('q', trimmed)
      if (selectedStatus) params.set('status', selectedStatus)
      if (openGuestId) params.set('open', openGuestId)
      const qs = params.toString()
      router.replace(qs ? `?${qs}` : '?')
    }, 400)

    return () => window.clearTimeout(timeout)
  }, [
    searchQuery,
    initialSearch,
    selectedStatus,
    initialStatus,
    serverPagination,
    router,
    openGuestId,
  ])

  function pushGuestListPage(nextPage: number) {
    const params = new URLSearchParams()
    if (nextPage > 1) params.set('page', String(nextPage))
    if (searchQuery.trim()) params.set('q', searchQuery.trim())
    if (selectedStatus) params.set('status', selectedStatus)
    if (openGuestId) params.set('open', openGuestId)
    const qs = params.toString()
    router.push(qs ? `?${qs}` : '?')
  }

  useEffect(() => {
    if (!openGuestId) return
    const guest = guests.find((g) => g.id === openGuestId)
    if (guest) setSelectedGuest(guest)
  }, [openGuestId, guests])

  useEffect(() => {
    setStayDatePanel(null)
  }, [selectedGuest?.id])
  const [editingGuest, setEditingGuest] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())

  const filteredGuests = useMemo(() => {
    if (serverPagination) {
      if (!selectedStatus) return guests
      return guests.filter((guest) => guestMatchesDirectoryFilter(guest, selectedStatus))
    }

    const filtered = guests.filter((guest) => {
      const matchesSearch =
        guest.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (guest.email ?? '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (guest.phone ?? '').includes(searchQuery) ||
        (guest.idDocumentNumber ?? '').toLowerCase().includes(searchQuery.toLowerCase())
      const matchesStatus = guestMatchesDirectoryFilter(guest, selectedStatus)
      return matchesSearch && matchesStatus
    })
    return sortGuestDirectory(filtered)
  }, [guests, searchQuery, selectedStatus, serverPagination])

  const bulkSelected = useMemo(
    () => guests.filter((g) => selectedIds.has(g.id)),
    [guests, selectedIds],
  )

  const allFilteredSelected =
    filteredGuests.length > 0 && filteredGuests.every((g) => selectedIds.has(g.id))

  const clientPagination = usePagination(
    filteredGuests,
    10,
    `${searchQuery}|${selectedStatus ?? ''}`,
  )

  const displayGuests = serverPagination ? filteredGuests : clientPagination.paginatedItems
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
        setPage: pushGuestListPage,
      }
    : {
        page: clientPagination.page,
        totalPages: clientPagination.totalPages,
        totalItems: clientPagination.totalItems,
        rangeStart: clientPagination.rangeStart,
        rangeEnd: clientPagination.rangeEnd,
        setPage: clientPagination.setPage,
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
        filteredGuests.forEach((g) => next.delete(g.id))
      } else {
        filteredGuests.forEach((g) => next.add(g.id))
      }
      return next
    })
  }

  return (
    <>
      <GuestsBulkBar
        selected={bulkSelected}
        onClear={() => setSelectedIds(new Set())}
        hotelName={hotelName}
      />
      <div className="surface-card">
        <div className="surface-card-header flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold text-foreground">Guest Directory</h2>
            <p className="text-sm text-muted-foreground mt-1">{filteredGuests.length} guests</p>
          </div>
        </div>

        <div className="surface-card-header space-y-4">
          <div className="app-search-field">
            <Search className="h-5 w-5 text-muted-foreground" />
            <input
              type="search"
              aria-label="Search guests"
              placeholder="Search by name, email, phone, or ID…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="flex-1 bg-transparent outline-none text-foreground placeholder:text-muted-foreground"
            />
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-2">
            <button
              type="button"
              aria-pressed={selectedStatus === null}
              onClick={() => setSelectedStatus(null)}
              className={`filter-pill ${selectedStatus === null ? 'filter-pill--active' : ''}`}
            >
              All Guests
            </button>
            {DIRECTORY_FILTERS.map((status) => (
              <button
                key={status}
                type="button"
                aria-pressed={selectedStatus === status}
                onClick={() => setSelectedStatus(status)}
                className={`filter-pill ${selectedStatus === status ? 'filter-pill--active' : ''}`}
              >
                {DIRECTORY_FILTER_LABEL[status]}
              </button>
            ))}
          </div>
        </div>

        {filteredGuests.length === 0 && (
          <p className="px-6 py-12 text-center text-sm text-muted-foreground">
            No guests found. Register an in-house guest or check someone in to get started.
          </p>
        )}

        <div className="space-y-3 p-4 md:hidden">
          {displayGuests.map((guest) => (
            <div
              key={guest.id}
              className={`elevated-list-item flex gap-3 p-4 ${
                selectedIds.has(guest.id) ? 'ring-2 ring-primary/25' : ''
              }`}
            >
              <input
                type="checkbox"
                checked={selectedIds.has(guest.id)}
                onChange={() => toggleSelected(guest.id)}
                aria-label={`Select ${guest.name}`}
                className="mt-1 h-4 w-4 shrink-0 rounded border-border text-primary"
              />
              <button
                type="button"
                onClick={() => setSelectedGuest(guest)}
                className="min-w-0 flex-1 text-left"
              >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-foreground inline-flex flex-wrap items-center gap-2">
                    {guest.name}
                    {guest.doNotDisturb && <GuestDndBadge compact />}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {guestRoomLabel(guest)}
                  </p>
                </div>
                <GuestDirectoryBadges guest={guest} compact />
              </div>
              <div className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
                <Mail className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{guest.email ?? 'No email'}</span>
              </div>
              <div className="mt-3 flex items-center justify-between gap-2 text-sm">
                {guest.source ? (
                  <span className={`text-xs px-2.5 py-1 rounded-full font-semibold ${getSourceColor(guest.source)}`}>
                    {SOURCE_LABEL[guest.source]}
                  </span>
                ) : (
                  <span className="text-xs text-muted-foreground">{guest.totalStays} stays</span>
                )}
                <span className="font-bold text-foreground">₵{guest.totalSpent.toLocaleString()}</span>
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
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleSelectAllFiltered}
                    aria-label="Select all visible guests"
                    className="h-4 w-4 rounded border-border text-primary"
                  />
                </th>
                <th className="text-left font-semibold text-foreground">Guest Name</th>
                <th className="text-left font-semibold text-foreground">Contact</th>
                <th className="text-left font-semibold text-foreground">Source</th>
                <th className="text-center font-semibold text-foreground">Stays</th>
                <th className="text-right font-semibold text-foreground">Total stay value</th>
                <th className="text-center font-semibold text-foreground">Status</th>
              </tr>
            </thead>
            <tbody>
              {displayGuests.map((guest) => (
                <tr
                  key={guest.id}
                  className={`cursor-pointer ${
                    selectedIds.has(guest.id) ? 'is-selected' : ''
                  }`}
                  onClick={() => {
                    setSelectedGuest(guest)
                    setEditingGuest(!readOnly && !hasPhoneNumber(guest.phone))
                  }}
                >
                  <td className="px-6 py-4" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={selectedIds.has(guest.id)}
                      onChange={() => toggleSelected(guest.id)}
                      aria-label={`Select ${guest.name}`}
                      className="h-4 w-4 rounded border-border text-primary"
                    />
                  </td>
                  <td className="py-4 px-6">
                    <p className="font-semibold text-foreground inline-flex flex-wrap items-center gap-2">
                    {guest.name}
                    {guest.doNotDisturb && <GuestDndBadge compact />}
                  </p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {guestRoomLabel(guest)}
                    </p>
                  </td>
                  <td className="py-4 px-6">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Mail className="h-4 w-4" />
                        {guest.email ?? '—'}
                      </div>
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Phone className="h-4 w-4" />
                        {guest.phone ?? '—'}
                      </div>
                    </div>
                  </td>
                  <td className="py-4 px-6">
                    {guest.source ? (
                      <span className={`text-xs px-3 py-1.5 rounded-full font-semibold ${getSourceColor(guest.source)}`}>
                        {SOURCE_LABEL[guest.source]}
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="py-4 px-6 text-center">
                    <p className="font-bold text-foreground">{guest.totalStays}</p>
                  </td>
                  <td className="py-4 px-6 text-right">
                    <p className="font-bold text-foreground">₵{guest.totalSpent.toLocaleString()}</p>
                  </td>
                  <td className="py-4 px-6 text-center">
                    <GuestDirectoryBadges guest={guest} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {filteredGuests.length > 0 && (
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

      <CenteredModal
        open={!!selectedGuest}
        onClose={() => {
          setSelectedGuest(null)
          setEditingGuest(false)
        }}
        className="max-w-lg"
        aria-label="Guest details"
      >
        {selectedGuest && (
          <>
            <ModalHeader onClose={() => {
              setSelectedGuest(null)
              setEditingGuest(false)
            }}>
              <h3 className="text-xl font-semibold inline-flex flex-wrap items-center gap-2">
                {selectedGuest.name}
                {selectedGuest.doNotDisturb && <GuestDndBadge compact />}
              </h3>
            </ModalHeader>

            <ModalBody className="space-y-6">
              <div className="grid grid-cols-2 gap-4">
                <div className="info-block info-block-blue p-4">
                  <p className="modal-panel-subtle text-xs font-medium text-muted-foreground">
                    Total Stays
                  </p>
                  <p className="text-3xl font-bold text-blue-600 mt-2">{selectedGuest.totalStays}</p>
                </div>
                <div className="info-block info-block-emerald p-4">
                  <p className="modal-panel-subtle text-xs font-medium text-muted-foreground">
                    Total stay value
                  </p>
                  <p className="text-2xl font-bold text-amber-600 mt-2">
                    ₵{selectedGuest.totalSpent.toLocaleString()}
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-semibold">Contact Information</h4>
                  {!readOnly && !editingGuest && (
                    <button
                      type="button"
                      onClick={() => setEditingGuest(true)}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      {hasPhoneNumber(selectedGuest.phone) ? 'Edit' : 'Add phone'}
                    </button>
                  )}
                </div>
                {!readOnly && editingGuest ? (
                  <GuestEditForm
                    key={selectedGuest.id}
                    guest={selectedGuest}
                    onCancel={() => setEditingGuest(false)}
                    onSaved={() => {
                      setEditingGuest(false)
                      setSelectedGuest(null)
                      router.refresh()
                    }}
                  />
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center gap-3 surface-inset p-3 rounded-xl">
                      <Mail className="h-5 w-5 text-primary" />
                      <span className="text-sm">{selectedGuest.email ?? 'No email on file'}</span>
                    </div>
                    <div className="flex items-center gap-3 surface-inset p-3 rounded-xl">
                      <Phone className="h-5 w-5 text-primary" />
                      <span className="text-sm">{selectedGuest.phone ?? 'No phone on file'}</span>
                    </div>
                    <div className="flex items-center gap-3 surface-inset p-3 rounded-xl">
                      <FileText className="h-5 w-5 text-primary" />
                      <span className="text-sm">
                        {formatGuestIdDocument({
                          type: selectedGuest.idDocumentType,
                          number: selectedGuest.idDocumentNumber,
                          country: selectedGuest.idDocumentCountry,
                        })}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 surface-inset p-3 rounded-xl">
                      <BedDouble className="h-5 w-5 text-primary" />
                      <span className="text-sm">{guestRoomLabel(selectedGuest)}</span>
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <h4 className="font-semibold">Stay Details</h4>
                <div className="grid grid-cols-2 gap-3">
                  <div className="surface-inset p-3 rounded-xl">
                    <p className="modal-panel-subtle text-xs">Source</p>
                    <p className="text-sm font-semibold mt-1">
                      {selectedGuest.source ? SOURCE_LABEL[selectedGuest.source] : '—'}
                    </p>
                  </div>
                  <div className="surface-inset p-3 rounded-xl">
                    <p className="modal-panel-subtle text-xs">Last Stay</p>
                    <p className="text-sm font-semibold mt-1">{formatDate(selectedGuest.lastStay)}</p>
                  </div>
                  <div className="surface-inset p-3 rounded-xl">
                    <p className="modal-panel-subtle text-xs">Check-in</p>
                    <p className="text-sm font-semibold mt-1">{formatDate(selectedGuest.checkIn)}</p>
                  </div>
                  <div className="surface-inset p-3 rounded-xl">
                    <p className="modal-panel-subtle text-xs">Check-out</p>
                    <p className="text-sm font-semibold mt-1">{formatDate(selectedGuest.checkOut)}</p>
                  </div>
                </div>
              </div>

              {!readOnly && selectedGuest.isInHouse && selectedGuest.reservationId && (
                <GuestFolioPanel
                  guestId={selectedGuest.id}
                  guestName={selectedGuest.name}
                  reservationId={selectedGuest.reservationId}
                  readOnly={readOnly}
                  staffRole={staffRole}
                />
              )}

              {selectedGuest.reservationId && (selectedGuest.stayInvoices?.length ?? 0) > 0 && (
                <StayInvoicesList
                  invoices={selectedGuest.stayInvoices ?? []}
                  onView={(invoiceId, mode) => {
                    setStayInvoice({
                      id: invoiceId,
                      guestName: selectedGuest.name,
                      reservationId: selectedGuest.reservationId!,
                      mode: readOnly ? 'view' : mode,
                    })
                  }}
                />
              )}

              {!readOnly && staffRole !== 'receptionist' && selectedGuest.reservationId && (
                <StayHistorySplitPanel
                  reservationId={selectedGuest.reservationId}
                  onSplit={(invoiceId) => {
                    setStayInvoice({
                      id: invoiceId,
                      guestName: selectedGuest.name,
                      reservationId: selectedGuest.reservationId!,
                      mode: 'view',
                    })
                    router.refresh()
                  }}
                />
              )}

              {!readOnly && selectedGuest.isInHouse && selectedGuest.reservationId && (
                <GuestStayInvoicePanel
                  guest={selectedGuest}
                  vatMode={vatMode}
                  taxRates={taxRates}
                  onIssued={(invoiceId, preview, mode) => {
                    setStayInvoice({
                      id: invoiceId,
                      guestName: selectedGuest.name,
                      reservationId: selectedGuest.reservationId!,
                      preview,
                      mode,
                    })
                    router.refresh()
                  }}
                />
              )}

              {!readOnly && selectedGuest.isInHouse && !selectedGuest.reservationId && (
                <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-950">
                  No linked reservation — open Reservations to issue a stay invoice for this guest.
                </p>
              )}

              {!readOnly && <GuestAccessLink guest={selectedGuest} />}

              {!readOnly && selectedGuest.canCheckOut && selectedGuest.reservationId && (
                  <GuestExtendStayPanel
                    guest={selectedGuest}
                    open={stayDatePanel === 'extend'}
                    onOpenChange={(next) => setStayDatePanel(next ? 'extend' : null)}
                    onExtended={(payload) => {
                      const nextStatus = statusAfterStayExtension(
                        payload.checkOut,
                        todayISO(),
                      )
                      setSelectedGuest({
                        ...selectedGuest,
                        checkOut: payload.checkOut,
                        lastStay: payload.checkOut,
                        occupancy: nextStatus === 'overstay' ? 'overstay' : 'in_house',
                      })
                      if (
                        shouldCollectAfterStayExtension({
                          invoiceId: payload.invoiceId,
                          balanceDue: payload.balanceDue,
                          invoiceError: payload.invoiceError,
                        }) &&
                        payload.invoiceId
                      ) {
                        setStayInvoice({
                          id: payload.invoiceId,
                          guestName: selectedGuest.name,
                          reservationId: selectedGuest.reservationId!,
                          preview: payload.invoicePreview,
                        })
                      }
                      router.refresh()
                    }}
                  />
                )}

              {!readOnly &&
                selectedGuest.reservationId &&
                canReduceStay(
                  selectedGuest.occupancy === 'checking_out' ? 'checkout_in_progress' : 'checked_in',
                  selectedGuest.checkOut,
                  todayISO(),
                  selectedGuest.checkIn,
                ) &&
                (selectedGuest.occupancy === 'in_house' ||
                  selectedGuest.occupancy === 'checking_out') && (
                  <GuestReduceStayPanel
                    guest={selectedGuest}
                    staffRole={staffRole}
                    open={stayDatePanel === 'reduce'}
                    onOpenChange={(next) => setStayDatePanel(next ? 'reduce' : null)}
                    onReduced={(payload) => {
                      setSelectedGuest({
                        ...selectedGuest,
                        checkOut: payload.checkOut,
                        lastStay: payload.checkOut,
                        occupancy: 'in_house',
                      })
                      router.refresh()
                    }}
                  />
                )}

              {!readOnly && selectedGuest.canCheckOut && (
                <GuestCheckoutPanel
                  guest={selectedGuest}
                  checkOutTime={checkOutTime}
                  timezone={timezone}
                  vatMode={vatMode}
                  taxRates={taxRates}
                  onDone={() => {
                    setSelectedGuest(null)
                    router.refresh()
                  }}
                />
              )}

              {!readOnly && selectedGuest.occupancy === 'dispute_hold' && (
                <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-950">
                  {staffRole === 'owner' || staffRole === 'manager'
                    ? 'Billing dispute hold — guest stays in the room and folio stays open. Open Reservations to release the hold, begin checkout, or record a walkout.'
                    : 'Billing dispute hold — guest stays in the room. Ask a manager or owner to release the hold, check out, or record a walkout on Reservations.'}
                </p>
              )}

              {!readOnly && canErase && (
                <GuestDeletePanel
                  guest={selectedGuest}
                  onDone={() => {
                    setSelectedGuest(null)
                    router.refresh()
                  }}
                />
              )}

              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <CalendarDays className="h-3.5 w-3.5" />
                Status: <GuestDirectoryBadges guest={selectedGuest} compact />
              </div>
            </ModalBody>
          </>
        )}
      </CenteredModal>

      {stayInvoice && (
        <CheckoutInvoiceDialog
          invoiceId={stayInvoice.id}
          guestName={stayInvoice.guestName}
          initialInvoice={stayInvoice.preview}
          reservationId={stayInvoice.reservationId}
          mode={stayInvoice.mode ?? 'collect'}
          requireMinimumBeforeClose={
            (stayInvoice.mode ?? 'collect') === 'collect' && staffRole === 'receptionist'
          }
          vatMode={vatMode}
          taxRates={taxRates}
          onClose={() => {
            setStayInvoice(null)
            router.refresh()
          }}
          onSettled={() => router.refresh()}
        />
      )}
    </>
  )
}

function GuestStayInvoicePanel({
  guest,
  vatMode,
  taxRates,
  onIssued,
}: {
  guest: GuestRow
  vatMode: VatMode
  taxRates?: HotelTaxRates
  onIssued: (
    invoiceId: string,
    preview?: InvoiceExportRow,
    mode?: 'view' | 'collect',
  ) => void
}) {
  const [open, setOpen] = useState(false)
  const [includeTax, setIncludeTax] = useState(false)
  const [billToSameAsGuest, setBillToSameAsGuest] = useState(!guest.invoiceBillToName?.trim())
  const [billToName, setBillToName] = useState(guest.invoiceBillToName ?? '')
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function submit() {
    if (!guest.reservationId) return
    setError(null)
    startTransition(async () => {
      const result = await issueStayInvoice({
        reservationId: guest.reservationId,
        paymentMethod: 'cash',
        markAsPaid: false,
        includeTax,
        billToSameAsGuest,
        billToName: billToSameAsGuest ? undefined : billToName,
      })
      if (!result.success) {
        setError(result.error)
        return
      }
      toast.success(result.created ? 'Stay invoice ready — collect payment' : 'Invoice refreshed')
      setOpen(false)
      onIssued(result.invoiceId, result.invoicePreview)
    })
  }

  if ((guest.stayInvoices?.length ?? 0) > 0 && !open) {
    return null
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#D4A62E] py-3 text-sm font-semibold text-gray-900 shadow-elevation-1"
      >
        <Receipt className="h-4 w-4" />
        Generate stay invoice &amp; collect
      </button>
    )
  }

  return (
    <div className="space-y-3 rounded-xl surface-inset p-4">
      <p className="text-sm font-semibold">Generate stay invoice</p>
      <p className="text-xs text-muted-foreground">
        Creates the original stay invoice for check-in ({formatDate(guest.checkIn)}) → check-out (
        {formatDate(guest.checkOut)})
        {guest.roomNumber ? ` · Room ${guest.roomNumber}` : ''}. Later extensions get their own
        bills. Opens collect for full or partial payment.
      </p>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={includeTax}
          onChange={(e) => setIncludeTax(e.target.checked)}
        />
        Include VAT &amp; GRA levies
      </label>
      <TaxPreviewLines
        amount={
          (guest.stayInvoices?.length ?? 0) > 1
            ? (guest.stayInvoices ?? []).reduce((sum, row) => sum + row.balanceDue, 0)
            : (guest.stayChargeAmount ?? 0)
        }
        includeTax={includeTax}
        vatMode={vatMode}
        taxRates={taxRates}
        splitBills={(guest.stayInvoices?.length ?? 0) > 1}
      />
      <BillToFields
        guestName={guest.name}
        sameAsGuest={billToSameAsGuest}
        onSameAsGuestChange={setBillToSameAsGuest}
        billToName={billToName}
        onBillToNameChange={setBillToName}
      />
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="flex-1 rounded-lg border border-border py-2 text-sm font-semibold"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={pending || (!billToSameAsGuest && billToName.trim().length < 2)}
          onClick={submit}
          className="flex-[2] rounded-lg bg-[#D4A62E] py-2 text-sm font-semibold text-gray-900 disabled:opacity-50"
        >
          {pending ? 'Preparing…' : 'Continue to collect'}
        </button>
      </div>
    </div>
  )
}

function GuestDeletePanel({
  guest,
  onDone,
}: {
  guest: GuestRow
  onDone: () => void
}) {
  const [open, setOpen] = useState(false)
  const [pending, startTransition] = useTransition()
  const [loadingEligibility, setLoadingEligibility] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [eligibility, setEligibility] = useState<{
    isInHouse: boolean
    canSoftErase: boolean
    canHardDelete: boolean
    blockReason: string | null
    historyCounts: { reservations: number; invoices: number; complaints: number }
  } | null>(null)

  function openDialog() {
    setError(null)
    setEligibility(null)
    setOpen(true)
    setLoadingEligibility(true)
    void getGuestDeleteEligibility(guest.id).then((result) => {
      setLoadingEligibility(false)
      if (!result.success) {
        setError(result.error)
        return
      }
      setEligibility(result.data)
    })
  }

  function confirmDelete() {
    setError(null)
    startTransition(async () => {
      const result = await deleteGuest(guest.id)
      if (!result.success) {
        setError(result.error)
        return
      }
      toast.success('Guest removed from the directory')
      setOpen(false)
      onDone()
    })
  }

  return (
    <div className="space-y-3">
      {!open ? (
        <button
          type="button"
          onClick={openDialog}
          title="Remove guest from the directory"
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-red-50 py-3 text-sm font-semibold text-red-800"
        >
          <Trash2 className="h-4 w-4" />
          Delete guest
        </button>
      ) : (
        <div className="space-y-3 rounded-2xl bg-red-50/80 px-4 py-4">
          <h3 className="text-sm font-semibold text-red-950">Delete {guest.name}?</h3>
          {loadingEligibility && (
            <p className="text-sm text-muted-foreground">Checking stay and billing history…</p>
          )}
          {eligibility?.blockReason && (
            <p className="text-sm text-amber-950">{eligibility.blockReason}</p>
          )}
          {eligibility && (
            <p className="text-sm text-red-950/80">
              {eligibility.canHardDelete
                ? 'This record has no stay or billing history and will be permanently deleted.'
                : `Personal data is erased and the guest leaves this list. ${eligibility.historyCounts.reservations} reservation${eligibility.historyCounts.reservations === 1 ? '' : 's'} and ${eligibility.historyCounts.invoices} invoice${eligibility.historyCounts.invoices === 1 ? '' : 's'} stay on file for compliance.`}
            </p>
          )}
          {error && <p className="text-sm text-red-800">{error}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pending}
              onClick={() => setOpen(false)}
              className="flex-1 rounded-xl bg-white/80 py-2.5 text-sm font-semibold text-muted-foreground disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={pending || loadingEligibility || !eligibility}
              onClick={confirmDelete}
              className="flex-[2] rounded-xl bg-red-700 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {pending ? 'Deleting…' : 'Delete guest'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function GuestExtendStayPanel({
  guest,
  open,
  onOpenChange,
  onExtended,
}: {
  guest: GuestRow
  open: boolean
  onOpenChange: (open: boolean) => void
  onExtended: (payload: {
    checkOut: string
    invoiceId: string | null
    invoicePreview?: InvoiceExportRow
    balanceDue: number
    invoiceError?: string
  }) => void
}) {
  const currentOut = guest.checkOut ?? ''
  const [newCheckOut, setNewCheckOut] = useState(() =>
    currentOut ? addDaysISO(currentOut, 1) : '',
  )
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    if (currentOut) setNewCheckOut(addDaysISO(currentOut, 1))
  }, [currentOut, guest.reservationId])

  if (!guest.reservationId || !currentOut) return null

  function submit() {
    if (!guest.reservationId) return
    setError(null)
    startTransition(async () => {
      const result = await extendStay(guest.reservationId!, newCheckOut)
      if (!result.success) {
        const rooms = result.suggestions?.map((r) => r.number).join(', ')
        setError(
          rooms ? `${result.error} Try room ${rooms}.` : (result.error ?? 'Could not extend stay.'),
        )
        toast.error(result.error ?? 'Could not extend stay.')
        return
      }
      if (result.data?.invoiceError) {
        toast.error(`Stay extended, but invoice failed: ${result.data.invoiceError}`)
      } else if (
        shouldCollectAfterStayExtension({
          invoiceId: result.data?.invoiceId,
          balanceDue: result.data?.balanceDue ?? 0,
          invoiceError: result.data?.invoiceError,
        })
      ) {
        toast.success('Stay extended — collect extra nights at the desk.')
      } else {
        toast.success('Stay extended')
      }
      onOpenChange(false)
      onExtended({
        checkOut: newCheckOut,
        invoiceId: result.data?.invoiceId ?? null,
        invoicePreview: result.data?.invoicePreview,
        balanceDue: result.data?.balanceDue ?? 0,
        invoiceError: result.data?.invoiceError,
      })
    })
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => onOpenChange(true)}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-white py-3 text-sm font-semibold text-foreground shadow-elevation-1"
      >
        <CalendarPlus className="h-4 w-4" />
        Extend stay
      </button>
    )
  }

  return (
    <div className="space-y-3 rounded-xl surface-inset p-4">
      <p className="text-sm font-semibold">Extend stay</p>
      <p className="text-xs text-muted-foreground">
        Current check-out {currentOut}. Extra nights get their own invoice — the original stay bill
        is not rewritten and stays printable. Room total and portal access update. Overstay and
        checkout-in-progress stays return to in house when the new date is after today.
      </p>
      <FormField label="New check-out date">
        <input
          type="date"
          value={newCheckOut}
          min={addDaysISO(currentOut, 1)}
          onChange={(e) => setNewCheckOut(e.target.value)}
          className={APP_FIELD_CLASS}
        />
      </FormField>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          className="flex-1 rounded-xl bg-white py-2 text-sm font-semibold shadow-elevation-1"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={pending || !newCheckOut || newCheckOut <= currentOut}
          onClick={submit}
          className="flex-[2] rounded-xl bg-primary py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
        >
          {pending ? 'Saving…' : 'Extend'}
        </button>
      </div>
    </div>
  )
}

function GuestReduceStayPanel({
  guest,
  staffRole,
  open,
  onOpenChange,
  onReduced,
}: {
  guest: GuestRow
  staffRole?: UserRole
  open: boolean
  onOpenChange: (open: boolean) => void
  onReduced: (payload: { checkOut: string }) => void
}) {
  const currentOut = guest.checkOut ?? ''
  const today = todayISO()
  const minOut = minReduceCheckOut(today, guest.checkIn)
  const maxOut = currentOut ? maxReduceCheckOut(currentOut) : ''
  const [newCheckOut, setNewCheckOut] = useState(() => maxOut)
  const [submittedRequestId, setSubmittedRequestId] = useState<string | null>(null)
  const [canCancelSubmittedRequest, setCanCancelSubmittedRequest] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    if (currentOut) setNewCheckOut(maxReduceCheckOut(currentOut))
    setSubmittedRequestId(null)
    setCanCancelSubmittedRequest(false)
  }, [currentOut, guest.reservationId])

  useEffect(() => {
    if (staffRole !== 'receptionist' || !guest.reservationId) return
    let active = true
    void getPendingStayReductionRequest(guest.reservationId).then((result) => {
      if (!active || !result.success || !result.data) return
      setSubmittedRequestId(result.data.eventId)
      setNewCheckOut(result.data.requestedCheckOut)
      setCanCancelSubmittedRequest(result.data.requestedByMe)
    })
    return () => {
      active = false
    }
  }, [guest.reservationId, staffRole])

  if (!guest.reservationId || !currentOut || !maxOut) return null

  function submit() {
    if (!guest.reservationId) return
    setError(null)
    startTransition(async () => {
      if (staffRole === 'receptionist') {
        const requested = await requestStayReduction(guest.reservationId!, newCheckOut)
        if (!requested.success) {
          setError(requested.error ?? 'Could not submit the approval request.')
          toast.error(requested.error ?? 'Could not submit the approval request.')
          return
        }
        setSubmittedRequestId(requested.data!.requestEventId)
        setCanCancelSubmittedRequest(true)
        toast.success('Manager approval requested. The stay and bill are unchanged until approval.')
        return
      }
      const result = await reduceStay(guest.reservationId!, newCheckOut)
      if (!result.success) {
        setError(result.error ?? 'Could not shorten stay.')
        toast.error(result.error ?? 'Could not shorten stay.')
        return
      }
      if (result.data?.invoiceError) {
        toast.error(`Stay shortened, but invoice failed: ${result.data.invoiceError}`)
      } else if ((result.data?.creditAmount ?? 0) > 0.009) {
        const credit = result.data!.creditAmount
        toast.success(
          `Stay shortened. ₵${credit.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} credit remains — refunds are owner-only.`,
        )
      } else {
        toast.success('Stay shortened')
      }
      onOpenChange(false)
      onReduced({ checkOut: newCheckOut })
    })
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => onOpenChange(true)}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-white py-3 text-sm font-semibold text-foreground shadow-elevation-1"
      >
        <CalendarMinus className="h-4 w-4" />
        {staffRole === 'receptionist' ? 'Request shorter stay' : 'Shorten stay'}
      </button>
    )
  }

  function cancelRequest() {
    if (!guest.reservationId || !submittedRequestId) return
    setError(null)
    startTransition(async () => {
      const result = await cancelStayReductionRequest(guest.reservationId!, submittedRequestId)
      if (!result.success) {
        setError(result.error ?? 'Could not cancel the approval request.')
        toast.error(result.error ?? 'Could not cancel the approval request.')
        return
      }
      setSubmittedRequestId(null)
      setCanCancelSubmittedRequest(false)
      toast.success('Stay-shortening request cancelled.')
    })
  }

  if (submittedRequestId) {
    return (
      <div aria-live="polite" className="space-y-3 rounded-xl bg-amber-50 p-4 text-amber-950 shadow-elevation-1">
        <div>
          <p className="text-sm font-semibold">Manager approval requested</p>
          <p className="mt-1 text-xs text-amber-950/85">
            Requested check-out: <strong>{newCheckOut}</strong>. The stay and bill remain unchanged until approval.
          </p>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="min-h-11 flex-1 rounded-xl bg-white py-2 text-sm font-semibold shadow-elevation-1"
          >
            Close
          </button>
          {canCancelSubmittedRequest && (
            <button
              type="button"
              disabled={pending}
              onClick={cancelRequest}
              className="min-h-11 flex-1 rounded-xl bg-white py-2 text-sm font-semibold shadow-elevation-1 disabled:opacity-50"
            >
              {pending ? 'Saving…' : 'Cancel request'}
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-3 rounded-xl surface-inset p-4">
      <p className="text-sm font-semibold">
        {staffRole === 'receptionist' ? 'Request a shorter stay' : 'Shorten stay'}
      </p>
      <p className="text-xs text-muted-foreground">
        {staffRole === 'receptionist'
          ? `Current check-out ${currentOut}. A manager must approve before the dates, bill, or guest access change.`
          : `Current check-out ${currentOut}. New date must be tomorrow or later, and before the current check-out. Unused nights come off the latest extension first; extra already collected stays as credit.`}
      </p>
      <FormField label="New check-out date">
        <input
          type="date"
          value={newCheckOut}
          min={minOut}
          max={maxOut}
          onChange={(e) => setNewCheckOut(e.target.value)}
          className={APP_FIELD_CLASS}
        />
      </FormField>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => onOpenChange(false)}
          className="flex-1 rounded-xl bg-white py-2 text-sm font-semibold shadow-elevation-1"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={
            pending ||
            !newCheckOut ||
            newCheckOut < minOut ||
            newCheckOut > maxOut ||
            newCheckOut >= currentOut
          }
          onClick={submit}
          className="flex-[2] rounded-xl bg-primary py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
        >
          {pending ? 'Saving…' : staffRole === 'receptionist' ? 'Request approval' : 'Shorten'}
        </button>
      </div>
    </div>
  )
}

function GuestCheckoutPanel({
  guest,
  checkOutTime,
  timezone,
  vatMode,
  taxRates,
  onDone,
}: {
  guest: GuestRow
  checkOutTime: string
  timezone: string
  vatMode: VatMode
  taxRates?: HotelTaxRates
  onDone: () => void
}) {
  const checkoutLabel = checkoutTimingLabel({
    checkOutDate: guest.checkOut ?? '',
    checkOutTime,
    timezone,
  })
  const confirmLabel = confirmCheckoutLabel({
    checkOutDate: guest.checkOut ?? '',
    checkOutTime,
    timezone,
  })
  const [open, setOpen] = useState(false)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash')
  const [earlyCheckout, setEarlyCheckout] = useState(false)
  const [markAsPaid, setMarkAsPaid] = useState(true)
  const [includeTax, setIncludeTax] = useState(false)
  const [billToSameAsGuest, setBillToSameAsGuest] = useState(!guest.invoiceBillToName?.trim())
  const [billToName, setBillToName] = useState(guest.invoiceBillToName ?? '')
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const methods: PaymentMethod[] = [
    'cash',
    'mtn_momo',
    'telecel_cash',
    'airteltigo',
    'visa',
    'mastercard',
    'bank_transfer',
  ]

  function submit() {
    setError(null)
    startTransition(async () => {
      const result = await checkOutGuest({
        guestId: guest.id,
        paymentMethod,
        earlyCheckout,
        markAsPaid,
        includeTax,
        billToSameAsGuest,
        billToName: billToSameAsGuest ? undefined : billToName,
      })
      if (result.success) {
        toast.success('Guest checked out')
        onDone()
      } else setError(result.error ?? 'Check-out failed.')
    })
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand-action)] py-3 text-sm font-semibold text-white shadow-elevation-1"
      >
        <LogOut className="h-4 w-4" />
        {checkoutLabel}
      </button>
    )
  }

  return (
    <div className="space-y-3 rounded-xl surface-inset p-4">
      <p className="text-sm font-semibold">Complete checkout</p>
      <p className="text-xs text-muted-foreground">
        Stay payment is taken at check-in. Checkout leaves earlier invoices as issued, puts
        extras on the latest, then releases the room. Collect remaining balance if outstanding —
        use Walkout on Reservations if they left unpaid.
      </p>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={includeTax}
          onChange={(e) => setIncludeTax(e.target.checked)}
        />
        Include VAT &amp; GRA levies on invoice refresh
      </label>
      <TaxPreviewLines
        amount={
          (guest.stayInvoices?.length ?? 0) > 1
            ? (guest.stayInvoices ?? []).reduce((sum, row) => sum + row.balanceDue, 0)
            : (guest.stayChargeAmount ?? 0)
        }
        includeTax={includeTax}
        vatMode={vatMode}
        taxRates={taxRates}
        splitBills={(guest.stayInvoices?.length ?? 0) > 1}
      />
      <BillToFields
        guestName={guest.name}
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
      <select
        value={paymentMethod}
        onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
        className="w-full rounded-lg border border-border px-3 py-2 text-sm"
      >
        {methods.map((m) => (
          <option key={m} value={m}>
            {PAYMENT_METHOD_LABELS[m]}
          </option>
        ))}
      </select>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={markAsPaid}
          onChange={(e) => setMarkAsPaid(e.target.checked)}
        />
        Any remaining balance received now (required if outstanding)
      </label>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="flex-1 rounded-lg border border-border py-2 text-sm font-semibold"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={pending || !markAsPaid || (!billToSameAsGuest && billToName.trim().length < 2)}
          onClick={submit}
          className="flex-[2] rounded-lg bg-[var(--brand-action)] py-2 text-sm font-semibold text-white disabled:opacity-50"
        >
          {pending ? 'Processing…' : confirmLabel}
        </button>
      </div>
    </div>
  )
}

function GuestAccessLink({ guest }: { guest: GuestRow }) {
  const router = useRouter()
  const [token, setToken] = useState<string | null>(guest.token)
  const [expiresAt, setExpiresAt] = useState<string | null>(guest.tokenExpiresAt)
  const [pin, setPin] = useState<string | null>(guest.portalPin)
  const [qr, setQr] = useState('')
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  // Sync local state when a different guest is opened.
  useEffect(() => {
    setToken(guest.token)
    setExpiresAt(guest.tokenExpiresAt)
    setPin(guest.portalPin)
    setError(null)
  }, [guest.id, guest.token, guest.tokenExpiresAt, guest.portalPin])

  const url = token ? `${window.location.origin}/guest/enter?t=${encodeURIComponent(token)}` : ''
  const expired = expiresAt ? new Date(expiresAt).getTime() < Date.now() : false
  const linkActive = Boolean(token) && !expired

  useEffect(() => {
    if (!url || expired) {
      setQr('')
      return
    }
    QRCode.toDataURL(url, { width: 240 })
      .then(setQr)
      .catch(() => setQr(''))
  }, [url, expired])

  async function copy() {
    await navigator.clipboard.writeText(url)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  function handleRevoke() {
    setError(null)
    startTransition(async () => {
      const result = await revokeGuestAccess(guest.id)
      if (result.success) {
        setToken(null)
        setExpiresAt(new Date().toISOString())
        router.refresh()
      } else {
        setError(result.error)
      }
    })
  }

  function handleRegenerate() {
    setError(null)
    startTransition(async () => {
      const result = await regenerateGuestAccess(guest.id)
      if (result.success && result.data) {
        setToken(result.data.token)
        setExpiresAt(result.data.tokenExpiresAt)
        setPin(result.data.portalPin)
        router.refresh()
      } else if (!result.success) {
        setError(result.error)
      }
    })
  }

  const message = guestPortalWhatsAppMessage({
    guestName: guest.name,
    roomNumber: guest.roomNumber,
    pin,
    url,
  })
  const waHref = guest.phone ? whatsAppHref(guest.phone, message) : ''
  const mailHref = guest.email
    ? `mailto:${guest.email}?subject=${encodeURIComponent('Your guest portal access link')}&body=${encodeURIComponent(message)}`
    : null

  return (
    <div className="space-y-3">
      <h4 className="flex items-center gap-2 font-semibold">
        <Link2 className="h-4 w-4 text-primary" />
        Guest Access Link
      </h4>

      {!linkActive ? (
        <div className="space-y-3">
          <p className="surface-inset rounded-xl p-3 text-sm text-muted-foreground">
            {guest.isInHouse
              ? token === null
                ? 'No active access link. Generate one to give this guest portal access.'
                : 'This access link has expired (stay ended).'
              : 'Portal access ended at check-out. Issue a new link only after they are in-house again.'}
          </p>
          {guest.isInHouse && (
            <button
              type="button"
              onClick={handleRegenerate}
              disabled={pending}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground shadow-elevation-1 transition-all hover:shadow-elevation-2 disabled:opacity-50"
            >
              <KeyRound className="h-4 w-4" />
              {pending ? 'Generating…' : 'Generate new link'}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center gap-2 surface-inset rounded-xl p-3">
            <span className="flex-1 truncate text-xs text-muted-foreground">{url}</span>
            <button
              type="button"
              onClick={copy}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-elevation-1 transition-all hover:shadow-elevation-2"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 surface-inset rounded-xl p-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-muted-foreground">Portal login code</p>
              <p className="text-[11px] text-muted-foreground/80">
                Guest enters room number + this code after scanning the property QR.
              </p>
            </div>
            {pin ? (
              <span className="shrink-0 rounded-lg bg-primary/10 px-3 py-1.5 font-mono text-lg font-bold tracking-[0.3em] text-primary">
                {pin}
              </span>
            ) : guest.isInHouse ? (
              <button
                type="button"
                onClick={handleRegenerate}
                disabled={pending}
                className="shrink-0 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
              >
                {pending ? 'Creating…' : 'Create code'}
              </button>
            ) : (
              <span className="text-xs text-muted-foreground">Ended</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-4">
            {qr && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={qr}
                alt="Guest portal QR code"
                className="h-28 w-28 rounded-lg border border-border bg-white p-1"
              />
            )}
            <div className="flex flex-1 flex-col gap-2">
              {waHref ? (
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#25D366] px-3 py-2 text-sm font-semibold text-white shadow-elevation-1 transition-all hover:shadow-elevation-2"
                >
                  <MessageCircle className="h-4 w-4" />
                  Share via WhatsApp
                </a>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Add a phone number on this guest to open their WhatsApp chat.
                </p>
              )}
              {mailHref && (
                <a
                  href={mailHref}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-secondary px-3 py-2 text-sm font-semibold text-foreground shadow-elevation-1 transition-all hover:shadow-elevation-2"
                >
                  <Mail className="h-4 w-4" />
                  Share via Email
                </a>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            {guest.isInHouse && (
              <button
                type="button"
                onClick={handleRegenerate}
                disabled={pending}
                className="inline-flex items-center gap-1.5 rounded-lg bg-secondary px-3 py-1.5 text-xs font-semibold text-foreground shadow-elevation-1 transition-all hover:shadow-elevation-2 disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Regenerate
              </button>
            )}
            <button
              type="button"
              onClick={handleRevoke}
              disabled={pending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-600 shadow-elevation-1 transition-all hover:shadow-elevation-2 disabled:opacity-50"
            >
              <Ban className="h-3.5 w-3.5" />
              Revoke link
            </button>
          </div>
        </div>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  )
}

function GuestEditForm({
  guest,
  onCancel,
  onSaved,
}: {
  guest: GuestRow
  onCancel: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState(guest.name)
  const [email, setEmail] = useState(guest.email ?? '')
  const [phone, setPhone] = useState(guest.phone ?? '')
  const idFields = useGuestIdDocumentFields({
    type: guest.idDocumentType,
    number: guest.idDocumentNumber,
    country: guest.idDocumentCountry,
  })
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function save() {
    setError(null)
    startTransition(async () => {
      const result = await updateGuest({
        guestId: guest.id,
        name,
        email: email || undefined,
        phone,
        ...idFields.payload,
      })
      if (result.success) {
        toast.success('Guest profile updated')
        onSaved()
      } else {
        setError(result.error ?? 'Could not save.')
        toast.error(result.error ?? 'Could not save.')
      }
    })
  }

  return (
    <div className="space-y-3 rounded-xl surface-inset p-4">
      <div>
        <label className="text-xs font-semibold text-muted-foreground">Name</label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-sm"
        />
      </div>
      <div>
        <label className="text-xs font-semibold text-muted-foreground">Email</label>
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-sm"
        />
      </div>
      <div>
        <label className="text-xs font-semibold text-muted-foreground">Phone</label>
        <input
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          className="mt-1 w-full rounded-lg border border-border px-3 py-2 text-sm"
        />
      </div>
      <GuestIdDocumentFields state={idFields.state} onChange={idFields.setState} allowNone />
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 rounded-lg bg-secondary py-2 text-sm font-semibold"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={save}
          className="flex-1 rounded-lg bg-primary py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
        >
          {pending ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  )
}
