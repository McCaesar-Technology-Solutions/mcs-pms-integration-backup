# Late check-in for reserved guests

**Status:** Implemented  
**Date:** 2026-10-13  
**Loop:** Full (stay total)

## Problem

A guest who misses the booked arrival day has no dedicated check-in path. Same-day and later arrivals currently keep the original dates and nights. After the no-show job runs, the reservation cannot be checked in at all, so staff must invent a walk-in.

## Decision

Late check-in means the booked arrival is before hotel today (property timezone). Same-day arrivals stay ordinary check-in.

1. **Dates:** Move `reservations.check_in` and the guest stay start to hotel today. Check-out stays as booked. `checked_in_at` remains the real timestamp.
2. **Money:** Recompute the room charge with the reservation’s stored rate (`nightly`, or weekly/monthly prorated the same way as a new booking). Missed nights come off. Tax follows the existing stay-invoice path. The client does not send a total. Amount already collected stays as credit; do not auto-refund.
3. **Ended booking:** If hotel today is on or after booked check-out, refuse. Staff must create a new reservation.
4. **No-show:** Allow `no_show → checked_in` when a late quote exists. Reverse the unbilled no-show folio charge and clear `room_held_until` before check-in. Auto no-show on arrival day still runs; arriving later recovers the same reservation. In-house enrollment (`quiet`) keeps the recorded past arrival and is not late check-in.
5. **Room:** Reject when the remaining window overlaps another blocking booking, or another stay is still occupying the room.
6. **Access:** Door credential `valid_from` is the new check-in date.

## Out of scope

- A same-day after-hours fee or keeping missed nights on the bill.
- Guest self-service late arrival.
- Manager approval (same as early check-in).
