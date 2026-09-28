# SPEC: Payroll Phase 1 — Ghana ops

Status: Implemented  
Loop: Full  
ADRs: —

## Problem

Phase 0 locked the API and lifecycle. Phase 1 fills Ghana ops gaps: hire-date / daily / hourly base math, no overlapping periods, commission % of room rate, payslip disbursement masks and YTD, editable SSNIT rates with optional TIN/SSNIT gating, Zod on remaining money actions, and owner notify when a manager submits a draft.

## Constraints

- Tenancy stays `hotel_id`. Owners approve / mark paid / set rates; managers draft.
- Default GRA 2026 PAYE bands stay in code (not hotel-editable). SSNIT rates are hotel-overridable.
- Attendance hours only apply when punches link to a `profile_id`. No punches → hourly falls back to the stored period amount.
- Out of scope: GRA file export, staff self-service slips, encrypted PII (Phase 2).

## Acceptance criteria

- [x] Salary prorates from hire date within the period; daily = rate × days worked; hourly = rate × attendance hours when punches exist.
- [x] Creating a pay period that overlaps another open/closed period for the same hotel is rejected (DB + action).
- [x] Commission rules can use % of the room’s nightly rate (not only a fixed base).
- [x] Payslip shows period dates, TIN/SSNIT when present, MoMo/bank last-4, and calendar-year net YTD.
- [x] `payroll_settings` can override SSNIT rates and choose always / when number / never for SSNIT and PAYE.
- [x] Remaining payroll write actions validate with Zod; manager submit-for-approval notifies the owner.

## Test plan

- Unit: proration, attendance hour pairing, overlap helper, last-4 mask, applyPayrollLine with rates/gating.
- `npm run check:migrations` after `091`.
- Manual: mid-month hire → lower base; overlapping period rejected; % of room rule accrues from nightly rate; payslip shows last-4 + YTD; manager submit emails/SMS owner.

## Implementation notes

- Migration `091_payroll_phase1.sql`: SSNIT rates + modes on `payroll_settings`, `percent_source` on `commission_rules`, gist exclude on `pay_periods`.
- `lib/payroll/period-base.ts`, `attendance-hours.ts`; regenerate uses them; payslip extras via `getPayslipExtras`.
- Owner UI: payroll settings modal; commission % of room nightly; payslip last-4 + YTD.
