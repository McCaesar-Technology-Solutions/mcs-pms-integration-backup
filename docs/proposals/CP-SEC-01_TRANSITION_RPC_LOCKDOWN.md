# CP-SEC-01 — `transition_reservation_status` execute lockdown

**Date:** 2026-11-25  
**Severity:** Critical (authorization bypass via PostgREST)  
**Production baseline:** `97ea21f30854650363f0bb8ee2eddf3439556e71`  
**Branch tip at prep:** `7120d34…` (fix is additive and independent of website activation)

**Mode:** Local remediation prep only. No production SQL, deploy, push, or PR.

---

## 1. Confirmed impact and reachability

| Fact | Evidence |
| --- | --- |
| Function is `SECURITY DEFINER` with `search_path = public` | Migrations `051` / `053` / `078` |
| Intended grants: `REVOKE … FROM PUBLIC`; `GRANT EXECUTE … TO service_role` | Same migrations |
| PostgreSQL `CREATE/REPLACE FUNCTION` grants **EXECUTE to PUBLIC** by default | Disposable repro on `a05sec01` — `anon`/`authenticated` EXECUTE = true immediately after create |
| Owner inspection (CP-A05.35) reported EXECUTE for `anon`, `authenticated`, `service_role`, `postgres` | Production privilege **drift** vs repo intent |
| PostgREST exposes `public` RPCs the JWT role can execute | Anon key + `POST /rest/v1/rpc/transition_reservation_status` is reachable **if** EXECUTE granted |
| Function does not check `auth.uid()`, staff role, or membership | Body only checks reservation exists + `p_hotel_id` matches row |
| Caller-supplied `p_actor_id` / `p_actor_role` written to `reservation_events` | Audit spoofing if RPC is callable |

**Concrete attack (pre-lockdown):** Anyone holding the **public anon key** (shipped in the browser) who can hit Supabase REST can transition arbitrary reservations (cancel, confirm, etc.), set room status when args provided, manipulate holds, and forge actor identity — subject only to knowing/guessing reservation + hotel UUIDs (or enumerating if other APIs leak them).

This is a **production baseline** issue, not introduced by the website integration candidate.

---

## 2. Legitimate caller inventory

| Caller | Credential | Pre-RPC authorization |
| --- | --- | --- |
| `lib/reservations/state-machine.ts` → `admin.rpc('transition_reservation_status')` | **`createAdminClient()` = `SUPABASE_SERVICE_ROLE_KEY`** | N/A at RPC layer |
| `app/actions/stays.ts`, `reservations.ts`, `guest-privacy.ts` | Via `transitionReservation` → service_role | `requireVerifiedStaff` / role checks in actions |
| `lib/cron/reservation-lifecycle.ts` | service_role path | Cron secret / server only |
| `lib/ical/sync-import.ts`, `lib/payments/apply-deposit.ts` | service_role path | Server-side |
| `lib/website/ingest-enquiry.ts` | service_role path | Website sync Bearer (app layer) |
| Browser / anon JWT / authenticated JWT | **No direct `.rpc('transition_reservation_status')` in app code** | — |

**Conclusion:** Revoking EXECUTE from `anon` and `authenticated` matches the application design and should **not** break staff UI or crons, provided they continue using the Next.js server + service role.

No client-side or external first-party callers of this RPC were found on `97ea21f`.

---

## 3. Minimal safe fix (emergency permission fix)

**Not** a full DEFINER redesign. Single additive migration:

`supabase/migrations/20261125100000_transition_rpc_execute_lockdown.sql`

For every overload of `public.transition_reservation_status`:

1. `REVOKE ALL … FROM PUBLIC`
2. `REVOKE ALL … FROM anon`
3. `REVOKE ALL … FROM authenticated`
4. `GRANT EXECUTE … TO service_role`

Covers baseline 12-arg signature and optional 13-arg (`p_room_id`) overload if present.

**Out of scope for this hotfix:** rewriting the function to enforce `auth.uid()` / hotel membership (unnecessary once only service_role can execute; still valuable as defense-in-depth later).

