import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EMAIL_PREF_KEYS } from '@/lib/notifications/email-preferences'
import { WHATSAPP_PREF_KEYS } from '@/lib/notifications/whatsapp-preferences'
import {
  NOTIFICATION_CATALOG,
  PHONE_ONLY_CATALOG,
  notificationIdempotencyKey,
  renderCatalogNotification,
  renderGuestCheckedIn,
  renderGuestCheckedOut,
  renderGuestReservationCancelled,
  renderGuestReservationConfirmed,
  renderPhoneOnlySms,
  type NotificationEventKey,
  type NotificationPayloads,
} from '@/lib/notifications/catalog'
import { WHATSAPP_TEMPLATE_ENV, WHATSAPP_TEMPLATE_EVENTS } from '@/lib/notifications/whatsapp-templates'

type OutboxRow = Record<string, unknown> & { id: string }

const payload = {
  guestName: 'Ama Mensah',
  roomNumber: '12',
  checkIn: '2026-10-01',
  checkOut: '2026-10-03',
  channel: 'walk_in',
}

function installMocks(opts: {
  phones: string[]
  emails: string[]
  smsEnabled: boolean
  emailEnabled: boolean
  sendToPhone: ReturnType<typeof vi.fn>
  sendToEmail: ReturnType<typeof vi.fn>
  sendWhatsApp?: ReturnType<typeof vi.fn>
  whatsAppEnabled?: boolean
  guestEmail?: string | null
  hotelName?: string
  state: { rows: OutboxRow[]; logs: Record<string, unknown>[]; keys: Set<string> }
}) {
  vi.doMock('@/lib/supabase/admin', () => ({
    createAdminClient: () => ({
      from: (table: string) => {
        if (table === 'hotels') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { name: opts.hotelName ?? 'MOJO Osu' },
                  error: null,
                }),
              }),
            }),
          }
        }
        if (table === 'guests') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: opts.guestEmail ? { email: opts.guestEmail } : null,
                  error: null,
                }),
              }),
            }),
          }
        }
        if (table === 'notification_log') {
          return {
            insert: async (row: Record<string, unknown>) => {
              opts.state.logs.push(row)
              return { error: null }
            },
          }
        }
        if (table === 'notification_outbox') {
          return {
            insert: (row: Record<string, unknown>) => {
              const key = String(row.idempotency_key)
              if (opts.state.keys.has(key)) {
                return {
                  select: () => ({
                    maybeSingle: async () => ({
                      data: null,
                      error: { code: '23505', message: 'duplicate key' },
                    }),
                  }),
                }
              }
              opts.state.keys.add(key)
              const id = `row-${opts.state.rows.length + 1}`
              const stored = { ...row, id } as OutboxRow
              opts.state.rows.push(stored)
              return {
                select: () => ({
                  maybeSingle: async () => ({ data: { id }, error: null }),
                }),
              }
            },
            update: (patch: Record<string, unknown>) => ({
              eq: async (_column: string, id: string) => {
                const row = opts.state.rows.find((item) => item.id === id)
                if (row) Object.assign(row, patch)
                return { error: null }
              },
            }),
          }
        }
        throw new Error(`unexpected table ${table}`)
      },
    }),
  }))

  vi.doMock('@/lib/notifications/recipients', () => ({
    managerPhones: async () => opts.phones,
    managerEmails: async () => opts.emails,
    shouldSendHotelNotification: async () => opts.smsEnabled,
    shouldSendHotelEmailNotification: async () => opts.emailEnabled,
    shouldSendHotelWhatsAppNotification: async () => opts.whatsAppEnabled ?? true,
  }))

  vi.doMock('@/lib/notifications/termii', () => ({
    sendTermiiWhatsAppTemplate:
      opts.sendWhatsApp ??
      (async () => ({ success: true, messageId: 'wa-1' })),
  }))

  vi.doMock('@/lib/notifications/send', () => ({
    sendToPhone: opts.sendToPhone,
  }))

  vi.doMock('@/lib/notifications/send-email', () => ({
    sendToEmail: opts.sendToEmail,
  }))
}

async function dispatch() {
  const { dispatchNotification } = await import('@/lib/notifications/dispatch')
  await dispatchNotification({
    event: 'reservation_new_manager',
    hotelId: 'hotel-1',
    entityId: 'res-1',
    payload,
  })
}

