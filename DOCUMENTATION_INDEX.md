# MOJO APARTMENTS — Documentation Index

Quick map of all documentation. **Last updated:** 26 September 2026.

---

## Start here

| Document | Audience | Purpose |
|----------|----------|---------|
| [README.md](README.md) | Everyone | Project overview, quick start, current status |
| [USER_GUIDE.md](USER_GUIDE.md) | End users | Index to role-specific guides |

---

## User guides (by role)

| Guide | File |
|-------|------|
| Owner | [docs/owner-guide.md](docs/owner-guide.md) |
| Manager | [docs/manager-guide.md](docs/manager-guide.md) |
| Receptionist | [docs/receptionist-guide.md](docs/receptionist-guide.md) |
| Technician | [docs/technician-guide.md](docs/technician-guide.md) |
| Guest | [docs/guest-guide.md](docs/guest-guide.md) |

In-app: the **Help** bubble shows the same topics for the signed-in role.

---

## Technical docs

| Document | Purpose |
|----------|---------|
| [DEVELOPER_GUIDE.md](DEVELOPER_GUIDE.md) | Code structure, Server Actions, Realtime |
| [ARCHITECTURE.md](ARCHITECTURE.md) | System design, data model, integrations |
| [DEPLOYMENT.md](DEPLOYMENT.md) | Vercel, Supabase, migrations, env vars |
| [SECURITY.md](SECURITY.md) | RLS, roles, compliance |
| [FEATURES.md](FEATURES.md) | Product features (current product first) |
| [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) | Colors, typography, components |
| [TROUBLESHOOTING.md](TROUBLESHOOTING.md) | Build errors, migrations, realtime FAQ |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Git workflow, PRs, how we use AI |
| [AGENTS.md](AGENTS.md) | Constitution for humans and coding agents |
| [docs/adr/README.md](docs/adr/README.md) | Architecture decision records |
| [docs/specs/README.md](docs/specs/README.md) | Feature spec template (full loop) |
| [docs/DEMO.md](docs/DEMO.md) | Roomtral demo operator runbook |
| [docs/specs/2026-09-demo-adapter.md](docs/specs/2026-09-demo-adapter.md) | Demo backend adapter (Implemented) |
| [docs/access-control.md](docs/access-control.md) | Hikvision agent, doors, attendance |
| [docs/airbnb-sync.md](docs/airbnb-sync.md) | Airbnb iCal import/export |
| [CHANGELOG.md](CHANGELOG.md) | Release notes; tag `main` to match |

---

## Find what you need

| I want to… | Read |
|------------|------|
| Run the app locally | [README.md](README.md) |
| Set up Supabase + migrations | [DEPLOYMENT.md](DEPLOYMENT.md) |
| Understand roles and routes | [ARCHITECTURE.md](ARCHITECTURE.md), [SECURITY.md](SECURITY.md) |
| Train staff | [USER_GUIDE.md](USER_GUIDE.md) → role guides |
| Front desk payments / invoices | [docs/receptionist-guide.md](docs/receptionist-guide.md) |
| Tax rates, GRA, discounts | [docs/owner-guide.md](docs/owner-guide.md) |
| Access control / door PINs | [docs/access-control.md](docs/access-control.md) |
| Add a feature | [DEVELOPER_GUIDE.md](DEVELOPER_GUIDE.md), [docs/specs/README.md](docs/specs/README.md) |
| Why we chose X | [docs/adr/README.md](docs/adr/README.md) |
| Run / ship the investor demo | [docs/DEMO.md](docs/DEMO.md), [ADR 0007](docs/adr/0007-demo-as-backend-adapter.md) |
| Fix `db push` / realtime | [TROUBLESHOOTING.md](TROUBLESHOOTING.md) |

---

## Reading order

**Property manager:** USER_GUIDE → manager-guide → TROUBLESHOOTING FAQ

**Front desk:** USER_GUIDE → receptionist-guide

**Developer:** README → [AGENTS.md](AGENTS.md) → [DEVELOPER_GUIDE.md](DEVELOPER_GUIDE.md) → [docs/adr/README.md](docs/adr/README.md) → ARCHITECTURE → DEPLOYMENT

**DevOps:** DEPLOYMENT → SECURITY → TROUBLESHOOTING

---

## Maintenance

When shipping features that change behavior or setup:

1. Update the relevant role guide in `docs/`.
2. Update in-app help in `lib/help/topics/`.
3. Update README “Current state” table if major.
4. Add migrations to the DEPLOYMENT range table and bump GO-LIVE / README to the new ceiling.
5. Bump “Last updated” in this file.
