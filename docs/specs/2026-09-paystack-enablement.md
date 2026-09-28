# SPEC: Paystack enablement

Status: In progress  
Loop: Full  
ADRs: 0003

## Problem

Online checkout exists, and a signed `charge.success` used to return HTTP 200 even when the Paystack amount or currency did not match the `payments` row. Paystack then stops retrying while the ledger stays pending, or a later change could treat that delivery as accepted. ADR 0003 keeps the path dark until this spec is the enablement record.

## Constraints

- `PAYMENTS_ENABLED` stays unset or `false` on the pilot and on production. This spec does not turn the flag on.
- The flag is read from the environment in `lib/payments/enabled.ts`. The request body cannot enable payments.
- Desk cash, MoMo, and card stay the live collection path. GRA and billing work without Paystack.
- Webhook authorization stays HMAC (`x-paystack-signature`) before any database write. The service role is used only after the signature checks.
- `PAYSTACK_SECRET_KEY` stays server-only. Never `NEXT_PUBLIC_`.
- Currency for this product is GHS. The ledger row's `payments.currency` is the expected value.
- Out of scope: guest Pay-now UI, live keys, and turning the flag on.

## Acceptance criteria

- [x] A signed `charge.success` whose amount differs from `payments.amount`, whose currency differs from `payments.currency`, or which omits amount or currency, does not set `payments.status` to `success` and does not apply the invoice or deposit.
- [x] That mismatch responds with HTTP 409. An unknown reference after a valid signature still returns 200 so stale test events do not retry forever.
- [ ] `PAYMENTS_ENABLED` stays unset until an operator completes the checklist below and records that decision on this spec.
- [ ] Production uses live Paystack keys only after a test-key rehearsal on a non-production project. The webhook URL is the production `/api/webhooks/paystack` route.
- [ ] A matching `charge.success` applies once. A second delivery of the same reference does not apply again.

## Enablement checklist

Do not set `PAYMENTS_ENABLED=true` until every line is done:

1. Migrations through `060_online_payments.sql` are applied (current ceiling is 097).
2. `PAYSTACK_SECRET_KEY` is set on the server only. Confirm it is absent from the client bundle.
3. Paystack dashboard webhook points at `/api/webhooks/paystack` and uses the same secret.
4. Rehearse on test keys: a matching charge marks the payment successful and posts the invoice or deposit; a wrong amount or currency returns 409 and leaves the row `pending`.
5. Desk collection still works with the flag off, before the flag is turned on.
6. Record the operator and the date here, then set the flag.

## Test plan

- Unit: `tests/paystack-webhook.test.ts` covers signature rejection, idempotent success, amount mismatch, currency mismatch, missing amount, missing currency, and HTTP 409.
- Manual, only on a non-production project with test keys: send a signed webhook with the wrong amount and confirm the payment stays `pending`.
