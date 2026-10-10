import { createAdminClient } from '@/lib/supabase/admin'
import {
  NOTIFICATION_CATALOG,
  notificationIdempotencyKey,
  renderCatalogNotification,
  type CatalogChannel,
  type GuestStayContact,
  type NotificationEventKey,
  type NotificationPayloads,
} from '@/lib/notifications/catalog'
import { claimOutboxRow, settleOutboxRow } from '@/lib/notifications/outbox'
import { toE164 } from '@/lib/notifications/e164'
import { reportNotificationFailure } from '@/lib/notifications/notify-failure'
import {
  managerEmails,
  frontDeskPhones,
  managerPhones,
  shouldSendHotelEmailNotification,
  shouldSendHotelNotification,
  shouldSendHotelWhatsAppNotification,
} from '@/lib/notifications/recipients'
import { sendToPhone } from '@/lib/notifications/send'
import { sendToEmail } from '@/lib/notifications/send-email'
import { sendTermiiWhatsAppTemplate } from '@/lib/notifications/termii'
import { buildWhatsAppTemplate, type WhatsAppTemplateDelivery } from '@/lib/notifications/whatsapp-templates'
import type { StaffEmailContent } from '@/lib/notifications/email-template'
import type { Json } from '@/lib/supabase/types'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

async function logDelivery(input: {
  hotelId: string
  channel: CatalogChannel
  templateKey: string
  body: string
  status: 'sent' | 'failed' | 'skipped'
  error?: string
  providerId?: string
  recipientPhone?: string
}): Promise<void> {
  try {
    const admin = createAdminClient()
    await admin.from('notification_log').insert({
      hotel_id: input.hotelId,
      recipient_phone: input.recipientPhone ?? null,
      recipient_email: null,
      channel: input.channel,
      template_key: input.templateKey,
      body: input.body,
      provider: input.channel === 'whatsapp' ? 'termii' : 'dispatch',
      provider_id: input.providerId ?? null,
      status: input.status,
      error_message: input.status === 'sent' ? null : (input.error ?? null),
    })
  } catch {
    // Non-blocking, same as provider logs.
  }
}

async function logSkip(input: {
  hotelId: string
  channel: CatalogChannel
  templateKey: string
  body: string
  error: string
}): Promise<void> {
  await logDelivery({ ...input, status: 'skipped' })
}

async function deliverClaimed(input: {
  event: NotificationEventKey
  hotelId: string
  entityId: string
  channel: 'sms' | 'email' | 'whatsapp'
  recipient: string
  payload: Json
  send: () => Promise<{ ok: boolean; providerId?: string; error?: string }>
}): Promise<void> {
  let claim: Awaited<ReturnType<typeof claimOutboxRow>>
  try {
    claim = await claimOutboxRow({
      hotelId: input.hotelId,
      channel: input.channel,
      recipient: input.recipient,
      templateKey: input.event,
      payload: input.payload,
      idempotencyKey: notificationIdempotencyKey(
        input.event,
        input.entityId,
        input.channel,
        input.recipient,
      ),
    })
  } catch (err) {
    reportNotificationFailure({
      templateKey: input.event,
      hotelId: input.hotelId,
      channel: input.channel,
      recipient: input.recipient,
      error: err instanceof Error ? err.message : 'Outbox claim failed',
      stage: 'send',
    })
    return
  }

  if (claim.status === 'duplicate') return

  let outcome: { ok: boolean; providerId?: string; error?: string }
  try {
    outcome = await input.send()
  } catch (err) {
    outcome = {
      ok: false,
      error: err instanceof Error ? err.message : 'Send failed',
    }
  }

  await settleOutboxRow({
    id: claim.id,
    ok: outcome.ok,
    providerId: outcome.providerId,
    error: outcome.error,
    templateKey: input.event,
    hotelId: input.hotelId,
    channel: input.channel,
    recipient: input.recipient,
  })
}

/**
 * Catalog delivery: hotel prefs, one outbox row per channel and recipient, then an
 * immediate send. A repeated idempotency key does not send again.
 */
export async function dispatchNotification<K extends NotificationEventKey>(input: {
  event: K
  hotelId: string
  entityId: string
  payload: NotificationPayloads[K]
}): Promise<void> {
  const event = NOTIFICATION_CATALOG[input.event]
  const hotelName = event.audience === 'guest' ? await loadHotelName(input.hotelId) : ''
  const rendered = renderCatalogNotification(input.event, input.payload, hotelName || 'MOJO Apartments')
  const whatsapp = buildWhatsAppTemplate(input.event, input.payload, hotelName || 'MOJO Apartments')
  const contacts =
    event.audience === 'staff'
      ? await staffContacts(input.hotelId, input.event)
      : await guestContacts(input.payload as GuestStayContact)

  await deliverChannels({
    event: input.event,
    hotelId: input.hotelId,
    entityId: input.entityId,
    channels: event.channels,
    rendered,
    smsRecipients: contacts.phones,
    emailRecipients: contacts.emails,
    emptySms: contacts.emptySms,
    emptyEmail: contacts.emptyEmail,
    whatsapp,
  })
}

async function loadHotelName(hotelId: string): Promise<string> {
  try {
    const admin = createAdminClient()
    const { data } = await admin.from('hotels').select('name').eq('id', hotelId).maybeSingle()
    return data?.name?.trim() || 'MOJO Apartments'
  } catch {
    return 'MOJO Apartments'
  }
}

