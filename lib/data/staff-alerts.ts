import { getProfile } from '@/lib/auth/get-profile'
import { parseGuestRequestIdFromNotes } from '@/lib/housekeeping/guest-task'
import { canAccessInventory } from '@/lib/auth/tenant-access'
import { countLowStockForHotel } from '@/lib/data/inventory'
import { isPendingCompletion, needsGuestCompletionApproval } from '@/lib/complaints/workflow'
import { loadGuestConversations } from '@/lib/data/guest-conversations'
import { loadStaffConversations } from '@/lib/data/staff-conversations'
import { formatInvoiceNumber } from '@/lib/invoices/numbering'
import {
  latestHotelInvoiceId,
  pickLatestIssuedInvoice,
} from '@/lib/billing/receptionist-invoice-scope'
import { DEMO_INVOICES } from '@/lib/demo/fixtures'
import { getDemoStaffRole } from '@/lib/demo/session'
import { createClient } from '@/lib/supabase/server'
import { ARRIVING_STATUSES, DEPARTING_STATUSES, OCCUPYING_STATUSES } from '@/lib/reservations/lifecycle'
import {
  paymentVoidAlertFromAudit,
  paymentVoidSinceISO,
  type PaymentVoidAuditRow,
} from '@/lib/data/payment-void-alerts'
import { addDaysISO, DEFAULT_HOTEL_TIMEZONE, hotelLocalMinutes, hotelTodayISO } from '@/lib/hotel-time'
import { demoRead, isDemoHit } from '@/lib/demo/read'
import { getDemoStaffAlerts } from '@/lib/demo/page-data'
import type { Complaint, UserRole } from '@/types'

export type StaffAlertKind =
  | 'overdue_invoice'
  | 'pending_invoice'
  | 'checkin_today'
  | 'checkout_today'
  | 'pending_complaint'
  | 'complaint_approval'
  | 'unassigned_complaint'
  | 'guest_request'
  | 'guest_stay_chat'
  | 'guest_message'
  | 'team_message'
  | 'housekeeping_inspect'
  | 'housekeeping_overdue'
  | 'payment_voided'

const STAFF_ALERT_ROLES = new Set<UserRole>(['owner', 'manager', 'receptionist', 'technician'])

export interface StaffAlert {
  id: string
  kind: StaffAlertKind
  title: string
  subtitle: string
  href: string
  /** Nav route href used for sidebar badge aggregation */
  badgeHref: string
  urgent: boolean
  sort: number
}

const REQUEST_LABELS: Record<string, string> = {
  housekeeping: 'Housekeeping request',
  late_checkout: 'Late checkout request',
  extension: 'Stay extension request',
  self_checkout: 'Self check-out request',
}

function basePath(role: UserRole): string {
  if (role === 'owner') return '/owner'
  if (role === 'receptionist') return '/receptionist'
  if (role === 'technician') return '/technician'
  return '/manager'
}

function complaintHref(role: UserRole, complaintId: string): string {
  if (role === 'technician') {
    return `/technician/tasks?open=${encodeURIComponent(complaintId)}`
  }
  return `${basePath(role)}/complaints?complaint=${encodeURIComponent(complaintId)}`
}

function housekeepingAlertHref(role: UserRole, taskId: string): string {
  if (role === 'technician') {
    return `/technician/tasks?tab=housekeeping&task=${encodeURIComponent(taskId)}`
  }
  return `${basePath(role)}/housekeeping?task=${encodeURIComponent(taskId)}`
}

function guestRequestAlertHref(
  role: UserRole,
  request: {
    id: string
    requestType: string
    reservationId?: string | null
    requestedDate?: string | null
    housekeepingTaskId?: string | null
  },
): string {
  const prefix = basePath(role)
  if (request.requestType === 'extension' && request.reservationId && request.requestedDate) {
    const params = new URLSearchParams({
      open: request.reservationId,
      extend: '1',
      extendDate: request.requestedDate,
      guestRequest: request.id,
    })
    return `${prefix}/reservations?${params.toString()}`
  }
  if (
    request.requestType === 'housekeeping' &&
    request.housekeepingTaskId &&
    role !== 'receptionist'
  ) {
    const params = new URLSearchParams({
      task: request.housekeepingTaskId,
      guestRequest: request.id,
    })
    return `${prefix}/housekeeping?${params.toString()}`
  }
  return `${prefix}/dashboard?tab=requests`
}

