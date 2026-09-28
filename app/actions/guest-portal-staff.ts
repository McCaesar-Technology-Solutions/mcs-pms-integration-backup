'use server'

import { demoWriteBlocked } from '@/lib/demo/command'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireVerifiedStaff } from '@/lib/auth/staff-session'
import { createAdminClient } from '@/lib/supabase/admin'
import { writeAuditLog } from '@/lib/audit/log'
import { fulfillGuestRequest, notifyRequestStatus } from '@/lib/guest/request-fulfillment'
import { createGuestHousekeepingTask } from '@/lib/housekeeping/guest-task'
import { ownerOwnsHotel } from '@/lib/data/properties'
import { getHotelLocalGuide, type LocalGuideRow } from '@/lib/data/local-guide'

export type GuestPortalStaffResult<T = void> =
  | { success: true; data?: T }
  | { success: false; error: string }

export type GuestRequestStatusResult = { housekeepingTaskId?: string }

async function requirePortalEditor(hotelId: string) {
  const result = await requireVerifiedStaff({ roles: ['owner', 'manager'] })
  if (!result.ok) return { ok: false as const, error: result.error ?? 'Not authorized.' }

  const { profile, userId } = result

  if (profile.role === 'owner') {
    const owns = await ownerOwnsHotel(userId, hotelId)
    if (!owns) return { ok: false as const, error: 'Not authorized for this property.' }
    return { ok: true as const, userId, actorName: profile.name }
  }

  if (profile.hotel_id === hotelId) {
    return { ok: true as const, userId, actorName: profile.name }
  }

  return { ok: false as const, error: 'Only owners and managers can edit guest portal settings.' }
}

const portalSettingsSchema = z.object({
  wifiSsid: z.string().max(100).optional(),
  wifiPassword: z.string().max(100).optional(),
  parking: z.string().max(500).optional(),
  emergencyPhone: z.string().max(30).optional(),
  checkOutTime: z.string().max(30).optional(),
  welcome: z.string().max(1000).optional(),
})

const guideItemSchema = z.object({
  title: z.string().min(2).max(120),
  body: z.string().min(5).max(2000),
})

function revalidatePortalViews() {
  revalidatePath('/owner/settings')
  revalidatePath('/manager/dashboard')
  revalidatePath('/guest')
}

function revalidateGuestRequestInbox() {
  revalidatePath('/owner/dashboard')
  revalidatePath('/manager/dashboard')
  revalidatePath('/receptionist/dashboard')
}

export async function fetchGuestPortalSettings(hotelId: string): Promise<
  GuestPortalStaffResult<{
    wifiSsid: string | null
    wifiPassword: string | null
    parking: string | null
    emergencyPhone: string | null
    checkOutTime: string
    welcome: string | null
    localGuide: LocalGuideRow[]
  }>
> {
  const auth = await requirePortalEditor(hotelId)
  if (!auth.ok) return { success: false, error: auth.error }

  const admin = createAdminClient()
  const [hotelRes, localGuide] = await Promise.all([
    admin
      .from('hotels')
      .select(
        'guest_portal_wifi_ssid, guest_portal_wifi_password, guest_portal_parking, guest_portal_emergency_phone, guest_portal_check_out_time, guest_portal_welcome',
      )
      .eq('id', hotelId)
      .maybeSingle(),
    getHotelLocalGuide(hotelId),
  ])

  if (!hotelRes.data) return { success: false, error: 'Property not found.' }

  const h = hotelRes.data
  return {
    success: true,
    data: {
      wifiSsid: h.guest_portal_wifi_ssid,
      wifiPassword: h.guest_portal_wifi_password,
      parking: h.guest_portal_parking,
      emergencyPhone: h.guest_portal_emergency_phone,
      checkOutTime: h.guest_portal_check_out_time ?? '11:00 AM',
      welcome: h.guest_portal_welcome,
      localGuide,
    },
  }
}

export async function updateGuestPortalSettings(
  hotelId: string,
  input: unknown,
): Promise<GuestPortalStaffResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const auth = await requirePortalEditor(hotelId)
  if (!auth.ok) return { success: false, error: auth.error }

  const parsed = portalSettingsSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid settings.' }
  }

  const admin = createAdminClient()
  const { error } = await admin
    .from('hotels')
    .update({
      guest_portal_wifi_ssid: parsed.data.wifiSsid?.trim() || null,
      guest_portal_wifi_password: parsed.data.wifiPassword?.trim() || null,
      guest_portal_parking: parsed.data.parking?.trim() || null,
      guest_portal_emergency_phone: parsed.data.emergencyPhone?.trim() || null,
      guest_portal_check_out_time: parsed.data.checkOutTime?.trim() || '11:00 AM',
      guest_portal_welcome: parsed.data.welcome?.trim() || null,
    })
    .eq('id', hotelId)

  if (error) return { success: false, error: 'Could not save portal settings.' }

  void writeAuditLog({
    hotelId,
    actorId: auth.userId,
    actorName: auth.actorName,
    entityType: 'hotel',
    entityId: hotelId,
    action: 'guest_portal_settings_updated',
    summary: 'Guest portal property info updated',
  })

  revalidatePortalViews()
  return { success: true }
}

