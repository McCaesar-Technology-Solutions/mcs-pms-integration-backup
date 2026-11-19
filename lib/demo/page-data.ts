/**
 * Demo page payloads — fixture theater for DEMO_MODE loaders.
 * Keep shapes aligned with lib/data/* return types; no live DB.
 */
import type { InvoiceWithRoom } from '@/lib/data/billing'
import type { StaffContact } from '@/lib/data/contacts'
import type { GuestConversationListItem } from '@/lib/data/guest-conversations'
import type { GuestConversationContext } from '@/lib/data/guest-conversation-context'
import type {
  GuestPortalContext,
  GuestPortalRequest,
  GuestRequestPanelRow,
} from '@/lib/data/guest-portal'
import type { GuestsPageResult } from '@/lib/data/guests'
import type { HotelGuestRulesBundle } from '@/lib/data/guest-rules'
import type { InventoryRow } from '@/lib/data/inventory'
import type { InventoryMovementRow } from '@/lib/inventory/movements'
import type { OccupancyToday, OccupancySpan, RoomRef } from '@/lib/data/occupancy'
import type { OccupancyTimelineBar } from '@/lib/data/occupancy-timeline'
import type { PaymentRecordRow, PaymentReconciliationSummary } from '@/lib/data/payments'
import type { StayPaymentHistoryRow } from '@/lib/data/stay-payment-history'
import type {
  ReservationWorkspaceData,
  ReservationsPageResult,
} from '@/lib/data/reservations-page'
import type { HotelSettings } from '@/lib/data/settings'
import type { OwnerStaffAssignmentUi, StaffData } from '@/lib/data/staff'
import type { StaffAlert } from '@/lib/data/staff-alerts'
import type { StaffConversationListItem } from '@/lib/data/staff-conversations'
import type { Complaint, ComplaintEstimate, Profile, RoomCategory } from '@/types'
import type { GuestRow } from '@/lib/guests/guest-directory'
import type { ExportHotelInfo } from '@/lib/export/types'
import type { CheckInPaymentPolicy } from '@/lib/billing/check-in-payment-policy'
import type { GuestFeedbackSummary } from '@/lib/data/guest-feedback'
import type { OpsCalendarEventRow } from '@/lib/data/ops-calendar'
import type { OpsInboxItem } from '@/lib/data/ops-inbox'
import type { AuditLogEntry } from '@/lib/data/audit-log'
import type { OnlinePaymentRow } from '@/lib/data/online-payments'
import type { ChannelIcalFeedView } from '@/lib/data/channel-ical'
import type { WebsiteListingMapView } from '@/lib/data/website-listing-maps'
import type { GlobalSearchResult } from '@/lib/data/global-search'
import type { LocalGuideRow } from '@/lib/data/local-guide'
import type { HotelFollowPublic } from '@/lib/data/hotel-follow'
import type { PeriodAuditRow } from '@/app/actions/period-audit'
import type { PeriodAuditType } from '@/lib/audits/period'
import type { CommissionEntryRow, EmployeeCompensationRow } from '@/lib/payroll/types'
import { staffRoutePrefix } from '@/lib/dashboard/search-hrefs'
import { pickLatestIssuedInvoice } from '@/lib/billing/receptionist-invoice-scope'
import type {
  AccessCredentialRow,
  AccessDeviceRow,
  AccessIntegrationSummary,
  AccessJobRow,
  AccessPointRow,
  AccessPolicyRow,
  AttendanceRecordRow,
} from '@/lib/access/types'
import type { PayRunLineRow, PayRunRow } from '@/lib/payroll/types'
import {
  DEMO_GUEST_ID,
  DEMO_HOTEL_ANNEX_ID,
  DEMO_HOTEL_MAIN_ID,
  DEMO_TECH_ID,
} from '@/lib/demo/constants'
import { demoDate, demoIso, demoMonthBounds } from '@/lib/demo/dates'
import {
  DEMO_DB_ROOMS,
  DEMO_GUEST,
  DEMO_HOUSEKEEPING,
  DEMO_INVOICES,
  DEMO_RESERVATIONS,
  getDemoOccupancyTimeline,
} from '@/lib/demo/fixtures'
import { DEMO_HOTELS, DEMO_PROFILES, DEMO_PROPERTIES } from '@/lib/demo/profiles'
import { getDemoPayrollOverview } from '@/lib/demo/payroll'
import { DEFAULT_GUEST_RULES } from '@/lib/data/guest-rules'
import { DEFAULT_LOCAL_GUIDE } from '@/lib/data/local-guide'
import {
  mergeNotificationPrefs,
  NOTIFICATION_TEMPLATE_KEYS,
} from '@/lib/notifications/preferences'
import {
  EMAIL_PREF_KEYS,
  mergeEmailPrefs,
} from '@/lib/notifications/email-preferences'
import { mergeWhatsAppPrefs } from '@/lib/notifications/whatsapp-preferences'
import { resolveHotelTaxRates, type HotelTaxRates, type VatMode } from '@/lib/tax'
import { inventoryCategoryLabel } from '@/lib/inventory/categories'
import { pageToOffset, totalPagesForCount } from '@/lib/data/pagination'
import type { ReservationListFilters } from '@/lib/reservations/search-params'

const today = () => demoDate(0)
const yesterday = () => demoDate(-1)
const tomorrow = () => demoDate(1)
const nextWeek = () => demoDate(7)

export function getDemoReservationsPage(
  filters: ReservationListFilters,
): ReservationsPageResult {
  let rows = [...DEMO_RESERVATIONS]
  if (filters.status && filters.status !== 'all') {
    rows = rows.filter((r) => r.status === filters.status)
  }
  if (filters.paymentStatus && filters.paymentStatus !== 'all') {
    rows = rows.filter((r) => r.paymentStatus === filters.paymentStatus)
  }
  const q = filters.q?.trim().toLowerCase()
  if (q) {
    rows = rows.filter(
      (r) =>
        r.guestName.toLowerCase().includes(q) ||
        r.roomNumber.toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q) ||
        (r.bookingRef?.toLowerCase().includes(q) ?? false),
    )
  }
  const pageSize = filters.pageSize
  const page = filters.page
  const totalCount = rows.length
  const offset = pageToOffset(page, pageSize)
  return {
    reservations: rows.slice(offset, offset + pageSize),
    totalCount,
    page,
    pageSize,
    totalPages: totalPagesForCount(totalCount, pageSize),
  }
}

