import { createAdminClient } from '@/lib/supabase/admin'
import { loadAssignedManagerProfiles } from '@/lib/data/staff-assignments'
import {
  isTemplateEnabled,
  mergeNotificationPrefs,
  type NotificationSmsPrefs,
  type NotificationTemplateKey,
} from '@/lib/notifications/preferences'
import {
  EMAIL_ALWAYS_SEND,
  EMAIL_GUEST_STAY_TEMPLATE_KEYS,
  EMAIL_STAFF_TEMPLATE_KEYS,
  GUEST_EMAIL_TEMPLATE_KEYS,
  isEmailTemplateEnabled,
  mergeEmailPrefs,
  type EmailPrefKey,
  type NotificationEmailPrefs,
} from '@/lib/notifications/email-preferences'
import {
  isWhatsAppTemplateEnabled,
  mergeWhatsAppPrefs,
  WHATSAPP_PREF_KEYS,
  type NotificationWhatsAppPrefs,
} from '@/lib/notifications/whatsapp-preferences'

const SYNTHETIC_EMAIL_SUFFIX = '@invite.mojo.local'

function isRealStaffEmail(email: string | null | undefined): boolean {
  if (!email?.trim()) return false
  return !email.trim().toLowerCase().endsWith(SYNTHETIC_EMAIL_SUFFIX)
}

async function assignedManagerContacts(hotelId: string): Promise<{ email: string | null; phone: string | null }[]> {
  const managers = await loadAssignedManagerProfiles(hotelId, { activeOnly: true })
  return managers.map((p) => ({ email: p.email, phone: p.phone }))
}

/** Active manager emails only (excludes owner). */
export async function managerOnlyEmails(hotelId: string): Promise<string[]> {
  const admin = createAdminClient()
  const [{ data }, assigned] = await Promise.all([
    admin
      .from('profiles')
      .select('email')
      .eq('hotel_id', hotelId)
      .eq('is_active', true)
      .eq('role', 'manager')
      .not('email', 'is', null),
    assignedManagerContacts(hotelId),
  ])

  return [
    ...new Set(
      [...(data ?? []), ...assigned]
        .filter((p) => isRealStaffEmail(p.email))
        .map((p) => p.email!.trim().toLowerCase()),
    ),
  ]
}

/** Active manager phones only (excludes owner). */
export async function managerOnlyPhones(hotelId: string): Promise<string[]> {
  const admin = createAdminClient()
  const [{ data }, assigned] = await Promise.all([
    admin
      .from('profiles')
      .select('phone')
      .eq('hotel_id', hotelId)
      .eq('is_active', true)
      .eq('role', 'manager')
      .not('phone', 'is', null),
    assignedManagerContacts(hotelId),
  ])

  return [
    ...new Set(
      [...(data ?? []), ...assigned]
        .map((p) => p.phone?.trim())
        .filter((phone): phone is string => Boolean(phone)),
    ),
  ]
}

/** Active staff phones at a property (all front-line roles). */
export async function hotelStaffPhones(
  hotelId: string,
  excludeProfileId?: string,
): Promise<string[]> {
  const admin = createAdminClient()
  const [{ data }, assigned] = await Promise.all([
    admin
      .from('profiles')
      .select('id, phone')
      .eq('hotel_id', hotelId)
      .eq('is_active', true)
      .in('role', ['owner', 'manager', 'receptionist', 'technician'])
      .not('phone', 'is', null),
    loadAssignedManagerProfiles(hotelId, { activeOnly: true }),
  ])

  const rows = [...(data ?? []), ...assigned.map((p) => ({ id: p.id, phone: p.phone }))]
  return [
    ...new Set(
      rows
        .filter((p) => p.id !== excludeProfileId && p.phone?.trim())
        .map((p) => p.phone!.trim()),
    ),
  ]
}

