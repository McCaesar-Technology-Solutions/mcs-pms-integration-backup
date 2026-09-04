# Changelog

All notable changes to this production PMS are recorded here. Format: [Keep a Changelog](https://keepachangelog.com/). Version tags on `main` (`vX.Y.Z`) should match a heading below.

## [Unreleased]

### Added

- Manager property expenses (`/manager/expenses`) with create/delete parity; inventory receive can record purchase expenses.
- Agent constitution (`AGENTS.md`), ADRs, feature spec template, Dependabot, and `npm run typecheck` in CI.
- Rate limits on iCal export and website confirm/decline.
- MFA-aware staff layouts and mobile housekeeping.
- Auth check on `enrollGuest` before reservation create.
- Mobile route `error.tsx`.
- Production smoke documented as a required post-deploy gate (`.github/workflows/smoke-prod.yml`).

### Changed

- Operator docs and migration ceiling aligned to `087` (manager expenses RLS).
- Expense create/delete refreshes the ledger; payroll/inventory revalidate manager expense paths.
- GRA reports copy: invoice tax only — not payroll PAYE/SSNIT.
- `SECURITY.md` split into live controls vs design targets.
- Developer guide, deployment, and feature docs match the live repo (receptionist, App Router, no prototype screen dump).
- `/api/health` no longer returns a git SHA.

### Security

- Public calendar and website mutation routes are throttled.
- Staff shells require a verified MFA session, not profile-only.

## How to release

1. Move Unreleased notes into a `## [X.Y.Z] - YYYY-MM-DD` section.
2. `git tag -a vX.Y.Z -m "vX.Y.Z"` on `main` and push the tag.
3. Confirm **Production smoke** is green after Vercel deploys.