describe('notification catalog', () => {
  it('sends new-booking alerts by sms and email only', () => {
    expect(NOTIFICATION_CATALOG.reservation_new_manager.channels).toEqual(['sms', 'email'])
    expect(NOTIFICATION_CATALOG.reservation_new_manager.audience).toBe('staff')
  })

  it('builds a stable idempotency key from the reservation', () => {
    expect(notificationIdempotencyKey('reservation_new_manager', 'res-1', 'sms', '+233241234567')).toBe(
      'reservation_new_manager:res-1:sms:+233241234567',
    )
  })

  it('renders guest stay emails with the property, dates, portal, and balance', () => {
    const confirmed = renderGuestReservationConfirmed(
      {
        guestId: 'guest-1',
        phone: '0241234567',
        guestName: 'Ama Mensah',
        roomNumber: '12',
        checkIn: '2026-10-01',
        checkOut: '2026-10-03',
      },
      'MOJO Osu',
    )
    expect(confirmed.email.lines.join('\n')).toContain('MOJO Osu')
    expect(confirmed.email.lines.join('\n')).toContain('Room 12')
    expect(confirmed.email.subject).toContain('MOJO Osu')

    const checkedIn = renderGuestCheckedIn(
      {
        guestId: 'guest-1',
        phone: '0241234567',
        guestName: 'Ama Mensah',
        roomNumber: '12',
        checkOut: '2026-10-03',
        portalToken: 'tok-1',
      },
      'MOJO Osu',
    )
    expect(checkedIn.email.actionUrl).toContain('/guest/enter?t=tok-1')
    expect(checkedIn.smsBody).toContain('/guest/enter?t=tok-1')

    const checkedOut = renderGuestCheckedOut(
      {
        guestId: 'guest-1',
        phone: '0241234567',
        guestName: 'Ama Mensah',
        totalGhs: 450,
        paid: false,
        followPath: '/follow/osu',
      },
      'MOJO Osu',
    )
    expect(checkedOut.email.lines.join('\n')).toContain('Balance GHS')
    expect(checkedOut.email.actionUrl).toContain('/follow/osu')
    expect(checkedOut.smsBody).toContain('/follow/osu')

    const cancelled = renderGuestReservationCancelled(
      {
        guestId: 'guest-1',
        phone: null,
        guestName: 'Ama Mensah',
        checkIn: '2026-10-01',
        checkOut: '2026-10-03',
      },
      'MOJO Osu',
    )
    expect(cancelled.email.lines.join('\n')).toContain('Original dates:')
    expect(cancelled.email.actionUrl).toBeUndefined()
  })

  it('keeps technician alerts on sms only', () => {
    for (const event of Object.values(PHONE_ONLY_CATALOG)) {
      expect([...event.channels]).toEqual(['sms'])
      expect(EMAIL_PREF_KEYS).not.toContain(event.key)
      expect(WHATSAPP_PREF_KEYS).not.toContain(event.key)
    }
    expect(NOTIFICATION_CATALOG.housekeeping_clean_done.channels).toEqual(['sms', 'email'])
    expect(NOTIFICATION_CATALOG.reservation_overstay.channels).toEqual(['sms', 'email'])
    expect(EMAIL_PREF_KEYS).toContain('housekeeping_clean_done')
    expect(EMAIL_PREF_KEYS).toContain('reservation_overstay')
  })

  it('locks email, SMS, and WhatsApp policy across the catalog', () => {
    const fixtures: { [K in NotificationEventKey]: NotificationPayloads[K] } = {
      reservation_new_manager: payload,
      reservation_confirmed: {
        guestId: 'guest-1',
        phone: '0241234567',
        guestName: 'Ama Mensah',
        roomNumber: '12',
        checkIn: '2026-10-01',
        checkOut: '2026-10-03',
      },
      guest_checked_in: {
        guestId: 'guest-1',
        phone: '0241234567',
        guestName: 'Ama Mensah',
        roomNumber: '12',
        checkOut: '2026-10-03',
        portalToken: 'portal-token-9',
      },
      guest_checked_out: {
        guestId: 'guest-1',
        phone: '0241234567',
        guestName: 'Ama Mensah',
        totalGhs: 450,
        paid: true,
        followPath: '/follow/osu',
      },
      reservation_cancelled: {
        guestId: 'guest-1',
        phone: null,
        guestName: 'Ama Mensah',
        checkIn: '2026-10-01',
        checkOut: '2026-10-03',
      },
      housekeeping_clean_done: { roomNumber: '8', completedByName: 'Kofi' },
      reservation_overstay: { guestName: 'Ama Mensah', checkOut: '2026-10-03' },
      guest_checkout_notice: {
        guestId: 'guest-1',
        phone: '0241234567',
        guestName: 'Ama Mensah',
        roomNumber: '12',
        lead: 'eve',
      },
      checkout_approaching: {
        guestName: 'Ama Mensah',
        roomNumber: '12',
        lead: 'morning',
      },
    }

    const templateEvents = new Set<string>(WHATSAPP_TEMPLATE_EVENTS)

    for (const event of Object.values(NOTIFICATION_CATALOG)) {
      expect(event.channels).toContain('sms')
      expect(event.channels).toContain('email')
      const rendered = renderCatalogNotification(event.key, fixtures[event.key], 'MOJO Osu')
      expect(rendered.smsBody.trim().length).toBeGreaterThan(0)
      expect(rendered.email.subject.trim().length).toBeGreaterThan(0)
      expect(rendered.email.lines.length).toBeGreaterThan(0)

      if (event.whatsapp === 'template') {
        const envName = (WHATSAPP_TEMPLATE_ENV as Record<string, string | undefined>)[event.key]
        expect(envName).toMatch(/^TERMII_TPL_/)
        expect(WHATSAPP_PREF_KEYS).toContain(event.key)
        templateEvents.delete(event.key)
      } else {
        expect(event.whatsapp === 'sms-only' || event.whatsapp === 'session-only').toBe(true)
        expect(templateEvents.has(event.key)).toBe(false)
        expect(WHATSAPP_PREF_KEYS).not.toContain(event.key)
      }
    }

    expect([...templateEvents]).toEqual([])

    for (const event of Object.values(PHONE_ONLY_CATALOG)) {
      expect(event.whatsapp).toBe('sms-only')
      const sms = renderPhoneOnlySms(event.key, {
        ref: 'Room 4 · Plumbing',
        detail: 'Leak under the sink',
        label: 'Clean',
        priority: 'high',
        roomLine: 'Room 4',
      })
      expect(sms.trim().length).toBeGreaterThan(0)
      expect(sms).not.toMatch(/https?:\/\/\S*whatsapp/i)
    }
  })
})

