# Feature specs

Specs are the source of intent for the **full loop** (auth, money, schema, public APIs, guest sessions).

1. Copy [TEMPLATE.md](TEMPLATE.md) to `docs/specs/YYYY-MM-short-name.md`.
2. Fill constraints and acceptance criteria before writing code.
3. Link the spec from the GitHub issue and the PR.
4. Mark the spec `Implemented` when the PR merges.

Short-loop work (copy, layout, help) does not need a spec file.

Demo isolation, persona cookies, and the fixture adapter are full-loop: [2026-09-demo-adapter.md](2026-09-demo-adapter.md) (ADR 0007, **Implemented**).

PostgREST session gate (MFA at the database, then money writes): [2026-09-postgrest-session-gate.md](2026-09-postgrest-session-gate.md) (ADR 0001, 0005, **In progress**).

Paystack stays dark until the enablement checklist is signed: [2026-09-paystack-enablement.md](2026-09-paystack-enablement.md) (ADR 0003, **In progress**).

Operator close (recovery note, ready check, restore and GRA sign-offs): [2026-09-operator-close.md](2026-09-operator-close.md) (ADR 0001, **In progress**).

Receptionist invoice visibility (latest issued invoice only): [2026-09-receptionist-latest-invoice.md](2026-09-receptionist-latest-invoice.md) (ADR 0001, 0005, **In progress**).

Early check-in pulls the stay start to hotel today and charges the extra nights: [2026-10-early-check-in.md](2026-10-early-check-in.md) (**Implemented**).

Late check-in pulls the stay start to hotel today and drops missed nights: [2026-10-late-check-in.md](2026-10-late-check-in.md) (**Implemented**).

Managers and owners can correct an invoice’s name, due date, and VAT/GRA flag: [2026-10-invoice-corrections.md](2026-10-invoice-corrections.md) (**Implemented**).