/** Active staff emails at a property (all front-line roles). */
export async function hotelStaffEmails(
  hotelId: string,
  excludeProfileId?: string,
): Promise<string[]> {
  const admin = createAdminClient()
  const [{ data }, assigned] = await Promise.all([
    admin
      .from('profiles')
      .select('id, email')
      .eq('hotel_id', hotelId)
      .eq('is_active', true)
      .in('role', ['owner', 'manager', 'receptionist', 'technician'])
      .not('email', 'is', null),
    loadAssignedManagerProfiles(hotelId, { activeOnly: true }),
  ])

  const rows = [...(data ?? []), ...assigned.map((p) => ({ id: p.id, email: p.email }))]
  return [
    ...new Set(
      rows
        .filter((p) => p.id !== excludeProfileId && isRealStaffEmail(p.email))
        .map((p) => p.email!.trim().toLowerCase()),
    ),
  ]
}

/** Manager and receptionist phones. Checkout alerts go to the front desk, not technicians. */
export async function frontDeskPhones(hotelId: string): Promise<string[]> {
  const admin = createAdminClient()
  const [{ data }, assigned] = await Promise.all([
    admin
      .from('profiles')
      .select('phone, role')
      .eq('hotel_id', hotelId)
      .eq('is_active', true)
      .in('role', ['manager', 'receptionist'])
      .not('phone', 'is', null),
    assignedManagerContacts(hotelId),
  ])

  return [
    ...new Set(
      [...(data ?? []), ...assigned]
        .map((p) => p.phone?.trim())
        .filter((phone): phone is string => Boolean(phone)),
    ),
  ]
}

/** Manager phones for a property; falls back to owner if no manager on file. */
export async function managerPhones(hotelId: string): Promise<string[]> {
  const admin = createAdminClient()
  const [{ data }, assigned] = await Promise.all([
    admin
      .from('profiles')
      .select('phone, role')
      .eq('hotel_id', hotelId)
      .eq('is_active', true)
      .in('role', ['manager', 'owner'])
      .not('phone', 'is', null),
    assignedManagerContacts(hotelId),
  ])

  const managerPhonesFromHotel = (data ?? [])
    .filter((p) => p.role === 'manager' && p.phone)
    .map((p) => p.phone!)
  const assignedPhones = assigned.map((p) => p.phone).filter((phone): phone is string => Boolean(phone?.trim()))
  const phones = [...new Set([...managerPhonesFromHotel, ...assignedPhones].map((p) => p.trim()))]
  if (phones.length > 0) return phones

  return (data ?? [])
    .filter((p) => p.role === 'owner' && p.phone)
    .map((p) => p.phone!)
}

/** Property owner phone(s) from hotels.owner_id. */
export async function ownerPhones(hotelId: string): Promise<string[]> {
  const admin = createAdminClient()
  const { data: hotel } = await admin
    .from('hotels')
    .select('owner_id')
    .eq('id', hotelId)
    .maybeSingle()

  if (!hotel?.owner_id) return []

  const { data: profile } = await admin
    .from('profiles')
    .select('phone')
    .eq('id', hotel.owner_id)
    .eq('is_active', true)
    .maybeSingle()

  const phone = profile?.phone?.trim()
  return phone ? [phone] : []
}

/** Property owner email from hotels.owner_id. */
export async function ownerEmails(hotelId: string): Promise<string[]> {
  const admin = createAdminClient()
  const { data: hotel } = await admin
    .from('hotels')
    .select('owner_id')
    .eq('id', hotelId)
    .maybeSingle()

  if (!hotel?.owner_id) return []

  const { data: profile } = await admin
    .from('profiles')
    .select('email')
    .eq('id', hotel.owner_id)
    .eq('is_active', true)
    .maybeSingle()

  const email = profile?.email?.trim().toLowerCase()
  if (!email || !isRealStaffEmail(email)) return []
  return [email]
}