const STAY_TEMPLATE_ENV = [
  'TERMII_TPL_GUEST_CHECKED_IN',
  'TERMII_TPL_RESERVATION_CONFIRMED',
  'TERMII_TPL_GUEST_CHECKED_OUT',
  'TERMII_TPL_RESERVATION_CANCELLED',
] as const

function clearStayTemplateEnv() {
  for (const name of STAY_TEMPLATE_ENV) delete process.env[name]
}

describe('dispatchNotification reservation_new_manager', () => {
  beforeEach(() => {
    vi.resetModules()
    clearStayTemplateEnv()
  })

  it('skips both channels when hotel prefs are off', async () => {
    const state = { rows: [] as OutboxRow[], logs: [] as Record<string, unknown>[], keys: new Set<string>() }
    const sendToPhone = vi.fn()
    const sendToEmail = vi.fn()
    installMocks({
      phones: ['0241234567'],
      emails: ['manager@example.com'],
      smsEnabled: false,
      emailEnabled: false,
      sendToPhone,
      sendToEmail,
      state,
    })

    await dispatch()

    expect(sendToPhone).not.toHaveBeenCalled()
    expect(sendToEmail).not.toHaveBeenCalled()
    expect(state.rows).toHaveLength(0)
    expect(state.logs.map((row) => row.channel).sort()).toEqual(['email', 'sms'])
    expect(state.logs.every((row) => row.status === 'skipped')).toBe(true)
    expect(state.logs.every((row) => row.error_message === 'Disabled in notification settings')).toBe(true)
  })

  it('skips when managers have no phone and no email', async () => {
    const state = { rows: [] as OutboxRow[], logs: [] as Record<string, unknown>[], keys: new Set<string>() }
    const sendToPhone = vi.fn()
    const sendToEmail = vi.fn()
    installMocks({
      phones: [],
      emails: [],
      smsEnabled: true,
      emailEnabled: true,
      sendToPhone,
      sendToEmail,
      state,
    })

    await dispatch()

    expect(sendToPhone).not.toHaveBeenCalled()
    expect(sendToEmail).not.toHaveBeenCalled()
    expect(state.rows).toHaveLength(0)
    expect(state.logs.map((row) => row.error_message).sort()).toEqual([
      'No manager email on file',
      'No manager phone on file',
    ])
  })

  it('leaves a failed outbox row when sms send fails and marks email sent', async () => {
    const state = { rows: [] as OutboxRow[], logs: [] as Record<string, unknown>[], keys: new Set<string>() }
    const sendToPhone = vi.fn(async () => [
      { channel: 'sms', success: false, error: 'provider down' },
    ])
    const sendToEmail = vi.fn(async () => ({ success: true, providerId: 're_1' }))
    installMocks({
      phones: ['0241234567'],
      emails: ['manager@example.com'],
      smsEnabled: true,
      emailEnabled: true,
      sendToPhone,
      sendToEmail,
      state,
    })

    await dispatch()

    expect(sendToPhone).toHaveBeenCalledTimes(1)
    expect(sendToEmail).toHaveBeenCalledTimes(1)
    const sms = state.rows.find((row) => row.channel === 'sms')
    const email = state.rows.find((row) => row.channel === 'email')
    expect(sms).toMatchObject({
      status: 'failed',
      attempts: 1,
      last_error: 'provider down',
      template_key: 'reservation_new_manager',
      recipient: '+233241234567',
    })
    expect(email).toMatchObject({
      status: 'sent',
      provider_id: 're_1',
      recipient: 'manager@example.com',
    })
    expect(sms?.idempotency_key).toBe(
      'reservation_new_manager:res-1:sms:+233241234567',
    )
  })

  it('does not send again when the same reservation is dispatched twice', async () => {
    const state = { rows: [] as OutboxRow[], logs: [] as Record<string, unknown>[], keys: new Set<string>() }
    const sendToPhone = vi.fn(async () => [
      { channel: 'sms', success: true, providerId: 'sms-1' },
    ])
    const sendToEmail = vi.fn(async () => ({ success: true, providerId: 're_1' }))
    installMocks({
      phones: ['0241234567'],
      emails: ['manager@example.com'],
      smsEnabled: true,
      emailEnabled: true,
      sendToPhone,
      sendToEmail,
      state,
    })

    await dispatch()
    await dispatch()

    expect(sendToPhone).toHaveBeenCalledTimes(1)
    expect(sendToEmail).toHaveBeenCalledTimes(1)
    expect(state.rows).toHaveLength(2)
  })
})

