# SPEC: Demo backend adapter

Status: Implemented  
Loop: Full  
ADRs: 0001 (hotel_id), 0002 (guest HMAC — **live only**), 0005 (server actions), **0007 (this program)**

Phases 0–6 of this spec are shipped. In-memory mutating theater is out of scope unless a new ADR supersedes 0007.

## Problem

The Roomtral demo is the real PMS UI with fixtures taped on. Owner dashboard (and other shells) fan out to occupancy, invoices, housekeeping, guest requests, reviews, audits, ops calendar, inventory, alerts, property switching, and realtime. Live code assumes Supabase Auth + RLS. Demo has **no database**. Every missed `isDemoMode()` branch crashes the shell or redirects as if the user were a real technician/owner.

Staff and prospects need a stable click-through: pick a role, see populated screens, mutate nothing, never hit Mojo production data.

## Constraints

- Tenancy stays `hotel_id` (ADR 0001). Demo fixture hotels use `DEMO_HOTEL_MAIN_ID` / `DEMO_HOTEL_ANNEX_ID` (`lib/demo/constants.ts`). Do not introduce `organization_id` / `property_id` as the scope key.
- Writes stay in `app/actions/*` with Zod on the live path (ADR 0005). Demo does not add `/api/v1` PMS CRUD.
- Money, tax, PAYE, SSNIT, payment application remain server-authoritative **on live**. Demo amounts are canned fixtures; they are not a second tax engine and must not call live Paystack.
- Live guest portal stays HMAC cookies (ADR 0002). Demo guest is a persona, not `GUEST_SESSION_SECRET`.
- Mojo production: `DEMO_MODE` unset/false. Live middleware **must not** honor `demo_role`.
- Out of scope for this spec: in-memory mutating theater; a second git repo for the PMS; duplicating `app/(owner)` (or other role trees); pointing demo at a row in Mojo Supabase; enabling hourly crons on the Hobby demo project.

## Non-goals (explicit)

| Not this | Why |
|----------|-----|
| Fork the PMS | Two dashboards drift; every bug is fixed twice |
| Shared demo hotel in live DB | RLS/data-leak risk; not a fixture theater |
| `USING (true)` or browser service role “for demo” | Forbidden by constitution |
| Demo REST | Conflicts with ADR 0005 |
| Session-scoped in-memory writes | Requires a superseding ADR |

## Target architecture

Pages and shells stay ignorant of demo.

```text
UI  app/(owner|manager|receptionist|technician|guest)
        │
        ▼
lib/data/*          app/actions/*         browser ports (property, realtime)
        │                  │                         │
        ▼                  ▼                         ▼
   ReadPort           CommandPort              BrowserPort
        │                  │                         │
 Live: RLS client     Live: requireVerifiedStaff     Live: supabase-js
 Demo: fixtures       Demo: demo_readonly            Demo: stub + DEMO_PROPERTIES
```

Session is a separate port (middleware + `getProfile` / `getVerifiedProfile` / guest session).

### Allowed `isDemoMode()` call sites

After Phase 6, `isDemoMode()` (and `NEXT_PUBLIC_DEMO_MODE` checks) may appear **only** in:

1. **Adapter factories** — `lib/supabase/client.ts` (`shouldUseStubBrowserClient`), `server.ts`, `admin.ts`; `lib/demo/**`
2. **Session / middleware** — `lib/supabase/middleware.ts`, `lib/auth/paths.ts`, `lib/guest-session.ts` (via `lib/demo/identity.ts`), `app/actions/demo.ts`, `app/actions/auth.ts` sign-out
3. **Chrome / ops** — `components/demo/*`, `components/brand/*`, `components/errors/*`, `lib/brand/product.ts`, `lib/property-context.tsx`, `lib/monitoring/*`, `app/layout.tsx`, `app/manifest.ts`, `app/global-error.tsx`, `app/api/ready/route.ts`

**Forbidden:** `if (isDemoMode())` in `app/(owner)/**/page.tsx` and other route pages; in dashboard widgets; in `lib/data/*` (use `demoRead` / `demoReadAsync` from `lib/demo/read.ts`).

### Read port

