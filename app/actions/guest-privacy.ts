'use server'

import { demoWriteBlocked } from '@/lib/demo/command'

import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { createAdminClient } from '@/lib/supabase/admin'
import { getVerifiedProfile } from '@/lib/auth/get-profile'
import { canEraseGuestData, canStaffExportGuestData } from '@/lib/auth/tenant-access'
import { writeAuditLog } from '@/lib/audit/log'
import { revokeGuestAccess } from '@/lib/access/lifecycle'
import { transitionReservation } from '@/lib/reservations/state-machine'
import { normalizeActorRole } from '@/lib/reservations/transitions'
import { canCancelReservationStatus, OCCUPYING_STATUSES } from '@/lib/reservations/lifecycle'
import { REDACTED_GUEST_NAME } from '@/lib/guests/guest-directory'
import { createPostCheckoutCleanTask } from '@/lib/housekeeping/checkout-task'
import { PROFILE_PHOTO_BUCKET } from '@/lib/profile-photos/storage'

const GUEST_ID_DOCUMENT_BUCKET = 'guest-id-documents'

export type GuestPrivacyResult =
  | { success: true; data?: unknown }
  | { success: false; error: string }

export type GuestDeleteEligibility =
  | {
      success: true
      data: {
        guestName: string
        isInHouse: boolean
        canSoftErase: boolean
        canHardDelete: boolean
        blockReason: string | null
        historyCounts: {
          reservations: number
          invoices: number
          complaints: number
        }
      }
    }
  | { success: false; error: string }

function revalidateGuestViews() {
  revalidatePath('/owner/guests')
  revalidatePath('/manager/guests')
  revalidatePath('/receptionist/guests')
  revalidatePath('/owner/reservations')
  revalidatePath('/manager/reservations')
  revalidatePath('/receptionist/reservations')
  revalidatePath('/owner/messages')
  revalidatePath('/manager/messages')
  revalidatePath('/receptionist/messages')
  revalidatePath('/owner/dashboard')
  revalidatePath('/manager/dashboard')
  revalidatePath('/receptionist/dashboard')
}

async function countGuestLinks(
  admin: ReturnType<typeof createAdminClient>,
  hotelId: string,
  guestId: string,
) {
  const [reservations, invoices, complaints, requests, charges, feedback, credentials] =
    await Promise.all([
      admin
        .from('reservations')
        .select('id', { count: 'exact', head: true })
        .eq('hotel_id', hotelId)
        .eq('guest_id', guestId),
      admin
        .from('invoices')
        .select('id', { count: 'exact', head: true })
        .eq('hotel_id', hotelId)
        .eq('guest_id', guestId),
      admin
        .from('complaints')
        .select('id', { count: 'exact', head: true })
        .eq('hotel_id', hotelId)
        .eq('guest_id', guestId),
      admin
        .from('guest_requests')
        .select('id', { count: 'exact', head: true })
        .eq('hotel_id', hotelId)
        .eq('guest_id', guestId),
      admin
        .from('guest_charges')
        .select('id', { count: 'exact', head: true })
        .eq('hotel_id', hotelId)
        .eq('guest_id', guestId),
      admin
        .from('guest_feedback')
        .select('id', { count: 'exact', head: true })
        .eq('hotel_id', hotelId)
        .eq('guest_id', guestId),
      admin
        .from('access_credentials')
        .select('id', { count: 'exact', head: true })
        .eq('hotel_id', hotelId)
        .eq('guest_id', guestId),
    ])

  return {
    reservations: reservations.count ?? 0,
    invoices: invoices.count ?? 0,
    complaints: complaints.count ?? 0,
    requests: requests.count ?? 0,
    charges: charges.count ?? 0,
    feedback: feedback.count ?? 0,
    credentials: credentials.count ?? 0,
  }
}

async function guestHasActiveStay(
  admin: ReturnType<typeof createAdminClient>,
  hotelId: string,
  guestId: string,
): Promise<boolean> {
  const { count } = await admin
    .from('reservations')
    .select('id', { count: 'exact', head: true })
    .eq('hotel_id', hotelId)
    .eq('guest_id', guestId)
    .in('status', [...OCCUPYING_STATUSES])
  return (count ?? 0) > 0
}

