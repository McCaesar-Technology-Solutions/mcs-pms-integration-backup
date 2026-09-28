'use server'

import { demoWriteBlocked } from '@/lib/demo/command'

import { randomUUID } from 'crypto'
import { revalidatePath } from 'next/cache'
import { loadVerifiedStaffProfile } from '@/lib/auth/staff-session'
import { createAdminClient } from '@/lib/supabase/admin'
import { getClientIp } from '@/lib/auth/client-ip'
import { assertRateLimit, ipRateKey, STAFF_RATE_LIMITS } from '@/lib/rate-limit'
import { toE164 } from '@/lib/notifications/e164'
import { inviteStaffSchema } from '@/lib/validations'
import { phoneSchema } from '@/lib/phone'
import { managerAssignedToHotel, resolveManagerInviteCollision, assignManagerToHotel, unassignManagerFromHotel } from '@/lib/data/staff-assignments'
import type { Profile, UserRole } from '@/types'

export type StaffActionResult<T = void> =
  | { success: true; data?: T }
  | { success: false; error: string }

export type InviteStaffResult = {
  token: string
  role: 'manager' | 'technician' | 'receptionist'
  email?: string
  phone?: string
  /** Whether the invite link was delivered automatically. */
  delivery: {
    sent: boolean
    channel: 'email' | 'sms' | 'whatsapp' | 'none'
    detail: string
  }
}

function describeSmsDelivery(results: import('@/lib/notifications/send').SendResult[]): {
  sent: boolean
  channel: 'sms' | 'whatsapp' | 'none'
  detail: string
} {
  const sms = results.find((r) => r.channel === 'sms')
  const whatsapp = results.find((r) => r.channel === 'whatsapp')

  // Technician invites are SMS-first — don't report WhatsApp alone as success if SMS failed.
  if (sms?.success) {
    return {
      sent: true,
      channel: 'sms',
      detail:
        'SMS submitted to the network. If nothing arrives in a few minutes, copy the link below and send it yourself.',
    }
  }
  if (whatsapp?.success && !sms) {
    return {
      sent: true,
      channel: 'whatsapp',
      detail:
        'WhatsApp message submitted. If nothing arrives, copy the link below and send it yourself.',
    }
  }

  const err = sms?.error ?? whatsapp?.error ?? 'Could not send the invite message.'
  return { sent: false, channel: 'none', detail: err }
}

async function requireStaffProfile(): Promise<Profile | null> {
  return loadVerifiedStaffProfile()
}

function allowedInviteRoles(role: UserRole): ('manager' | 'technician' | 'receptionist')[] {
  if (role === 'owner') return ['manager', 'technician', 'receptionist']
  if (role === 'manager') return ['technician', 'receptionist']
  return []
}

function canManageMember(
  actor: Profile,
  target: Profile,
  targetOnActorHotel: boolean,
): boolean {
  if (actor.id === target.id) return false
  if (!targetOnActorHotel) return false
  if (target.role === 'owner') return false
  if (actor.role === 'owner') {
    return target.role === 'manager' || target.role === 'technician' || target.role === 'receptionist'
  }
  if (actor.role === 'manager') {
    return target.role === 'technician' || target.role === 'receptionist'
  }
  return false
}

async function targetOnActorHotel(actor: Profile, target: Profile): Promise<boolean> {
  if (actor.hotel_id && actor.hotel_id === target.hotel_id) return true
  if (target.role !== 'manager' || !actor.hotel_id) return false
  return managerAssignedToHotel(target.id, actor.hotel_id)
}

/** Internal login email for technician invites (Supabase Auth requires an email). */
function technicianAuthEmail(token: string): string {
  return `tech+${token}@invite.mojo.local`
}

