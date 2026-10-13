# Feature Guide — MOJO APARTMENTS

Staff how-to: [USER_GUIDE.md](USER_GUIDE.md) and the role guides in `docs/`. The **Help** bubble in the app shows the same topics. Screen-by-screen UI from the old prototype was removed from this file so it cannot be mistaken for live behaviour.

## Current application (August 2026)

### Roles and access

| Role | Sign-in | Scope |
|------|--------|------|
| **Owner** | `/signup` or login | Guided first-run setup; all properties; billing, refunds, GRA, analytics, payroll, settings; assign managers across owned hotels |
| **Manager** | Staff invite | Properties the owner assigned (same login, sidebar switcher); daily ops, discounts, stay/ad-hoc billing (no refunds), complaints close, payroll drafts |
| **Receptionist** | Staff invite (email) | One property; front desk, stay payments (must collect when issuing), guest access. No discounts, unpaid invoices, refunds, or complaint close |
| **Technician** | Staff invite (phone) | Assigned maintenance jobs + housekeeping claim pool |
| **Guest** | Portal token (no password) | Stay chat, requests, invoices, issues + completion sign-off |

### Operations

- **Reservations** — create, check-in (early adds nights; late drops missed nights and can recover a no-show), check-out, extend, shorten unused nights, move room, cancel, no-show; **pay-at-check-in** stay invoice with configurable **check-in payment minimum** (percent, fixed, or first night; manager waiver for prepaid channels); partial payments via unified payment ledger; checkout collects remaining balance across the stay invoice and any unique **extension invoices** (the original stay invoice stays printable; stay total on the desk is informational). **Rate types:** nightly, weekly (÷7), monthly (÷30). **Guest discounts** (percent or fixed, pre-tax) — owner/manager only. **Dispute hold** — manager/owner pause (reason required) from in-house or checkout in progress; folio stays open; release, checkout, or walkout from the hold. **Lifecycle v2** (migration `051`): event-sourced status machine, holds, cancellation rules, scheduled jobs. Enable crons per property via **Settings → Reservation lifecycle**.
- **Guests** — directory, walk-in, **register in-house** (go-live with past arrival), portal link + QR + PIN, optional ID (Ghana Card, passport, or driver’s licence; not invoice Tax ID), folio (discount credits owner/manager), PII export; erase is manager+.
- **Rooms** — inventory, categories, nightly/weekly/monthly rates, status grid; owner can delete rooms.
- **Access control (Hikvision)** — optional on-site agent + ISAPI; check-in provisions unit + shared + gym; checkout revokes; Today / Guests / Staff / Attendance / Setup. See [docs/access-control.md](docs/access-control.md).
- **Housekeeping** — kanban (desktop + `/mobile/housekeeping`); auto Clean then Inspect after checkout. Technicians claim from `/technician/tasks`.
- **Complaints** — log → manager assign → technician **starts immediately** → mark complete → **guest sign-off** (if linked) → manager closes. Technician invoices are optional cost records. Owners log + read-only lifecycle at `/owner/complaints`.
- **Staff** — invite managers and receptionists by **email**, technicians by **phone**; WhatsApp invite share; pay profiles for payroll. Owners assign an existing manager to another owned property without a new invite.
- **Billing / GRA / Analytics** — owner Billing (refunds, payment ledger), GRA reports (**invoice VAT/levies only** — payroll PAYE/SSNIT is on Payroll), analytics, night/period audit. Managers issue unpaid/ad-hoc invoices and record payments. Receptionists record stay payments and WhatsApp bills. Optional **Include Ghana tax**; tourism levy default 1%; per-hotel tax rate overrides; taxed invoices stamp Bill-to Tax ID `GHA-728071939-8`. Managers' dashboard hides revenue.
- **Payroll** — owner (full) / manager (draft): pay profiles, payroll-only staff (name, role, phone, no login), pay runs (draft → approve → paid), housekeeping commission, Ghana SSNIT on basic (5.5% / 13% / 18.5%), PAYE after SSNIT (2026 GRA monthly bands), payslip PDF (invoice-sheet letterhead) + MoMo/bank CSV.
- **Inventory / expenses** — owner and manager stock movements; owner and manager expenses. Reception has no inventory screen.
- **Guest privacy** — export/erase PII from the staff dashboard.
- **Production ops** — health/ready endpoints; daily Vercel crons + GitHub Actions; notification outbox with retries.

