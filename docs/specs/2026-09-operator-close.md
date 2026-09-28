# SPEC: Operator close

Status: In progress  
Loop: Full  
ADRs: 0001

## Problem

Production can report ready while Sentry is unset and while migrations 094–097 are still only on disk. There is no written path for who rotates keys, who freezes sign-in, or how guests are told within 72 hours. Backup restore and the accountant's GRA confirmation are still unchecked.

## Constraints

- Tenancy stays `hotel_id`.
- `PAYMENTS_ENABLED` stays unset.
- Idle logout, password history, and `style-src 'unsafe-inline'` stay design targets. This spec does not ship them.
- A blank sign-off stays blank. Do not mark a restore or a GRA review done from the repo.

## Acceptance criteria

- [x] [docs/RECOVERY.md](../RECOVERY.md) names who rotates keys, who freezes sign-in, and the 72-hour notice path.
- [x] Production `/api/ready` returns 503 when `SENTRY_DSN` or `NEXT_PUBLIC_SENTRY_DSN` is missing, or when `app_schema_revision()` is not `099`.
- [ ] A backup is restored to a staging project and the reservation id in the RECOVERY log is readable. Operator fills that table.
- [ ] The accountant fills [docs/GRA-SIGNOFF.md](../GRA-SIGNOFF.md).

## Test plan

- Unit: `tests/env.test.ts` rejects production env without both Sentry DSNs. `tests/ready.test.ts` returns 503 when the schema revision is behind.
- After applying migration 099 on the live project, `GET /api/ready` is 200 only when both Sentry DSNs are set.
