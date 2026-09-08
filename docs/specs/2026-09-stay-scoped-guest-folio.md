# SPEC: Stay-scoped Guest Folio

Status: Planned  
Loop: Full  
ADRs: `0001` tenancy via `hotel_id`; `0005` server actions for PMS CRUD

## Problem

The in-house Guest Folio modal currently fetches charges by guest only. Its
"Folio total" and "Unbilled" figures can therefore include charges from prior
reservations. Staff can mistake a guest's historical account activity for the
balance that belongs to the active stay.

## Decision

The Guest Folio modal is a **current-stay** view. For an active reservation it
includes only:

1. charges whose `reservation_id` equals that reservation; and
2. guest-level charges with `reservation_id IS NULL`, which checkout already
   assigns to the active stay.

It excludes charges linked to any other reservation and keeps invoiced lines
visible only as history for the current stay. "Unbilled" is the sum of the
included lines where `invoice_id IS NULL`.

The server remains the source of truth for totals and billing scope. The client
may display totals but must not submit or calculate a collectible amount.

## Constraints

- Tenancy stays scoped to `hotel_id`; no cross-hotel guest data may be exposed.
- The read is a Server Action and must verify staff authentication and role.
- No schema migration, payment mutation, or invoice history rewrite is needed.
- Checkout must retain its existing scope: active reservation plus unassigned
  guest-level charges.
- This change does not create an automatic refund or alter shorten-stay policy.

## Acceptance criteria

- [ ] The Guest Folio modal for reservation A excludes charges linked to reservation B.
- [ ] Guest-level/unassigned charges appear for the active stay.
- [ ] Current-stay invoiced lines remain visible as history; `Unbilled` excludes them.
- [ ] The modal's unbilled amount matches the charge set available to checkout.
- [ ] Owner, manager, and receptionist access remains hotel- and role-scoped.
- [ ] Existing historical invoice/payment records remain unchanged.

## Test plan

- Unit: current-stay scope includes reservation-specific and guest-level lines,
  but excludes a prior reservation's lines.
- Server Action: authenticated staff cannot retrieve a guest from another hotel
  or bypass the role check; a valid staff member receives only the active-stay
  scope.
- Regression: extension → shorten stay → post a folio charge → checkout uses
  the same unbilled lines shown in the modal.
- Manual: open a repeat guest with a paid former stay and an active stay; verify
  that the modal total and unbilled figure refer only to the active stay.