- Source of truth for demo payloads: `lib/demo/page-data.ts` (and `lib/demo/fixtures.ts`, `profiles.ts`, `payroll.ts`, `dates.ts`).
- Loaders call `demoRead` / `demoReadAsync` (`lib/demo/read.ts`) then the live query. They must not import `isDemoMode`.
- Every `lib/data/*` export used by a demo-reachable route must return a fixture of the **same TypeScript type** as live.
- Stub client (`lib/demo/stub-client.ts`) is **last-resort empty data** so a forgotten query does not throw. It is not the catalog of page data. Empty KPIs on a populated fixture page is a bug.
- Dashboard cluster (highest fan-out) is the first coverage slice: `getDashboardData`, occupancy, housekeeping, guest requests/feedback, night/period audit, ops calendar, payment-void alerts, low-stock counts.

### Command port

Canonical live-shaped failure (adapt field names to the action’s existing result type; include `code` where the type allows). Source of copy: `DEMO_READONLY_CODE` / `DEMO_READONLY_MESSAGE` in `lib/demo/constants.ts`.

```ts
{ success: false, error: 'Sample data only — nothing was saved.', code: 'demo_readonly' }
```

Copy for toasts and inline errors must be that sentence (or the action’s existing `error` string set to it). Do not invent a second message per module.

Rules:

- Never `redirect('/login')` from a demo action except `exitDemoPersona` → `/?fresh=1`.
- Never throw for “not implemented in demo.”
- Never call a real network payment or SMS provider.
- Exception: `app/actions/demo.ts` (`enterDemoPersona`, `exitDemoPersona`) is the session port, not the command port.

Until a shared command helper existed, ad hoc early returns in a few actions were transitional. Phase 3 replaced them with `demoWriteBlocked()` / `demoHttpBlocked()`.

### Session port

| Concern | Live | Demo |
|---------|------|------|
| Staff identity | Supabase Auth + `profiles` | HttpOnly cookie `demo_role` (`DEMO_ROLE_COOKIE`) |
| Cookie lifetime | Supabase session | **Session cookie** (no long `maxAge`); cleared on `/` |
| Who can enter | Supabase account | Signed invite only. HttpOnly `demo_access` until the link expires |
| Entry | `/login` | `/invite` gate, then `/` role picker. Leftover persona **must not** skip the picker |
| Marketing entry | n/a | Public site asks for an invite (`/contact`). A redeemed link lands on `/` |
| Guest | HMAC `guest_session` | Persona `guest` → `/guest` |
| MFA | Enforced for staff roles in production | Skipped |
| Property switch | `profiles.hotel_id` | Fixtures; default `DEMO_HOTEL_MAIN_ID`. Optional later: `demo_hotel` cookie — not required for Phase 1 |
| Live + `demo_role` | **Ignore cookie** | Cookie only consulted when `isDemoMode()` |

Profiles: `demoProfileForPersona` in `lib/demo/profiles.ts`. IDs are stable strings (`demo-user-owner`, `DEMO_TECH_ID`, `DEMO_GUEST_ID`).

### Browser / realtime port

- `createClient()` in the browser: if demo **or** missing `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`, return `createDemoStubClient()`. Never pass `undefined` into `createBrowserClient`.
- `PropertyProvider`: demo uses `DEMO_PROPERTIES` / `DEMO_HOTELS` and the persona profile. UI must not show **No property**.
- Realtime: always mount `RealtimeRefreshProvider` so `useRealtimeRefresh` does not throw. **Do not** open Supabase channels in demo. `useRealtimeSubscription` no-ops without keys and in demo.
- Error boundaries: demo home is `/?fresh=1`, label **Choose role**, never **Sign in**. Description: demo-specific, not “contact support.”

### Chrome / brand

- Demo product name/tagline/logo: `lib/demo/enabled.ts` + `lib/demo/brand.ts` (Roomtral Identity Book). Not Mojo.
- Banner: sample data only; Switch role → picker.
- Role guides (`docs/*-guide.md`) and Help topics stay Mojo production copy. Do not fork Help for demo.

## Environment matrix

### Demo Vercel project (`roomstral-demo`)

**Required**

