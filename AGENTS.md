# Agent constitution — MOJO APARTMENTS

Standing rules for humans and AI. Do not invent a second architecture. Read [docs/adr/README.md](docs/adr/README.md) before changing tenancy, auth, money, or schema.

## Loops

- **Full loop** (spec in `docs/specs/` + plan + tests): migrations, RLS, payments, payroll/tax, auth/MFA, public APIs, guest sessions.
- **Short loop** (issue + PR + tests): copy, layout, help text, non-security bugfixes.

New risky work cites a spec or an ADR. Do not “just vibe” money or auth.

## Data and auth

- **Reads:** `lib/data/*` with the user-scoped server client (`lib/supabase/server.ts`). RLS is the default enforcement.
- **Writes:** `app/actions/*` with `requireVerifiedStaff` / role helpers and Zod. Do not add REST CRUD for core PMS domain.
- **`/api/*`:** health, crons, webhooks, access agent, iCal, website ingest only. Auth is per-route (secret, HMAC, or token).
- **Service role:** `lib/supabase/admin.ts` and server cron only. Never `NEXT_PUBLIC_*` for the service role key.
- **Tenancy key:** `hotel_id` (not `organization_id` / `property_id`). Owners and assigned managers switch hotel; receptionists and technicians stay on one.
- **Demo:** one PMS, two deploys. `DEMO_MODE` is a backend adapter ([ADR 0007](docs/adr/0007-demo-as-backend-adapter.md), [spec](docs/specs/2026-09-demo-adapter.md)). Do not fork `app/(owner)` or add demo REST. `isDemoMode()` only in factories, session/middleware, and chrome. Demo writes fail closed (`demo_readonly`). Live ignores `demo_role`.

## Schema

- New tables: enable RLS, scope by `hotel_id` (or service-role-only with no policies), numbered file in `supabase/migrations/`, then `npm run check:migrations`.
- Demo adapter: `isDemoMode()` only in factories, session/middleware, and chrome. Loaders use `demoRead()`. `npm run check:demo-mode-sites` must stay green.
- Do not disable RLS. Do not use `USING (true)` for authenticated access.

## Money and flags

- Amounts, tax, PAYE, SSNIT, and payment application are computed on the server. Never trust a client price.
- `PAYMENTS_ENABLED` and other flags come from env, not the request body.

## Product surfaces

- Nav: `lib/navigation.ts`. Role guides in `docs/*-guide.md` and Help in `lib/help/topics/` stay in lockstep.
- UI: follow `.cursor/rules/ui-elevation.mdc` (elevation, not hard outlines).

## Docs

- Operator migration ceiling is **093**. Update GO-LIVE / README when you add a migration.
- [SECURITY.md](SECURITY.md) **Live** vs **design targets** — do not implement aspirational sections as if they were shipped.