/** Manager emails for a property; falls back to owner if no manager on file. */
export async function managerEmails(hotelId: string): Promise<string[]> {
  const admin = createAdminClient()
  const [{ data }, assigned] = await Promise.all([
    admin
      .from('profiles')
      .select('email, role')
      .eq('hotel_id', hotelId)
      .eq('is_active', true)
      .in('role', ['manager', 'owner'])
      .not('email', 'is', null),
    assignedManagerContacts(hotelId),
  ])

  const managerEmailsFromHotel = (data ?? [])
    .filter((p) => p.role === 'manager' && isRealStaffEmail(p.email))
    .map((p) => p.email!.trim().toLowerCase())
  const assignedEmails = assigned
    .filter((p) => isRealStaffEmail(p.email))
    .map((p) => p.email!.trim().toLowerCase())
  const emails = [...new Set([...managerEmailsFromHotel, ...assignedEmails])]
  if (emails.length > 0) return emails

  return [
    ...new Set(
      (data ?? [])
        .filter((p) => p.role === 'owner' && isRealStaffEmail(p.email))
        .map((p) => p.email!.trim().toLowerCase()),
    ),
  ]
}

export async function technicianPhone(userId: string): Promise<string | null> {
  const admin = createAdminClient()
  const { data } = await admin.from('profiles').select('phone').eq('id', userId).maybeSingle()
  return data?.phone?.trim() ?? null
}

export async function loadHotelNotificationPrefs(
  hotelId: string,
): Promise<Record<NotificationTemplateKey, boolean>> {
  const admin = createAdminClient()
  const { data } = await admin
    .from('hotels')
    .select('notification_sms_prefs')
    .eq('id', hotelId)
    .maybeSingle()

  return mergeNotificationPrefs(
    (data?.notification_sms_prefs as NotificationSmsPrefs | null) ?? null,
  )
}

export async function shouldSendHotelNotification(
  hotelId: string | undefined,
  templateKey: string,
): Promise<boolean> {
  if (!hotelId) return true
  const prefs = await loadHotelNotificationPrefs(hotelId)
  return isTemplateEnabled(prefs, templateKey)
}

export async function loadHotelEmailNotificationPrefs(
  hotelId: string,
): Promise<Record<EmailPrefKey, boolean>> {
  const admin = createAdminClient()
  const { data } = await admin
    .from('hotels')
    .select('notification_email_prefs')
    .eq('id', hotelId)
    .maybeSingle()

  return mergeEmailPrefs(
    (data?.notification_email_prefs as NotificationEmailPrefs | null) ?? null,
  )
}

export async function shouldSendHotelEmailNotification(
  hotelId: string | undefined,
  templateKey: string,
): Promise<boolean> {
  if (templateKey === 'mfa_otp') return true
  if (EMAIL_ALWAYS_SEND.has(templateKey as EmailPrefKey)) return true
  if ((GUEST_EMAIL_TEMPLATE_KEYS as readonly string[]).includes(templateKey)) return true
  if (!hotelId) return false
  if ((EMAIL_GUEST_STAY_TEMPLATE_KEYS as readonly string[]).includes(templateKey)) {
    const prefs = await loadHotelEmailNotificationPrefs(hotelId)
    return isEmailTemplateEnabled(prefs, templateKey)
  }
  if (!(EMAIL_STAFF_TEMPLATE_KEYS as readonly string[]).includes(templateKey)) return false
  const prefs = await loadHotelEmailNotificationPrefs(hotelId)
  return isEmailTemplateEnabled(prefs, templateKey)
}

export async function shouldSendHotelWhatsAppNotification(
  hotelId: string | undefined,
  templateKey: string,
): Promise<boolean> {
  if (!hotelId) return false
  if (!(WHATSAPP_PREF_KEYS as readonly string[]).includes(templateKey)) return false
  const admin = createAdminClient()
  const { data } = await admin
    .from('hotels')
    .select('notification_whatsapp_prefs')
    .eq('id', hotelId)
    .maybeSingle()
  const prefs = mergeWhatsAppPrefs(
    (data?.notification_whatsapp_prefs as NotificationWhatsAppPrefs | null) ?? null,
  )
  return isWhatsAppTemplateEnabled(prefs, templateKey)
}
