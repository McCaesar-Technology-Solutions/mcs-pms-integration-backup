import { getProfile } from '@/lib/auth/get-profile'
import { createClient } from '@/lib/supabase/server'
import { demoRead, isDemoHit } from '@/lib/demo/read'

export interface NotificationLogEntry {
  id: string
  recipientPhone: string | null
  recipientEmail: string | null
  channel: 'sms' | 'whatsapp' | 'email'
  templateKey: string
  body: string
  provider: string | null
  status: 'sent' | 'failed' | 'skipped'
  errorMessage: string | null
  createdAt: string
}

export interface NotificationDeliveryRow {
  id: string
  recipient: string | null
  channel: 'sms' | 'whatsapp' | 'email'
  templateKey: string
  status: 'sent' | 'failed' | 'skipped'
  errorMessage: string | null
  createdAt: string
}

export async function getNotificationDeliveryLog(
  hotelId: string,
  limit = 40,
): Promise<NotificationDeliveryRow[]> {
  {
    const demo = demoRead((): NotificationDeliveryRow[] => [])
    if (isDemoHit(demo)) return demo
  }
  const profile = await getProfile()
  if (!profile?.hotel_id || profile.hotel_id !== hotelId) return []
  if (!['owner', 'manager'].includes(profile.role)) return []

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('notification_log')
    .select('id, recipient_phone, recipient_email, channel, template_key, status, error_message, created_at')
    .eq('hotel_id', hotelId)
    .order('created_at', { ascending: false })
    .limit(limit)

  if (error) return []

  return (data ?? []).map((row) => ({
    id: row.id,
    recipient: row.recipient_email?.trim() || row.recipient_phone?.trim() || null,
    channel: row.channel,
    templateKey: row.template_key,
    status: row.status,
    errorMessage: row.error_message,
    createdAt: row.created_at ?? new Date().toISOString(),
  }))
}

export async function getNotificationLog(limit = 50): Promise<NotificationLogEntry[]> {
  {
    const demo = demoRead((): NotificationLogEntry[] => [])
    if (isDemoHit(demo)) return demo
  }
  const profile = await getProfile()
  if (!profile?.hotel_id) return []
  if (!['owner', 'manager'].includes(profile.role)) return []

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('notification_log')
    .select('*')
    .eq('hotel_id', profile.hotel_id)
    .order('created_at', { ascending: false })
    .limit(limit)

  if (error) return []

  return (data ?? []).map((row) => ({
    id: row.id,
    recipientPhone: row.recipient_phone,
    recipientEmail: row.recipient_email ?? null,
    channel: row.channel,
    templateKey: row.template_key,
    body: row.body,
    provider: row.provider,
    status: row.status,
    errorMessage: row.error_message,
    createdAt: row.created_at ?? new Date().toISOString(),
  }))
}