```bash
DEMO_MODE=true
NEXT_PUBLIC_DEMO_MODE=true
NEXT_PUBLIC_APP_URL=https://roomstral-demo.vercel.app
DEMO_INVITE_SECRET=long-random-string-at-least-16-chars
DEMO_PRODUCT_NAME=Roomtral
DEMO_PRODUCT_TAGLINE=Every stay. Simply managed.
```

Without `DEMO_INVITE_SECRET` (16+ characters) every demo route redirects to `/invite` and no link can be redeemed. Mint a link with `npm run demo:invite -- --days 14`. The link is `https://<demo>/invite?t=...`. Middleware checks the HMAC, sets `demo_access` until `exp`, then the role picker works. Privacy and terms stay reachable without a pass. Live Mojo never reads `demo_access`.

**Must be unset / empty**

- `NEXT_PUBLIC_SUPABASE_URL` (or any URL containing `mojo`)
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- Mojo `NEXT_PUBLIC_APP_URL`
- Paystack live/test keys used against real money (leave `PAYMENTS_ENABLED` unset/false)

**Optional**

- `DEMO_LOGO_SRC` (default `/demo/roomtral-logo.png`)
- Sentry DSNs tagged `runtime: demo` (no real guest PII in fixtures)

**Deploy config:** `vercel.demo.json` → `{ "crons": [] }` for the demo project only. Do not ship Mojo `vercel.json` crons to Hobby.

`validateDemoEnv()` (`lib/demo/enabled.ts`): fail if `NEXT_PUBLIC_APP_URL` or `NEXT_PUBLIC_SUPABASE_URL` contains `mojo`, **or** if any public/service-role Supabase key is set.

`/api/ready` in demo: `{ status: 'ready', mode: 'demo', supabaseKeys: 'unset' }` without querying Postgres. 503 if `validateDemoEnv` fails.

### Mojo production

- `DEMO_MODE` and `NEXT_PUBLIC_DEMO_MODE` unset or not `true`.
- Full core env (`validateCoreEnv` / `validateProductionEnv`).
- Middleware uses only Supabase session. A planted `demo_role` cookie is inert.

### Local

```bash
DEMO_MODE=true NEXT_PUBLIC_DEMO_MODE=true NEXT_PUBLIC_APP_URL=http://localhost:3001 npm run dev -- -p 3001
```

Unset Supabase keys to match production demo. Do not mix `DEMO_MODE=true` with Mojo `.env.local` keys in the same process.

### Marketing sibling (Roomstral repo)

- Not this codebase. Public buttons say **Request a demo** and open `/contact`.
- `/demo`, `/try`, and `/try-demo` on the marketing site redirect to `/contact`.
- Access to the demo app is a signed link you send, not a public URL.

## Threat model

| Threat | Control |
|--------|---------|
| Demo deploy talks to Mojo DB | `validateDemoEnv`; ready 503; no service role on demo project |
| Live deploy treats `demo_role` as auth | `isDemoMode()` gate in `updateDemoSession`; live path never reads the cookie |
| Attacker sets `demo_role=owner` on live | Ignored; RLS + Supabase Auth still required |
| Demo write hits PostgREST | No anon/service keys; stub client; command guard |
| Demo used as open proxy / webhook sink | Crons empty; website ingest / Paystack webhooks have nothing to apply; still do not configure those secrets on demo |
| Anyone opens the demo | HMAC invite (`DEMO_INVITE_SECRET`). No cookie, no pass. Forged or expired tokens redirect to `/invite` |
| Persona sticky across a new visit | Clear `demo_role` on every `/` visit and on `?fresh=1` / `?switch=1`. `demo_access` stays until the invite expires |
| Error UI phishes a real login | Demo error chrome → role picker, not `/login` |
| Source maps leak Mojo secrets in demo build | Demo build has no Mojo secrets in env |
| MFA / guest HMAC confusion | Demo skips MFA; no `GUEST_SESSION_SECRET` required |

Demo is **invite-only fixture theater**, not a multi-tenant SaaS. Do not store real guest or staff PII in `lib/demo/fixtures.ts`.

## Error and empty-state UX

