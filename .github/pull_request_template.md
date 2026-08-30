## Summary

<!-- What does this PR do? Link the issue: Closes #123 -->

Closes #

## Loop

- [ ] **Short** — copy, layout, help, non-security bugfix (no spec required)
- [ ] **Full** — auth, money, schema, public API, or guest sessions
- Spec (full loop): `docs/specs/…` or N/A

## Area

- [ ] Feature (operations, complaints, billing, etc.)
- [ ] Bug fix
- [ ] Documentation
- [ ] Infrastructure / migrations
- [ ] Chore (deps, CI)

## Type of change

- [ ] New feature (`feat`)
- [ ] Bug fix (`fix`)
- [ ] Refactor (no behavior change)
- [ ] Documentation
- [ ] Chore (deps, tooling)

## Changes

<!-- Bullet list of main changes -->

-

## Screenshots / recordings

<!-- Required for UI changes. Delete if API-only. -->

| Before | After |
|--------|-------|
|        |       |

## Test plan

- [ ] `npm run lint` passes locally
- [ ] `npm run typecheck` passes locally
- [ ] `npm test` (or focused tests) for the behavior in the spec/issue
- [ ] Manual test:
  1.
  2.

## Database / migrations

- [ ] No database changes
- [ ] Migration included (`supabase/migrations/` + apply on the linked project)
- [ ] RLS enabled and scoped by `hotel_id` (or service-role-only, no policies)
- [ ] Operator docs updated if the migration ceiling changed

## Environment variables

- [ ] No new env vars
- [ ] New vars documented in `.env.example`

## Security & data scoping

- [ ] No secrets committed
- [ ] Queries and policies scoped by **`hotel_id`** (not organization_id / property_id)
- [ ] Auth / role checks on new actions and public routes
- [ ] AI-generated: I re-read auth, money, and RLS diffs

## Checklist

- [ ] Branch name follows `feature/<area>-<short-description>` or `fix/…`
- [ ] Single issue / single concern (no unrelated changes)
- [ ] Self-reviewed the diff
- [ ] Role guide + `lib/help/topics/` updated if staff behavior changed

## Notes for reviewers