describe('dispatchNotification guest stay email', () => {
  beforeEach(() => {
    vi.resetModules()
    clearStayTemplateEnv()
  })

  it('emails the guest and still sends sms', async () => {
    const state = { rows: [] as OutboxRow[], logs: [] as Record<string, unknown>[], keys: new Set<string>() }
    const sendToPhone = vi.fn(async () => [{ channel: 'sms', success: true, providerId: 'sms-1' }])
    const sendToEmail = vi.fn(async (_email: string, content: { subject: string; lines: string[] }) => {
      void content
      return { success: true, providerId: 're_1' }
    })
    installMocks({
      phones: [],
      emails: [],
      guestEmail: 'ama@example.com',
      hotelName: 'MOJO Osu',
      smsEnabled: true,
      emailEnabled: true,
      sendToPhone,
      sendToEmail,
      state,
    })

    const { dispatchNotification } = await import('@/lib/notifications/dispatch')
    await dispatchNotification({
      event: 'reservation_confirmed',
      hotelId: 'hotel-1',
      entityId: 'res-9',
      payload: {
        guestId: 'guest-1',
        phone: '0241234567',
        guestName: 'Ama Mensah',
        roomNumber: '12',
        checkIn: '2026-10-01',
        checkOut: '2026-10-03',
      },
    })

    expect(sendToPhone).toHaveBeenCalledTimes(1)
    expect(sendToEmail).toHaveBeenCalledTimes(1)
    expect(sendToEmail.mock.calls[0]?.[0]).toBe('ama@example.com')
    const email = sendToEmail.mock.calls[0]?.[1]
    expect(email?.subject).toContain('MOJO Osu')
    expect(email?.lines.join('\n')).toContain('Room 12')
    expect(state.rows.map((row) => row.channel).sort()).toEqual(['email', 'sms'])
  })

  it('skips email when the guest has no address and still sends sms', async () => {
    const state = { rows: [] as OutboxRow[], logs: [] as Record<string, unknown>[], keys: new Set<string>() }
    const sendToPhone = vi.fn(async () => [{ channel: 'sms', success: true, providerId: 'sms-1' }])
    const sendToEmail = vi.fn()
    installMocks({
      phones: [],
      emails: [],
      guestEmail: null,
      smsEnabled: true,
      emailEnabled: true,
      sendToPhone,
      sendToEmail,
      state,
    })

    const { dispatchNotification } = await import('@/lib/notifications/dispatch')
    await dispatchNotification({
      event: 'guest_checked_in',
      hotelId: 'hotel-1',
      entityId: 'res-9',
      payload: {
        guestId: 'guest-1',
        phone: '0241234567',
        guestName: 'Ama Mensah',
        roomNumber: '4',
        checkOut: '2026-10-03',
        portalToken: 'tok',
      },
    })

    expect(sendToPhone).toHaveBeenCalledTimes(1)
    expect(sendToEmail).not.toHaveBeenCalled()
    expect(state.rows).toHaveLength(1)
    expect(state.rows[0]?.channel).toBe('sms')
    expect(state.logs.map((row) => row.error_message)).toEqual(['No guest email on file'])
  })

  it('skips guest email when the hotel turns that alert off', async () => {
    const state = { rows: [] as OutboxRow[], logs: [] as Record<string, unknown>[], keys: new Set<string>() }
    const sendToPhone = vi.fn(async () => [{ channel: 'sms', success: true, providerId: 'sms-1' }])
    const sendToEmail = vi.fn()
    installMocks({
      phones: [],
      emails: [],
      guestEmail: 'ama@example.com',
      smsEnabled: true,
      emailEnabled: false,
      sendToPhone,
      sendToEmail,
      state,
    })

    const { dispatchNotification } = await import('@/lib/notifications/dispatch')
    await dispatchNotification({
      event: 'reservation_cancelled',
      hotelId: 'hotel-1',
      entityId: 'res-9',
      payload: {
        guestId: 'guest-1',
        phone: '0241234567',
        guestName: 'Ama Mensah',
        checkIn: '2026-10-01',
        checkOut: '2026-10-03',
      },
    })

    expect(sendToEmail).not.toHaveBeenCalled()
    expect(sendToPhone).toHaveBeenCalledTimes(1)
    expect(state.logs.map((row) => row.error_message)).toEqual(['Disabled in notification settings'])
    expect(state.logs[0]?.channel).toBe('email')
  })

  it('emails managers when a clean is finished', async () => {
    const state = { rows: [] as OutboxRow[], logs: [] as Record<string, unknown>[], keys: new Set<string>() }
    const sendToPhone = vi.fn(async () => [{ channel: 'sms', success: true, providerId: 'sms-1' }])
    const sendToEmail = vi.fn(async (_email: string, content: { subject: string; lines: string[] }) => {
      void content
      return { success: true, providerId: 're_1' }
    })
    installMocks({
      phones: ['0241234567'],
      emails: ['manager@example.com'],
      smsEnabled: true,
      emailEnabled: true,
      sendToPhone,
      sendToEmail,
      state,
    })

    const { dispatchNotification } = await import('@/lib/notifications/dispatch')
    await dispatchNotification({
      event: 'housekeeping_clean_done',
      hotelId: 'hotel-1',
      entityId: 'task-1',
      payload: { roomNumber: '8', completedByName: 'Kofi' },
    })

    expect(sendToPhone).toHaveBeenCalledTimes(1)
    expect(sendToEmail).toHaveBeenCalledTimes(1)
    const email = sendToEmail.mock.calls[0]?.[1]
    expect(email?.subject).toContain('Room 8')
    expect(email?.lines.join('\n')).toContain('Kofi')
    expect(state.rows.map((row) => row.channel).sort()).toEqual(['email', 'sms'])
  })
})

