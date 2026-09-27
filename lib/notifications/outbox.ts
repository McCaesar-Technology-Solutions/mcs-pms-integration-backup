import { createAdminClient } from '@/lib/supabase/admin'
import { sendToEmail } from '@/lib/notifications/send-email'
import { sendToPhone } from '@/lib/notifications/send'
import { sendTermiiWhatsAppTemplate } from '@/lib/notifications/termii'
import { reportNotificationFailure } from '@/lib/notifications/notify-failure'
import type { StaffEmailContent } from '@/lib/notifications/email-template'
import type { Json } from '@/lib/supabase/types'

const BATCH = 25

export async function processNotificationOutbox(): Promise<{
  processed: number
  sent: number
  failed: number
}> {
  const admin = createAdminClient()
  const now = new Date().toISOString()

  const { data: rows } = await admin
    .from('notification_outbox')
    .select('*')
    .in('status', ['pending', 'failed'])
    .lte('next_retry_at', now)
    .order('created_at', { ascending: true })
    .limit(BATCH)

  if (!rows?.length) return { processed: 0, sent: 0, failed: 0 }

  let sent = 0
  let failed = 0

  for (const row of rows) {
    await admin
      .from('notification_outbox')
      .update({ status: 'processing', updated_at: now })
      .eq('id', row.id)

    const payload = row.payload as {
      body?: string
      emailContent?: StaffEmailContent
      templateId?: string
      variables?: Record<string, string>
    }

    let ok = false
    let providerId: string | undefined
    let lastError: string | undefined

    try {
      if (row.channel === 'whatsapp') {
        const templateId = typeof payload.templateId === 'string' ? payload.templateId : ''
        const variables =
          payload.variables && typeof payload.variables === 'object'
            ? (payload.variables as Record<string, string>)
            : null
        if (!templateId || !variables) {
          ok = false
          lastError = 'WhatsApp template payload missing'
        } else {
          const result = await sendTermiiWhatsAppTemplate(row.recipient, templateId, variables)
          ok = result.success
          providerId = result.messageId
          lastError = result.error
          if (row.hotel_id) {
            await admin.from('notification_log').insert({
              hotel_id: row.hotel_id,
              recipient_phone: row.recipient,
              recipient_email: null,
              channel: 'whatsapp',
              template_key: row.template_key,
              body: 'WhatsApp template',
              provider: 'termii',
              provider_id: providerId ?? null,
              status: ok ? 'sent' : 'failed',
              error_message: ok ? null : (lastError ?? 'WhatsApp send failed'),
            })
          }
        }
      } else if (row.channel === 'sms') {
        const results = await sendToPhone(row.recipient, payload.body ?? '', {
          hotelId: row.hotel_id ?? undefined,
          templateKey: row.template_key,
          includeWhatsApp: false,
          onlyChannels: ['sms'],
        })
        ok = results.some((r) => r.success)
        providerId = results.find((r) => r.success)?.providerId
        lastError = results.find((r) => !r.success)?.error
      } else if (row.channel === 'email' && payload.emailContent) {
        const result = await sendToEmail(row.recipient, payload.emailContent, {
          hotelId: row.hotel_id ?? undefined,
          templateKey: row.template_key,
        })
        ok = result.success
        providerId = result.providerId
        lastError = result.error
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Send failed'
    }

    const attempts = row.attempts + 1
    if (ok) {
      sent++
      await admin
        .from('notification_outbox')
        .update({
          status: 'sent',
          attempts,
          provider_id: providerId ?? null,
          last_error: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', row.id)
    } else {
      failed++
      const dead = attempts >= row.max_attempts
      const backoffMs = Math.min(60_000 * attempts, 15 * 60_000)
      if (dead) {
        reportNotificationFailure({
          templateKey: row.template_key,
          hotelId: row.hotel_id ?? undefined,
          channel: row.channel === 'whatsapp' ? 'whatsapp' : row.channel === 'email' ? 'email' : 'sms',
          recipient: row.recipient,
          error: lastError ?? 'Unknown error',
          stage: 'outbox_dead',
        })
      }
      await admin
        .from('notification_outbox')
        .update({
          status: dead ? 'dead' : 'failed',
          attempts,
          last_error: lastError ?? 'Unknown error',
          next_retry_at: new Date(Date.now() + backoffMs).toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', row.id)
    }
  }

  return { processed: rows.length, sent, failed }
}

const INLINE_LEASE_MS = 120_000

export async function claimOutboxRow(input: {
  hotelId: string
  channel: 'sms' | 'email' | 'whatsapp'
  recipient: string
  templateKey: string
  payload: Json
  idempotencyKey: string
}): Promise<{ status: 'claimed'; id: string } | { status: 'duplicate' }> {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from('notification_outbox')
    .insert({
      hotel_id: input.hotelId,
      channel: input.channel,
      recipient: input.recipient,
      template_key: input.templateKey,
      payload: input.payload,
      idempotency_key: input.idempotencyKey,
      status: 'pending',
      attempts: 0,
      next_retry_at: new Date(Date.now() + INLINE_LEASE_MS).toISOString(),
    })
    .select('id')
    .maybeSingle()

  if (error) {
    if (error.code === '23505') return { status: 'duplicate' }
    throw new Error(error.message)
  }
  if (!data?.id) throw new Error('Outbox insert returned no id')
  return { status: 'claimed', id: data.id }
}

/** Mark an inline send finished. Failed rows stay retryable by the outbox cron. */
export async function settleOutboxRow(input: {
  id: string
  ok: boolean
  providerId?: string
  error?: string
  templateKey: string
  hotelId?: string
  channel: 'sms' | 'email' | 'whatsapp'
  recipient: string
}): Promise<void> {
  const admin = createAdminClient()
  const now = new Date().toISOString()
  if (input.ok) {
    await admin
      .from('notification_outbox')
      .update({
        status: 'sent',
        attempts: 1,
        provider_id: input.providerId ?? null,
        last_error: null,
        updated_at: now,
      })
      .eq('id', input.id)
    return
  }

  const error = input.error ?? 'Send failed'
  await admin
    .from('notification_outbox')
    .update({
      status: 'failed',
      attempts: 1,
      last_error: error,
      next_retry_at: new Date(Date.now() + 60_000).toISOString(),
      updated_at: now,
    })
    .eq('id', input.id)

  reportNotificationFailure({
    templateKey: input.templateKey,
    hotelId: input.hotelId,
    channel: input.channel,
    recipient: input.recipient,
    error,
    stage: 'outbox_retry',
  })
}

export async function enqueueSmsOutbox(input: {
  hotelId?: string
  phone: string
  body: string
  templateKey: string
  idempotencyKey?: string
}): Promise<void> {
  const admin = createAdminClient()
  await admin.from('notification_outbox').insert({
    hotel_id: input.hotelId ?? null,
    channel: 'sms',
    recipient: input.phone,
    template_key: input.templateKey,
    payload: { body: input.body },
    idempotency_key: input.idempotencyKey ?? null,
  })
}

export async function enqueueEmailOutbox(input: {
  hotelId?: string
  email: string
  content: StaffEmailContent
  templateKey: string
  idempotencyKey?: string
}): Promise<void> {
  const admin = createAdminClient()
  await admin.from('notification_outbox').insert({
    hotel_id: input.hotelId ?? null,
    channel: 'email',
    recipient: input.email,
    template_key: input.templateKey,
    payload: { emailContent: input.content } as unknown as Json,
    idempotency_key: input.idempotencyKey ?? null,
  })
}
