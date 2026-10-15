import { getProfile } from '@/lib/auth/get-profile'
import { createClient } from '@/lib/supabase/server'
import { demoRead, isDemoHit } from '@/lib/demo/read'
import { getDemoGuestsPage } from '@/lib/demo/page-data'
import { revealStoredPortalPin } from '@/lib/guest/portal-pin-crypto'
import {
  latestHotelInvoiceId,
  limitInvoicesForReceptionist,
} from '@/lib/billing/receptionist-invoice-scope'
import { summarizeStayInvoices, visibleStayInvoices } from '@/lib/billing/stay-periods'
import { OCCUPYING_STATUSES } from '@/lib/reservations/lifecycle'
import {
  buildGuestDirectoryFields,
  guestMatchesDirectoryFilter,
  isRedactedGuestName,
  REDACTED_GUEST_NAME,
  sortGuestDirectory,
  type GuestDirectoryFilter,
  type GuestRow,
} from '@/lib/guests/guest-directory'
import { guestIdDocumentFromRow } from '@/lib/guests/id-document'
import {
  clampLimit,
  DEFAULT_LIST_LIMIT,
  MAX_LIST_LIMIT,
  pageToOffset,
  totalPagesForCount,
} from '@/lib/data/pagination'
import type { DbReservation } from '@/types'

export type { GuestRow, GuestDirectoryFilter, GuestLoyalty, GuestOccupancy } from '@/lib/guests/guest-directory'
export { sortGuestDirectory, parseGuestDirectoryFilter } from '@/lib/guests/guest-directory'
/** @deprecated Use GuestDirectoryFilter */
export type { GuestDirectoryFilter as GuestStatus } from '@/lib/guests/guest-directory'

export interface GuestsPageResult {
  guests: GuestRow[]
  totalCount: number
  page: number
  pageSize: number
  totalPages: number
}

interface GuestQueryRow {
  id: string
  name: string
  email: string | null
  phone: string | null
  ghana_card_number?: string | null
  id_document_type?: string | null
  id_document_number?: string | null
  id_document_country?: string | null
  room_id: string | null
  check_in: string | null
  check_out: string | null
  created_at: string | null
  token: string | null
  token_expires_at: string | null
  portal_pin?: string | null
  do_not_disturb?: boolean | null
  rooms?: { number: string } | null
}

const GUEST_LIST_COLUMNS =
  'id, name, email, phone, ghana_card_number, id_document_type, id_document_number, id_document_country, room_id, check_in, check_out, created_at, token, token_expires_at, portal_pin, do_not_disturb, rooms(number)'

async function mapGuestRows(
  supabase: Awaited<ReturnType<typeof createClient>>,
  hotelId: string,
  guests: GuestQueryRow[],
  reservations: DbReservation[],
  role?: string | null,
): Promise<GuestRow[]> {
  const byGuest = new Map<string, DbReservation[]>()
  for (const res of reservations) {
    if (!res.guest_id) continue
    const list = byGuest.get(res.guest_id) ?? []
    list.push(res)
    byGuest.set(res.guest_id, list)
  }

  const visibleGuests = guests.filter((guest) => !isRedactedGuestName(guest.name))
  const derivedByGuest = visibleGuests.map((guest) => ({
    guest,
    derived: buildGuestDirectoryFields({
      reservations: byGuest.get(guest.id) ?? [],
      guestRoomId: guest.room_id,
      guestCheckIn: guest.check_in,
      guestCheckOut: guest.check_out,
    }),
  }))
  const historicalRoomIds = [
    ...new Set(
      derivedByGuest
        .filter(({ guest, derived }) => !guest.rooms?.number && derived.stayRoomId)
        .map(({ derived }) => derived.stayRoomId as string),
    ),
  ]
  const historicalRoomNumbers = await loadRoomNumbers(supabase, hotelId, historicalRoomIds)

  const rows = await Promise.all(
    derivedByGuest.map(async ({ guest, derived }) => {
      const idDocument = guestIdDocumentFromRow(guest)
      const roomNumber =
        guest.rooms?.number ??
        (derived.stayRoomId ? (historicalRoomNumbers.get(derived.stayRoomId) ?? null) : null)

      return {
        id: guest.id,
        name: guest.name,
        email: guest.email,
        phone: guest.phone,
        idDocumentType: idDocument.type,
        idDocumentNumber: idDocument.number,
        idDocumentCountry: idDocument.country,
        ghanaCardNumber: idDocument.type === 'ghana_card' ? idDocument.number : null,
        roomNumber,
        roomId: guest.room_id ?? derived.stayRoomId,
        checkIn: derived.checkIn,
        checkOut: derived.checkOut,
        totalStays: derived.totalStays,
        totalSpent: derived.totalSpent,
        lastStay: derived.lastStay,
        occupancy: derived.occupancy,
        loyalty: derived.loyalty,
        source: derived.source,
        token: guest.token,
        tokenExpiresAt: guest.token_expires_at,
        portalPin: await revealStoredPortalPin(guest.portal_pin),
        reservationId: derived.reservationId,
        invoiceBillToName: null as string | null,
        stayChargeAmount: stayChargeFor(byGuest.get(guest.id) ?? [], derived.reservationId),
        stayInvoices: [] as GuestRow['stayInvoices'],
        isInHouse: derived.isInHouse,
        canCheckOut: derived.canCheckOut,
        doNotDisturb: Boolean(guest.do_not_disturb),
      }
    }),
  )

  return attachInvoiceBillTo(supabase, hotelId, sortGuestDirectory(rows), role)
}

