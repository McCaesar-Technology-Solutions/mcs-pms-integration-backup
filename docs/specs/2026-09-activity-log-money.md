# SPEC: Activity log money and rate detail

Status: Implemented  
Loop: Full  
ADRs: —

## Problem

Owners cannot see what changed on money and rate actions. Several audit rows store a sentence without the amount, method, role at the time, or the before and after figures.

## Constraints

- Amounts stay server-computed. The log records the figures the server already applied.
- No new table, column, or API. Fields go in the existing `audit_log.details` JSON and in the summary line.
- Provider references, door PINs, and ID documents stay out of the summary.
- Out of scope: requiring a reason before the action (phase 3), and payroll overrides.

## Acceptance criteria

- [x] A recorded payment, deposit, void, refund, or forfeit summary includes the amount. Details include the actor role, method when known, guest name, reservation or invoice id, and paid-before / paid-after when those numbers exist.
- [x] A discount, rate edit, tax-rate change, room move, stay extension, or stay shortening stores the role and the before and after values that changed.
- [x] The activity log renders those stored figures. Internal `*_failed` rows stay hidden.

## Test plan

- Unit: amount-change helper and activity-log presentation of before/after, guest, and room.
- Manual: record a desk payment and a rate edit, then read the owner Activity tab.
