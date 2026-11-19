# Recovery

Who does what when the database, a key, or guest data is in trouble. Tenancy stays `hotel_id`. This note does not turn on Paystack and does not replace the blank restore and GRA sign-offs at the bottom.

## Roles

| Job | Who |
|-----|-----|
| Rotate keys | The person who owns the Vercel project and the Supabase organization. That is the property owner, or the operator they name on the sign-off line below. |
| Freeze sign-in | That same operator. |
| Tell guests and staff | The property owner, within 72 hours of confirming that personal data was exposed. |
| Tax records | The owner tells the accountant. GRA notice, when the accountant says it is required, is part of [GRA-SIGNOFF.md](GRA-SIGNOFF.md). |

Write the operator's name and phone on the sign-off line when you take this on. Until that line is filled, the owner of the Vercel and Supabase accounts holds the job.

**Operator on call:** _name, phone — not yet recorded_

## Rotate keys

Do this when a key may have leaked, or when someone who had dashboard access leaves.

1. In Supabase, regenerate the service-role key and the anon key you are replacing.
2. In Vercel Production, replace `SUPABASE_SERVICE_ROLE_KEY` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Redeploy. The old service-role key stops working as soon as Supabase revokes it.
3. Generate new values for `MFA_OTP_SECRET`, `GUEST_SESSION_SECRET`, and `CRON_SECRET`. Put them in Vercel and in the GitHub Actions secrets that call crons. Redeploy. Staff must sign in again. Guest portal links issued before the rotation stop working.
4. If Paystack was ever enabled, roll `PAYSTACK_SECRET_KEY` in the Paystack dashboard and in Vercel. The pilot leaves `PAYMENTS_ENABLED` unset.
5. Confirm `GET /api/ready` returns 200 after the redeploy.

Never put the service-role key in `NEXT_PUBLIC_*` or in the browser bundle.

## Freeze sign-in

1. Supabase Dashboard → Authentication → Users. Ban the accounts that are affected. Do not delete the project.
2. Confirm `DISABLE_PUBLIC_SIGNUP=true` on Vercel Production so new public signups stay closed.
3. Leave MFA as it is. A banned user cannot pass `auth_mfa_ok()`.

## 72-hour notice

The clock starts when the operator confirms personal data was exposed. A suspicion does not start it.

Within 72 hours the property owner sends a notice to each affected guest and staff member, using the email and phone already stored on the guest or profile row.

The notice says:

- what happened
- which data was involved (name, phone, stay, invoice — only what you know)
- what the hotel is doing
- who to contact (the operator on call)

Send email when an address is on file, and SMS when a phone is on file. Record the time you sent it in the log below.

When invoices or tax figures were exposed, the owner tells the accountant in the same window. File with GRA only when the accountant says the filing is required.

## Log

| Date (UTC) | What happened | Who acted | Notice sent (UTC) |
|------------|---------------|-----------|-------------------|
| | | | |

## What is known about backups

The production Supabase plan was **not** inspected. No hosted project was opened. These capabilities are still unknown until an operator looks at the production project's Database → Backups page:

- whether a backup list exists
- whether backups can be downloaded
- whether point-in-time recovery exists
- whether restore into a **new** project exists
- whether the only restore action replaces the production database

Do not assume a restore-to-new-project button is available. Do not restore over production.

The annual-rate rollback below does not need a full restore when no reservation uses `rate_type = 'annual'`.

## Operator checklist

Do this before applying migration `100`. Write the answers in the proof table. Leave a cell blank if the dashboard does not offer that step.

1. Open the production project → Database → Backups. Record the backup type you can actually see (scheduled backup, downloadable dump, point-in-time, or none).
2. Pick one live reservation. Write down its `id`, `guest_name`, `status`, `check_in`, and `check_out` before changing anything.
3. If the dashboard can restore into a **new** project, restore the latest backup there. If it cannot, download a logical backup and restore it only into a database you control that is not production. If neither exists, stop and record "restore unavailable".
4. On the isolated database, confirm the known reservation:

```sql
SELECT id, guest_name, status, check_in, check_out
FROM public.reservations
WHERE id = '<the id>';
```

5. Confirm migration history includes the latest applied version and does not include `100` yet:

```sql
SELECT version FROM supabase_migrations.schema_migrations
ORDER BY version DESC
LIMIT 5;
```

6. Confirm the room-overlap constraint, `btree_gist`, `auth.uid()`, and row security on `reservations`:

```sql
SELECT extname FROM pg_extension WHERE extname = 'btree_gist';
SELECT conname FROM pg_constraint
WHERE conname = 'reservations_no_double_booking';
SELECT proname FROM pg_proc
WHERE pronamespace = 'auth'::regnamespace AND proname = 'uid';
SELECT relrowsecurity FROM pg_class WHERE relname = 'reservations';
```

`relrowsecurity` must be true. `btree_gist` and `reservations_no_double_booking` must both be present. A restore that brings back the guest but drops the overlap constraint is not a successful recovery.

7. Record the outcome below. Pause or delete the isolated project when you are done. Do not point Vercel at it.

| Date (UTC) | Where restored | Backup type seen | Reservation id | Guest readable | Overlap constraint present | Operator |
|------------|----------------|------------------|----------------|----------------|----------------------------|----------|
| | | | | | | |

## Annual-rate rollback

Use this only when `SELECT count(*) FROM reservations WHERE rate_type = 'annual'` is 0.

1. Redeploy the app at `0960399`.
2. Run:

```sql
ALTER TABLE reservations DROP CONSTRAINT IF EXISTS reservations_annual_rate_when_selected_check;
ALTER TABLE reservations DROP CONSTRAINT IF EXISTS reservations_rate_type_check;
ALTER TABLE reservations ADD CONSTRAINT reservations_rate_type_check
  CHECK (rate_type IN ('nightly', 'weekly', 'monthly'));
ALTER TABLE reservations DROP CONSTRAINT IF EXISTS reservations_annual_rate_check;
ALTER TABLE rooms DROP CONSTRAINT IF EXISTS rooms_annual_rate_check;
ALTER TABLE room_categories DROP CONSTRAINT IF EXISTS room_categories_default_annual_rate_check;
ALTER TABLE reservations DROP COLUMN IF EXISTS annual_rate;
ALTER TABLE rooms DROP COLUMN IF EXISTS annual_rate;
ALTER TABLE room_categories DROP COLUMN IF EXISTS default_annual_rate;
```

If an annual reservation exists, do not drop those columns. Recover from the isolated restore in the checklist, or leave `100` in place and fix the app forward.

## Incident recovery

1. Stop the change. Do not run a second migration and do not restore over production.
2. If staff cannot sign in, use [Freeze sign-in](#freeze-sign-in) and [Rotate keys](#rotate-keys).
3. If reservation totals are wrong after the annual release, stop creating annual reservations. Compare one nightly, one weekly, and one monthly stay with the pre-deployment quotes. Use the rollback only when no annual row exists.
4. If the database itself is damaged, use the operator checklist and restore only into an isolated target. Repoint production only after the known reservation, migration history, overlap constraint, `auth.uid()`, and reservation RLS match.
5. If personal data was exposed, follow [72-hour notice](#72-hour-notice).

## Local restore rehearsal (not production recovery)

2026-11-19 UTC. This was a local dump of a disposable database, restored into a second disposable container. It is **not** a production backup, **not** a Supabase project restore, and **not** enough to fill the proof table.

- Source: `mojo-annual-backup-src`. Target: `mojo-annual-backup-dst`.
- Known row: `bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb`, guest `Mensah`, status `confirmed`, nightly total `300.00`. That row was readable on the target.
- `pg_restore` ignored 7 errors. The room-overlap GiST constraint was **not** recreated, because the target had no `btree_gist` operator class. Privilege defaults for `supabase_admin` also failed.

A restore that loses `reservations_no_double_booking` fails the operator checklist even if the guest row is readable.