describe('dispatchNotification guest WhatsApp templates', () => {
  beforeEach(() => {
    vi.resetModules()
    clearStayTemplateEnv()
  })

  const checkIn = {
    event: 'guest_checked_in' as const,
    hotelId: 'hotel-1',
    entityId: 'res-wa',
    payload: {
      guestId: 'guest-1',
      phone: '0241234567',
      guestName: 'Ama Mensah',
      roomNumber: '12',
      checkOut: '2026-10-03',
      portalToken: 'portal-token-9',
    },
  }

  it('does not send WhatsApp when the template id is unset', async () => {
    const state = { rows: [] as OutboxRow[], logs: [] as Record<string, unknown>[], keys: new Set<string>() }
    const sendToPhone = vi.fn(async () => [{ channel: 'sms', success: true, providerId: 'sms-1' }])
    const sendToEmail = vi.fn(async () => ({ success: true, providerId: 're_1' }))
    const sendWhatsApp = vi.fn(async () => ({ success: true, messageId: 'wa-1' }))
    installMocks({
      phones: [],
      emails: [],
      guestEmail: 'ama@example.com',
      smsEnabled: true,
      emailEnabled: true,
      sendToPhone,
      sendToEmail,
      sendWhatsApp,
      state,
    })

    const { dispatchNotification } = await import('@/lib/notifications/dispatch')
    await dispatchNotification(checkIn)

    expect(sendWhatsApp).not.toHaveBeenCalled()
    expect(sendToPhone).toHaveBeenCalledTimes(1)
    expect(sendToEmail).toHaveBeenCalledTimes(1)
    expect(state.rows.some((row) => row.channel === 'whatsapp')).toBe(false)
    expect(state.logs.some((row) => row.channel === 'whatsapp')).toBe(false)
  })

  it('sends the approved template when the id is set', async () => {
    process.env.TERMII_TPL_GUEST_CHECKED_IN = 'tpl-checkin'
    const state = { rows: [] as OutboxRow[], logs: [] as Record<string, unknown>[], keys: new Set<string>() }
    const sendToPhone = vi.fn(async () => [{ channel: 'sms', success: true, providerId: 'sms-1' }])
    const sendToEmail = vi.fn(async () => ({ success: true, providerId: 're_1' }))
    const sendWhatsApp = vi.fn(
      async (_phone: string, templateId: string, variables: Record<string, string>) => {
        void templateId
        void variables
        return { success: true, messageId: 'wa-1' }
      },
    )
    installMocks({
      phones: [],
      emails: [],
      guestEmail: 'ama@example.com',
      smsEnabled: true,
      emailEnabled: true,
      sendToPhone,
      sendToEmail,
      sendWhatsApp,
      state,
    })

    const { dispatchNotification } = await import('@/lib/notifications/dispatch')
    await dispatchNotification(checkIn)
    await dispatchNotification(checkIn)

    expect(sendWhatsApp).toHaveBeenCalledTimes(1)
    expect(sendWhatsApp.mock.calls[0]?.[1]).toBe('tpl-checkin')
    expect(sendWhatsApp.mock.calls[0]?.[2]?.portal_url).toContain('portal-token-9')
    const row = state.rows.find((item) => item.channel === 'whatsapp')
    expect(row?.template_key).toBe('guest_checked_in')
    expect(String(row?.idempotency_key)).toContain(':whatsapp:')
    const payload = row?.payload as { templateId?: string }
    expect(payload.templateId).toBe('tpl-checkin')
    const sent = state.logs.find((item) => item.channel === 'whatsapp' && item.status === 'sent')
    expect(sent?.body).toBe('WhatsApp template')
    expect(String(sent?.body)).not.toContain('portal-token-9')
  })

  it('skips WhatsApp when the hotel pref is off', async () => {
    process.env.TERMII_TPL_GUEST_CHECKED_IN = 'tpl-checkin'
    const state = { rows: [] as OutboxRow[], logs: [] as Record<string, unknown>[], keys: new Set<string>() }
    const sendWhatsApp = vi.fn(async () => ({ success: true, messageId: 'wa-1' }))
    installMocks({
      phones: [],
      emails: [],
      guestEmail: 'ama@example.com',
      smsEnabled: true,
      emailEnabled: true,
      whatsAppEnabled: false,
      sendToPhone: vi.fn(async () => [{ channel: 'sms', success: true, providerId: 'sms-1' }]),
      sendToEmail: vi.fn(async () => ({ success: true, providerId: 're_1' })),
      sendWhatsApp,
      state,
    })

    const { dispatchNotification } = await import('@/lib/notifications/dispatch')
    await dispatchNotification(checkIn)

    expect(sendWhatsApp).not.toHaveBeenCalled()
    expect(state.rows.some((row) => row.channel === 'whatsapp')).toBe(false)
    const skipped = state.logs.find((item) => item.channel === 'whatsapp')
    expect(skipped?.status).toBe('skipped')
    expect(skipped?.error_message).toBe('Disabled in notification settings')
  })
})
