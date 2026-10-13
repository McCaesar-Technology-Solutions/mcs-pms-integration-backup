# Early check-in for reserved guests

**Status:** Implemented  
**Date:** 2026-10-10  
**Loop:** Full (stay total)

## Problem

Staff can check in a confirmed guest before the booked arrival date, but the stay dates, bill, and door access stay on the future arrival. Date-overlap also treats same-day turnover as free, so the previous guest can still be in the room.

## Decision

Early check-in means the booked arrival is after hotel today (property timezone).

1. **Dates:** Move `reservations.check_in` and the guest stay start to hotel today. Check-out stays as booked. `checked_in_at` remains the real timestamp.
2. **Room:** Reject when another reservation on that room is still occupying (`checked_in`, `checkout_in_progress`, `overstay`, `dispute_hold`), including when their booked checkout is today. Also reject when the pulled-forward window overlaps another blocking booking. The previous guest must check out first.
3. **Money:** Recompute the room charge with the reservation’s stored rate (`nightly`, or weekly/monthly prorated the same way as a new booking). Extra nights are the difference. Tax follows the existing stay-invoice path. The client does not send a total.
4. **Access:** Door credential `valid_from` is the new check-in date.

Arrival on hotel today does not change dates or add nights. Arrival after the booked date is late check-in ([2026-10-late-check-in.md](2026-10-late-check-in.md)).

## Out of scope

- A separate early-check-in fee or manager approval.
- Guest self-service early arrival.