**Application changes:** **None** required for the emergency fix.

---

## 4. Test results (disposable `a05sec01`)

Script: `scripts/cp-sec-01-transition-rpc-lockdown.sh`

| Check | Result |
| --- | --- |
| Pre-lockdown anon+authenticated EXECUTE | PASS |
| Pre-lockdown anon can cancel reservation (exploit) | PASS (reproduced) |
| Post-lockdown privileges anon=f auth=f service=t | PASS |
| Anon invocation → permission denied | PASS |
| Authenticated invocation → permission denied | PASS |
| service_role receptionist confirm | PASS |
| Audit `actor_role` from server args | PASS |
| Cross-hotel `p_hotel_id` → `HOTEL_MISMATCH` | PASS |
| service_role manager cancel | PASS |
| Provisional hold insert | PASS |

Synthetic data only. No production calls.

---

## 5. Migration and application requirements

| Item | Requirement |
| --- | --- |
| SQL | Apply `20261125100000_transition_rpc_execute_lockdown.sql` once on production (SQL Editor / controlled apply). **Do not** `supabase db push`. |
| App deploy | Not required for privilege fix |
| Website flags / sync secrets | Unchanged |
| Data | No row rewrites |

---

## 6. Release and rollback plan

### Order

1. Owner confirms live grants still include anon/authenticated (CP-A05.35 A3) — non-mutating.  
2. Separately authorized maintenance window.  
3. Apply lockdown SQL in one transaction.  
4. Non-mutating verify (see below).  
5. Smoke staff confirm/cancel via **app UI** (not direct REST as anon).

### Production verification (non-mutating)

```sql
SELECT
  r.rolname,
  has_function_privilege(
    r.oid,
    p.oid,
    'EXECUTE'
  ) AS can_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
CROSS JOIN LATERAL (
  SELECT oid, rolname FROM pg_roles
  WHERE rolname IN ('anon', 'authenticated', 'service_role')
) r
WHERE n.nspname = 'public'
  AND p.proname = 'transition_reservation_status'
ORDER BY 1;
```

Expect: `anon`/`authenticated` = false; `service_role` = true.

Optional: from a machine with only the **anon** key, `POST /rest/v1/rpc/transition_reservation_status` should return permission/JWT error — do **not** use real reservation UUIDs in write attempts; prefer the catalog check above.

### Rollback

Re-granting EXECUTE to `anon`/`authenticated` restores the vulnerability — **not** recommended. If service_role lost EXECUTE, re-run:

```sql
GRANT EXECUTE ON FUNCTION /* exact regprocedure */ TO service_role;
```

Keep a copy of the applied SQL in the change ticket.

### Stop conditions

- Staff transitions fail after apply → verify `service_role` still has EXECUTE; check app still uses admin client.  
- Multiple unexpected overloads → stop and inventory with `pg_get_function_identity_arguments` before granting.  
- Any plan that requires `supabase db push` → **stop**.

---

## 7. GO / NO-GO for separately authorized production hotfix

| Decision | Verdict |
| --- | --- |
| Emergency execute lockdown SQL (this migration only) | **Applied** — see §9–§10 |
| Broader DEFINER body redesign (`auth.uid` / role inside RPC) | **NO-GO** as part of this hotfix — schedule separately |
| Bundle with website integration / flag flip | **NO-GO** — keep security fix independently releasable |
| Initial staff UI smoke after apply | **Passed** — manager status transition (§10); not full PMS regression |

---

## 8. Authorized production apply attempt (2026-11-25T10:23Z)

**Owner authorization:** Explicit apply of `20261125100000_transition_rpc_execute_lockdown.sql` only (commit `ebd4996d9c609498c75f91b491b056bc3f6a19fa`).

### Pre-flight confirmation (agent)