async function endOccupyingStay(input: {
  reservationId: string
  hotelId: string
  actorId: string
  actorRole: ReturnType<typeof normalizeActorRole>
  fromStatus: string
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { reservationId, hotelId, actorId, actorRole, fromStatus } = input
  const payload = { reason: 'guest_erase' }

  const walkout = await transitionReservation({
    reservationId,
    hotelId,
    toStatus: 'walkout',
    actorId,
    actorRole,
    payload,
  })
  if (walkout.success) return { ok: true }

  if (fromStatus === 'checkout_in_progress') {
    const done = await transitionReservation({
      reservationId,
      hotelId,
      toStatus: 'checked_out',
      actorId,
      actorRole,
      payload,
    })
    return done.success
      ? { ok: true }
      : { ok: false, error: done.error ?? walkout.error ?? 'Could not end active stay.' }
  }

  const started = await transitionReservation({
    reservationId,
    hotelId,
    toStatus: 'checkout_in_progress',
    actorId,
    actorRole,
    payload,
  })
  if (!started.success) {
    return { ok: false, error: walkout.error ?? started.error ?? 'Could not end active stay.' }
  }

  const done = await transitionReservation({
    reservationId,
    hotelId,
    toStatus: 'checked_out',
    actorId,
    actorRole,
    payload,
  })
  if (done.success) return { ok: true }

  const afterCheckout = await transitionReservation({
    reservationId,
    hotelId,
    toStatus: 'walkout',
    actorId,
    actorRole,
    payload,
  })
  return afterCheckout.success
    ? { ok: true }
    : { ok: false, error: done.error ?? 'Could not complete checkout for erase.' }
}

/**
 * Free the room and drop open bookings so delete/erase does not leave a
 * Redacted guest holding inventory. Walkout first — paid checkout often fails.
 */
async function releaseGuestBookings(input: {
  admin: ReturnType<typeof createAdminClient>
  hotelId: string
  guestId: string
  actorId: string
  actorRole: string
  roomId: string | null
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const { admin, hotelId, guestId, actorId, actorRole, roomId } = input
  const role = normalizeActorRole(actorRole)

  const { data: open } = await admin
    .from('reservations')
    .select('id, status')
    .eq('hotel_id', hotelId)
    .eq('guest_id', guestId)
    .in('status', [...OCCUPYING_STATUSES, 'inquiry', 'provisional', 'confirmed', 'pre_arrival'])

  let occupyingCount = 0
  for (const row of open ?? []) {
    if (canCancelReservationStatus(row.status)) {
      const cancelled = await transitionReservation({
        reservationId: row.id,
        hotelId,
        toStatus: 'cancelled',
        actorId,
        actorRole: role,
        payload: { reason: 'guest_erase' },
      })
      if (!cancelled.success) {
        return { ok: false, error: cancelled.error ?? 'Could not cancel upcoming stay.' }
      }
      continue
    }

    if (!row.status) continue

    occupyingCount += 1
    const ended = await endOccupyingStay({
      reservationId: row.id,
      hotelId,
      actorId,
      actorRole: role,
      fromStatus: row.status,
    })
    if (!ended.ok) return ended
  }

  if (roomId && occupyingCount === 0) {
    await admin
      .from('rooms')
      .update({ status: 'cleaning', updated_by: actorId })
      .eq('id', roomId)
      .eq('hotel_id', hotelId)
  }

  if (roomId) {
    await createPostCheckoutCleanTask(admin, {
      hotelId,
      roomId,
      guestName: 'Departed guest',
      createdBy: actorId,
      notes: 'Guest record removed — clean before selling',
    })
  }

  return { ok: true }
}

async function removeGuestStoredFiles(
  admin: ReturnType<typeof createAdminClient>,
  guest: {
    pre_arrival_id_path: string | null
    profile_image_path: string | null
    guest_photo_path?: string | null
  },
) {
  const idDocs = [guest.pre_arrival_id_path].filter((path): path is string => Boolean(path))
  if (idDocs.length) {
    await admin.storage.from(GUEST_ID_DOCUMENT_BUCKET).remove(idDocs)
  }
  const photos = [guest.profile_image_path, guest.guest_photo_path].filter(
    (path): path is string => Boolean(path),
  )
  if (photos.length) {
    await admin.storage.from(PROFILE_PHOTO_BUCKET).remove(photos)
  }
}

const GUEST_PRIVACY_SELECT =
  'id, name, hotel_id, room_id, pre_arrival_id_path, profile_image_path, guest_photo_path'

export async function getGuestDeleteEligibility(
  guestId: string,
): Promise<GuestDeleteEligibility> {
  const profile = await getVerifiedProfile()
  if (!profile?.hotel_id || !canEraseGuestData(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const admin = createAdminClient()
  const { data: guest, error: guestError } = await admin
    .from('guests')
    .select('id, name, room_id')
    .eq('id', guestId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (guestError) return { success: false, error: guestError.message }
  if (!guest) return { success: false, error: 'Guest not found.' }

  const isInHouse = Boolean(guest.room_id) || (await guestHasActiveStay(admin, profile.hotel_id, guestId))
  const { count: upcomingCount } = await admin
    .from('reservations')
    .select('id', { count: 'exact', head: true })
    .eq('hotel_id', profile.hotel_id)
    .eq('guest_id', guestId)
    .in('status', ['inquiry', 'provisional', 'confirmed', 'pre_arrival'])
  const hasUpcoming = (upcomingCount ?? 0) > 0
  const counts = await countGuestLinks(admin, profile.hotel_id, guestId)
  const hasHistory =
    counts.reservations > 0 ||
    counts.invoices > 0 ||
    counts.complaints > 0 ||
    counts.requests > 0 ||
    counts.charges > 0 ||
    counts.feedback > 0

  return {
    success: true,
    data: {
      guestName: guest.name,
      isInHouse,
      canSoftErase: true,
      canHardDelete: !hasHistory,
      blockReason: isInHouse
        ? 'This guest is still in-house. Deleting will end their stay and free the room.'
        : hasUpcoming
          ? 'This guest has an upcoming booking. Deleting will cancel it and free the room.'
          : null,
      historyCounts: {
        reservations: counts.reservations,
        invoices: counts.invoices,
        complaints: counts.complaints,
      },
    },
  }
}

export async function exportGuestData(guestId: string): Promise<GuestPrivacyResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const profile = await getVerifiedProfile()
  if (!profile?.hotel_id || !canStaffExportGuestData(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const admin = createAdminClient()
  const { data: guest } = await admin
    .from('guests')
    .select('*')
    .eq('id', guestId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!guest) return { success: false, error: 'Guest not found.' }

  const [reservations, complaints, requests, feedback, charges] = await Promise.all([
    admin.from('reservations').select('*').eq('guest_id', guestId),
    admin.from('complaints').select('*').eq('guest_id', guestId),
    admin.from('guest_requests').select('*').eq('guest_id', guestId),
    admin.from('guest_feedback').select('*').eq('guest_id', guestId),
    admin.from('guest_charges').select('*').eq('guest_id', guestId),
  ])

  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'guest',
    entityId: guestId,
    action: 'export',
    summary: `Exported personal data for ${guest.name}`,
  })

  return {
    success: true,
    data: {
      guest,
      reservations: reservations.data ?? [],
      complaints: complaints.data ?? [],
      guestRequests: requests.data ?? [],
      feedback: feedback.data ?? [],
      charges: charges.data ?? [],
      exportedAt: new Date().toISOString(),
    },
  }
}

export async function eraseGuestPersonalData(guestId: string): Promise<GuestPrivacyResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const profile = await getVerifiedProfile()
  if (!profile?.hotel_id || !canEraseGuestData(profile.role)) {
    return {
      success: false,
      error: 'Not authorized to erase guest data.',
    }
  }

  const admin = createAdminClient()
  const { data: guest, error: guestError } = await admin
    .from('guests')
    .select(GUEST_PRIVACY_SELECT)
    .eq('id', guestId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (guestError) return { success: false, error: guestError.message }
  if (!guest) return { success: false, error: 'Guest not found.' }

  const released = await releaseGuestBookings({
    admin,
    hotelId: profile.hotel_id,
    guestId,
    actorId: profile.id,
    actorRole: profile.role,
    roomId: guest.room_id,
  })
  if (!released.ok) return { success: false, error: released.error }

  await removeGuestStoredFiles(admin, guest)

  await revokeGuestAccess({
    hotelId: profile.hotel_id,
    guestId,
  })

  const { error } = await admin
    .from('guests')
    .update({
      name: REDACTED_GUEST_NAME,
      email: null,
      phone: null,
      ghana_card_number: null,
      id_document_type: null,
      id_document_number: null,
      id_document_country: null,
      pre_arrival_notes: null,
      pre_arrival_eta: null,
      pre_arrival_submitted_at: null,
      pre_arrival_id_path: null,
      pre_arrival_id_mime: null,
      guest_photo_path: null,
      guest_photo_mime: null,
      profile_image_path: null,
      guest_rules_accepted_version: null,
      portal_pin: null,
      portal_pin_hash: null,
      room_id: null,
      check_in: null,
      check_out: null,
      token: randomUUID(),
      token_expires_at: new Date().toISOString(),
      do_not_disturb: false,
    })
    .eq('id', guestId)
    .eq('hotel_id', profile.hotel_id)

  if (error) return { success: false, error: error.message }

  await admin
    .from('reservations')
    .update({ guest_name: REDACTED_GUEST_NAME })
    .eq('hotel_id', profile.hotel_id)
    .eq('guest_id', guestId)

  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'guest',
    entityId: guestId,
    action: 'erase',
    summary: `Erased personal data for guest ${guest.name}`,
  })

  revalidateGuestViews()
  return { success: true }
}

/**
 * Permanently delete a guest row only when there is no stay/invoice/complaint history.
 * Prefer eraseGuestPersonalData when any ledger links exist.
 */
export async function hardDeleteGuest(guestId: string): Promise<GuestPrivacyResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const profile = await getVerifiedProfile()
  if (!profile?.hotel_id || !canEraseGuestData(profile.role)) {
    return {
      success: false,
      error: 'Not authorized to delete guests.',
    }
  }

  const admin = createAdminClient()
  const { data: guest, error: guestError } = await admin
    .from('guests')
    .select(GUEST_PRIVACY_SELECT)
    .eq('id', guestId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (guestError) return { success: false, error: guestError.message }
  if (!guest) return { success: false, error: 'Guest not found.' }

  const counts = await countGuestLinks(admin, profile.hotel_id, guestId)
  const hasHistory =
    counts.reservations > 0 ||
    counts.invoices > 0 ||
    counts.complaints > 0 ||
    counts.requests > 0 ||
    counts.charges > 0 ||
    counts.feedback > 0

  if (hasHistory) {
    return {
      success: false,
      error:
        'This guest has stay or billing history. Delete removes them from the directory and erases personal data — invoices stay printable.',
    }
  }

  const released = await releaseGuestBookings({
    admin,
    hotelId: profile.hotel_id,
    guestId,
    actorId: profile.id,
    actorRole: profile.role,
    roomId: guest.room_id,
  })
  if (!released.ok) return { success: false, error: released.error }

  await removeGuestStoredFiles(admin, guest)

  await revokeGuestAccess({
    hotelId: profile.hotel_id,
    guestId,
  })

  const { error } = await admin
    .from('guests')
    .delete()
    .eq('id', guestId)
    .eq('hotel_id', profile.hotel_id)

  if (error) return { success: false, error: error.message }

  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'guest',
    entityId: guestId,
    action: 'deleted',
    summary: `Hard-deleted orphan guest ${guest.name}`,
  })

  revalidateGuestViews()
  return { success: true }
}

/** Single desk action: hard-delete orphans, otherwise erase PII and hide from the directory. */
export async function deleteGuest(guestId: string): Promise<GuestPrivacyResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const eligibility = await getGuestDeleteEligibility(guestId)
  if (!eligibility.success) return { success: false, error: eligibility.error }
  if (eligibility.data.canHardDelete) return hardDeleteGuest(guestId)
  return eraseGuestPersonalData(guestId)
}