export function getDemoReservationWorkspace(): ReservationWorkspaceData {
  const occupancySpans: OccupancySpan[] = DEMO_RESERVATIONS.filter((r) =>
    ['checked_in', 'confirmed', 'held'].includes(r.status),
  ).map((r) => ({
    roomId: r.roomId,
    checkIn: r.checkInDate,
    checkOut: r.checkOutDate,
    kind: 'reservation' as const,
  }))

  const timelineBars: OccupancyTimelineBar[] = DEMO_RESERVATIONS.map((r) => ({
    id: r.id,
    roomId: r.roomId,
    roomNumber: r.roomNumber,
    guestName: r.guestName,
    checkIn: r.checkInDate,
    checkOut: r.checkOutDate,
    source: r.source,
    kind: 'reservation' as const,
  }))

  return {
    roomOptions: DEMO_DB_ROOMS.map((r) => ({
      id: r.id,
      number: r.number,
      status: r.status,
      nightlyRate: Number(r.nightly_rate ?? r.room_categories?.default_nightly_rate ?? 0),
      weeklyRate: Number(r.weekly_rate ?? r.room_categories?.default_weekly_rate ?? 0),
      monthlyRate: Number(r.monthly_rate ?? r.room_categories?.default_monthly_rate ?? 0),
      annualRate: Number(r.annual_rate ?? r.room_categories?.default_annual_rate ?? 0),
    })),
    occupancySpans,
    timelineRooms: DEMO_DB_ROOMS.map((r) => ({
      id: r.id,
      number: r.number,
      floor: r.floor,
    })),
    timelineBars,
  }
}

export function getDemoInvoicesData(limit = 50): InvoiceWithRoom[] {
  const byRes = new Map(DEMO_RESERVATIONS.map((r) => [r.id, r]))
  return DEMO_INVOICES.slice(0, limit).map((inv) => {
    const res = inv.reservation_id ? byRes.get(inv.reservation_id) : undefined
    const checkIn = res?.checkInDate ?? yesterday()
    const checkOut = res?.checkOutDate ?? nextWeek()
    const nights = Math.max(
      1,
      Math.round(
        (new Date(checkOut).getTime() - new Date(checkIn).getTime()) / 86_400_000,
      ),
    )
    return {
      ...inv,
      guest_name: res?.guestName ?? inv.guest_name ?? 'Guest',
      bill_to_name: res?.guestName ?? null,
      room_category_name: res?.roomNumber === '101' || res?.roomNumber === '102' ? 'Deluxe' : 'Suite',
      payment_status: inv.payment_status,
      total_amount: Number(inv.total_amount),
      roomNumber: res?.roomNumber ?? null,
      roomCategoryName: res?.roomNumber === '101' || res?.roomNumber === '102' ? 'Deluxe' : 'Suite',
      checkIn,
      checkOut,
      nights,
      guestPhone: res?.guestPhone ?? null,
      periodLabel: 'Stay',
    } as InvoiceWithRoom
  })
}

function demoGuestRows(): GuestRow[] {
  const inHouse = DEMO_RESERVATIONS.find((r) => r.status === 'checked_in')
  return [
    {
      id: DEMO_GUEST_ID,
      name: DEMO_GUEST.name,
      email: DEMO_GUEST.email,
      phone: DEMO_GUEST.phone,
      idDocumentType: 'passport',
      idDocumentNumber: DEMO_GUEST.id_document_number ?? null,
      idDocumentCountry: DEMO_GUEST.id_document_country ?? null,
      ghanaCardNumber: null,
      roomNumber: inHouse?.roomNumber ?? '101',
      roomId: inHouse?.roomId ?? 'demo-room-101',
      checkIn: inHouse?.checkInDate ?? yesterday(),
      checkOut: inHouse?.checkOutDate ?? nextWeek(),
      totalStays: 3,
      totalSpent: 8900,
      lastStay: yesterday(),
      occupancy: 'in_house',
      loyalty: 'returning',
      source: 'walk_in',
      token: DEMO_GUEST.token,
      tokenExpiresAt: DEMO_GUEST.token_expires_at,
      portalPin: null,
      reservationId: inHouse?.id ?? 'demo-res-001',
      invoiceBillToName: null,
      stayChargeAmount: Math.max(0, (inHouse?.totalPrice ?? 0) - (inHouse?.discountAmount ?? 0)),
      isInHouse: true,
      canCheckOut: true,
      doNotDisturb: false,
    },
    {
      id: 'demo-guest-002',
      name: 'James Okoro',
      email: 'james@example.com',
      phone: '+233244000222',
      idDocumentType: 'ghana_card',
      idDocumentNumber: 'GHA-123456789-0',
      idDocumentCountry: 'GH',
      ghanaCardNumber: 'GHA-123456789-0',
      roomNumber: '202',
      roomId: 'demo-room-202',
      checkIn: today(),
      checkOut: tomorrow(),
      totalStays: 1,
      totalSpent: 650,
      lastStay: today(),
      occupancy: 'upcoming',
      loyalty: 'new',
      source: 'airbnb',
      token: null,
      tokenExpiresAt: null,
      portalPin: null,
      reservationId: 'demo-res-002',
      invoiceBillToName: null,
      isInHouse: false,
      canCheckOut: false,
      doNotDisturb: false,
    },
    {
      id: 'demo-guest-003',
      name: 'Nadia Mensah',
      email: 'nadia@example.com',
      phone: '+233244000333',
      idDocumentType: null,
      idDocumentNumber: null,
      idDocumentCountry: null,
      ghanaCardNumber: null,
      roomNumber: null,
      roomId: null,
      checkIn: tomorrow(),
      checkOut: nextWeek(),
      totalStays: 2,
      totalSpent: 5400,
      lastStay: demoDate(-30),
      occupancy: 'upcoming',
      loyalty: 'returning',
      source: 'direct',
      token: null,
      tokenExpiresAt: null,
      portalPin: null,
      reservationId: 'demo-res-003',
      invoiceBillToName: null,
      isInHouse: false,
      canCheckOut: false,
      doNotDisturb: false,
    },
  ]
}

export function getDemoGuestsPage(options?: {
  page?: number
  pageSize?: number
  search?: string
  status?: string | null
}): GuestsPageResult {
  const pageSize = Math.min(options?.pageSize ?? 10, 50)
  const page = options?.page ?? 1
  let rows = demoGuestRows()
  const search = options?.search?.trim().toLowerCase()
  if (search) {
    rows = rows.filter(
      (g) =>
        g.name.toLowerCase().includes(search) ||
        (g.email?.toLowerCase().includes(search) ?? false) ||
        (g.phone?.includes(search) ?? false),
    )
  }
  if (options?.status === 'in_house' || options?.status === 'active') {
    rows = rows.filter((g) => g.isInHouse)
  } else if (options?.status === 'departed') {
    rows = rows.filter((g) => g.occupancy === 'departed')
  }
  const totalCount = rows.length
  const offset = pageToOffset(page, pageSize)
  return {
    guests: rows.slice(offset, offset + pageSize),
    totalCount,
    page,
    pageSize,
    totalPages: totalPagesForCount(totalCount, pageSize),
  }
}

