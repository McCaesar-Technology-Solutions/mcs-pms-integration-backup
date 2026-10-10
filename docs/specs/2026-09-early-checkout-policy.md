# Early checkout policy

**Status:** accepted  
**Date:** 2026-09-04

## Decision

Early checkout means the guest leaves before the booked check-out date.

1. **Money:** The guest still owes the **full booked stay**. Do not shorten invoices, do not create unused-night credit, and do not auto-refund remaining nights. Use **Shorten stay** when unused nights should come off the bill.
2. **Room:** Early checkout, normal checkout, and walkout all set the room to **cleaning** and create a **Clean** task on To do. The room becomes **available** only when that task is marked done. Emergency checkout with a gap stay skips this, because the same room is occupied again immediately.
3. **Dates:** Record departure as today on the reservation/guest; invoice billing periods stay on the original booked check-out.

## Late checkout

Late checkout means the guest is still in house after the property checkout time on the booked departure day.

1. **Waiver:** Approving late checkout suppresses the overstay cron until the stated time, or 11:59 PM on that departure day when no time is given. The next hotel day, a guest still checked in is marked overstay. Completing a guest late-checkout request writes the same approval.
2. **Money:** The waiver does not add a night and does not change the bill. Use **Extend stay** when the guest remains overnight and the extra night should be charged.