### Notifications and live updates

- **SMS / WhatsApp / Email** — Arkesel or Hubtel SMS; Termii WhatsApp (optional); Resend email; fails closed in production when unset.
- **In-app bell** — check-outs, complaints, messages; refreshes on realtime events.
- **Realtime** — Supabase Realtime; pages update without manual refresh. Requires an **open browser tab**.
- **In-app Help** — role-specific assistant (`lib/help/topics/`).

### What is incomplete

The app is **production-ready as a custom PMS** for a hotel or portfolio operator (single company deployment). See also [README.md](README.md) and [ARCHITECTURE.md](ARCHITECTURE.md).

#### 1. Payments

- **Manual payments** — staff record cash, MoMo, card, partial pay; owner refunds (done).
- **Online Pay now** — Paystack path exists behind `PAYMENTS_ENABLED` (off unless enabled per deployment).
- **Not a live door-gate:** payment-gated Hikvision provision is deferred.

#### 2. Distribution

- **Airbnb iCal sync** — owner connects per-room Airbnb export calendars; cron imports bookings/blocks; public export URL blocks PMS dates back on Airbnb.
- **Manual channel tagging** — still available for walk-in / direct / other sources.
- **Not in this version:** Airbnb OAuth API partner program, Booking.com sync, full channel manager (Hostaway/Guesty).

#### 3. Optional / future

- **Other OTA calendars** — Booking.com / VRBO iCal (schema supports providers; UI is Airbnb-first).
- **Payroll Phase 2** — ~~timesheets/OT; booking & maintenance commissions; employee self-service payslips; dual-approval policy packs; SSNIT insurable-earnings ceiling; PAYE reliefs / provident fund up to 16.5%.~~ **Shipped** (except full timesheet/OT UI — hourly already uses attendance).

#### 4. Production hardening (August 2026)

| Area | State |
|------|--------|
| Automated tests | Vitest + Playwright E2E (`npm test`, `npm run test:e2e`) |
| Typecheck | `npm run typecheck` in CI |
| Error monitoring | Sentry required in production (`SENTRY_DSN` + `NEXT_PUBLIC_SENTRY_DSN`) |
| Rate limiting | Auth, guest portal, MFA, website ingest/confirm/decline, iCal export — DB-backed, fail-closed in prod |
| Pagination | Default limit 100 on guests, complaints, billing lists |
| Password reset | Done (not for technicians — re-invite) |
| 2FA | SMS OTP — **mandatory** owner, manager, and receptionist in production |
| Guest sessions | HMAC-signed tokens; `SameSite=Strict`; room + surname entry |
| Privacy / Terms | `/privacy`, `/terms` published |
| Migrations | Through `089` (payroll-only staff `089`) — apply all; run payment ledger backfill once; see `docs/GO-LIVE.md` |
| Agent / AI workflow | [AGENTS.md](AGENTS.md), [docs/adr/](docs/adr/), [docs/specs/](docs/specs/) |

#### 5. Partial features

- **Technician password reset** — technicians sign in with phone + synthetic email; self-serve forgot-password does not apply — re-invite via owner/manager.

#### Recommended build order

Operational pilot is feature-complete for a dedicated deployment. Optional next: Booking.com iCal, online payments enabled in production.

---

Screens and workflows: [USER_GUIDE.md](USER_GUIDE.md) and `docs/*-guide.md`. How to add a feature: [DEVELOPER_GUIDE.md](DEVELOPER_GUIDE.md).