export function getDemoStaffData(profile: Profile | null): StaffData {
  const staff = Object.values(DEMO_PROFILES)
  const overview = getDemoPayrollOverview()
  const compensationByProfileId: StaffData['compensationByProfileId'] = {}
  for (const row of overview.compensation) {
    if (!row.profileId) continue
    compensationByProfileId[row.profileId] = {
      id: row.id,
      hotelId: row.hotelId,
      profileId: row.profileId,
      payType: row.payType,
      baseAmount: row.baseAmount,
      currency: row.currency,
      momoNumber: row.momoNumber,
      bankName: row.bankName,
      bankAccount: row.bankAccount,
      tin: row.tin,
      ssnitNumber: row.ssnitNumber,
      hireDate: row.hireDate,
      payrollActive: row.payrollActive,
      notes: row.notes,
      providentRate: row.providentRate,
      phone: row.phone,
      jobTitle: row.jobTitle,
      offSystem: row.offSystem,
    }
  }
  return {
    profile: profile ?? DEMO_PROFILES.owner,
    staff,
    invites: [
      {
        id: 'demo-invite-1',
        hotel_id: DEMO_HOTEL_MAIN_ID,
        email: 'new.manager@example.com',
        phone: '+233244999888',
        role: 'manager',
        invited_by: 'demo-user-owner',
        accepted: false,
        created_at: demoIso(-2),
        token: 'demo-invite-token',
      },
    ],
    compensationByProfileId,
  }
}

export function getDemoOwnerStaffAssignmentUi(): OwnerStaffAssignmentUi {
  return {
    properties: DEMO_PROPERTIES.map((p) => ({ id: p.id, name: p.name })),
    assignmentsByProfileId: {
      'demo-user-manager': [
        { hotelId: DEMO_HOTEL_MAIN_ID, hotelName: DEMO_HOTELS[0].name },
        { hotelId: DEMO_HOTEL_ANNEX_ID, hotelName: DEMO_HOTELS[1].name },
      ],
    },
    addableManagers: [],
  }
}

export function getDemoHotelSettings(): HotelSettings {
  const h = DEMO_HOTELS[0]
  const storedPrefs = null
  const storedEmailPrefs = null
  const notificationSmsPrefs = Object.fromEntries(
    NOTIFICATION_TEMPLATE_KEYS.map((key) => [key, mergeNotificationPrefs(storedPrefs)[key]]),
  ) as HotelSettings['notificationSmsPrefs']
  const notificationEmailPrefs = Object.fromEntries(
    EMAIL_PREF_KEYS.map((key) => [key, mergeEmailPrefs(storedEmailPrefs)[key]]),
  ) as HotelSettings['notificationEmailPrefs']

  return {
    id: h.id,
    name: h.name,
    address: h.address,
    city: h.city,
    region: h.region,
    vat_registration_number: h.vat_registration_number,
    vat_mode: (h.vat_mode ?? 'exclusive') as HotelSettings['vat_mode'],
    invoice_prefix: h.invoice_prefix,
    profileImageUrl: null,
    roomCount: DEMO_DB_ROOMS.length,
    notificationSmsPrefs,
    notificationEmailPrefs,
    notificationWhatsAppPrefs: mergeWhatsAppPrefs(null),
    notificationFromEmail: 'front.desk@harbor.demo',
    holdDurationOnlineMinutes: 15,
    holdDurationPhoneMinutes: 240,
    holdDurationAgentMinutes: 1440,
    noShowTime: '23:59',
    postStayArchiveDelayDays: 30,
    noShowChargePolicy: 'one_night',
    noShowHoldRoom: false,
    useLifecycleV2: true,
    timezone: 'Africa/Accra',
    taxRates: resolveHotelTaxRates(h),
    taxRateOverrides: {
      nhil: h.tax_nhil_rate != null ? Number(h.tax_nhil_rate) : null,
      getfund: h.tax_getfund_rate != null ? Number(h.tax_getfund_rate) : null,
      vat: h.tax_vat_rate != null ? Number(h.tax_vat_rate) : null,
      elevy: h.tax_elevy_rate != null ? Number(h.tax_elevy_rate) : null,
      covid: h.tax_covid_rate != null ? Number(h.tax_covid_rate) : null,
      tourism: h.tax_tourism_levy_rate != null ? Number(h.tax_tourism_levy_rate) : null,
    },
    checkInPaymentMode: 'first_night',
    checkInPaymentValue: 0,
  }
}

export function getDemoHotelExportInfo(): ExportHotelInfo {
  const h = DEMO_HOTELS[0]
  return {
    name: h.name,
    address: h.address,
    city: h.city,
    region: h.region,
    vatRegistrationNumber: h.vat_registration_number,
    vatMode: (h.vat_mode ?? 'exclusive') as ExportHotelInfo['vatMode'],
    phone: '+233302000000',
    email: 'front.desk@harbor.demo',
  }
}

export function getDemoComplaints(limit = 20): Complaint[] {
  return (
    [
      {
        id: 'demo-complaint-1',
        hotel_id: DEMO_HOTEL_MAIN_ID,
        room_id: 'demo-room-101',
        guest_id: DEMO_GUEST_ID,
        category: 'hvac',
        description: 'AC not cooling properly in the evening.',
        priority: 'high',
        status: 'in_progress',
        assigned_to: DEMO_TECH_ID,
        approval_stage: null,
        estimate_approved_at: null,
        scheduled_visit_at: demoIso(0, 15),
        scheduled_visit_by: 'technician',
        guest_completion_approved_at: null,
        rejection_note: null,
        submitted_at: demoIso(-1, 9),
        resolved_at: null,
        rooms: { number: '101', profile_image_path: null },
        guests: {
          name: DEMO_GUEST.name,
          phone: DEMO_GUEST.phone,
          profile_image_path: null,
          do_not_disturb: false,
        },
        assignee: {
          id: DEMO_TECH_ID,
          name: DEMO_PROFILES.technician.name,
          phone: DEMO_PROFILES.technician.phone,
          specialty: 'Electrical',
        },
      },
      {
        id: 'demo-complaint-2',
        hotel_id: DEMO_HOTEL_MAIN_ID,
        room_id: 'demo-room-201',
        guest_id: null,
        category: 'cleaning',
        description: 'Extra towels requested; room marked dirty after early checkout.',
        priority: 'medium',
        status: 'open',
        assigned_to: null,
        approval_stage: null,
        estimate_approved_at: null,
        scheduled_visit_at: null,
        scheduled_visit_by: null,
        guest_completion_approved_at: null,
        rejection_note: null,
        submitted_at: demoIso(0, 8),
        resolved_at: null,
        rooms: { number: '201', profile_image_path: null },
        guests: null,
        assignee: null,
      },
    ] as Complaint[]
  ).slice(0, limit)
}

function mapInventory(
  id: string,
  name: string,
  category: string,
  qty: number,
  reorder: number,
  unit: string,
): InventoryRow {
  return {
    id,
    name,
    category,
    categoryLabel: inventoryCategoryLabel(category),
    quantityInStock: qty,
    reorderLevel: reorder,
    unit,
    notes: null,
    lowStock: qty <= reorder,
    updatedAt: demoIso(-1),
  }
}

