# MOJO APARTMENTS — Developer Guide

How to extend the live PMS without inventing a second architecture. Constitution: [AGENTS.md](AGENTS.md). Decisions: [docs/adr/README.md](docs/adr/README.md). Specs: [docs/specs/README.md](docs/specs/README.md).

There is **no** `lib/mock-data.ts`. Production reads go through `lib/data/*` and writes through `app/actions/*`.

The Roomtral demo is the same trees with a fixture backend (`lib/demo/*`). Do not add a parallel dashboard. `isDemoMode()` belongs in factories, session/middleware, and chrome — see [ADR 0007](docs/adr/0007-demo-as-backend-adapter.md) and [docs/specs/2026-09-demo-adapter.md](docs/specs/2026-09-demo-adapter.md). Operator: [docs/DEMO.md](docs/DEMO.md).

---

## Project structure

```text
app/
├── (auth)/                 login, signup, invite, MFA, password reset
├── (onboarding)/           owner first-run (`/get-started`)
├── (owner)/owner/          owner pages + MFA-aware layout
├── (manager)/manager/      manager pages
├── (receptionist)/         front desk
├── (technician)/           tasks + messages
├── (guest)/                HMAC guest portal (not Supabase Auth)
├── mobile/housekeeping/    mobile kanban (owner/manager/receptionist)
├── actions/                Server Actions (mutations)
├── api/                    health, crons, webhooks, iCal, website, access agent
└── layout.tsx              root providers

components/
├── dashboard/              AppShell, tables, KPIs, kanban
├── guest/                  guest portal
├── technician/             technician shell
├── realtime/               Supabase Realtime
└── ui/                     shadcn primitives

lib/
├── data/                   Server Component loaders (RLS client)
├── supabase/               browser / server / admin / middleware
├── auth/                   getVerifiedProfile, roles, MFA, staff-session
├── env.ts                  required secrets; fail-closed in production
├── validations.ts          shared Zod schemas (more live next to some actions)
├── payroll/  tax.ts        domain math (server-authoritative)
├── navigation.ts           role nav (source of truth for sidebar)
└── help/topics/            in-app Help (keep in lockstep with docs/*-guide.md)

types/index.ts              shared TypeScript types
supabase/migrations/        numbered SQL (`001`–`089`)
docs/adr/                   standing decisions
docs/specs/                 full-loop feature specs
lib/demo/                   demo adapter (fixtures, stub client, persona cookie)
```

Satellite packages (own `package.json`): `desktop/` (Tauri), `services/access-agent-app/`.

---

## Roles and routing

```typescript
// types/index.ts
type UserRole = 'owner' | 'manager' | 'receptionist' | 'technician'
```

| Role | Layout | Home |
|------|--------|------|
| owner | `app/(owner)/layout.tsx` | `/owner/dashboard` |
| manager | `app/(manager)/layout.tsx` | `/manager/dashboard` |
| receptionist | `app/(receptionist)/layout.tsx` | `/receptionist/dashboard` |
| technician | `app/(technician)/layout.tsx` | `/technician/tasks` |
| guest | `app/(guest)/layout.tsx` | `/guest` (HMAC cookie) |

Staff layouts and `/mobile/housekeeping` use `getVerifiedProfile()` (MFA). `lib/supabase/middleware.ts` refreshes the session and enforces role paths. Homes: `lib/auth/roles.ts`. Sidebar: `lib/navigation.ts` (`ownerNavigation`, `managerNavigation`, `receptionistNavigation`, `technicianNavigation`).

Tenancy is **`hotel_id`**. Owners and assigned managers switch hotel; receptionists and technicians stay on one.

---

## Data flow

### Reads

```tsx
export default async function ComplaintsPage() {
  const complaints = await getComplaints()
  return <ComplaintsManager initial={complaints} />
}
```

Loaders in `lib/data/` use `createClient()` from `lib/supabase/server.ts` and rely on RLS.

### Writes

```typescript
'use server'

export async function exampleAction(input: unknown) {
  const staff = await requireVerifiedStaff({ roles: ['owner', 'manager'] })
  if (!staff.ok) return { success: false, error: staff.error }
  // Zod parse → mutate → revalidatePath
}
```

`createAdminClient()` (`lib/supabase/admin.ts`) is for trusted server work only (crons, tokens, bypassing RLS when the action already authorized the user). Never put the service role on `NEXT_PUBLIC_*`.

Core PMS CRUD is **not** REST. `/api/*` is health, crons, Paystack webhook, iCal, website ingest, and the access agent ([ADR 0005](docs/adr/0005-server-actions-not-rest.md)).

