# ADR 0005 — Server Actions for PMS CRUD

## Status

Accepted

## Context

A public REST surface for guests, invoices, and reservations would need a second auth story and would fight RLS.

## Decision

Core create/update/delete is Next.js Server Actions in `app/actions/`. `/api/*` is reserved for health, crons, webhooks, the access agent, iCal, and website ingest / occupancy push.

## Consequences

New domain features add an action + `lib/data` loader, not `/api/v1/...`. Public integrations get an explicit secret or token, plus a rate limit.
