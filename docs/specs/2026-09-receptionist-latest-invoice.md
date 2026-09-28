# SPEC: Receptionist sees only the latest invoice

Status: In progress  
Loop: Full  
ADRs: 0001, 0005

## Problem

Receptionists can open every invoice for the property (billing list, stay invoice rows, search, and alerts). Front desk should see only the invoice that was issued most recently.

## Constraints

- Tenancy stays `hotel_id`. Owners and managers still read every invoice for their hotel.
- Receptionists can still record a payment on an invoice they are allowed to see. Refunds stay owner-only.
- Out of scope: changing how stay invoices are created, or hiding reservation balances.

## Acceptance criteria

- [ ] A receptionist read of `invoices` returns only the row with the latest `issued_at` for their hotel (tie-break `id` descending).
- [ ] Reservation, guest, billing, search, and alert surfaces that list invoices follow the same rule for receptionists.
- [ ] Printing or exporting an older invoice as a receptionist fails closed.
- [ ] Owner and manager invoice lists are unchanged.

## Test plan

- Unit: `pickLatestIssuedInvoice` chooses the newest `issued_at`, then the greater `id`.
- Manual: sign in as receptionist, open a stay with more than one invoice, and confirm only the latest bill is listed. Sign in as owner and confirm the full list remains.