export async function inviteStaff(
  contact: string,
  role: 'manager' | 'technician' | 'receptionist',
): Promise<StaffActionResult<InviteStaffResult>> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const payload =
    role === 'technician'
      ? { role, phone: contact.trim() }
      : { role, email: contact.trim() }

  const parsed = inviteStaffSchema.safeParse(payload)
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message
    return { success: false, error: msg ?? 'Check the contact details and try again.' }
  }

  const profile = await requireStaffProfile()
  if (!profile?.hotel_id) return { success: false, error: 'Not authorized.' }

  const ip = await getClientIp()
  const inviteLimit = await assertRateLimit(
    ipRateKey('staff-invite', `${profile.id}:${ip}`),
    STAFF_RATE_LIMITS.invite,
  )
  if (inviteLimit) return { success: false, error: inviteLimit }

  if (!allowedInviteRoles(profile.role).includes(parsed.data.role)) {
    return { success: false, error: `You cannot invite a ${parsed.data.role}.` }
  }

  const admin = createAdminClient()

  // Manager and receptionist invites are email-based.
  if (parsed.data.role === 'manager' || parsed.data.role === 'receptionist') {
    const inviteRole = parsed.data.role
    const normalizedEmail = parsed.data.email!.trim().toLowerCase()

    if (inviteRole === 'manager') {
      const collision = await resolveManagerInviteCollision({
        ownerId: profile.id,
        ownerRole: profile.role,
        hotelId: profile.hotel_id,
        email: normalizedEmail,
      })
      if (!collision.allowInvite) {
        return { success: false, error: collision.error }
      }
    }

    const { data: existingProfile } = await admin
      .from('profiles')
      .select('id')
      .eq('hotel_id', profile.hotel_id)
      .eq('email', normalizedEmail)
      .maybeSingle()

    if (existingProfile) {
      return { success: false, error: 'Someone with that email is already on your team.' }
    }

    const { data: existingInvite } = await admin
      .from('staff_invites')
      .select('id')
      .eq('hotel_id', profile.hotel_id)
      .eq('email', normalizedEmail)
      .eq('accepted', false)
      .maybeSingle()

    if (existingInvite) {
      return { success: false, error: 'There is already a pending invite for that email.' }
    }

    const { data: invite, error } = await admin
      .from('staff_invites')
      .insert({
        hotel_id: profile.hotel_id,
        email: normalizedEmail,
        role: inviteRole,
        invited_by: profile.id,
      })
      .select('token')
      .single()

    if (error || !invite) {
      return { success: false, error: 'Could not create the invite. Try again.' }
    }

    revalidatePath('/owner/staff')
    revalidatePath('/manager/staff')

    // Email delivery is not wired yet — issuer shares the link on WhatsApp.
    return {
      success: true,
      data: {
        token: invite.token,
        email: normalizedEmail,
        role: inviteRole,
        delivery: {
          sent: false,
          channel: 'none',
          detail: `Invite created for ${normalizedEmail}. Open WhatsApp to send them the link.`,
        },
      },
    }
  }

  const phoneParsed = phoneSchema.safeParse(parsed.data.phone)
  if (!phoneParsed.success) {
    return { success: false, error: phoneParsed.error.issues[0]?.message ?? 'Invalid phone number.' }
  }

  const normalizedPhone = toE164(phoneParsed.data.trim())
  if (!normalizedPhone) {
    return { success: false, error: 'Enter a valid phone number.' }
  }

  const { data: staffAtHotel } = await admin
    .from('profiles')
    .select('id, phone')
    .eq('hotel_id', profile.hotel_id)
    .eq('role', 'technician')

  for (const member of staffAtHotel ?? []) {
    if (member.phone && toE164(member.phone) === normalizedPhone) {
      return { success: false, error: 'A technician with that phone number is already on your team.' }
    }
  }

  const { data: pendingInvites } = await admin
    .from('staff_invites')
    .select('id, phone')
    .eq('hotel_id', profile.hotel_id)
    .eq('role', 'technician')
    .eq('accepted', false)

  for (const inv of pendingInvites ?? []) {
    if (inv.phone && toE164(inv.phone) === normalizedPhone) {
      return { success: false, error: 'There is already a pending invite for that phone number.' }
    }
  }

  const token = randomUUID()
  const authEmail = technicianAuthEmail(token)

  const { data: invite, error } = await admin
    .from('staff_invites')
    .insert({
      hotel_id: profile.hotel_id,
      email: authEmail,
      phone: normalizedPhone,
      role: 'technician',
      invited_by: profile.id,
      token,
    })
    .select('token')
    .single()

  if (error || !invite) {
    return { success: false, error: 'Could not create the invite. Try again.' }
  }

  revalidatePath('/owner/staff')
  revalidatePath('/manager/staff')

  const { data: hotel } = await admin
    .from('hotels')
    .select('name')
    .eq('id', profile.hotel_id!)
    .maybeSingle()

  const { notifyStaffInvite } = await import('@/lib/notifications/staff')
  const smsResults = await notifyStaffInvite({
    hotelId: profile.hotel_id!,
    phone: normalizedPhone,
    role: 'technician',
    inviteToken: invite.token,
    hotelName: hotel?.name ?? undefined,
  })

  const smsDelivery = describeSmsDelivery(smsResults)

  return {
    success: true,
    data: {
      token: invite.token,
      phone: normalizedPhone,
      role: 'technician',
      delivery: smsDelivery,
    },
  }
}