export function getDemoInventoryPageData(): {
  items: InventoryRow[]
  movements: InventoryMovementRow[]
  movementsThisWeek: number
} {
  const items = [
    mapInventory('demo-inv-item-1', 'Bath towels', 'linens', 18, 24, 'pcs'),
    mapInventory('demo-inv-item-2', 'Toilet paper (24pk)', 'amenities', 6, 8, 'packs'),
    mapInventory('demo-inv-item-3', 'All-purpose cleaner', 'cleaning', 12, 4, 'bottles'),
    mapInventory('demo-inv-item-4', 'Light bulbs E27', 'maintenance', 3, 6, 'pcs'),
  ]
  const movements: InventoryMovementRow[] = [
    {
      id: 'demo-mov-1',
      itemId: 'demo-inv-item-1',
      itemName: 'Bath towels',
      delta: -4,
      quantityAfter: 18,
      reason: 'used',
      note: 'Room 101 turn',
      createdAt: demoIso(-1, 11),
      createdByName: DEMO_PROFILES.technician.name,
      housekeepingTaskId: null,
      complaintId: null,
    },
    {
      id: 'demo-mov-2',
      itemId: 'demo-inv-item-2',
      itemName: 'Toilet paper (24pk)',
      delta: 10,
      quantityAfter: 6,
      reason: 'received',
      note: 'Weekly restock',
      createdAt: demoIso(-2, 14),
      createdByName: DEMO_PROFILES.manager.name,
      housekeepingTaskId: null,
      complaintId: null,
    },
  ]
  return { items, movements, movementsThisWeek: 2 }
}

export function getDemoLowStockCount(): number {
  return getDemoInventoryPageData().items.filter((i) => i.lowStock).length
}

export function getDemoStayPaymentHistory(filter: {
  reservationId?: string
  invoiceId?: string
}): StayPaymentHistoryRow[] {
  return getDemoPaymentRecords().flatMap((row) => {
    if (filter.invoiceId && row.invoiceId !== filter.invoiceId) return []
    return [
      {
        id: row.id,
        amount: row.amount,
        provider: row.provider,
        providerReference: row.providerReference,
        invoiceId: row.invoiceId,
        paymentMethod: row.provider,
        paymentMethodCode: null,
        completedAt: row.completedAt,
        metadata: null,
      },
    ]
  })
}

export function getDemoPaymentRecords(limit = 20): PaymentRecordRow[] {
  return [
    {
      id: 'demo-pay-rec-1',
      invoiceId: 'demo-inv-001',
      invoiceLabel: 'HBR-2026-00041',
      guestName: 'Akosua Darko',
      provider: 'cash',
      providerReference: null,
      amount: 1500,
      status: 'completed',
      completedAt: demoIso(-1, 16),
      createdAt: demoIso(-1, 16),
    },
    {
      id: 'demo-pay-rec-2',
      invoiceId: 'demo-inv-002',
      invoiceLabel: 'HBR-2026-00042',
      guestName: 'Nadia Mensah',
      provider: 'mtn_momo',
      providerReference: 'MTN-DEMO-88421',
      amount: 2700,
      status: 'completed',
      completedAt: demoIso(-3, 12),
      createdAt: demoIso(-3, 12),
    },
  ].slice(0, limit)
}

export function getDemoPaymentReconciliation(): PaymentReconciliationSummary {
  return {
    totalCollected: 4200,
    manualCollected: 1500,
    pendingInvoiceBalance: 2300,
    recordCount: 2,
  }
}

export function getDemoGuestConversationContext(
  conversationId: string,
): GuestConversationContext | null {
  const conv = getDemoGuestConversations().find((c) => c.id === conversationId)
  if (!conv) return null
  const res = DEMO_RESERVATIONS.find((r) => r.guestId === conv.guestId) ?? DEMO_RESERVATIONS[0]
  return {
    guestId: conv.guestId,
    guestName: conv.guestName,
    guestPhone: DEMO_GUEST.phone,
    guestEmail: DEMO_GUEST.email,
    roomNumber: conv.roomNumber,
    roomId: res?.roomId ?? null,
    reservationId: res?.id ?? null,
    checkInDate: res?.checkInDate ?? null,
    checkOutDate: res?.checkOutDate ?? null,
    reservationStatus: res?.status ?? null,
    paymentStatus: res?.paymentStatus ?? null,
    doNotDisturb: conv.doNotDisturb,
  }
}

export function getDemoGuestConversations(): GuestConversationListItem[] {
  return [
    {
      id: 'demo-guest-conv-1',
      guestId: DEMO_GUEST_ID,
      guestName: DEMO_GUEST.name,
      guestAvatarUrl: null,
      roomNumber: '101',
      lastMessageBody: 'Could we get extra pillows tonight?',
      lastMessageAt: demoIso(0, 9),
      lastAuthorRole: 'guest',
      unread: true,
      doNotDisturb: false,
    },
    {
      id: 'demo-guest-conv-2',
      guestId: 'demo-guest-002',
      guestName: 'James Okoro',
      guestAvatarUrl: null,
      roomNumber: '202',
      lastMessageBody: 'Parking confirmed for arrival.',
      lastMessageAt: demoIso(-1, 18),
      lastAuthorRole: 'staff',
      unread: false,
      doNotDisturb: false,
    },
  ]
}

export function getDemoStaffConversations(): StaffConversationListItem[] {
  return [
    {
      id: 'demo-staff-conv-1',
      conversationType: 'group',
      name: 'Front desk',
      avatarUrl: null,
      memberNames: [
        DEMO_PROFILES.manager.name,
        DEMO_PROFILES.receptionist.name,
        DEMO_PROFILES.technician.name,
      ],
      lastMessageBody: 'Room 201 ready for inspection after lunch.',
      lastMessageAt: demoIso(0, 8),
      lastAuthorName: DEMO_PROFILES.technician.name,
      unread: true,
      isParticipant: true,
    },
    {
      id: 'demo-staff-conv-2',
      conversationType: 'dm',
      name: DEMO_PROFILES.manager.name,
      avatarUrl: null,
      memberNames: [DEMO_PROFILES.manager.name],
      lastMessageBody: 'Discount approved for walk-in on 102.',
      lastMessageAt: demoIso(-1, 15),
      lastAuthorName: DEMO_PROFILES.manager.name,
      unread: false,
      isParticipant: true,
    },
  ]
}

export function getDemoStaffAlerts(limit = 25): StaffAlert[] {
  const alerts: StaffAlert[] = [
    {
      id: 'demo-alert-1',
      kind: 'checkin_today',
      title: 'Arrival today',
      subtitle: 'James Okoro · Room 202',
      href: '/receptionist/reservations',
      badgeHref: '/receptionist/reservations',
      urgent: true,
      sort: 1,
    },
    {
      id: 'demo-alert-2',
      kind: 'pending_invoice',
      title: 'Balance due',
      subtitle: 'Akosua Darko · GHS 1,650',
      href: '/owner/billing',
      badgeHref: '/owner/billing',
      urgent: true,
      sort: 2,
    },
    {
      id: 'demo-alert-3',
      kind: 'guest_stay_chat',
      title: 'Guest message',
      subtitle: 'Extra pillows — Room 101',
      href: '/manager/messages',
      badgeHref: '/manager/messages',
      urgent: false,
      sort: 3,
    },
    {
      id: 'demo-alert-4',
      kind: 'pending_complaint',
      title: 'Open maintenance',
      subtitle: 'AC issue · Room 101',
      href: '/manager/complaints?complaint=demo-complaint-1',
      badgeHref: '/manager/complaints',
      urgent: false,
      sort: 4,
    },
  ]
  return alerts.slice(0, limit)
}