| Situation | Behavior |
|-----------|----------|
| Unstubbed read that hits stub client | Empty arrays / nulls — then add a fixture (bug) |
| Unstubbed write | Toast / inline `Sample data only — nothing was saved.` Stay on page |
| Thrown render in a role layout | Role `error.tsx` → Choose role |
| No persona on a guarded path | Redirect `/` |
| Staff persona on `/guest/*` | Redirect that role’s `ROLE_HOME` |
| Missing public Supabase keys in demo | Stub client; no throw |

## File map (current → target)

| Path | Role |
|------|------|
| `lib/demo/browser-property.ts` | Fixture snapshot for PropertyProvider |
| `lib/demo/enabled.ts` | Flag + `shouldUseStubBrowserClient` + `validateDemoEnv` |
| `lib/demo/constants.ts` | Cookie name, personas, hotel/user ids, `DEMO_READONLY_*` |
| `lib/demo/session.ts` | Cookie read/write options |
| `lib/demo/profiles.ts` | Fixture profiles/hotels/properties |
| `lib/demo/fixtures.ts` | Rooms, reservations, invoices |
| `lib/demo/page-data.ts` | Typed page payloads |
| `lib/demo/stub-client.ts` | Last-resort chainable client |
| `lib/demo/command.ts` | Fail-closed write result (`demoWriteBlocked` / `demoHttpBlocked`) |
| `lib/demo/identity.ts` | Session port: persona → staff/guest identity |
| `lib/demo/read.ts` | Read port (`demoRead` / `demoReadAsync`) so `lib/data/*` never calls `isDemoMode` |
| `lib/auth/paths.ts` | `loginPath` / `loginPathFresh` / `loginLabel` / `staffShellSession` |
| `lib/demo/brand.ts` / `dates.ts` / `payroll.ts` | Chrome tokens, relative dates, payroll overview |
| `app/actions/demo.ts` | Enter/exit persona |
| `components/demo/*` | Picker + banner |
| `lib/supabase/{client,server,admin,middleware}.ts` | Factories + demo session |
| `vercel.demo.json` | Demo crons: none |
| `app/api/ready/route.ts` | Demo ready without DB |
| `tests/demo-persona.test.ts` | Personas, command contract, env, session paths |
| `scripts/check-demo-mode-sites.mjs` | Allowed vs forbidden `isDemoMode` inventory (strict) |

## Implementation phases

Do not skip Phase 1. Later phases may overlap once the crash stop is in.

### Phase 0 — Decision lock (this PR)

- ADR 0007 accepted.
- This spec filed and linked from DEMO.md, adr README, AGENTS.md, architecture rule, indexes.
- Operator env matrix in DEMO.md matches this spec.

### Phase 1 — Crash-proof clients

- Browser `createClient` → stub in demo / missing keys.
- `PropertyProvider` fixture path; no **No property**.
- Hotel + technician realtime: provider without channels in demo (and without public keys).
- `/` clears persona; session cookie only.
- All `error.tsx` / `global-error` / `not-found` demo chrome as specified (`/?fresh=1`, **Choose role**).

**Exit:** five personas render with Supabase env unset. Leftover cookie cannot skip picker.

Phase 1 shipped in-tree: `shouldUseStubBrowserClient`, `demoPropertySnapshot` / `loadDemoPropertyContext`, stub channel chain, RouteErrorFallback always overrides home in demo.

### Phase 2 — Read adapter

Shipped in-tree: remaining demo-reachable `lib/data/*` (and read-only audit getters) return `lib/demo/page-data.ts` / `fixtures.ts` payloads. Paid invoices `demo-inv-003` / `demo-inv-004` so MTD/last-month are not stub-zero. Occupancy timeline bars come from reservations. Route pages still have zero `isDemoMode` branches.

**Exit:** owner dashboard KPIs match fixtures (not stub zeros where fixtures exist). Contract tests: fixture satisfies loader return types.

### Phase 3 — Command adapter

Shipped in-tree: `demoWriteBlocked()` at the top of mutating `app/actions/*` (except `demo.ts` and `signOut`). Mutating `/api/*` POSTs/crons use `demoHttpBlocked()` (403 + same copy). Copy is always `DEMO_READONLY_MESSAGE`.

