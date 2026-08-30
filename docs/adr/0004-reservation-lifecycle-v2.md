# ADR 0004 — Reservation lifecycle v2 and crons

## Status

Accepted

## Context

Status changes (hold, no-show, check-in, overstay, archive) must be consistent across staff UI and scheduled jobs.

## Decision

Lifecycle v2 (migration `051`) is the event-sourced state machine (`transition_reservation_status`). Daily jobs run on Vercel; sub-daily jobs run on GitHub Actions with `CRON_SECRET`. Properties enable v2 in Settings.

## Consequences

Do not update reservation status with ad-hoc SQL in new features. Add transitions through the state machine. Cron routes stay secret-gated, not cookie-gated.
