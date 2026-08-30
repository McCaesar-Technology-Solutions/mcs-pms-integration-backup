# ADR 0002 — Guest portal uses HMAC sessions

## Status

Accepted

## Context

In-house guests need a portal without creating Supabase Auth users (invites, MFA, and staff RLS would collide).

## Decision

Guests authenticate with a magic-link token or room PIN. The session is an HMAC-signed `guest_session` cookie (`GUEST_SESSION_SECRET`), path `/guest`, `SameSite=Strict`. Staff remain on Supabase Auth.

## Consequences

Guest routes are excluded from staff session guards. Guest data access must stay on server actions / token validation, not the anon Supabase client with broad RLS. Rotate `GUEST_SESSION_SECRET` only with a planned logout of all guest sessions.