function stayChargeFor(reservations: DbReservation[], reservationId: string | null): number {
  if (!reservationId) return 0
  const stay = reservations.find((row) => row.id === reservationId)
  if (!stay) return 0
  return Math.max(0, Number(stay.total_amount ?? 0) - Number(stay.discount_amount ?? 0))
}

async function attachInvoiceBillTo(
  supabase: Awaited<ReturnType<typeof createClient>>,
  hotelId: string,
  rows: GuestRow[],
  role?: string | null,
): Promise<GuestRow[]> {
  const reservationIds = [
    ...new Set(rows.map((r) => r.reservationId).filter((id): id is string => Boolean(id))),
  ]
  if (!reservationIds.length) return rows

  const { data } = await supabase
    .from('invoices')
    .select(
      'reservation_id, bill_to_name, id, invoice_number, total_amount, amount_paid, payment_status, billing_period_start, billing_period_end',
    )
    .eq('hotel_id', hotelId)
    .in('reservation_id', reservationIds)

  const latestInvoiceId =
    role === 'receptionist' ? await latestHotelInvoiceId(supabase, hotelId) : null
  const visibleInvoices = limitInvoicesForReceptionist(role, data ?? [], latestInvoiceId)
  const invoicesByReservation = new Map<string, typeof visibleInvoices>()
  for (const inv of visibleInvoices) {
    if (!inv.reservation_id) continue
    const list = invoicesByReservation.get(inv.reservation_id) ?? []
    list.push(inv)
    invoicesByReservation.set(inv.reservation_id, list)
  }

  const guestByReservation = new Map(
    rows.filter((row) => row.reservationId).map((row) => [row.reservationId!, row]),
  )

  return rows.map((row) => {
    if (!row.reservationId) return row
    const invoiceRows = invoicesByReservation.get(row.reservationId) ?? []
    const guest = guestByReservation.get(row.reservationId)
    const summarized = summarizeStayInvoices(
      invoiceRows,
      guest?.checkIn ?? invoiceRows[0]?.billing_period_start ?? '',
      guest?.checkOut ?? invoiceRows[invoiceRows.length - 1]?.billing_period_end ?? '',
    )
    const collect =
      invoiceRows.find((inv) => inv.id === summarized.collectInvoiceId) ?? invoiceRows[0]
    return {
      ...row,
      invoiceBillToName: collect?.bill_to_name?.trim() || null,
      stayInvoices: visibleStayInvoices(summarized.items),
    }
  })
}

async function loadRoomNumbers(
  supabase: Awaited<ReturnType<typeof createClient>>,
  hotelId: string,
  roomIds: string[],
): Promise<Map<string, string>> {
  if (!roomIds.length) return new Map()

  const { data } = await supabase
    .from('rooms')
    .select('id, number')
    .eq('hotel_id', hotelId)
    .in('id', roomIds)

  return new Map((data ?? []).map((room) => [room.id, room.number]))
}