async function staffContacts(
  hotelId: string,
  event: NotificationEventKey,
): Promise<{
  phones: string[]
  emails: string[]
  emptySms: string
  emptyEmail: string
}> {
  const [phones, emails] = await Promise.all([
    event === 'checkout_approaching' ? frontDeskPhones(hotelId) : managerPhones(hotelId),
    managerEmails(hotelId),
  ])
  return {
    phones: [...new Set(phones.map((phone) => toE164(phone)).filter((phone) => phone.length > 0))],
    emails: [
      ...new Set(
        emails.map((email) => email.trim().toLowerCase()).filter((email) => EMAIL_PATTERN.test(email)),
      ),
    ],
    emptySms: 'No manager phone on file',
    emptyEmail: 'No manager email on file',
  }
}

async function guestContacts(contact: GuestStayContact): Promise<{
  phones: string[]
  emails: string[]
  emptySms: string
  emptyEmail: string
}> {
  const phone = contact.phone ? toE164(contact.phone) : ''
  return {
    phones: phone ? [phone] : [],
    emails: await loadGuestEmail(contact.guestId),
    emptySms: 'No guest phone on file',
    emptyEmail: 'No guest email on file',
  }
}

async function loadGuestEmail(guestId: string | null): Promise<string[]> {
  if (!guestId) return []
  try {
    const admin = createAdminClient()
    const { data } = await admin.from('guests').select('email').eq('id', guestId).maybeSingle()
    const email = data?.email?.trim().toLowerCase() ?? ''
    return EMAIL_PATTERN.test(email) ? [email] : []
  } catch {
    return []
  }
}

async function deliverChannels(input: {
  event: NotificationEventKey
  hotelId: string
  entityId: string
  channels: readonly CatalogChannel[]
  rendered: { smsBody: string; email: StaffEmailContent }
  smsRecipients: string[]
  emailRecipients: string[]
  emptySms: string
  emptyEmail: string
  whatsapp: WhatsAppTemplateDelivery | null
}): Promise<void> {
  if (input.channels.includes('sms')) {
    const allowed = await shouldSendHotelNotification(input.hotelId, input.event)
    if (!allowed) {
      await logSkip({
        hotelId: input.hotelId,
        channel: 'sms',
        templateKey: input.event,
        body: input.rendered.smsBody,
        error: 'Disabled in notification settings',
      })
    } else if (input.smsRecipients.length === 0) {
      await logSkip({
        hotelId: input.hotelId,
        channel: 'sms',
        templateKey: input.event,
        body: input.rendered.smsBody,
        error: input.emptySms,
      })
    } else {
      await Promise.all(
        input.smsRecipients.map((recipient) =>
          deliverClaimed({
            event: input.event,
            hotelId: input.hotelId,
            entityId: input.entityId,
            channel: 'sms',
            recipient,
            payload: { body: input.rendered.smsBody },
            send: async () => {
              const results = await sendToPhone(recipient, input.rendered.smsBody, {
                hotelId: input.hotelId,
                templateKey: input.event,
                includeWhatsApp: false,
                onlyChannels: ['sms'],
              })
              const result = results[0]
              return {
                ok: Boolean(result?.success),
                providerId: result?.providerId,
                error: result?.error ?? (result ? undefined : 'SMS send failed'),
              }
            },
          }),
        ),
      )
    }
  }

  if (input.channels.includes('email')) {
    const allowed = await shouldSendHotelEmailNotification(input.hotelId, input.event)
    if (!allowed) {
      await logSkip({
        hotelId: input.hotelId,
        channel: 'email',
        templateKey: input.event,
        body: input.rendered.email.subject,
        error: 'Disabled in notification settings',
      })
    } else if (input.emailRecipients.length === 0) {
      await logSkip({
        hotelId: input.hotelId,
        channel: 'email',
        templateKey: input.event,
        body: input.rendered.email.subject,
        error: input.emptyEmail,
      })
    } else {
      await Promise.all(
        input.emailRecipients.map((recipient) =>
          deliverClaimed({
            event: input.event,
            hotelId: input.hotelId,
            entityId: input.entityId,
            channel: 'email',
            recipient,
            payload: { emailContent: input.rendered.email } as unknown as Json,
            send: async () => {
              const result = await sendToEmail(recipient, input.rendered.email, {
                hotelId: input.hotelId,
                templateKey: input.event,
              })
              return {
                ok: result.success,
                providerId: result.providerId,
                error: result.error,
              }
            },
          }),
        ),
      )
    }
  }

  if (input.whatsapp) {
    const allowed = await shouldSendHotelWhatsAppNotification(input.hotelId, input.event)
    if (!allowed) {
      await logSkip({
        hotelId: input.hotelId,
        channel: 'whatsapp',
        templateKey: input.event,
        body: 'WhatsApp template',
        error: 'Disabled in notification settings',
      })
    } else if (input.smsRecipients.length === 0) {
      await logSkip({
        hotelId: input.hotelId,
        channel: 'whatsapp',
        templateKey: input.event,
        body: 'WhatsApp template',
        error: input.emptySms,
      })
    } else {
      const template = input.whatsapp
      await Promise.all(
        input.smsRecipients.map((recipient) =>
          deliverClaimed({
            event: input.event,
            hotelId: input.hotelId,
            entityId: input.entityId,
            channel: 'whatsapp',
            recipient,
            payload: {
              templateId: template.templateId,
              variables: template.variables,
            },
            send: async () => {
              const result = await sendTermiiWhatsAppTemplate(
                recipient,
                template.templateId,
                template.variables,
              )
              await logDelivery({
                hotelId: input.hotelId,
                channel: 'whatsapp',
                templateKey: input.event,
                body: 'WhatsApp template',
                status: result.success ? 'sent' : 'failed',
                error: result.error,
                providerId: result.messageId,
                recipientPhone: recipient,
              })
              return {
                ok: result.success,
                providerId: result.messageId,
                error: result.error,
              }
            },
          }),
        ),
      )
    }
  }
}