export function getDemoOccupancyToday(): OccupancyToday {
  const total = DEMO_DB_ROOMS.length
  const occupied = DEMO_DB_ROOMS.filter((r) => r.status === 'occupied').length
  return {
    occupied,
    total,
    percent: total > 0 ? Math.round((occupied / total) * 100) : 0,
  }
}

export function getDemoOccupancySpans(): OccupancySpan[] {
  return DEMO_RESERVATIONS.map((r) => ({
    roomId: r.roomId,
    checkIn: r.checkInDate,
    checkOut: r.checkOutDate,
    kind: 'reservation',
  }))
}

export function getDemoRoomCategories(): RoomCategory[] {
  return [
    {
      id: 'demo-cat-deluxe',
      hotel_id: DEMO_HOTEL_MAIN_ID,
      name: 'Deluxe',
      default_nightly_rate: 450,
      default_weekly_rate: 2800,
      default_monthly_rate: 10000,
      default_annual_rate: null,
      created_at: demoIso(-90),
    },
    {
      id: 'demo-cat-suite',
      hotel_id: DEMO_HOTEL_MAIN_ID,
      name: 'Suite',
      default_nightly_rate: 650,
      default_weekly_rate: 4000,
      default_monthly_rate: 14000,
      default_annual_rate: null,
      created_at: demoIso(-90),
    },
  ]
}

export function getDemoGuestRules(hotelId: string): HotelGuestRulesBundle {
  const hotel = DEMO_HOTELS.find((h) => h.id === hotelId) ?? DEMO_HOTELS[0]
  return {
    hotelId: hotel.id,
    hotelName: hotel.name,
    version: 1,
    rules: DEFAULT_GUEST_RULES.map((ruleText, i) => ({
      id: `demo-rule-${i + 1}`,
      ruleText,
      sortOrder: i,
    })),
  }
}

export function getDemoStaffContacts(roles?: string[]): StaffContact[] {
  const all = Object.values(DEMO_PROFILES)
    .filter((p) => p.phone)
    .map((p) => ({
      id: p.id,
      name: p.name,
      phone: p.phone!,
      role: p.role,
    }))
  if (!roles?.length) return all
  return all.filter((c) => roles.includes(c.role))
}

export function getDemoGuestPortalContext(): GuestPortalContext {
  const hotel = DEMO_HOTELS[0]
  const invoices = getDemoInvoicesData().map((inv) => ({
    id: inv.id,
    invoiceNumber: inv.invoice_number,
    totalAmount: Number(inv.total_amount),
    paymentStatus: String(inv.payment_status ?? 'pending'),
    issuedAt: inv.issued_at,
    paidAt: null,
    periodLabel: inv.periodLabel,
    periodStart: inv.checkIn,
    periodEnd: inv.checkOut,
  }))
  const requests: GuestPortalRequest[] = [
    {
      id: 'demo-guest-req-1',
      requestType: 'housekeeping',
      note: 'Extra pillows please',
      requestedDate: today(),
      requestedTime: '18:00',
      status: 'pending',
      createdAt: demoIso(0, 9),
    },
  ]
  return {
    property: {
      hotelId: hotel.id,
      name: hotel.name,
      address: hotel.address,
      city: hotel.city,
      region: hotel.region,
      imageUrl: null,
      roomImageUrl: null,
      wifiSsid: 'Harbor-Guest',
      wifiPassword: 'welcome2026',
      parking: 'Basement level B1 — bay 14',
      emergencyPhone: '+233302000911',
      checkOutTime: '11:00 AM',
      welcome: 'Welcome to Harbor Suites. We’re glad you’re here.',
    },
    rules: getDemoGuestRules(hotel.id).rules,
    localGuide: DEFAULT_LOCAL_GUIDE.map((row, i) => ({
      id: `demo-guide-${i + 1}`,
      title: row.title,
      body: row.body,
      sortOrder: i,
    })),
    invoices,
    requests,
    hasFeedback: false,
  }
}

export function getDemoHotelGuestRequests(): GuestRequestPanelRow[] {
  return [
    {
      id: 'demo-guest-req-1',
      requestType: 'housekeeping',
      note: 'Extra pillows please',
      requestedDate: today(),
      requestedTime: '18:00',
      status: 'pending',
      createdAt: demoIso(0, 9),
      guestName: DEMO_GUEST.name,
      roomNumber: '101',
      doNotDisturb: false,
      reservationId: 'demo-res-001',
      housekeepingTaskId: null,
      housekeepingTaskStatus: null,
    },
    {
      id: 'demo-guest-req-2',
      requestType: 'late_checkout',
      note: 'Flight at 4pm',
      requestedDate: nextWeek(),
      requestedTime: '14:00',
      status: 'pending',
      createdAt: demoIso(-1, 20),
      guestName: DEMO_GUEST.name,
      roomNumber: '101',
      doNotDisturb: false,
      reservationId: 'demo-res-001',
      housekeepingTaskId: null,
      housekeepingTaskStatus: null,
    },
  ]
}

export function getDemoOwnPayslips(profileId: string): {
  hotelName: string
  slips: Array<{ line: PayRunLineRow; run: PayRunRow }>
} {
  const { start, end } = demoMonthBounds()
  const prevStart = demoDate(-45).slice(0, 8) + '01'
  const prevEnd = demoDate(-20)
  const run: PayRunRow = {
    id: 'demo-pay-run-paid',
    hotelId: DEMO_HOTEL_MAIN_ID,
    payPeriodId: 'demo-pay-period-prev',
    status: 'paid',
    totalBase: 2500,
    totalCommission: 80,
    totalAllowances: 0,
    totalDeductions: 137.5,
    totalNet: 2442.5,
    totalSsnitEmployee: 137.5,
    totalSsnitEmployer: 325,
    totalPaye: 0,
    employeeCount: 1,
    notes: null,
    approvedAt: demoIso(-25),
    paidAt: demoIso(-20),
    expenseId: null,
    periodStart: prevStart,
    periodEnd: prevEnd,
    cycle: 'monthly',
  }
  const line: PayRunLineRow = {
    id: 'demo-pay-line-paid',
    hotelId: DEMO_HOTEL_MAIN_ID,
    payRunId: run.id,
    profileId,
    compensationId: 'demo-comp-tech',
    staffName:
      Object.values(DEMO_PROFILES).find((p) => p.id === profileId)?.name ?? 'Staff',
    staffRole:
      Object.values(DEMO_PROFILES).find((p) => p.id === profileId)?.role ?? 'technician',
    staffSpecialty: null,
    profileImagePath: null,
    basePay: 2500,
    commission: 80,
    allowances: 0,
    deductions: 137.5,
    ssnitEmployee: 137.5,
    ssnitEmployer: 325,
    paye: 0,
    netPay: 2442.5,
    status: 'paid',
    overrideReason: null,
    notes: null,
  }
  void start
  void end
  return {
    hotelName: DEMO_HOTELS[0].name,
    slips: [{ line, run }],
  }
}

