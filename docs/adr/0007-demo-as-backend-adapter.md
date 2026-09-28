# ADR 0007 — Demo is a backend adapter, not a second PMS

## Status

Accepted

## Context

Investors and prospects need to click through the real role shells (owner, manager, receptionist, technician, guest) without a live hotel database. An early Stage A overlay (`DEMO_MODE`, persona cookie, scattered `isDemoMode()` in `lib/data/*`) proved the funnel, then leaked: browser `createClient()`, `PropertyProvider`, realtime, and unstubbed actions still assumed Supabase. Crashes looked like “signed in as technician.”

Forking `app/(owner)` (or a second git repo for the PMS) would duplicate every dashboard, nav item, and money screen. Marketing is already a sibling repo (Roomstral). That split is enough.

## Decision

1. **One PMS codebase.** Two Vercel projects: Mojo production (`DEMO_MODE` unset) and the Roomtral demo (`DEMO_MODE=true`). Do not duplicate App Router role trees.
2. **Demo is a data/session backend.** Pages keep calling `lib/data/*` and `app/actions/*`. Demo supplies fixtures and fail-closed command results. UI does not grow per-page demo branches.
3. **`isDemoMode()` is allowed only in adapter factories, session/middleware, and chrome** (banner, brand, role picker). See [docs/specs/2026-09-demo-adapter.md](../specs/2026-09-demo-adapter.md).
4. **Writes fail closed** in demo: `{ success: false, code: 'demo_readonly' }` (or equivalent). No persist, no login redirect, no throw that trips a route error boundary. In-memory mutation is out of scope until a superseding ADR.
5. **No demo REST CRUD** and no shared “demo hotel” in Mojo Supabase. Guest HMAC (ADR 0002) is not used on the demo deploy; guest is a persona cookie like staff.
6. **Live must ignore `demo_role`.** Demo must refuse Mojo `NEXT_PUBLIC_APP_URL` and Mojo Supabase URLs (`validateDemoEnv` / `/api/ready`).

## Consequences

- New loaders need a fixture (or an explicit “unused on demo routes” note) in the same PR.
- New actions go through the demo command guard.
- Browser and server Supabase clients in demo are stubs even if a caller forgets a branch.
- The demo is invite-only. Marketing **Request a demo** opens the contact page. A signed `/invite?t=` link sets `demo_access`, then `/` clears a leftover persona.
- Hobby demo deploys use `vercel.demo.json` (no hourly crons). Production `vercel.json` stays authoritative for Mojo.
- Spec [2026-09-demo-adapter](../specs/2026-09-demo-adapter.md) is the implementation contract. Operator notes live in [docs/DEMO.md](../DEMO.md).