### Client

`'use client'` components take **initial data as props**. Refresh via Server Actions + `router.refresh()`, or Realtime.

---

## Add a feature (playbook)

**Full loop** (auth, money, schema, public APIs, guest sessions): write `docs/specs/YYYY-MM-name.md` first. **Short loop** (copy, layout, help): skip the spec.

1. **Spec / issue** — acceptance criteria a reviewer can tick.
2. **Schema** (if needed) — next numbered file in `supabase/migrations/`. Enable RLS; scope by `hotel_id` (or no policies + service role only). Add to the realtime publication if the UI should live-update. Run `npm run check:migrations`. Bump the ceiling in [docs/GO-LIVE.md](docs/GO-LIVE.md) and README.
3. **Types** — `types/index.ts` and regenerate or edit `lib/supabase/types.ts`.
4. **Validation** — Zod in `lib/validations.ts` or beside the action.
5. **Loader** — `lib/data/your-feature.ts` (RLS client).
6. **Action** — `app/actions/your-feature.ts` with `requireVerifiedStaff` + `revalidatePath`.
7. **Page** — under the correct role group. Add the href in `lib/navigation.ts` if it is a staff screen.
8. **Help + role guide** — `lib/help/topics/{role}.ts` and `docs/{role}-guide.md` in the same PR.
9. **Test** — Vitest for domain math and auth; Playwright only if the path is user-critical.
10. **PR** — use the template (loop, `hotel_id`, typecheck).

Do not add a second nav list, a mock data file, or a public REST resource for the same feature.

---

## Realtime

Supabase `postgres_changes`, not custom WebSockets. An **open tab** is required (not push).

| Provider | Used by | Role |
|----------|---------|------|
| `HotelRealtimeProvider` | Staff `AppShell` (`enableRealtime`) | Hotel-scoped tables → `router.refresh()` |
| Technician channel | Technician shell | Assigned complaints / housekeeping |
| Guest channels | Guest portal | Stay-scoped; do not rely on anon SELECT if RLS is staff-only |

Key files: `components/realtime/hotel-realtime.tsx`, `realtime-refresh-context.tsx`, migration `015_realtime_publication.sql`. Hook: `useRealtimeRefresh('complaints', callback)`.

---

## Notifications

`lib/notifications/send.ts` + outbox (`notification_outbox`, cron). SMS: Arkesel → Hubtel → Twilio (`lib/notifications/sms-provider.ts`). WhatsApp: Termii (optional; `/api/ready` fails if WhatsApp is requested without Termii). Email: Resend (verified domain in production). Dev without keys logs to the console.

---

## Complaints (live)

Log → manager assign → technician **starts** → mark complete → **guest sign-off** (if linked) → manager closes. Technician invoices are optional cost records. Rules: `lib/complaints/workflow.ts`, actions in `app/actions/complaints.ts`.

---

## Commands

```bash
npm run dev              # local (port 3000)
npm run lint
npm run typecheck        # app / lib / components (CI)
npm test                 # Vitest
npm run test:e2e         # Playwright
npm run check:migrations
npm run build
npm run seed             # never against production
```

---

## Environment

Copy `.env.example` → `.env.local`. Validation lives in `lib/env.ts` (`validateCoreEnv`, `validateProductionEnv`). `/api/ready` runs that check plus a `hotels` probe.

Required locally: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_APP_URL`.

Required in production: the above plus `MFA_OTP_SECRET`, `GUEST_SESSION_SECRET`, `CRON_SECRET`, and Arkesel **or** Resend (no sandbox `RESEND_FROM`). See [docs/GO-LIVE.md](docs/GO-LIVE.md).

---

## Conventions

- Kebab-case files; match nearby code.
- Server Components for fetches; `'use client'` only when needed.
- Scope by `hotel_id`. Never `organization_id` / `property_id`.
- Do not expose owner phones to technicians or guests (`lib/data/contacts.ts`).
- Money and tax are computed on the server.
- UI: elevation, not hard card outlines (`.cursor/rules/ui-elevation.mdc`).
- `sonner` toasts; do not add polling when Realtime already covers the table.

---

## Further reading

- [ARCHITECTURE.md](ARCHITECTURE.md) — diagrams
- [DEPLOYMENT.md](DEPLOYMENT.md) / [docs/GO-LIVE.md](docs/GO-LIVE.md) — production
- [SECURITY.md](SECURITY.md) — live controls vs design targets
- [CONTRIBUTING.md](CONTRIBUTING.md) — Git and how we use AI
