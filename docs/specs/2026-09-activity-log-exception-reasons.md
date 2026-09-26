# SPEC: Activity log exception reasons

Status: Implemented  
Loop: Full  
ADRs: —

## Problem

Exception actions can complete without saying why. The owner then sees that a payment was voided or a minimum waived, but not the worker’s explanation.

## Constraints

- The server rejects the action when the reason is missing or shorter than 3 characters. The form asks first.
- Ordinary check-in, checkout, and payments do not ask for a reason.
- The reason is stored on the audit summary and in `details.reason`. No new table.
- Out of scope: backfilling reasons onto old rows.

## Acceptance criteria

- [x] Void, abandon, waived check-in minimum, late checkout, emergency checkout, no-show, dispute hold, manual discount, and payroll line override require a reason.
- [x] Dispute hold already required a note; the activity summary includes that note.
- [x] Check-in, checkout, and ordinary payments still succeed without a reason.

## Test plan

- Unit: `requireAuditReason` rejects blank and very short text.
- Manual: try to void a desk payment with an empty reason, then with a sentence, and read the Activity tab.