**Exit:** New reservation / pay / checkout in demo toasts readonly and does not redirect.

### Phase 4 — Session port cleanup

Shipped in-tree: `lib/demo/identity.ts` is the only persona→profile/guest mapper. `getProfile`, `getSessionUser`, `requireVerifiedStaff`, `getGuestSessionId`, `getGuestFromSession`, and MFA `requireStaffContext` call it (no `isDemoMode` in those files). Unauthenticated redirects and staff shells use `loginPath()` / `staffShellSession()` from `lib/auth/paths.ts`. MFA is skipped in demo (`getStaffMfaRedirect` → `ROLE_HOME`). Manifest `start_url` and property-context skip `/` in demo via `loginPath()`.

**Exit:** no layout still inlines `isDemoMode() ? '/' : '/login'`. Demo unauthenticated traffic never lands on `/login` except via middleware remap of that path to `/`.

### Phase 5 — Hardening

Shipped in-tree: CI `demo-build` job runs `next build` with `DEMO_MODE=true` and Supabase keys **unset** (live `build` job unchanged). `npm run check:demo-mode-sites` is strict (no `isDemoMode` in `lib/data/*`). `/api/ready` in demo uses `validateDemoEnv()`, which 503s on Mojo hosts **or** any public/service-role Supabase key. Sentry `initialScope.tags.runtime` is `demo` | `live` when a DSN is present.

**Exit:** demo CI build is green without keys. Catching a new `isDemoMode()` in `app/(owner)/**/page.tsx` fails CI.

### Phase 6 — Delete scaffolding

Shipped in-tree: `lib/data/*` and remaining read getters in `app/actions/*` go through `demoRead` / `demoReadAsync`. `npm run check:demo-mode-sites` fails on any `isDemoMode` outside factories, session, and chrome (including `lib/data/*`). In-memory theater is still a new ADR, not this spec.

**Exit:** spec status Implemented. No leftover loader comments or payroll→dashboard demo shims.

## Acceptance criteria

Phase 0 (docs — this change):

- [x] ADR 0007 records one codebase, two deploys, fail-closed writes, no PMS fork.
- [x] This spec defines ports, allowed `isDemoMode` sites, env matrix, threat model, phases, and file map.
- [x] `docs/DEMO.md` is the operator runbook and points here.
- [x] Agents/humans hit the decision from AGENTS.md, architecture rule, adr README, DOCUMENTATION_INDEX, SECURITY live table.

Full program (later PRs):

- [x] Demo deploy with no Supabase keys: all five personas’ home shells render without the generic unexpected-error page.
- [x] Visiting `/` with `demo_role=technician` shows the role picker and Set-Cookie clears the persona.
- [x] Live deploy ignores `demo_role`.
- [x] `/api/ready` on demo does not query Postgres; 503 if URL contains `mojo`.
- [x] `PropertyProvider` shows Harbor Suites (fixture), not No property.
- [x] Demo writes return readonly copy; no DB; no `/login` redirect.
- [x] Session identity lives in `lib/demo/identity.ts`; unauthenticated URLs go through `loginPath()`.
- [x] Owner dashboard page source has no `isDemoMode`.
- [x] CI builds demo without keys.
- [x] Marketing CTA uses `?fresh=1`.
- [x] Demo routes require a signed invite. Marketing requests go to `/contact`.

## Test plan

- Unit (Phase 0+): `isDemoPersona`; later fixture-type contracts; `validateDemoEnv` rejects mojo URLs.
- Unit (Phase 1+): browser factory returns stub when keys missing; middleware `/` clears cookie (if testable without spinning Next).
- Build: `DEMO_MODE=true NEXT_PUBLIC_DEMO_MODE=true` production build with Supabase vars unset (`demo-build` CI job).
- `npm run check:demo-mode-sites` on every CI run.
- Manual: local `:3001` with demo env → picker → each persona → Switch role → picker. Marketing demo button → picker even after a prior technician session. Live `.env.local` → `/login`, not picker.

## Rollback

Unset `DEMO_MODE` on a mistaken deploy. Revert adapter PRs independently; ADR 0007 still forbids a PMS fork.
