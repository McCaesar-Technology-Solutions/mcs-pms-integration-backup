# SPEC: Payroll Phase 0 lock-down

Status: Implemented  
Loop: Full  
ADRs: —

## Problem

Payroll is used for real payouts but several Phase 0 gaps remain: managers can insert pay lines and commissions (and read bank/TIN/SSNIT) via PostgREST despite the app UI; daily/hourly pay types look like rates but runs treat `base_amount` as a period lump sum; housekeeping can credit owners or inactive staff and swallows accrual errors; approved drafts cannot be voided or unapproved; lines cannot be excluded; mark-paid can orphan a Payroll expense; manual commission has no UI.

## Constraints

- Tenancy stays `hotel_id`. Owners approve / mark paid / set rates; managers draft only.
- SSNIT and PAYE already ship (085/086) — do not redesign bands here.
- Off-system payroll staff (089) stays as-is.
- Writes stay in `app/actions/*` with admin; RLS must not be weaker than the app.
- Out of scope: attendance-driven hours, overlapping-period guards, GRA file export, staff self-service slips (Phase 1–2).

## Acceptance criteria

- [x] Manager PostgREST cannot INSERT `pay_run_lines` or `commission_entries`; `employee_compensation` SELECT is owner-only (app loads manager views via service role).
- [x] Pay-type UI labels state that the amount is for the pay period (not rate × days/hours).
- [x] Housekeeping commission accrual skips owners and inactive staff; non-duplicate accrual failures surface to the user.
- [x] Owner can void a non-paid run, unapprove an approved run, and exclude/include a draft line; mark-paid deletes an orphan expense if the paid lock fails.
- [x] Owner can add a manual commission from the payroll page.

## Test plan

- Unit: accrual skip owner/inactive; throw on hard insert failure; period-amount label helper if any.
- `npm run check:migrations` after `090`.
- Manual: complete a clean as owner → no commission; exclude a draft line → totals drop; void a draft; add manual commission → appears on next regenerate.
