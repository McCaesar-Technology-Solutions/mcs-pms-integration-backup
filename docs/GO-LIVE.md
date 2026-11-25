# Production go-live checklist

Use this before pointing real staff and guests at MOJO in production. Complete **every** section; skip nothing unless you explicitly accept the risk.

---

## Manual pilot mode (recommended first launch)

Launch with **front-desk / cash payments only**. Online Paystack checkout stays off until payment hardening (Phase 1) is complete.

### Pilot configuration

| Setting | Value | Why |
|---------|-------|-----|
| `PAYMENTS_ENABLED` | **unset or `false`** | Disables Paystack checkout, webhook processing, and online refund paths |
| `PAYSTACK_SECRET_KEY` | **do not set** | Not needed for manual pilot |
| `DISABLE_PUBLIC_SIGNUP` | `true` | After first owner account exists |
| Lifecycle v2 | **on** per property | Required for automated no-show, pre-arrival, overstay (Owner → Settings → Lifecycle) |

With payments disabled, staff record payments at the desk (cash, mobile money, card). Receptionists and managers record stay payments; refunds are owner-only.

### Pilot smoke test (manual billing path)

Run in order with a test owner account:

1. Sign in → MFA enroll/verify → owner dashboard
2. `/get-started` onboarding (new owner) or skip if already complete
3. Create reservation → **record 50% payment** at desk → **check in** (collect dialog shows minimum met) → post folio charge → **begin checkout**
4. Collect **remaining balance** on the invoice (cash / MoMo / card) — do **not** use “Pay online”
5. **Complete checkout**
6. Log complaint (manager) → assign technician → technician starts (invoice optional) → guest sign-off if linked
7. Guest portal link → submit request → staff acknowledges
8. Night audit (owner/manager) if using billing close

Confirm guest checkout has no Pay-now path and Billing has no Online payments tab.

### Pilot limitations (accepted for now)

- No guest or staff-initiated Paystack checkout

Do **not** set `PAYMENTS_ENABLED=true`. Online checkout stays off until the checklist in [specs/2026-09-paystack-enablement.md](specs/2026-09-paystack-enablement.md) is signed. A mismatched Paystack amount or currency returns HTTP 409 and does not mark the payment successful.

---

## 1. Supabase migrations