function messagesNavHref(role: UserRole): string {
  if (role === 'technician') return '/technician/messages'
  return `${basePath(role)}/messages`
}

function messagesHref(
  role: UserRole,
  opts?: { guestConversationId?: string; teamConversationId?: string },
): string {
  if (role === 'technician') {
    return opts?.teamConversationId
      ? `/technician/messages?team=${opts.teamConversationId}`
      : '/technician/messages'
  }

  const prefix = basePath(role)
  if (opts?.teamConversationId) {
    return `${prefix}/messages?tab=team&team=${opts.teamConversationId}`
  }
  if (opts?.guestConversationId) {
    return `${prefix}/messages?conversation=${opts.guestConversationId}`
  }
  return `${prefix}/messages`
}


export async function fetchStaffAlerts(limit = 30): Promise<StaffAlert[]> {
  try {
    {
      const demo = demoRead(() => getDemoStaffAlerts(limit))
      if (isDemoHit(demo)) {
        if ((await getDemoStaffRole()) !== 'receptionist') return demo
        const latest = pickLatestIssuedInvoice(DEMO_INVOICES)
        const unpaid =
          latest != null &&
          latest.payment_status !== 'paid' &&
          latest.payment_status !== 'refunded'
        const withoutInvoices = demo.filter(
          (alert) => alert.kind !== 'pending_invoice' && alert.kind !== 'overdue_invoice',
        )
        if (!latest || !unpaid) return withoutInvoices.slice(0, limit)
        const latestAlert: StaffAlert = {
          id: `demo-alert-${latest.id}`,
          kind: latest.payment_status === 'overdue' ? 'overdue_invoice' : 'pending_invoice',
          title: latest.payment_status === 'overdue' ? 'Overdue invoice' : 'Pending payment',
          subtitle: `${latest.invoice_number ?? 'Invoice'} · ${latest.guest_name}`,
          href: '/receptionist/billing',
          badgeHref: '/receptionist/billing',
          urgent: latest.payment_status === 'overdue',
          sort: 4,
        }
        return [latestAlert, ...withoutInvoices].slice(0, limit)
      }
    }

    const profile = await getProfile()
    if (!profile?.hotel_id || !STAFF_ALERT_ROLES.has(profile.role)) {
      return []
    }

    const supabase = await createClient()
    const hotelId = profile.hotel_id
    const role = profile.role
    const prefix = basePath(role)
    const today = hotelTodayISO(DEFAULT_HOTEL_TIMEZONE)
    const localMinutes = hotelLocalMinutes(DEFAULT_HOTEL_TIMEZONE)
    const frontDesk = role === 'manager' || role === 'receptionist'
    const checkoutGettingClose = frontDesk && localMinutes >= 6 * 60 && localMinutes < 12 * 60
    const items: StaffAlert[] = []

    const includeFrontDesk = role !== 'technician'
    const includeBilling = role === 'owner' || role === 'manager' || role === 'receptionist'
    const includeGuestPortal = role === 'owner' || role === 'manager' || role === 'receptionist'
    const includeGuestMessages = includeGuestPortal
    const includeTeamMessages = STAFF_ALERT_ROLES.has(role)

    const [
      invoicesRes,
      checkoutsRes,
      checkoutEveRes,
      checkinsRes,
      lateArrivalsRes,
      complaintsRes,
      requestsRes,
      housekeepingRes,
      stayConversations,
      teamConversations,
    ] = await Promise.all([
    includeBilling
      ? role === 'receptionist'
        ? supabase
            .from('invoices')
            .select('id, guest_name, invoice_number, total_amount, due_at, payment_status')
            .eq('hotel_id', hotelId)
            .order('issued_at', { ascending: false, nullsFirst: false })
            .order('id', { ascending: false })
            .limit(1)
        : supabase
            .from('invoices')
            .select('id, guest_name, invoice_number, total_amount, due_at, payment_status')
            .eq('hotel_id', hotelId)
            .in('payment_status', ['pending', 'overdue'])
            .order('due_at')
            .limit(12)
      : Promise.resolve({ data: [] }),
    includeFrontDesk
      ? supabase
          .from('reservations')
          .select('id, guest_name, check_out, status, rooms(number)')
          .eq('hotel_id', hotelId)
          .in('status', [...DEPARTING_STATUSES])
          .eq('check_out', today)
      : Promise.resolve({ data: [] }),
    frontDesk && localMinutes >= 12 * 60
      ? supabase
          .from('reservations')
          .select('id, guest_name, check_out, rooms(number)')
          .eq('hotel_id', hotelId)
          .in('status', [...DEPARTING_STATUSES])
          .eq('check_out', addDaysISO(today, 1))
      : Promise.resolve({ data: [] }),
    includeFrontDesk
      ? supabase
          .from('reservations')
          .select('id, guest_name, check_in, status, rooms(number)')
          .eq('hotel_id', hotelId)
          .in('status', [...ARRIVING_STATUSES])
          .eq('check_in', today)
      : Promise.resolve({ data: [] }),
    includeFrontDesk
      ? supabase
          .from('reservations')
          .select('id, guest_name, check_in, check_out, status, rooms(number)')
          .eq('hotel_id', hotelId)
          .in('status', [...ARRIVING_STATUSES, 'no_show'])
          .lt('check_in', today)
          .gt('check_out', today)
          .limit(12)
      : Promise.resolve({ data: [] }),
    supabase
      .from('complaints')
      .select(
        'id, category, status, priority, assigned_to, approval_stage, guest_id, guest_completion_approved_at, rooms(number)',
      )
      .eq('hotel_id', hotelId)
      .neq('status', 'resolved')
      .order('created_at', { ascending: false })
      .limit(20),
    includeGuestPortal
      ? supabase
          .from('guest_requests')
          .select('id, guest_id, request_type, requested_date, created_at, guests(name), rooms(number)')
          .eq('hotel_id', hotelId)
          .eq('status', 'pending')
          .order('created_at', { ascending: false })
          .limit(10)
      : Promise.resolve({ data: [] }),
    role !== 'receptionist'
      ? supabase
          .from('housekeeping_tasks')
          .select('id, task_type, status, priority, due_date, assigned_to, rooms(number)')
          .eq('hotel_id', hotelId)
          .neq('status', 'done')
          .order('created_at', { ascending: false })
          .limit(15)
      : Promise.resolve({ data: [] }),
    includeGuestMessages ? loadGuestConversations(hotelId) : Promise.resolve([]),
    includeTeamMessages
      ? loadStaffConversations(hotelId, profile.id, profile.role)
      : Promise.resolve([]),
  ])

  const billingBase =
    role === 'manager' ? `${prefix}/invoices` : `${prefix}/billing`

  if (role === 'owner') {
    const { data: voidRows } = await supabase
      .from('audit_log')
      .select('id, actor_id, actor_name, entity_id, summary, details, created_at')
      .eq('hotel_id', hotelId)
      .eq('entity_type', 'invoice')
      .eq('action', 'payment_voided')
      .gte('created_at', paymentVoidSinceISO())
      .order('created_at', { ascending: false })
      .limit(10)

    for (const row of voidRows ?? []) {
      const alert = paymentVoidAlertFromAudit(
        {
          ...row,
          details: (row.details as Record<string, unknown> | null) ?? null,
          created_at: row.created_at ?? new Date().toISOString(),
        } satisfies PaymentVoidAuditRow,
        { viewerId: profile.id, billingHref: billingBase },
      )
      if (!alert) continue
      items.push({
        ...alert,
        kind: 'payment_voided',
        badgeHref: billingBase,
        sort: 0,
      })
    }
  }

  const latestInvoiceId =
    role === 'receptionist' ? await latestHotelInvoiceId(supabase, hotelId) : null

  for (const inv of invoicesRes.data ?? []) {
    if (role === 'receptionist' && inv.id !== latestInvoiceId) continue
    if (
      role === 'receptionist' &&
      inv.payment_status !== 'pending' &&
      inv.payment_status !== 'overdue'
    ) {
      continue
    }
    const due = inv.due_at?.slice(0, 10) ?? today
    const overdue = due < today
    items.push({
      id: `inv-${inv.id}`,
      kind: overdue ? 'overdue_invoice' : 'pending_invoice',
      title: overdue ? 'Overdue invoice' : 'Pending payment',
      subtitle: `${formatInvoiceNumber(inv)} · ${inv.guest_name} · GHS ${(inv.total_amount ?? 0).toLocaleString()}`,
      href: `${billingBase}?open=${encodeURIComponent(inv.id)}`,
      badgeHref: billingBase,
      urgent: overdue,
      sort: overdue ? 0 : 4,
    })
  }

  for (const res of checkoutsRes.data ?? []) {
    const room = res.rooms as { number?: string } | null
    const roomLabel = room?.number ? ` · Room ${room.number}` : ''
    items.push({
      id: `co-${res.id}`,
      kind: 'checkout_today',
      title: checkoutGettingClose ? 'Checkout getting close' : 'Check-out today',
      subtitle: checkoutGettingClose
        ? `${res.guest_name}${roomLabel} · 12:00 PM today`
        : `${res.guest_name}${roomLabel}`,
      href: `${prefix}/reservations?open=${res.id}`,
      badgeHref: `${prefix}/reservations`,
      urgent: checkoutGettingClose,
      sort: checkoutGettingClose ? 2 : 6,
    })
  }

  for (const res of checkoutEveRes.data ?? []) {
    const room = res.rooms as { number?: string } | null
    items.push({
      id: `co-eve-${res.id}`,
      kind: 'checkout_today',
      title: 'Checkout getting close',
      subtitle: `${res.guest_name}${room?.number ? ` · Room ${room.number}` : ''} · 12:00 PM tomorrow`,
      href: `${prefix}/reservations?open=${res.id}`,
      badgeHref: `${prefix}/reservations`,
      urgent: true,
      sort: 3,
    })
  }

  for (const res of checkinsRes.data ?? []) {
    const room = res.rooms as { number?: string } | null
    const awaiting = res.status === 'confirmed'
    items.push({
      id: `ci-${res.id}`,
      kind: 'checkin_today',
      title: awaiting ? 'Arrival today — not checked in' : 'Check-in today',
      subtitle: `${res.guest_name}${room?.number ? ` · Room ${room.number}` : ''}`,
      href: `${prefix}/reservations?open=${res.id}`,
      badgeHref: `${prefix}/reservations`,
      urgent: awaiting,
      sort: awaiting ? 1 : 5,
    })
  }

  for (const res of lateArrivalsRes.data ?? []) {
    const room = res.rooms as { number?: string } | null
    items.push({
      id: `ci-late-${res.id}`,
      kind: 'checkin_today',
      title: res.status === 'no_show' ? 'No-show — guest can still check in' : 'Late arrival — check in',
      subtitle: `${res.guest_name}${room?.number ? ` · Room ${room.number}` : ''}`,
      href: `${prefix}/reservations?open=${encodeURIComponent(res.id)}`,
      badgeHref: `${prefix}/reservations`,
      urgent: true,
      sort: 1,
    })
  }

  type ComplaintRow = Pick<
    Complaint,
    | 'id'
    | 'category'
    | 'status'
    | 'priority'
    | 'assigned_to'
    | 'approval_stage'
    | 'guest_id'
    | 'guest_completion_approved_at'
  > & {
    rooms: { number?: string } | null
  }

  const complaintsBadge = role === 'technician' ? '/technician/tasks' : `${prefix}/complaints`

  for (const c of (complaintsRes.data ?? []) as ComplaintRow[]) {
    if (role === 'technician' && c.assigned_to !== profile.id) continue
    const room = c.rooms?.number
    const complaintsHref = complaintHref(role, c.id)

    if (c.status === 'pending_approval') {
      const pendingCompletion = isPendingCompletion(c)
      items.push({
        id: `cmp-ap-${c.id}`,
        kind: 'complaint_approval',
        title:
          c.approval_stage === 'estimate'
            ? 'Legacy invoice queue'
            : pendingCompletion
              ? needsGuestCompletionApproval(c)
                ? 'Awaiting guest sign-off'
                : 'Approve job completion'
              : 'Job awaiting sign-off',
        subtitle: `${c.category}${room ? ` · Room ${room}` : ''}`,
        href: complaintsHref,
        badgeHref: complaintsBadge,
        urgent: true,
        sort: 0,
      })
      continue
    }

    if (c.status === 'open' && !c.assigned_to) {
      items.push({
        id: `cmp-un-${c.id}`,
        kind: 'unassigned_complaint',
        title: `Assign technician — ${c.category}`,
        subtitle: room ? `Room ${room} · New complaint` : 'New complaint',
        href: complaintsHref,
        badgeHref: complaintsBadge,
        urgent: true,
        sort: 1,
      })
      continue
    }

    if (c.status && ['open', 'assigned', 'in_progress'].includes(c.status)) {
      items.push({
        id: `cmp-${c.id}`,
        kind: 'pending_complaint',
        title: c.priority === 'urgent' ? 'Urgent complaint' : 'Open complaint',
        subtitle: `${c.category}${room ? ` · Room ${room}` : ''}`,
        href: complaintsHref,
        badgeHref: complaintsBadge,
        urgent: c.priority === 'urgent',
        sort: c.priority === 'urgent' ? 2 : 5,
      })
    }
  }

  const requestRows = requestsRes.data ?? []
  const reservationByGuest = new Map<string, string>()
  const housekeepingByRequest = new Map<string, string>()
  if (requestRows.length > 0) {
    const guestIds = Array.from(new Set(requestRows.map((row) => row.guest_id).filter(Boolean)))
    const needsHousekeepingLink =
      role !== 'receptionist' && requestRows.some((row) => row.request_type === 'housekeeping')
    const [activeReservations, linkedTasks] = await Promise.all([
      guestIds.length > 0
        ? supabase
            .from('reservations')
            .select('id, guest_id')
            .eq('hotel_id', hotelId)
            .in('guest_id', guestIds)
            .in('status', [...OCCUPYING_STATUSES])
        : Promise.resolve({ data: [] as { id: string; guest_id: string | null }[] }),
      needsHousekeepingLink
        ? supabase
            .from('housekeeping_tasks')
            .select('id, notes')
            .eq('hotel_id', hotelId)
            .ilike('notes', '%[guest-request:%')
            .order('created_at', { ascending: false })
        : Promise.resolve({ data: [] as { id: string; notes: string | null }[] }),
    ])
    for (const reservation of activeReservations.data ?? []) {
      if (!reservation.guest_id || reservationByGuest.has(reservation.guest_id)) continue
      reservationByGuest.set(reservation.guest_id, reservation.id)
    }
    for (const task of linkedTasks.data ?? []) {
      const requestId = parseGuestRequestIdFromNotes(task.notes)
      if (!requestId || housekeepingByRequest.has(requestId)) continue
      housekeepingByRequest.set(requestId, task.id)
    }
  }

  for (const r of requestRows) {
    const guest = r.guests as { name?: string } | null
    const room = r.rooms as { number?: string } | null
    items.push({
      id: `gr-${r.id}`,
      kind: 'guest_request',
      title: REQUEST_LABELS[r.request_type] ?? 'Guest request',
      subtitle: `${guest?.name ?? 'Guest'}${room?.number ? ` · Room ${room.number}` : ''}`,
      href: guestRequestAlertHref(role, {
        id: r.id,
        requestType: r.request_type,
        reservationId: reservationByGuest.get(r.guest_id),
        requestedDate: r.requested_date,
        housekeepingTaskId: housekeepingByRequest.get(r.id),
      }),
      badgeHref:
        role === 'manager'
          ? '/manager/dashboard'
          : role === 'owner'
            ? '/owner/settings'
            : '/receptionist/dashboard',
      urgent: r.request_type === 'self_checkout',
      sort: r.request_type === 'self_checkout' ? 1 : 3,
    })
  }

  for (const task of housekeepingRes.data ?? []) {
    const room = task.rooms as { number?: string } | null
    const isInspect = task.task_type === 'inspect'
    const isOverdue = Boolean(task.due_date && task.due_date < today)
    if (!isInspect && !isOverdue) continue
    if (role === 'technician' && task.assigned_to && task.assigned_to !== profile.id) continue

    items.push({
      id: `hk-${task.id}`,
      kind: isInspect ? 'housekeeping_inspect' : 'housekeeping_overdue',
      title: isInspect
        ? `Inspect room ${room?.number ?? '?'}`
        : `Overdue ${task.task_type} — Room ${room?.number ?? '?'}`,
      subtitle: isInspect
        ? 'Clean complete — approve before available'
        : `${task.task_type} · ${task.priority} priority`,
      href: housekeepingAlertHref(role, task.id),
      badgeHref: role === 'technician' ? '/technician/tasks' : `${prefix}/housekeeping`,
      urgent: isInspect || isOverdue,
      sort: isInspect ? 1 : 2,
    })
  }

  for (const conv of stayConversations.filter((c) => c.unread)) {
    items.push({
      id: `chat-${conv.id}`,
      kind: 'guest_stay_chat',
      title: `Message from ${conv.guestName}`,
      subtitle: `${conv.roomNumber ? `Room ${conv.roomNumber} · ` : ''}${conv.lastMessageBody?.slice(0, 60) ?? 'New message'}`,
      href: messagesHref(role, { guestConversationId: conv.id }),
      badgeHref: messagesNavHref(role),
      urgent: true,
      sort: 1,
    })
  }

  for (const conv of teamConversations.filter((c) => c.unread)) {
    items.push({
      id: `team-${conv.id}`,
      kind: 'team_message',
      title:
        conv.conversationType === 'group'
          ? `Team message — ${conv.name}`
          : `Team message from ${conv.name}`,
      subtitle: conv.lastMessageBody?.slice(0, 60) ?? 'New message',
      href: messagesHref(role, { teamConversationId: conv.id }),
      badgeHref: messagesNavHref(role),
      urgent: true,
      sort: 1,
    })
  }

  if (role === 'manager' || role === 'owner') {
    const complaintIds = (complaintsRes.data ?? []).map((c: { id: string }) => c.id)
    if (complaintIds.length > 0) {
      const { data: guestMessages } = await supabase
        .from('complaint_messages')
        .select('id, complaint_id, body, created_at, complaints(category, rooms(number))')
        .in('complaint_id', complaintIds)
        .eq('author_role', 'guest')
        .order('created_at', { ascending: false })
        .limit(10)

      const seen = new Set<string>()
      type GuestMsg = {
        complaint_id: string
        body: string
        complaints: { category?: string; rooms?: { number?: string } } | null
      }

      for (const m of (guestMessages ?? []) as GuestMsg[]) {
        if (seen.has(m.complaint_id)) continue
        seen.add(m.complaint_id)
        const complaint = m.complaints
        items.push({
          id: `gmsg-${m.complaint_id}`,
          kind: 'guest_message',
          title: 'Guest message on complaint',
          subtitle: `${complaint?.rooms?.number ? `Room ${complaint.rooms.number} · ` : ''}${m.body.slice(0, 60)}`,
          href: `${prefix}/complaints?complaint=${m.complaint_id}`,
          badgeHref: complaintsBadge,
          urgent: true,
          sort: 2,
        })
      }
    }
  }

  return items.sort((a, b) => a.sort - b.sort || Number(b.urgent) - Number(a.urgent)).slice(0, limit)
  } catch (err) {
    console.error('[staff-alerts] fetchStaffAlerts failed:', err)
    return []
  }
}

