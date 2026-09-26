# Feature specs

Specs are the source of intent for the **full loop** (auth, money, schema, public APIs, guest sessions).

1. Copy [TEMPLATE.md](TEMPLATE.md) to `docs/specs/YYYY-MM-short-name.md`.
2. Fill constraints and acceptance criteria before writing code.
3. Link the spec from the GitHub issue and the PR.
4. Mark the spec `Implemented` when the PR merges.

Short-loop work (copy, layout, help) does not need a spec file.

Demo isolation, persona cookies, and the fixture adapter are full-loop: [2026-09-demo-adapter.md](2026-09-demo-adapter.md) (ADR 0007, **Implemented**).