export function getDemoAccessSummary(hotelId: string): AccessIntegrationSummary {
  return {
    hotelId,
    enabled: true,
    hotelFlagEnabled: true,
    hasAgentToken: true,
    agentTokenPrefix: 'demo',
    agentLastSeenAt: demoIso(0, 7),
    agentVersion: '1.2.0',
    agentHostname: 'harbor-edge-01',
    agentOnline: true,
    deviceCredentialMode: 'cloud',
  }
}

export function getDemoAccessPoints(): AccessPointRow[] {
  return [
    {
      id: 'demo-ap-lobby',
      hotel_id: DEMO_HOTEL_MAIN_ID,
      device_key: 'demo-controller-1',
      door_no: 1,
      label: 'Lobby entrance',
      zone: 'lobby',
      room_id: null,
      grants_shared_access: true,
      is_active: true,
      room_number: null,
    },
    {
      id: 'demo-ap-101',
      hotel_id: DEMO_HOTEL_MAIN_ID,
      device_key: 'demo-controller-1',
      door_no: 2,
      label: 'Room 101',
      zone: 'unit',
      room_id: 'demo-room-101',
      grants_shared_access: false,
      is_active: true,
      room_number: '101',
    },
  ]
}

export function getDemoAccessCredentials(): AccessCredentialRow[] {
  return [
    {
      id: 'demo-cred-guest',
      hotel_id: DEMO_HOTEL_MAIN_ID,
      guest_id: DEMO_GUEST_ID,
      reservation_id: 'demo-res-001',
      person_type: 'tenant',
      profile_id: null,
      staff_status: null,
      access_policy_id: 'demo-policy-guest',
      employee_no: 'G-101',
      display_name: DEMO_GUEST.name,
      card_no: null,
      has_pin: true,
      has_face: false,
      has_fingerprint: false,
      valid_from: yesterday(),
      valid_to: nextWeek(),
      status: 'active',
      sync_status: 'synced',
      last_error: null,
      last_synced_at: demoIso(-1, 10),
      guest_name: DEMO_GUEST.name,
      room_number: '101',
      policy_name: 'Guest room + lobby',
      policy_code: 'guest_room',
    },
    {
      id: 'demo-cred-tech',
      hotel_id: DEMO_HOTEL_MAIN_ID,
      guest_id: null,
      reservation_id: null,
      person_type: 'maintenance',
      profile_id: DEMO_TECH_ID,
      staff_status: 'active',
      access_policy_id: 'demo-policy-staff',
      employee_no: 'S-004',
      display_name: DEMO_PROFILES.technician.name,
      card_no: '884421',
      has_pin: false,
      has_face: true,
      has_fingerprint: false,
      valid_from: demoDate(-120),
      valid_to: demoDate(365),
      status: 'active',
      sync_status: 'synced',
      last_error: null,
      last_synced_at: demoIso(0, 7),
      guest_name: null,
      room_number: null,
      policy_name: 'Staff all doors',
      policy_code: 'staff_all',
    },
  ]
}

export function getDemoAccessDevices(): AccessDeviceRow[] {
  return [
    {
      id: 'demo-device-1',
      hotel_id: DEMO_HOTEL_MAIN_ID,
      device_key: 'demo-controller-1',
      label: 'Main corridor controller',
      host: '10.0.0.12',
      port: 80,
      username: 'admin',
      use_https: false,
      managed_in_cloud: true,
      device_role: 'door',
      model: 'DS-K2604',
      is_online: true,
      last_seen_at: demoIso(0, 7),
      has_password: true,
    },
  ]
}

export function getDemoAccessPolicies(): AccessPolicyRow[] {
  return [
    {
      id: 'demo-policy-guest',
      hotel_id: DEMO_HOTEL_MAIN_ID,
      code: 'guest_room',
      name: 'Guest room + lobby',
      audience: 'guest',
      assignable_by_manager: true,
      is_system: true,
      point_ids: ['demo-ap-lobby', 'demo-ap-101'],
    },
    {
      id: 'demo-policy-staff',
      hotel_id: DEMO_HOTEL_MAIN_ID,
      code: 'staff_all',
      name: 'Staff all doors',
      audience: 'staff',
      assignable_by_manager: true,
      is_system: true,
      point_ids: ['demo-ap-lobby', 'demo-ap-101'],
    },
  ]
}

export function getDemoAccessJobs(): AccessJobRow[] {
  return [
    {
      id: 'demo-job-1',
      hotel_id: DEMO_HOTEL_MAIN_ID,
      credential_id: 'demo-cred-guest',
      job_type: 'provision',
      status: 'succeeded',
      priority: 1,
      payload: {},
      result: { ok: true },
      idempotency_key: 'demo-idem-1',
      attempts: 1,
      max_attempts: 3,
      next_retry_at: demoIso(-1, 10),
      claimed_at: demoIso(-1, 10),
      claimed_by: 'demo-agent',
      last_error: null,
      created_at: demoIso(-1, 10),
      updated_at: demoIso(-1, 10),
    },
  ]
}

export function getDemoAttendance(): AttendanceRecordRow[] {
  return [
    {
      id: 'demo-att-1',
      hotel_id: DEMO_HOTEL_MAIN_ID,
      credential_id: 'demo-cred-tech',
      profile_id: DEMO_TECH_ID,
      employee_no: 'S-004',
      display_name: DEMO_PROFILES.technician.name,
      event_type: 'clock_in',
      occurred_at: demoIso(0, 7),
      device_key: 'demo-controller-1',
      raw_ref: null,
    },
  ]
}

export { getDemoOccupancyTimeline }

export function getDemoGuestFeedback(limit = 15): GuestFeedbackSummary {
  const rows = [
    {
      id: 'demo-fb-1',
      rating: 5,
      comment: 'Quiet room and a fast check-in.',
      createdAt: demoIso(-2, 18),
      guestName: 'Akosua Darko',
      roomNumber: '101',
    },
    {
      id: 'demo-fb-2',
      rating: 4,
      comment: 'AC took a while; otherwise fine.',
      createdAt: demoIso(-6, 11),
      guestName: 'Yaw Boateng',
      roomNumber: '202',
    },
    {
      id: 'demo-fb-3',
      rating: 2,
      comment: 'Late housekeeping on Saturday.',
      createdAt: demoIso(-14, 9),
      guestName: 'Nadia Mensah',
      roomNumber: '101',
    },
  ].slice(0, limit)
  const ratings = rows.map((r) => r.rating)
  return {
    averageRating: Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10,
    totalCount: rows.length,
    lowRatingCount: rows.filter((r) => r.rating <= 2).length,
    rows,
  }
}