export async function addLocalGuideItem(
  hotelId: string,
  input: unknown,
): Promise<GuestPortalStaffResult<{ id: string }>> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const auth = await requirePortalEditor(hotelId)
  if (!auth.ok) return { success: false, error: auth.error }

  const parsed = guideItemSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid guide item.' }
  }

  const admin = createAdminClient()
  const { count } = await admin
    .from('hotel_local_guide')
    .select('*', { count: 'exact', head: true })
    .eq('hotel_id', hotelId)

  const { data, error } = await admin
    .from('hotel_local_guide')
    .insert({
      hotel_id: hotelId,
      title: parsed.data.title.trim(),
      body: parsed.data.body.trim(),
      sort_order: count ?? 0,
    })
    .select('id')
    .single()

  if (error || !data) return { success: false, error: 'Could not add guide item.' }

  void writeAuditLog({
    hotelId,
    actorId: auth.userId,
    actorName: auth.actorName,
    entityType: 'hotel',
    entityId: hotelId,
    action: 'local_guide_updated',
    summary: `Local guide item added: ${parsed.data.title.trim()}`,
  })

  revalidatePortalViews()
  return { success: true, data: { id: data.id } }
}

export async function updateLocalGuideItem(
  hotelId: string,
  itemId: string,
  input: unknown,
): Promise<GuestPortalStaffResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const auth = await requirePortalEditor(hotelId)
  if (!auth.ok) return { success: false, error: auth.error }

  const parsed = guideItemSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid guide item.' }
  }

  const admin = createAdminClient()
  const { error } = await admin
    .from('hotel_local_guide')
    .update({
      title: parsed.data.title.trim(),
      body: parsed.data.body.trim(),
    })
    .eq('id', itemId)
    .eq('hotel_id', hotelId)

  if (error) return { success: false, error: 'Could not update guide item.' }

  void writeAuditLog({
    hotelId,
    actorId: auth.userId,
    actorName: auth.actorName,
    entityType: 'hotel',
    entityId: hotelId,
    action: 'local_guide_updated',
    summary: `Local guide item updated: ${parsed.data.title.trim()}`,
  })

  revalidatePortalViews()
  return { success: true }
}

export async function removeLocalGuideItem(
  hotelId: string,
  itemId: string,
): Promise<GuestPortalStaffResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const auth = await requirePortalEditor(hotelId)
  if (!auth.ok) return { success: false, error: auth.error }

  const admin = createAdminClient()
  const { data: item } = await admin
    .from('hotel_local_guide')
    .select('title')
    .eq('id', itemId)
    .eq('hotel_id', hotelId)
    .maybeSingle()

  const { error } = await admin
    .from('hotel_local_guide')
    .delete()
    .eq('id', itemId)
    .eq('hotel_id', hotelId)

  if (error) return { success: false, error: 'Could not remove guide item.' }

  void writeAuditLog({
    hotelId,
    actorId: auth.userId,
    actorName: auth.actorName,
    entityType: 'hotel',
    entityId: hotelId,
    action: 'local_guide_updated',
    summary: `Local guide item removed${item?.title ? `: ${item.title}` : ''}`,
  })

  revalidatePortalViews()
  return { success: true }
}

const requestStatusSchema = z.enum(['acknowledged', 'completed', 'declined'])

