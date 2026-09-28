import { EMAIL_PREF_LABELS, type EmailPrefKey } from '@/lib/notifications/email-preferences'
import { NOTIFICATION_PREF_LABELS, type NotificationTemplateKey } from '@/lib/notifications/preferences'

export function notificationTemplateLabel(templateKey: string): string {
  if (templateKey in NOTIFICATION_PREF_LABELS) {
    return NOTIFICATION_PREF_LABELS[templateKey as NotificationTemplateKey]
  }
  if (templateKey in EMAIL_PREF_LABELS) {
    return EMAIL_PREF_LABELS[templateKey as EmailPrefKey]
  }
  return templateKey.replace(/_/g, ' ')
}

export function notificationChannelLabel(channel: 'sms' | 'whatsapp' | 'email'): string {
  if (channel === 'sms') return 'SMS'
  if (channel === 'whatsapp') return 'WhatsApp'
  return 'Email'
}

export function notificationStatusLabel(status: 'sent' | 'failed' | 'skipped'): string {
  if (status === 'sent') return 'Sent'
  if (status === 'failed') return 'Failed'
  return 'Skipped'
}