| Check | Result |
| --- | --- |
| Project ref | `mripcuamgpenktfexhmp` — matches local `supabase/.temp/project-ref` and production CSP `connect-src` |
| Migration file vs `ebd4996` | **Identical** (`diff` clean) |
| Migration content | Privilege `REVOKE`/`GRANT` only — no `CREATE OR REPLACE` body, no DML |
| Agent DB credentials | **Absent** (no `.env` / Supabase access token) |
| Dashboard SQL Editor | Redirects to **Sign in** — owner login required |

### Production SQL executed by agent?

**No.** The lockdown SQL was **not** applied. Effective production EXECUTE permissions are therefore **unchanged / UNVERIFIED after this attempt**. The vulnerability must **not** be treated as resolved until the owner pastes the migration in the SQL Editor and the verification query returns anon/authenticated = false and service_role = true.

### Owner paste sequence (authorized)

1. Sign in at Supabase → project `mripcuamgpenktfexhmp` → SQL → New.  
2. **Read-only pre-check** (stop if signature/grants differ materially from preflight):

```sql
SELECT pg_get_function_identity_arguments(p.oid) AS identity_args, p.pronargs
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname = 'transition_reservation_status';

SELECT r.rolname,
       pg_get_function_identity_arguments(p.oid) AS identity_args,
       has_function_privilege(r.oid, p.oid, 'EXECUTE') AS can_execute
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
CROSS JOIN LATERAL (
  SELECT oid, rolname FROM pg_roles
  WHERE rolname IN ('anon', 'authenticated', 'service_role')
) r
WHERE n.nspname = 'public' AND p.proname = 'transition_reservation_status'
ORDER BY identity_args, r.rolname;
```

Expect one 12-arg overload ending `p_expected_from`; anon/authenticated often true (vulnerable).  
3. Paste and run **only** the full contents of `supabase/migrations/20261125100000_transition_rpc_execute_lockdown.sql` from commit `ebd4996`.  
4. Re-run the privilege `SELECT` above — require anon=false, authenticated=false, service_role=true.  
5. Smoke staff UI (confirm/cancel on a normal workflow) without inventing destructive test bookings.  
6. Reply with verification row results (roles + booleans only) so this section can be updated to **RESOLVED**.

---

## 9. Production resolution — privileges verified (2026-11-25)

**Status:** Database privilege lockdown **APPLIED** and **catalog-verified** on production.  
**Staff UI smoke:** see §10.

| Field | Value |
| --- | --- |
| Project | `mripcuamgpenktfexhmp` |
| Remediation SQL | `supabase/migrations/20261125100000_transition_rpc_execute_lockdown.sql` |
| Fix commit SHA | `ebd4996d9c609498c75f91b491b056bc3f6a19fa` |
| Executor | Owner (Supabase SQL Editor) — not the agent |
| Live RPC signature | Baseline **12-parameter** overload ending `p_expected_from` (**VERIFIED** post-apply) |

### Effective EXECUTE after apply (**VERIFIED**)

| Role | `can_execute` |
| --- | --- |
| `anon` | **false** |
| `authenticated` | **false** |
| `service_role` | **true** |

The PostgREST anon/authenticated privilege bypass for this RPC is **resolved** on the production database per the catalog evidence above.

---

## 10. Checkpoint closed — initial operational smoke (2026-11-25)

**CP-SEC-01 closed** for the emergency privilege hotfix: grants verified (§9) and an initial production staff smoke passed.

| Field | Value |
| --- | --- |
| Role | Manager |
| Action | Normal reservation **status transition** via staff UI |
| Result | **Passed** — no errors |
| Persistence | Updated status present after refresh |
| Unexpected issues | None reported |

### Coverage boundary (explicit)

| Covered by this smoke | Not claimed |
| --- | --- |
| Manager-driven status transition through the service_role app path after lockdown | Full regression of all PMS workflows (receptionist, owner, cron, iCal, payments, website ingest, every transition edge) |
| Confidence that lockdown did not immediately break that manager path | Exhaustive multi-role / multi-hotel / hold / checkout matrix |

### If issues appear later

Re-check `service_role` EXECUTE only. Do **not** re-grant `PUBLIC`, `anon`, or `authenticated`. Broader DEFINER redesign remains a separate future checkpoint.
