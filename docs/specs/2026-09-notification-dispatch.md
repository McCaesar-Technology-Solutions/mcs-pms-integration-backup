# SPEC: Notification catalog and dispatch

Status: In progress  
Loop: Full  
ADRs: 0001 (`hotel_id`)

Phase 0 delivers `reservation_new_manager` through the catalog. Phase 1 adds guest stay email. Phase 2 adds manager email for clean-complete and overstay, and marks technician alerts as SMS-only. Later phases do not add a second sender.

## Problem

Guest and staff alerts are sent from per-event helpers. SMS, email, and WhatsApp are chosen at each call site. Failures are written to `notification_outbox` only after a provider call fails, and the idempotency key is a slice of the message body. A retry or a second trigger can send twice, and a crash after a failed send can drop the retry.

## Constraints

- Tenancy stays `hotel_id`. Sends stay on the server (service role). No new `/api` route for staff or guest alerts.
- Hotel alert toggles stay the source of prefs: `notification_sms_prefs`, `notification_email_prefs`, and `notification_whatsapp_prefs`. Missing keys stay default-on.
- MFA OTPs stay on their own path (`mfa_otp`). They are not catalog events.
- Technician-only events stay phone-only until a later phase says otherwise.
- WhatsApp is not a channel on an event until that event has an approved template id in env. Free-form WhatsApp text is not a stand-in. An unset id omits the channel (no skip log).
- Walkout checkout still does not send. Technician assignment, estimate approval, and job rejection stay SMS-only.

## Target

`lib/notifications/catalog.ts` lists each event, its audience, and its channels. `dispatchNotification` is the only sender for catalog events.

For each channel on the event:

1. If the hotel pref is off, write `notification_log` status `skipped` and do not enqueue.
2. If nobody has that contact, write `skipped` and do not enqueue.
3. Insert one `notification_outbox` row with idempotency key `event:entityId:channel:recipient`, status `pending`, and `next_retry_at` two minutes ahead so the cron does not send the same row during the inline attempt.
4. Send immediately. Success sets the row to `sent`. Failure sets `failed` with `attempts = 1` so the existing cron can retry.
5. A second dispatch with the same key (unique index `idx_notification_outbox_idempotency`) does not call the provider.

`reservation_new_manager` goes to managers (else the owner). Guest stay events go to the guest phone on the payload and the email on `guests.email`:

| Event | Email |
| --- | --- |
| `reservation_confirmed` | Property name, room, dates |
| `guest_checked_in` | Guest portal link |
| `guest_checked_out` | Total, paid or balance due, follow / review link when the portal slug resolves |
| `reservation_cancelled` | Original dates |

Those four keys live in `notification_email_prefs` and default on. No guest email is a `skipped` log row, not a failure.

The same four events can send WhatsApp when the matching `TERMII_TPL_*` id is set. Variables are named fields on the Termii template (`portal_url` on check-in, payment and `follow_url` on check-out). The delivery log stores `WhatsApp template`, not the SMS body or the portal link. Hotel `notification_whatsapp_prefs` can turn each event off (default on). Outbox retry sends the stored template id and variables. `/api/ready` requires the four ids only when `NOTIFICATION_CHANNELS` includes `whatsapp`. `TERMII_API_KEY` alone (MFA) does not. `TERMII_WHATSAPP_TEMPLATE_ID` stays a warning.

## Acceptance criteria

- [x] `reservation_new_manager` is sent only through `dispatchNotification`.
- [x] SMS and email prefs off produce skip logs and no outbox rows.
- [x] No manager phone and no manager email produce skip logs and no outbox rows.
- [x] A failed provider call leaves an outbox row in `failed`.
- [x] A second dispatch with the same reservation, channel, and recipient does not send again.
- [x] Guest confirmation, check-in, check-out, and cancellation send email when `guests.email` is present.
- [x] Missing guest email is a skip log. The SMS still sends when a phone is present.
- [x] Hotel email prefs can turn each guest stay event off. Missing keys stay on.
- [x] `housekeeping_clean_done` and `reservation_overstay` email managers (else the owner) and can be turned off in Alerts.
- [x] `complaint_assigned`, `complaint_estimate_approved`, `complaint_rejected`, and `housekeeping_assigned` are SMS-only in the catalog and have no email toggle.
- [x] Owner Settings → Alerts lists recent `notification_log` rows: channel, template, status, and time. The message body is not shown. Skip and failure reasons are.
- [x] Guest check-in, confirmation, check-out, and cancellation send WhatsApp only when that event's Termii template id is set.
- [x] A hotel WhatsApp pref off is a skip. An unset template id does not enqueue or log.
- [x] Outbox retry for WhatsApp sends the template payload.
- [x] Every guest and manager catalog event renders SMS and email. Every phone-only event renders SMS. WhatsApp is `template` (env id), `sms-only`, or `session-only`.
- [x] Owner guide and Help → Alerts describe SMS, email, WhatsApp templates, and the delivery list.
- [ ] Remaining staff events move onto the catalog (later phases).

## Test plan

- Unit: `tests/notification-catalog-dispatch.test.ts`
- Manual: create a booking with manager phone and email set; confirm one SMS and one email, and that saving the booking twice does not require a second alert (create is once per reservation id).