async function loadReservationsForGuests(
  supabase: Awaited<ReturnType<typeof createClient>>,
  hotelId: string,
  guestIds: string[],
): Promise<DbReservation[]> {
  if (!guestIds.length) return []

  const { data } = await supabase
    .from('reservations')
    .select('*')
    .eq('hotel_id', hotelId)
    .in('guest_id', guestIds)
    .order('created_at', { ascending: false })

  return (data ?? []) as DbReservation[]
}

async function loadOccupyingGuestIds(
  supabase: Awaited<ReturnType<typeof createClient>>,
  hotelId: string,
): Promise<string[]> {
  const [{ data: stays }, { data: occupying }] = await Promise.all([
    supabase
      .from('reservations')
      .select('guest_id')
      .eq('hotel_id', hotelId)
      .in('status', [...OCCUPYING_STATUSES])
      .not('guest_id', 'is', null),
    supabase
      .from('guests')
      .select('id')
      .eq('hotel_id', hotelId)
      .neq('name', REDACTED_GUEST_NAME)
      .not('room_id', 'is', null),
  ])

  const ids = new Set<string>()
  for (const row of stays ?? []) {
    if (row.guest_id) ids.add(row.guest_id)
  }
  for (const row of occupying ?? []) ids.add(row.id)
  if (ids.size === 0) return []

  const { data: visible } = await supabase
    .from('guests')
    .select('id')
    .eq('hotel_id', hotelId)
    .neq('name', REDACTED_GUEST_NAME)
    .in('id', [...ids])

  return (visible ?? []).map((row) => row.id)
}

function excludeGuestIdsFilter(ids: string[]): string | null {
  if (!ids.length) return null
  return `(${ids.join(',')})`
}

async function paginateMappedGuests(
  rows: GuestRow[],
  page: number,
  pageSize: number,
  filter: GuestDirectoryFilter | null,
): Promise<GuestsPageResult> {
  const filtered = filter
    ? rows.filter((guest) => guestMatchesDirectoryFilter(guest, filter))
    : rows
  const sorted = sortGuestDirectory(filtered)
  const totalCount = sorted.length
  const offset = pageToOffset(page, pageSize)
  return {
    guests: sorted.slice(offset, offset + pageSize),
    totalCount,
    page,
    pageSize,
    totalPages: totalPagesForCount(totalCount, pageSize),
  }
}

