# SPEC: Payroll Phase 2 — maturity

Status: Implemented  
Loop: Full  
ADRs: —

## Problem

Phase 1 made Ghana statutory pay real (proration, SSNIT/PAYE modes, payslips, overlap guards). Phase 2 adds ops maturity: SSNIT insurable ceiling, provident/PAYE relief, staff self-service slips, accountant remittance CSVs, booking/maintenance commissions, salary advances, and reopen of closed periods.

## Constraints

- Tenancy stays `hotel_id`.
- PAYE bands stay GRA 2026 in code. SSNIT ceiling defaults to 2026 SSNIT notice (max ₵69,000 / min ₵587.80 monthly) and is hotel-overridable.
- Provident / Tier-3 style relief is 0–16.5% of **basic** per employee; reduces chargeable income and take-home.
- Self-service: receptionist and technician see **their own paid** lines only (no bank full numbers — last-4 via extras).
- Out of scope: full timesheet/OT UI (hourly already uses attendance), encrypt-at-rest vault (needs key ADR), GRA e-filing portals.

## Acceptance criteria

- [x] SSNIT contributions use capped insurable basic (min/max); rates still hotel-overridable.
- [x] Employee provident rate (0–16.5%) reduces chargeable income and is deducted from net.
- [x] Receptionist and technician can open My payslips and download their own paid slips.
- [x] Owner can export PAYE withholding and SSNIT remittance CSVs for a paid run.
- [x] Commission rules support `reservation_created` and `complaint_resolved` triggers.
- [x] Owner can record salary advances (recovered on next draft), leave someone unpaid (exclude), and reopen a closed period that has no paid run.

## Test plan

- Unit: SSNIT ceiling, provident relief, remittance CSV builders.
- `npm run check:migrations` after `092`.
- Manual: high earner capped SSNIT; staff downloads own slip; booking creates commission; advance recovers on regenerate; reopen closed period.

## Implementation notes

- Migration `092_payroll_phase2.sql`.
- Self-service: `/receptionist/payslips`, `/technician/payslips`.
- Dual-approval: `require_submit_before_approve` on payroll settings.