export async function revokeInvite(inviteId: string): Promise<StaffActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const profile = await requireStaffProfile()
  if (!profile?.hotel_id) return { success: false, error: 'Not authorized.' }
  if (profile.role !== 'owner' && profile.role !== 'manager') {
    return { success: false, error: 'Not authorized.' }
  }

  const admin = createAdminClient()
  const { error } = await admin
    .from('staff_invites')
    .delete()
    .eq('id', inviteId)
    .eq('hotel_id', profile.hotel_id)
    .eq('accepted', false)

  if (error) return { success: false, error: 'Could not revoke the invite.' }

  revalidatePath('/owner/staff')
  revalidatePath('/manager/staff')
  return { success: true }
}

export async function setStaffActive(
  profileId: string,
  isActive: boolean,
): Promise<StaffActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const actor = await requireStaffProfile()
  if (!actor?.hotel_id) return { success: false, error: 'Not authorized.' }

  const admin = createAdminClient()
  const { data: target } = await admin
    .from('profiles')
    .select('*')
    .eq('id', profileId)
    .maybeSingle()

  if (!target) return { success: false, error: 'Team member not found.' }
  if (!canManageMember(actor, target as Profile, await targetOnActorHotel(actor, target as Profile))) {
    return { success: false, error: 'You cannot manage this team member.' }
  }

  const { error } = await admin
    .from('profiles')
    .update({ is_active: isActive })
    .eq('id', profileId)

  if (error) return { success: false, error: 'Could not update the team member.' }

  if (target.role === 'manager') {
    await admin
      .from('hotel_staff_assignments')
      .update({ is_active: isActive })
      .eq('profile_id', profileId)
  }

  revalidatePath('/owner/staff')
  revalidatePath('/manager/staff')
  return { success: true }
}

export async function updateStaffPhone(
  profileId: string,
  phone: string,
): Promise<StaffActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = phoneSchema.safeParse(phone)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid phone number.' }
  }

  const actor = await requireStaffProfile()
  if (!actor?.hotel_id) return { success: false, error: 'Not authorized.' }

  const admin = createAdminClient()
  const { data: target } = await admin
    .from('profiles')
    .select('*')
    .eq('id', profileId)
    .maybeSingle()

  if (!target) return { success: false, error: 'Team member not found.' }

  const isSelf = actor.id === profileId
  if (
    !isSelf &&
    !canManageMember(actor, target as Profile, await targetOnActorHotel(actor, target as Profile))
  ) {
    return { success: false, error: 'You cannot update this team member.' }
  }

  const { error } = await admin
    .from('profiles')
    .update({ phone: parsed.data.trim() })
    .eq('id', profileId)

  if (error) return { success: false, error: 'Could not update phone number.' }

  revalidatePath('/owner/staff')
  revalidatePath('/manager/staff')
  revalidatePath('/', 'layout')
  return { success: true }
}

export async function assignManagerToProperty(
  managerId: string,
  hotelId: string,
): Promise<StaffActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const actor = await requireStaffProfile()
  if (!actor || actor.role !== 'owner') {
    return { success: false, error: 'Only the owner can assign managers to properties.' }
  }

  const result = await assignManagerToHotel({
    ownerId: actor.id,
    managerId,
    hotelId,
  })
  if (!result.ok) return { success: false, error: result.error }

  if (result.action !== 'noop') {
    const admin = createAdminClient()
    const [{ data: manager }, { data: hotel }] = await Promise.all([
      admin.from('profiles').select('phone, email').eq('id', managerId).maybeSingle(),
      admin.from('hotels').select('name').eq('id', hotelId).maybeSingle(),
    ])
    const { notifyManagerAssignedToProperty } = await import('@/lib/notifications/staff')
    void notifyManagerAssignedToProperty({
      hotelId,
      hotelName: hotel?.name ?? 'a property',
      phone: manager?.phone,
      email: manager?.email,
    })
  }

  revalidatePath('/owner/staff')
  revalidatePath('/manager/staff')
  return { success: true }
}

export async function unassignManagerFromProperty(
  managerId: string,
  hotelId: string,
): Promise<StaffActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const actor = await requireStaffProfile()
  if (!actor || actor.role !== 'owner') {
    return { success: false, error: 'Only the owner can unassign managers.' }
  }

  const result = await unassignManagerFromHotel({
    ownerId: actor.id,
    managerId,
    hotelId,
  })
  if (!result.ok) return { success: false, error: result.error }

  revalidatePath('/owner/staff')
  revalidatePath('/manager/staff')
  return { success: true }
}