export async function getGuestsPage(options?: {
  page?: number
  pageSize?: number
  search?: string
  status?: GuestDirectoryFilter | null
}): Promise<GuestsPageResult> {
  const pageSize = Math.min(options?.pageSize ?? 10, DEFAULT_LIST_LIMIT)
  const page = options?.page ?? 1
  const search = options?.search?.trim() ?? ''
  const status = options?.status ?? null

  {
    const demo = demoRead(() => {
      return getDemoGuestsPage({ page, pageSize, search, status })
    })
    if (isDemoHit(demo)) return demo
  }

  const empty: GuestsPageResult = {
    guests: [],
    totalCount: 0,
    page: 1,
    pageSize,
    totalPages: 1,
  }

  const profile = await getProfile()
  if (!profile?.hotel_id) return empty

  const supabase = await createClient()
  const hotelId = profile.hotel_id

  if (status || search) {
    let guestQuery = supabase
      .from('guests')
      .select(GUEST_LIST_COLUMNS)
      .eq('hotel_id', hotelId)
      .neq('name', REDACTED_GUEST_NAME)
      .order('created_at', { ascending: false })
      .limit(MAX_LIST_LIMIT)

    if (search) {
      const pattern = `%${search.replace(/[%_,]/g, '')}%`
      guestQuery = guestQuery.or(
        `name.ilike.${pattern},email.ilike.${pattern},phone.ilike.${pattern},ghana_card_number.ilike.${pattern},id_document_number.ilike.${pattern}`,
      )
    }

    const { data: allGuests } = await guestQuery
    const guestRows = (allGuests ?? []) as unknown as GuestQueryRow[]
    const reservations = await loadReservationsForGuests(
      supabase,
      hotelId,
      guestRows.map((g) => g.id),
    )
    const rows = await mapGuestRows(supabase, hotelId, guestRows, reservations, profile.role)
    return paginateMappedGuests(rows, page, pageSize, status)
  }

  const occupyingIds = await loadOccupyingGuestIds(supabase, hotelId)
  const occupyingFilter = excludeGuestIdsFilter(occupyingIds)

  let otherCountQuery = supabase
    .from('guests')
    .select('id', { count: 'exact', head: true })
    .eq('hotel_id', hotelId)
    .neq('name', REDACTED_GUEST_NAME)
  if (occupyingFilter) {
    otherCountQuery = otherCountQuery.not('id', 'in', occupyingFilter)
  }
  const { count: otherCount } = await otherCountQuery

  const occupyingCount = occupyingIds.length
  const totalCount = occupyingCount + (otherCount ?? 0)
  const offset = pageToOffset(page, pageSize)

  let pageGuests: GuestQueryRow[] = []

  if (occupyingCount > 0 && offset < occupyingCount) {
    const { data: occupyingGuests } = await supabase
      .from('guests')
      .select(GUEST_LIST_COLUMNS)
      .eq('hotel_id', hotelId)
      .neq('name', REDACTED_GUEST_NAME)
      .in('id', occupyingIds)

    const occupyingMapped = await mapGuestRows(
      supabase,
      hotelId,
      (occupyingGuests ?? []) as unknown as GuestQueryRow[],
      await loadReservationsForGuests(supabase, hotelId, occupyingIds),
      profile.role,
    )
    const occupyingSlice = occupyingMapped.slice(offset, offset + pageSize)
    const remaining = pageSize - occupyingSlice.length

    if (remaining > 0) {
      let othersQuery = supabase
        .from('guests')
        .select(GUEST_LIST_COLUMNS)
        .eq('hotel_id', hotelId)
        .neq('name', REDACTED_GUEST_NAME)
        .order('check_out', { ascending: false, nullsFirst: false })
        .range(0, remaining - 1)
      if (occupyingFilter) {
        othersQuery = othersQuery.not('id', 'in', occupyingFilter)
      }
      const { data: others } = await othersQuery
      const otherRows = (others ?? []) as unknown as GuestQueryRow[]
      const otherMapped = await mapGuestRows(
        supabase,
        hotelId,
        otherRows,
        await loadReservationsForGuests(
          supabase,
          hotelId,
          otherRows.map((g) => g.id),
        ),
        profile.role,
      )
      return {
        guests: [...occupyingSlice, ...otherMapped],
        totalCount,
        page,
        pageSize,
        totalPages: totalPagesForCount(totalCount, pageSize),
      }
    }

    return {
      guests: occupyingSlice,
      totalCount,
      page,
      pageSize,
      totalPages: totalPagesForCount(totalCount, pageSize),
    }
  }

  const otherOffset = Math.max(0, offset - occupyingCount)
  let othersQuery = supabase
    .from('guests')
    .select(GUEST_LIST_COLUMNS)
    .eq('hotel_id', hotelId)
    .neq('name', REDACTED_GUEST_NAME)
    .order('check_out', { ascending: false, nullsFirst: false })
    .range(otherOffset, otherOffset + pageSize - 1)
  if (occupyingFilter) {
    othersQuery = othersQuery.not('id', 'in', occupyingFilter)
  }
  const { data: guestData } = await othersQuery
  pageGuests = (guestData ?? []) as unknown as GuestQueryRow[]

  return {
    guests: await mapGuestRows(
      supabase,
      hotelId,
      pageGuests,
      await loadReservationsForGuests(
        supabase,
        hotelId,
        pageGuests.map((g) => g.id),
      ),
      profile.role,
    ),
    totalCount,
    page,
    pageSize,
    totalPages: totalPagesForCount(totalCount, pageSize),
  }
}

/** @deprecated Prefer getGuestsPage for list views. */
export async function getGuestsData(limit?: number): Promise<GuestRow[]> {
  const result = await getGuestsPage({ page: 1, pageSize: clampLimit(limit) })
  return result.guests
}