The annual-rate production release does not use this full sequence. Follow [Annual-only release (`100`)](#annual-only-release-100).

Apply all **100** migrations in `supabase/migrations/` (`001` → `100`) in order. Migration `100` adds optional annual rates. It does not change `app_schema_revision()`, so `/api/ready` still reports schema `099` after `100` is applied. Payroll (SSNIT + PAYE) **will fail** if `085` and `086` are missing. Manager expenses need `087`. Emergency gap channel needs `088`. Payroll staff without a login need `089`. Payroll Phase 0 RLS needs `090`. Phase 1 needs `091`. Phase 2 (SSNIT ceiling, provident, advances, booking/maintenance commissions) needs `092`. Guest stay WhatsApp toggles need `093`. Staff data access before OTP needs `094` (`auth_mfa_ok()`). Stay, folio, and payment-record writes need `095` (service role only). Staff chat cannot change hotel or membership keys without `096`. Pay-run totals and line amounts need `097` (service role only; approve and mark-paid recompute figures in the status update). `/api/ready` checks `app_schema_revision()` from `099`. Receptionist invoice reads are limited to the latest issued invoice by `099`.

**Fresh project:**

```bash
supabase link --project-ref YOUR_REF
supabase db push
```

**Existing project** (partial history): run only missing files in the SQL Editor, or repair `supabase_migrations.schema_migrations` then `db push`.

Verify locally:

```bash
npm run check:migrations
```

Verify in Supabase SQL Editor after apply:

```sql
-- Lifecycle v2 (051)
SELECT column_name FROM information_schema.columns
WHERE table_name = 'hotels' AND column_name = 'use_lifecycle_v2';

-- Notification outbox (038)
SELECT to_regclass('public.notification_outbox');

-- Online payments table (060) — schema only; keep PAYMENTS_ENABLED off for pilot
SELECT to_regclass('public.payments');

-- Hikvision access control (061)
SELECT to_regclass('public.access_jobs');
SELECT column_name FROM information_schema.columns
WHERE table_name = 'hotels' AND column_name = 'access_control_enabled';

-- Property timezone + no-show room hold (062)
SELECT column_name FROM information_schema.columns
WHERE table_name = 'hotels' AND column_name = 'timezone';

-- Check-in payment minimum (079)
SELECT column_name FROM information_schema.columns
WHERE table_name = 'hotels' AND column_name IN ('check_in_payment_mode', 'check_in_payment_value');

-- Payroll SSNIT (085) + PAYE (086) — required before creating or regenerating a pay run
SELECT table_name, column_name
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('pay_run_lines', 'pay_runs')
  AND column_name IN (
    'ssnit_employee', 'ssnit_employer', 'total_ssnit_employee', 'total_ssnit_employer',
    'paye', 'total_paye'
  )
ORDER BY table_name, column_name;
-- Expect 6 rows. If any are missing, apply 085_payroll_ssnit.sql then 086_payroll_paye.sql.

-- Manager expenses RLS (087)
SELECT polname FROM pg_policy
WHERE polrelid = 'public.expenses'::regclass AND polname = 'expenses_owner_manager';
-- Expect 1 row. If missing, apply 087_expenses_manager_access.sql.

-- Emergency gap channel (088)
SELECT pg_get_constraintdef(c.oid)
FROM pg_constraint c
JOIN pg_class t ON t.oid = c.conrelid
WHERE t.relname = 'reservations' AND c.conname = 'reservations_channel_check';
-- Must include 'emergency_gap'. If missing, apply 088_emergency_gap_channel.sql.

-- Payroll-only staff (089)
SELECT column_name, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'employee_compensation'
  AND column_name IN ('profile_id', 'display_name', 'job_title', 'phone')
ORDER BY column_name;
-- Expect display_name, job_title, phone, and profile_id nullable (YES).
-- If missing, apply 089_payroll_off_system_staff.sql.

-- Payroll Phase 0 RLS (090)
SELECT polname FROM pg_policies
WHERE tablename IN ('pay_run_lines', 'commission_entries', 'employee_compensation')
  AND polname IN (
    'pay_run_lines_owner_insert',
    'commission_entries_owner_insert',
    'employee_compensation_owner_select'
  )
ORDER BY polname;
-- Expect 3 rows. If missing, apply 090_payroll_phase0_hardening.sql.

-- Desk payment void status (083)
SELECT pg_get_constraintdef(c.oid)
FROM pg_constraint c
JOIN pg_class t ON t.oid = c.conrelid
WHERE t.relname = 'payment_records' AND c.conname = 'payment_records_status_check';
-- Must include 'voided'.

-- Realtime (015)
SELECT tablename FROM pg_publication_tables
WHERE pubname = 'supabase_realtime' ORDER BY tablename;

-- Annual rates (100). Ready schema stays 099; this query is the annual check.
SELECT column_name FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    (table_name = 'room_categories' AND column_name = 'default_annual_rate')
    OR (table_name = 'rooms' AND column_name = 'annual_rate')
    OR (table_name = 'reservations' AND column_name = 'annual_rate')
  );
-- Expect 3 rows.

SELECT pg_get_constraintdef(c.oid)
FROM pg_constraint c
JOIN pg_class t ON t.oid = c.conrelid
WHERE t.relname = 'reservations'
  AND c.conname IN (
    'reservations_rate_type_check',
    'reservations_annual_rate_when_selected_check'
  );
-- rate_type must allow nightly, weekly, monthly, and annual.
-- annual must require a non-null annual_rate greater than 0.
```

### Annual-only release (`100`)

Production application is `0960399` on Vercel project Production – mcs-pms, repository `McCaesar-Technology-Solutions/mcs-pms`. Do not deploy `9fd162e`. That commit prorates `annual_rate / 365 × nights`. Deploy the later `feat/annual-rates` commit that charges the configured annual amount for exactly one calendar year: check-in through the same calendar date next year, with 29 February mapping to 28 February. The ancestry is `0960399`, then `9fd162e`, then `90fc147`, then that correction. The release contains annual pricing, its tests, and these release notes. It does not include website integration or multi-room booking. Do not `supabase db push`. That would try to apply `063`–`099` and rewrite migration history. Production already has 67 recorded versions, the weekly and monthly columns, the three-value `rate_type` check, and the discount columns this app reads.

`100` adds nullable annual amounts and allows `annual` on `reservations.rate_type`. Existing nightly, weekly, and monthly rows stay valid. It replaces `reservations_rate_type_check` only. It sets `lock_timeout` to 15 seconds, then takes `ACCESS EXCLUSIVE` locks on `room_categories`, `rooms`, and `reservations`. `psql` must run the file in one transaction. A lone `LOCK TABLE` is rejected outside a transaction block.

Logical recovery evidence is in [RECOVERY.md](RECOVERY.md). The second encrypted dump restored on local PostgreSQL 17: aggregates and fingerprint matched, 25 `private` functions and reservation row security came back, the overlap constraint rejected a rolled-back overlap, and `100` then ran only on that local database. Excluded from that evidence: Supabase physical backup restore, `vault.secrets`, Storage object bytes, Edge Functions, and dashboard configuration.

**Authorization points.** Do not pass a point until the operator says so.

1. Apply only `100` to production.
2. Deploy the corrected annual commit on `feat/annual-rates` to the mcs-pms production project. Do not deploy `9fd162e`.
3. Create one annual-priced test reservation whose dates are exactly one calendar year.

**Apply only migration 100**

```bash
cd "/Users/gideon/Documents/web design projects/mojo-pms-annual-rates"
export PGHOST="aws-1-eu-central-1.pooler.supabase.com" PGPORT=5432
export PGUSER="postgres.mripcuamgpenktfexhmp" PGDATABASE=postgres PGSSLMODE=require
export PGPASSWORD="$SUPABASE_DB_PASSWORD"
psql -X -v ON_ERROR_STOP=1 --single-transaction -f supabase/migrations/100_annual_rates.sql
unset PGPASSWORD
```

Then run the annual column and constraint queries above. Expect 3 columns and both constraints. Do not insert a row into `supabase_migrations.schema_migrations` for `063`–`099`. Recording `100` is optional and must be a separate authorized statement. The app does not read that history row.

**Deploy the application**

Deploy the corrected `feat/annual-rates` commit to the existing mcs-pms production project. Do not change Supabase URL, keys, or `PAYMENTS_ENABLED`. Deploy only after migration `100` has committed. The new app reads `annual_rate` and charges that amount for one calendar year. The current app does not.

**Staff smoke test**

1. Save an optional category annual default and a room annual override.
2. Create one annual reservation only in the authorized test workflow. Staff must select Annual. A blank or zero annual rate is rejected.
3. A reservation whose check-out is the calendar anniversary of check-in (29 February becomes 28 February in a non-leap year) has reservation total, folio room charge, and invoice total equal to the configured annual amount. A shorter or longer stay is rejected and is not prorated.
4. A long stay left on Nightly still uses the nightly rate.

**Rollback**

Redeploy `0960399` first. Leave the annual columns in place. If a test reservation uses `annual`, keep it and fix forward. Drop the columns only when `rate_type = 'annual'` returns no rows, using the script in [RECOVERY.md](RECOVERY.md). Do not restore a backup over production.

**Phase 0 operator verify (live app)**

1. `GET https://your-domain/api/health` → `200` `{ "status": "ok" }`
2. `GET https://your-domain/api/ready` → `200` `{ "status": "ready", "schema": "099" }` after migration 099 and both Sentry DSNs are set. `503` means env, database, Sentry, or schema revision is behind.  
   If `503` `{ "status": "not_ready" }`, open Vercel logs for `[ready]` — missing `MFA_OTP_SECRET` / `GUEST_SESSION_SECRET` / `CRON_SECRET`, no SMS or Resend provider, sandbox `RESEND_FROM`, or WhatsApp channels without Termii keys. Fix env and **redeploy**.  
   Operational WhatsApp (`NOTIFICATION_CHANNELS` includes `whatsapp`) also needs `TERMII_API_KEY`, `TERMII_WHATSAPP_SENDER`, and the four stay template ids: `TERMII_TPL_GUEST_CHECKED_IN`, `TERMII_TPL_RESERVATION_CONFIRMED`, `TERMII_TPL_GUEST_CHECKED_OUT`, `TERMII_TPL_RESERVATION_CANCELLED`. `TERMII_API_KEY` alone (MFA) does not require those ids. SMS and email stay ready when `whatsapp` is not in `NOTIFICATION_CHANNELS`. `TERMII_WHATSAPP_TEMPLATE_ID` (MFA) is a warning, not a ready failure.
3. Confirm `PAYMENTS_ENABLED` is unset or `false` for the desk-only pilot.
4. Confirm `DISABLE_PUBLIC_SIGNUP=true` after the first owner exists.
5. Run the payroll column query above (6 rows) before the next pay period.

Enable **Reservation lifecycle v2** per property after migrations are applied: Owner → Settings → Lifecycle → turn on v2, set **Property timezone** (default `Africa/Accra`), and configure **Check-in payment minimum** (percent, fixed amount, or first night).

### Payment ledger backfill (one-time)

After migration `079`, reconcile legacy reservation `amount_paid` / invoice caches into the unified payment ledger:

```bash
npm run backfill:payments:dry-run
npm run backfill:payments
# Optional: limit to one hotel
npm run backfill:payments -- --hotel=YOUR_HOTEL_UUID
```

Run dry-run first on production; the script is idempotent.

### Partial payments rollout verification

After deploy, confirm each scenario (automated in `npm run test:payments-rollout`):

| # | Scenario | Expected |
|---|----------|----------|
| 1 | Record 30% online (when enabled) + 20% at desk on ₵1000 stay | Reservation + invoice **partial**; Outstanding **₵500** |
| 2 | Walk-in collects exactly check-in minimum (default 50%) | Check-in succeeds; guest enters |
| 3 | Partial pay at check-in, then folio charge increases total | Prior payments preserved; balance increases |
| 4 | Checkout with Outstanding **₵0** | Complete checkout succeeds; room → Cleaning |
| 5 | Cancel confirmed booking with money collected | Forfeit/refund deposit prompt; refund owner-only |

**Manual desk walkthrough (5 min):**

1. Owner → **Settings → Reservation lifecycle** — confirm check-in minimum (default 50%).
2. New booking ₵1000 → **Record payment** ₵500 → **Check in** → confirm guest enters.
3. Post ₵50 folio charge → **Begin checkout** → collect ₵550 → **Complete checkout**.
4. New booking → record ₵200 → try cancel → confirm disposition prompt appears.

---

## 2. Vercel environment variables

Set in **Project → Settings → Environment Variables** (Production):

| Variable | Required | Notes |
|----------|----------|-------|
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Public anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Server only — never expose to client |
| `NEXT_PUBLIC_APP_URL` | Yes | `https://mcs-pms.vercel.app` (no trailing space) |
| `MFA_OTP_SECRET` | Yes | Random 32+ char string |
| `GUEST_SESSION_SECRET` | Yes | Random 32+ char string |
| `CRON_SECRET` | Yes | Random string; same value in GitHub secrets |
| `DISABLE_PUBLIC_SIGNUP` | Recommended | Set `true` after first owner exists |
| `PAYMENTS_ENABLED` | Pilot: **false or unset** | Leave off. Enablement is [specs/2026-09-paystack-enablement.md](specs/2026-09-paystack-enablement.md) |
| `ARKESEL_API_KEY` + `ARKESEL_SENDER_ID` | Yes (with Resend or Termii) | Ghana SMS |
| `TERMII_API_KEY` + `TERMII_WHATSAPP_SENDER` | Yes when using WhatsApp | WhatsApp (Termii) |
| `TERMII_BASE_URL` | If Termii dashboard differs | Default `https://v4.api.termii.com` |
| `NOTIFICATION_CHANNELS` | Recommended | `sms,whatsapp` |
| `RESEND_API_KEY` + `RESEND_FROM` | Yes (with Arkesel) | Staff email invites, email MFA — **verified domain only** |
| `SENTRY_DSN` | **Yes (production)** | Server + tunnel. Also set `NEXT_PUBLIC_SENTRY_DSN` (same value) for browser capture |
| `NEXT_PUBLIC_SENTRY_DSN` | **Yes (production)** | Same DSN as `SENTRY_DSN` |
| `GRA_COVID_LEVY_RATE` | Optional | Unused — COVID levy is off; tourism levy (default 1%) is used instead |

**Redeploy** after changing env vars.

Post-deploy smoke:

```bash
PRODUCTION_APP_URL=https://mcs-pms.vercel.app npm run smoke:prod
```

Or manually: `GET /api/health` → `200`, `GET /api/ready` → `200` with `{ "status": "ready", "schema": "099" }`.

---

## 3. Resend email (production)

Sandbox sender `onboarding@resend.dev` **only delivers to your Resend account email**.

Before staff invites or guest emails work for everyone:

1. Add and verify your domain at [resend.com/domains](https://resend.com/domains).
2. Set `RESEND_FROM=MOJO Apartments <alerts@yourdomain.com>` on Vercel.
3. Send a test staff invite to a non-owner inbox and confirm delivery.

---

## 4. GitHub Actions crons (Vercel Hobby)

Vercel Hobby allows **daily** crons only (`vercel.json`). Sub-daily jobs run via GitHub Actions.

In **GitHub → Settings → Secrets and variables → Actions**, add:

| Secret | Value |
|--------|-------|
| `CRON_SECRET` | Same as Vercel `CRON_SECRET` |
| `PRODUCTION_APP_URL` | `https://mcs-pms.vercel.app` |

Workflow: [`.github/workflows/scheduled-crons.yml`](../.github/workflows/scheduled-crons.yml)

| Schedule | Routes |
|----------|--------|
| Every 5 min | `/api/cron/notifications`, `/api/cron/reservation-holds`, `/api/cron/access-jobs`, `/api/cron/ical-sync` |
| Hourly :00 | `/api/cron/reservation-pre-arrival` |
| Hourly :15 | `/api/cron/reservation-auto-checkout-prompt` |
| Hourly :30 | `/api/cron/reservation-overstay` |

**Manual test:** Actions → Scheduled crons → Run workflow.

Daily Vercel crons (`vercel.json`): cleanup (03:00 UTC), no-show (00:05 UTC), archive (04:30 UTC), access-jobs backup (04:45 UTC), iCal sync backup (05:00 UTC).

---

## 5. Supabase Auth URLs

**Authentication → URL Configuration:**

- Site URL: your production domain
- Redirect URLs: `https://yourdomain.com/**`, preview URLs if needed
- Include `/auth/callback` for password reset

Configure **SMTP** (or use Supabase default for dev only) for password-reset emails in production.

---

## 6. Security before traffic

- [ ] Owner and manager accounts enrolled in **2FA** (mandatory in production)
- [ ] `DISABLE_PUBLIC_SIGNUP=true` after first owner created
- [ ] `PAYMENTS_ENABLED` is **not** set to `true` (manual pilot)
- [ ] Never run `npm run seed` against production
- [ ] Service role key not in client bundle or public repos
- [ ] GitHub cron secrets configured and workflow green
- [ ] `SENTRY_DSN` and `NEXT_PUBLIC_SENTRY_DSN` set on Vercel Production (`/api/ready` stays 503 without them)
- [ ] GitHub secret `PRODUCTION_APP_URL` set so **Production smoke** runs after CI on `main`
- [ ] Recovery operator named in [RECOVERY.md](RECOVERY.md). Restore proof and [GRA-SIGNOFF.md](GRA-SIGNOFF.md) stay blank until done.

---

## 7. Smoke test (one property)

Run in order with a test owner account:

1. Sign in → MFA enroll/verify → owner dashboard
2. `/get-started` onboarding (new owner) or skip if already complete
3. Create reservation → **record partial payment** → check-in (meet minimum) → post folio charge → begin checkout → collect remainder → complete checkout
4. Log complaint (manager) → assign technician → verify SMS/email if configured
5. Guest portal link → submit request → staff acknowledges
6. Night audit (owner/manager) if using billing close

---

## 8. Monitoring and release

A bad deploy should show up without a staff WhatsApp.

- **Sentry is required in production.** Set `SENTRY_DSN` + `NEXT_PUBLIC_SENTRY_DSN`. Alert on new issues and 5xx. Events tunnel through `/monitoring`.
- **Post-deploy smoke is required.** After every `main` deploy: [`.github/workflows/smoke-prod.yml`](../.github/workflows/smoke-prod.yml) hits `/api/health`, retries `/api/ready`, and `/login`. Needs GitHub secret `PRODUCTION_APP_URL`. Manual: `npm run smoke:prod`.
- **Daily readiness** also runs at 06:00 UTC in Scheduled crons (`/api/health` + `/api/ready`).
- Watch Vercel logs for `[startup] Production env validation failed` and `[ready]`.
- Weekly: Scheduled crons workflow is green.
- Daily during pilot: check out any guest still `checked_in` past departure.
- **Releases:** update [CHANGELOG.md](../CHANGELOG.md), tag `main` (`vX.Y.Z`).

---

## Quick reference

| Check | Command / URL |
|-------|----------------|
| Migrations on disk | `npm run check:migrations` |
| Payment ledger backfill | `npm run backfill:payments:dry-run` then `npm run backfill:payments` |
| Partial payments tests | `npm run test:payments-rollout` |
| Production ready | `GET /api/ready` |
| Liveness | `GET /api/health` |
| Post-deploy smoke | `npm run smoke:prod` / Actions → Production smoke |
| Changelog | [CHANGELOG.md](../CHANGELOG.md) |
| Payments off | `PAYMENTS_ENABLED` unset or `false` on Vercel |
| Full deploy guide | [DEPLOYMENT.md](../DEPLOYMENT.md) |
| CP-SEC-01 RPC privilege lockdown | [proposals/CP-SEC-01_TRANSITION_RPC_LOCKDOWN.md](proposals/CP-SEC-01_TRANSITION_RPC_LOCKDOWN.md) §9–§10 — closed 2026-11-25 (grants + manager smoke; not full regression) |
| Staff desktop app | **Install from browser** — open `/login` in Chrome/Edge, use the install icon in the address bar (PWA). Safari: Share → Add to Dock. |
| Optional native installers | [desktop/README.md](../desktop/README.md) — Tauri `.msi` / `.dmg` if you need unsigned native bundles |

Annual-rate production release: redeployment after GitHub identity update.
