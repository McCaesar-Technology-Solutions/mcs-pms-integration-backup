# Early checkout policy

**Status:** accepted  
**Date:** 2026-09-04

## Decision

Early checkout means the guest leaves before the booked check-out date.

1. **Money:** The guest still owes the **full booked stay**. Do not shorten invoices, do not create unused-night credit, and do not auto-refund remaining nights. Use **Shorten stay** when unused nights should come off the bill.
2. **Room:** On early checkout, set the room to **available** immediately (no automatic post-checkout clean task). Normal checkout and walkout still go to **cleaning** with a clean task.
3. **Dates:** Record departure as today on the reservation/guest; invoice billing periods stay on the original booked check-out.
