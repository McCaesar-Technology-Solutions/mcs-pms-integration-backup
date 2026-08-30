# ADR 0003 — Desk payments default; Paystack is flagged

## Status

Accepted

## Context

Front-desk cash/MoMo/card is the live collection path. Online checkout was built but must not go live until operators opt in.

## Decision

`PAYMENTS_ENABLED` defaults off. Staff record payments at the desk. Paystack initiate/webhook/refund paths no-op or 503 when the flag is false. Enabling requires `PAYSTACK_SECRET_KEY` and a dedicated spec.

## Consequences

Do not treat a dark Paystack UI as a production bug. GRA and billing ledgers must work without online payments.
