# Demo product shell (Stage A)

Fixture-backed role playground for investors and prospects. **Not** Mojo production and **not** a live hotel database.

**Normative docs:** [ADR 0007](adr/0007-demo-as-backend-adapter.md) · [spec 2026-09-demo-adapter](specs/2026-09-demo-adapter.md)

This file is the **operator runbook**. If it disagrees with the spec, the spec wins.

The public marketing site lives in a **separate repo**: Roomstral. It does not open this app. Prospects request an invite from the contact page. You send a signed link.

## What it is

- Same PMS git tree, **separate Vercel project** (own domain) with `DEMO_MODE=true`
- Entry is an invite link. Without `demo_access`, every screen except the gate, privacy, and terms redirects to `/invite`
- Home page = role picker (Owner / Manager / Receptionist / Technician / Guest)
- Cookie persona `demo_role` unlocks the real UI shells with canned sample data
- Banner: “Demo mode — sample data only”
- Switch role / sign out returns to the picker; visiting `/` **always** clears a leftover persona
- Writes do not persist (fail closed). There is no second `app/(owner)` tree.

## Env (demo deploy only)

```bash
DEMO_MODE=true
NEXT_PUBLIC_DEMO_MODE=true
DEMO_INVITE_SECRET=long-random-string-at-least-16-chars
DEMO_PRODUCT_NAME=Roomtral
DEMO_PRODUCT_TAGLINE=Every stay. Simply managed.
NEXT_PUBLIC_APP_URL=https://roomstral-demo.vercel.app
```

Mint a link (does not print the secret):

```bash
npm run demo:invite -- --days 14
```

Send that URL. It expires on the date the script prints. Opening it sets an HttpOnly cookie for the same period, then the role picker. A shared link works until it expires. There is no account list to revoke one person early. Rotate `DEMO_INVITE_SECRET` to invalidate every outstanding link.

**Unset on the demo project:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, Paystack secrets, Mojo URLs. `/api/ready` returns 503 if any of those Supabase vars are set, or if the app/Supabase URL contains `mojo`.

Deploy with **`vercel.demo.json`** (`crons: []`). Do not copy Mojo hourly crons onto the Hobby demo project.

Brand follows the **Roomtral Brand Identity Book v1.0**: deep teal `#07575B`, Plus Jakarta Sans, logo at `/demo/roomtral-logo.png`, McCaesar endorsement on the role picker.

## Local try

```bash
DEMO_MODE=true NEXT_PUBLIC_DEMO_MODE=true NEXT_PUBLIC_APP_URL=http://localhost:3001 npm run dev -- -p 3001
```

Prefer **unset** Supabase keys so local matches the demo deploy. Set `DEMO_INVITE_SECRET` in `.env.local`, run `npm run demo:invite -- --days 14`, and open the printed link. `/` without that cookie redirects to `/invite`.

## Mojo production

Leave `DEMO_MODE` and `NEXT_PUBLIC_DEMO_MODE` unset (or not `true`). Behavior unchanged. A `demo_role` cookie on Mojo must do nothing.

## Troubleshooting

| Symptom | Likely cause |
|---------|----------------|
| “Something went wrong” / Sign in | Missed adapter (Phase 1): browser client or realtime opened without keys. Spec Phase 1. |
| Lands in technician (or another role) from an old link | Sticky `demo_role`. `/` must clear it. Invite links land on `/` after the pass is set. |
| Invite link shows the gate again | `DEMO_INVITE_SECRET` on the server does not match the secret that minted the link, or the link expired. |
| No property | `PropertyProvider` still using live Supabase. Spec Phase 1. |
| Empty dashboard KPIs | Loader hit the stub client instead of `demoRead` → `lib/demo/page-data.ts`. |
| Action toast “Sample data only — nothing was saved.” | Expected. Writes use `demoWriteBlocked()` (Phase 3). |
| Unauthenticated redirect to `/login` on demo | Missed `loginPath()` (Phase 4). Should be `/` (picker) or `/?fresh=1`. |
| `/api/ready` 503 in demo | Mojo host in `NEXT_PUBLIC_APP_URL`, or any Supabase URL/key still set. Unset keys (Phase 5). |
