# Website occupancy sync (Phase 2)

**Status:** implemented  
**Date:** 2026-09-26  
**Depends on:** website listing maps + enquiry ingest (Phase 1 / migration `080`)

## Goal

PMS is the source of truth for which nights are taken. The public website calendar must not offer dates that walk-ins, Airbnb iCal, or other PMS stays already hold.

## Design

- Each active `website_listing_maps` row maps a website `property_id` → PMS `hotel_id` (+ optional `room_id`).
- PMS **pushes** blocked ranges to the website as `availability_blocks` with `reason = 'pms'`.
- Website keeps local `booked` / `manual` / `hold` rows. Public `getBlockedDates` already unions all reasons.
- Same shared secret as enquiry ingest (`WEBSITE_SYNC_SECRET` on PMS = `PMS_SYNC_SECRET` on website). Direction for this phase is **PMS → website**.

### Block rules

| Mapping | Night blocked when |
|--------|---------------------|
| Specific `room_id` | That room has an occupancy span covering the night |
| Room blank (any room) | Every sellable room at the hotel is occupied that night |

Occupancy spans match PMS `getOccupancySpans` (provisional through checkout-in-progress, plus overstay / dispute hold / no-show hold).

### Triggers

1. After a successful `transitionReservation` (fire-and-forget).
2. After website enquiry ingest creates a provisional stay.
3. Cron `/api/cron/website-occupancy` (reconcile drift / date edits without a status change).
4. Owner **Sync occupancy** on Settings → Channels.

### Failure mode

Push failures do not roll back reservation transitions. Cron retries. Owner can sync manually.

## Env

| App | Variable | Purpose |
|-----|----------|---------|
| PMS | `WEBSITE_SYNC_SECRET` | Bearer to website (already used for inbound) |
| PMS | `WEBSITE_APP_URL` | Public website origin (e.g. `https://mojoapartments.com`) |
| Website | `PMS_SYNC_SECRET` | Same secret; authorizes `/api/pms/occupancy` |

## Out of scope

- Review publish (Phase 3)
- Instant Book / Paystack settle into PMS (Phase 4)
- Removing website-local `approve_enquiry` booking mirrors
