# Invoice corrections (name, due date, VAT/GRA)

**Status:** Implemented  
**Date:** 2026-10-14  
**Loop:** Full (invoice total)

## Problem

Managers and owners can issue and collect invoices, but they cannot correct a wrong guest name, bill-to, due date, or whether GRA levies were included.

## Decision

Owner and manager only, from Billing. Reception cannot edit.

1. **Labels:** Guest name, bill-to (empty means same as guest), and due date.
2. **VAT/GRA:** The client sends only include or exclude. The server recomputes levy lines and `total_amount` from the stored subtotal with the invoice’s frozen tax snapshot when one exists, otherwise the hotel’s current rates. VAT mode is the hotel’s current mode. The client does not send tax amounts or a total.
3. **Collected money:** `amount_paid` is not rewritten. A higher total reopens a balance. A lower total leaves the extra as credit. Payment status follows the new total and the existing amount paid. A due date that is today or later clears a stored overdue flag; a past due date marks an open bill overdue. Refunded invoices cannot be edited.
4. **Out of the form:** Subtotal, discount, payment method, invoice number, reservation link, and billing period stay on their existing flows.

## Acceptance

- Reception is rejected.
- A refunded invoice is rejected.
- Toggling VAT/GRA changes the total from the stored subtotal and leaves `amount_paid` unchanged.
