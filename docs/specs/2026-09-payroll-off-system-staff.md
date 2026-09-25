# SPEC: Payroll staff without a software account

Status: Implemented  
Loop: Full  
ADRs: —

## Problem

Payroll can only pay people who already have a `profiles` row (an invited software user). Hotels also pay cooks, security, and casual staff who should not receive a login.

## Constraints

- Tenancy stays `hotel_id`. Owners set rates; managers still only draft runs.
- Do not create `auth.users`, invites, or `profiles` for these people.
- Housekeeping commission still accrues only to software accounts that complete tasks.
- Money (base, SSNIT, PAYE, net) stays server-authoritative on pay-run generation.
- Linking a payroll-only person to a later invite is out of scope.

## Acceptance criteria

- [x] Owner can add a person with name, job title, phone, and the existing pay fields (type, base, MoMo/bank, TIN, SSNIT, hire date, include in runs).
- [x] That person is included in the next draft pay run and payslips without a profile id.
- [x] Software-account pay profiles and commission lines keep working.
- [x] Duplicate phone on the same hotel is rejected for payroll-only people.
- [x] Past pay lines keep the person’s name if the payroll-only record is removed.

## Test plan

- Unit: `selectPayRunPeople` includes active payroll-only rows, skips inactive ones, and does not drop account staff or commission-only profiles.
- Manual: Owner → Payroll → Add payroll staff → Run payroll → person appears with role and net pay. Staff directory does not gain a login.