export function getDemoOpsCalendarEvents(
  _hotelId: string,
  fromIso: string,
  toIso: string,
): OpsCalendarEventRow[] {
  const events: OpsCalendarEventRow[] = [
    {
      id: 'demo-ops-1',
      title: 'Generator service',
      category: 'maintenance',
      startsAt: demoIso(1, 9),
      endsAt: demoIso(1, 12),
      allDay: false,
      roomNumber: null,
      notes: 'Vendor on site',
    },
    {
      id: 'demo-ops-2',
      title: 'Deep clean 201',
      category: 'housekeeping',
      startsAt: demoIso(0, 14),
      endsAt: null,
      allDay: true,
      roomNumber: '201',
      notes: null,
    },
  ]
  return events.filter((e) => e.startsAt >= fromIso && e.startsAt <= toIso)
}

export function getDemoOwnerPaymentVoidAttention(): Array<{
  id: string
  message: string
  href: string
}> {
  return [
    {
      id: 'void-demo-1',
      message: 'Ama Owusu (reception) cleared ₵150 on Akosua Darko',
      href: '/owner/billing?open=demo-inv-001',
    },
  ]
}

export function getDemoAuditLog(limit = 200): AuditLogEntry[] {
  return [
    {
      id: 'demo-audit-1',
      actorId: 'demo-user-receptionist',
      actorName: DEMO_PROFILES.receptionist.name,
      actorRole: 'receptionist',
      entityType: 'invoice',
      entityId: 'demo-inv-003',
      action: 'payment_recorded',
      summary: 'Recorded MoMo payment on Nadia Mensah invoice',
      details: { amount: 2700 },
      createdAt: demoIso(-10, 11),
    },
    {
      id: 'demo-audit-2',
      actorId: 'demo-user-owner',
      actorName: DEMO_PROFILES.owner.name,
      actorRole: 'owner',
      entityType: 'night_audit',
      entityId: 'demo-night-1',
      action: 'night_audit_closed',
      summary: 'Closed night audit',
      details: null,
      createdAt: demoIso(-1, 23),
    },
  ].slice(0, limit)
}

export function getDemoOpsInbox(_hotelId: string, limit = 12): OpsInboxItem[] {
  const items: OpsInboxItem[] = [
    {
      id: 'inbox-complaint-demo-complaint-1',
      kind: 'complaint',
      title: 'Open complaint — electrical',
      subtitle: 'Room 101 · unassigned',
      priority: 0,
      href: '/manager/complaints?complaint=demo-complaint-1',
      createdAt: demoIso(-1, 8),
    },
    {
      id: 'inbox-req-demo-guest-req-1',
      kind: 'guest_request',
      title: 'Housekeeping request',
      subtitle: `${DEMO_GUEST.name} · Room 101`,
      priority: 2,
      href: '/manager/guest-requests',
      createdAt: demoIso(0, 9),
    },
  ].slice(0, limit) as OpsInboxItem[]
  return items
}

export function getDemoOnlinePayments(limit = 20): OnlinePaymentRow[] {
  return [
    {
      id: 'demo-online-pay-1',
      amount: 2700,
      currency: 'GHS',
      status: 'success',
      channel: 'mobile_money',
      provider: 'paystack',
      providerReference: 'DEMO-PSK-2700',
      providerTransactionId: 'psk_demo_2700',
      guestName: 'Nadia Mensah',
      invoiceLabel: 'HBR-2026-00040',
      invoiceId: 'demo-inv-003',
      guestPortalInitiated: true,
      createdAt: demoIso(-10, 11),
      updatedAt: demoIso(-10, 11),
      canMarkAbandoned: false,
    },
  ].slice(0, limit)
}

export function getDemoChannelIcalFeeds(hotelId: string): ChannelIcalFeedView[] {
  return [
    {
      id: 'demo-ical-export-101',
      hotelId,
      roomId: 'demo-room-101',
      roomNumber: '101',
      name: 'Airbnb export — 101',
      provider: 'airbnb',
      direction: 'export',
      importUrl: null,
      exportUrl: 'https://demo.example/api/ical/demo-export-101.ics',
      isActive: true,
      lastSyncAt: demoIso(-1, 6),
      lastSyncStatus: 'ok',
      lastSyncMessage: null,
      eventsSynced: 4,
    },
    {
      id: 'demo-ical-import-202',
      hotelId,
      roomId: 'demo-room-202',
      roomNumber: '202',
      name: 'Booking.com import — 202',
      provider: 'booking_com',
      direction: 'import',
      importUrl: 'https://ical.example/booking/202.ics',
      exportUrl: 'https://demo.example/api/ical/demo-export-202.ics',
      isActive: true,
      lastSyncAt: demoIso(-1, 5),
      lastSyncStatus: 'ok',
      lastSyncMessage: null,
      eventsSynced: 2,
    },
  ]
}

export function getDemoWebsiteListingMaps(hotelId: string): WebsiteListingMapView[] {
  return [
    {
      id: 'demo-web-map-1',
      hotelId,
      roomId: 'demo-room-101',
      roomNumber: '101',
      websitePropertyId: 'harbor-101',
      websiteSlug: 'deluxe-101',
      isActive: true,
    },
  ]
}

export function searchDemoGlobal(
  query: string,
  limit = 8,
  profile: Profile,
): GlobalSearchResult[] {
  const q = query.trim().toLowerCase()
  if (q.length < 2) return []
  const prefix =
    profile.role === 'technician' ? '/technician' : staffRoutePrefix(profile.role)
  const results: GlobalSearchResult[] = []

  for (const g of demoGuestRows()) {
    const hay = [g.name, g.phone, g.email, g.idDocumentNumber, g.ghanaCardNumber]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    if (!hay.includes(q)) continue
    results.push({
      id: `guest-${g.id}`,
      kind: 'guest',
      label: g.name,
      subtitle: [g.roomNumber ? `Room ${g.roomNumber}` : null, g.phone].filter(Boolean).join(' · ') || 'Guest',
      href: `${prefix}/guests?open=${g.id}`,
    })
  }
  for (const r of DEMO_RESERVATIONS) {
    if (!r.guestName.toLowerCase().includes(q) && !r.id.toLowerCase().includes(q)) continue
    results.push({
      id: `res-${r.id}`,
      kind: 'reservation',
      label: r.guestName,
      subtitle: `Room ${r.roomNumber} · ${r.checkInDate} → ${r.checkOutDate}`,
      href: `${prefix}/reservations?open=${r.id}`,
    })
  }
  for (const room of DEMO_DB_ROOMS) {
    if (!room.number.toLowerCase().includes(q)) continue
    results.push({
      id: `room-${room.id}`,
      kind: 'room',
      label: `Room ${room.number}`,
      subtitle: room.status ?? 'room',
      href: `${prefix}/rooms?open=${room.id}`,
    })
  }
  const latestDemoInvoice =
    profile.role === 'receptionist' ? pickLatestIssuedInvoice(DEMO_INVOICES) : null
  for (const inv of DEMO_INVOICES) {
    if (latestDemoInvoice && inv.id !== latestDemoInvoice.id) continue
    const label = inv.invoice_number ?? inv.id
    if (!label.toLowerCase().includes(q) && !inv.guest_name.toLowerCase().includes(q)) continue
    results.push({
      id: `inv-${inv.id}`,
      kind: 'invoice',
      label,
      subtitle: inv.guest_name,
      href: `${prefix}/billing?open=${inv.id}`,
    })
  }
  for (const c of getDemoComplaints()) {
    if (!c.category.toLowerCase().includes(q) && !c.description.toLowerCase().includes(q)) continue
    results.push({
      id: `complaint-${c.id}`,
      kind: 'complaint',
      label: c.category,
      subtitle: c.description.slice(0, 80),
      href: `${prefix}/complaints?complaint=${c.id}`,
    })
  }
  for (const t of DEMO_HOUSEKEEPING) {
    if (!t.roomNumber?.toLowerCase().includes(q) && !t.taskType.toLowerCase().includes(q)) continue
    results.push({
      id: `hk-${t.id}`,
      kind: 'housekeeping',
      label: `${t.taskType} · ${t.roomNumber}`,
      subtitle: t.status,
      href: `${prefix}/housekeeping`,
    })
  }
  return results.slice(0, limit)
}