export async function updateGuestRequestStatus(
  requestId: string,
  status: z.infer<typeof requestStatusSchema>,
): Promise<GuestPortalStaffResult<GuestRequestStatusResult>> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const auth = await requireVerifiedStaff({ roles: ['owner', 'manager', 'receptionist'] })
  if (!auth.ok) return { success: false, error: auth.error ?? 'Not authorized.' }

  const { profile, userId, supabase } = auth
  if (!profile.hotel_id) return { success: false, error: 'Not authorized.' }

  const parsed = requestStatusSchema.safeParse(status)
  if (!parsed.success) return { success: false, error: 'Invalid status.' }

  const admin = createAdminClient()
  const { data: request } = await admin
    .from('guest_requests')
    .select('id, hotel_id, guest_id, room_id, request_type, note, requested_date, requested_time, status')
    .eq('id', requestId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!request) return { success: false, error: 'Request not found.' }
  if (request.status === 'completed' || request.status === 'declined') {
    return { success: false, error: 'This request is already closed.' }
  }
  if (request.status !== 'pending' && parsed.data === 'acknowledged') {
    return { success: false, error: 'Request is no longer pending.' }
  }

  let housekeepingTaskId: string | undefined
  if (
    parsed.data === 'acknowledged' &&
    request.status === 'pending' &&
    request.request_type === 'housekeeping' &&
    request.room_id
  ) {
    const scheduled = await createGuestHousekeepingTask(admin, {
      hotelId: profile.hotel_id,
      roomId: request.room_id,
      guestId: request.guest_id,
      note: request.note,
      createdBy: userId,
      guestRequestId: request.id,
    })
    if (!scheduled.taskId) {
      return { success: false, error: 'Could not schedule housekeeping for this room.' }
    }
    housekeepingTaskId = scheduled.taskId
  }

  let fulfillmentDetail: string | undefined
  if (parsed.data === 'completed') {
    const fulfillment = await fulfillGuestRequest(request, 'completed')
    if (fulfillment.error) return { success: false, error: fulfillment.error }
    fulfillmentDetail = fulfillment.detail
  }

  const { error } = await admin
    .from('guest_requests')
    .update({ status: parsed.data, updated_at: new Date().toISOString() })
    .eq('id', requestId)
    .eq('hotel_id', profile.hotel_id)

  if (error) return { success: false, error: 'Could not update request.' }

  const { data: actorProfile } = await supabase
    .from('profiles')
    .select('name')
    .eq('id', userId)
    .maybeSingle()

  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: userId,
    actorName: actorProfile?.name ?? profile.role,
    entityType: 'guest_request',
    entityId: requestId,
    action: `request_${parsed.data}`,
    summary: `${request.request_type} request ${parsed.data}`,
    details: { requestType: request.request_type, note: request.note },
  })

  void notifyRequestStatus(requestId, parsed.data, fulfillmentDetail)

  revalidateGuestRequestInbox()
  revalidatePath('/manager/housekeeping')
  revalidatePath('/owner/housekeeping')
  revalidatePath('/technician/tasks')
  revalidatePath('/guest')
  return {
    success: true,
    data: housekeepingTaskId ? { housekeepingTaskId } : undefined,
  }
}

export async function scheduleGuestHousekeepingRequest(
  requestId: string,
): Promise<GuestPortalStaffResult<{ taskId: string }>> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const auth = await requireVerifiedStaff({ roles: ['owner', 'manager', 'receptionist'] })
  if (!auth.ok) return { success: false, error: auth.error ?? 'Not authorized.' }

  const { profile, userId } = auth
  if (!profile.hotel_id) return { success: false, error: 'Not authorized.' }

  const admin = createAdminClient()
  const { data: request } = await admin
    .from('guest_requests')
    .select('id, hotel_id, guest_id, room_id, request_type, note, status')
    .eq('id', requestId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!request) return { success: false, error: 'Request not found.' }
  if (request.request_type !== 'housekeeping') {
    return { success: false, error: 'This action only applies to housekeeping requests.' }
  }
  if (request.status === 'completed' || request.status === 'declined') {
    return { success: false, error: 'This request is already closed.' }
  }
  if (!request.room_id) {
    return { success: false, error: 'No room linked to this request.' }
  }

  const scheduled = await createGuestHousekeepingTask(admin, {
    hotelId: profile.hotel_id,
    roomId: request.room_id,
    guestId: request.guest_id,
    note: request.note,
    createdBy: userId,
    guestRequestId: request.id,
  })

  if (!scheduled.taskId) {
    return { success: false, error: 'Could not schedule housekeeping for this room.' }
  }

  revalidateGuestRequestInbox()
  revalidatePath('/manager/housekeeping')
  revalidatePath('/owner/housekeeping')
  revalidatePath('/technician/tasks')

  return { success: true, data: { taskId: scheduled.taskId } }
}

export async function getStaffComplaintPhotoUrl(
  complaintId: string,
): Promise<GuestPortalStaffResult<{ url: string }>> {
  const auth = await requireVerifiedStaff()
  if (!auth.ok) return { success: false, error: auth.error ?? 'Not authorized.' }

  const { profile } = auth
  if (!profile.hotel_id) return { success: false, error: 'Not authorized.' }

  const admin = createAdminClient()
  const { data } = await admin
    .from('complaints')
    .select('guest_photo_path, hotel_id')
    .eq('id', complaintId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!data?.guest_photo_path) return { success: false, error: 'No photo attached.' }

  const { GUEST_COMPLAINT_PHOTO_BUCKET } = await import('@/lib/guest/complaint-photos')
  const { data: signed } = await admin.storage
    .from(GUEST_COMPLAINT_PHOTO_BUCKET)
    .createSignedUrl(data.guest_photo_path, 3600)

  if (!signed?.signedUrl) return { success: false, error: 'Could not load photo.' }
  return { success: true, data: { url: signed.signedUrl } }
}
