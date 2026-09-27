import { describe, expect, it } from 'vitest'
import {
  notificationChannelLabel,
  notificationStatusLabel,
  notificationTemplateLabel,
} from '@/lib/notifications/template-label'

describe('notification delivery labels', () => {
  it('uses the alert name instead of the template key', () => {
    expect(notificationTemplateLabel('guest_checked_in')).toContain('Check-in')
    expect(notificationTemplateLabel('housekeeping_clean_done')).toContain('Clean complete')
  })

  it('humanizes keys that have no alert label', () => {
    expect(notificationTemplateLabel('guest_complaint_update')).toBe('guest complaint update')
  })

  it('labels channel and status for the delivery log', () => {
    expect(notificationChannelLabel('email')).toBe('Email')
    expect(notificationChannelLabel('sms')).toBe('SMS')
    expect(notificationStatusLabel('skipped')).toBe('Skipped')
    expect(notificationStatusLabel('failed')).toBe('Failed')
    expect(notificationStatusLabel('sent')).toBe('Sent')
  })
})