/** Sidebar badge counts keyed by nav href */
export async function getNavBadgeMap(): Promise<Record<string, number>> {
  try {
    const profile = await getProfile()
    if (!profile?.hotel_id || !STAFF_ALERT_ROLES.has(profile.role)) {
      return {}
    }

    const alerts = await fetchStaffAlerts(50)
    const map: Record<string, number> = {}

    for (const alert of alerts) {
      map[alert.badgeHref] = (map[alert.badgeHref] ?? 0) + 1
    }

    const prefix = basePath(profile.role)
    const dashboardHref = `${prefix}/dashboard`
    const urgentCount = alerts.filter((a) => a.urgent).length
    if (urgentCount > 0) {
      map[dashboardHref] = urgentCount
    }

    if (canAccessInventory(profile.role)) {
      const lowStock = await countLowStockForHotel(profile.hotel_id)
      if (lowStock > 0) {
        map[`${prefix}/inventory`] = lowStock
      }
    }

    return map
  } catch (err) {
    console.error('[staff-alerts] getNavBadgeMap failed:', err)
    return {}
  }
}

/** Manager dashboard tab badge counts */
export async function getManagerTabBadges(): Promise<{
  overview: number
  requests: number
  guestPortal: number
}> {
  const profile = await getProfile()
  if (!profile?.hotel_id || profile.role !== 'manager') {
    return { overview: 0, requests: 0, guestPortal: 0 }
  }

  const alerts = await fetchStaffAlerts(50)
  const requestCount = alerts.filter((a) => a.kind === 'guest_request').length
  return {
    overview: alerts.filter((a) => a.kind !== 'guest_request').length,
    requests: requestCount,
    guestPortal: 0,
  }
}