export function getDemoActiveDndRoomIds(): Set<string> {
  return new Set()
}

export function getDemoLocalGuide(): LocalGuideRow[] {
  return DEFAULT_LOCAL_GUIDE.map((item, index) => ({
    id: `default-${index}`,
    title: item.title,
    body: item.body,
    sortOrder: index,
  }))
}

export function getDemoComplaintEstimate(complaintId: string): ComplaintEstimate | null {
  if (complaintId !== 'demo-complaint-1') return null
  return {
    id: 'demo-est-1',
    complaint_id: complaintId,
    hotel_id: DEMO_HOTEL_MAIN_ID,
    technician_id: DEMO_TECH_ID,
    note: 'Replace corridor socket',
    labour_cost: 80,
    materials_total: 45,
    total_cost: 125,
    invoice_file_path: null,
    invoice_file_name: null,
    invoice_file_mime: null,
    created_at: demoIso(-1, 15),
    updated_at: demoIso(-1, 15),
    items: [
      {
        id: 'demo-est-item-1',
        estimate_id: 'demo-est-1',
        material_name: '13A socket',
        quantity: 1,
        unit_cost: 45,
        line_total: 45,
        sort_order: 0,
        inventory_item_id: 'demo-inv-item-4',
      },
    ],
    technician: { name: DEMO_PROFILES.technician.name },
  }
}

export function getDemoEstimatesForComplaints(
  complaintIds: string[],
): Map<string, ComplaintEstimate> {
  const map = new Map<string, ComplaintEstimate>()
  for (const id of complaintIds) {
    const est = getDemoComplaintEstimate(id)
    if (est) map.set(id, est)
  }
  return map
}

export function getDemoHotelFollowBySlug(slug: string): HotelFollowPublic | null {
  const hotel = DEMO_HOTELS.find((h) => h.guest_portal_slug === slug)
  if (!hotel?.guest_portal_slug) return null
  return { hotelName: hotel.name, slug: hotel.guest_portal_slug }
}

export function getDemoCheckInPaymentPolicy(): CheckInPaymentPolicy {
  return { mode: 'first_night', value: 0 }
}

export function getDemoHotelVatMode(hotelId: string): VatMode {
  const hotel = DEMO_HOTELS.find((h) => h.id === hotelId) ?? DEMO_HOTELS[0]
  return (hotel.vat_mode ?? 'exclusive') as VatMode
}

export function getDemoHotelTaxRates(hotelId: string): HotelTaxRates {
  const hotel = DEMO_HOTELS.find((h) => h.id === hotelId) ?? DEMO_HOTELS[0]
  return resolveHotelTaxRates(hotel)
}

export function getDemoHotelTaxConfig(hotelId: string): { vatMode: VatMode; rates: HotelTaxRates } {
  return { vatMode: getDemoHotelVatMode(hotelId), rates: getDemoHotelTaxRates(hotelId) }
}

export function getDemoRecentNightAudits(limit = 30) {
  return [
    {
      id: 'demo-night-1',
      business_date: demoDate(-1),
      rooms_occupied: 2,
      rooms_available: DEMO_DB_ROOMS.length,
      arrivals: 1,
      departures: 1,
      revenue_posted: 2700,
      notes: 'Quiet night',
      closed_at: demoIso(-1, 23),
    },
    {
      id: 'demo-night-0',
      business_date: today(),
      rooms_occupied: 2,
      rooms_available: DEMO_DB_ROOMS.length,
      arrivals: 1,
      departures: 0,
      revenue_posted: 0,
      notes: null,
      closed_at: demoIso(0, 6),
    },
  ].slice(0, limit)
}

export function getDemoPeriodAudits(periodType: PeriodAuditType, limit = 24): PeriodAuditRow[] {
  if (periodType === 'yearly') {
    return [
      {
        id: 'demo-year-2025',
        period_type: 'yearly' as const,
        period_year: 2025,
        period_month: null,
        period_key: '2025',
        rooms_occupied: 2100,
        rooms_available: 4380,
        arrivals: 980,
        departures: 975,
        revenue_posted: 412000,
        night_audits_count: 365,
        notes: 'Prior year close (sample)',
        closed_at: '2026-01-02T10:00:00.000Z',
      },
    ].slice(0, limit)
  }
  return [
    {
      id: 'demo-month-2026-08',
        period_type: 'monthly' as const,
      period_year: 2026,
      period_month: 8,
      period_key: '2026-08',
      rooms_occupied: 180,
      rooms_available: 372,
      arrivals: 88,
      departures: 86,
      revenue_posted: 4600,
      night_audits_count: 31,
      notes: 'August sample',
      closed_at: demoIso(-26, 10),
    },
  ].slice(0, limit)
}

export function getDemoCommissionEntriesForLine(lineId: string): CommissionEntryRow[] {
  if (lineId !== 'demo-pay-line-1') return []
  return [
    {
      id: 'demo-comm-1',
      hotelId: DEMO_HOTEL_MAIN_ID,
      profileId: DEMO_TECH_ID,
      ruleId: null,
      sourceType: 'complaint',
      sourceId: 'demo-complaint-1',
      description: 'Socket repair — Harbor Main',
      amount: 120,
      accruedOn: demoDate(-8),
      payPeriodId: 'demo-pay-period-001',
      payRunLineId: lineId,
      status: 'included',
    },
  ]
}

export function getDemoCompensationForProfile(
  profileId: string,
): EmployeeCompensationRow | null {
  return getDemoPayrollOverview().compensation.find((c) => c.profileId === profileId) ?? null
}

export function getDemoInventoryItems(): InventoryRow[] {
  return getDemoInventoryPageData().items
}

export function getDemoInventoryMovements(itemId?: string): InventoryMovementRow[] {
  const { movements } = getDemoInventoryPageData()
  if (!itemId) return movements
  return movements.filter((m) => m.itemId === itemId)
}

export function getDemoMovementsThisWeek(): number {
  return getDemoInventoryPageData().movementsThisWeek
}

export function getDemoTimelineRooms(): RoomRef[] {
  return getDemoOccupancyTimeline().rooms
}
