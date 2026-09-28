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

## Restore proof

This row stays blank until a backup has been restored to a **staging** project and a known reservation is readable there. Do not restore over production.

1. Pick a live reservation id and the guest's last name. Write them down before you restore.
2. Supabase Dashboard → Database → Backups. Restore into a new project, not the production project.
3. In that project's SQL editor, run `select id, guest_name, status from reservations where id = '<the id>';` using the column names that exist on `reservations`. The row should show the guest you wrote down.
4. Record the result below. Pause or delete the staging project when you are done.

| Date (UTC) | Staging project ref | Reservation id | Readable | Operator |
|------------|---------------------|----------------|----------|----------|
| | | | | |
