# Architecture decision records

Standing **why** for this PMS. New irreversible choices get the next number. Do not rewrite history — add a superseding ADR.

| ADR | Decision |
|-----|----------|
| [0001](0001-hotel-id-tenancy.md) | Tenancy is `hotel_id` |
| [0002](0002-guest-hmac-sessions.md) | Guests are HMAC cookies, not Supabase Auth |
| [0003](0003-desk-payments-default.md) | Desk payments default; Paystack behind a flag |
| [0004](0004-reservation-lifecycle-v2.md) | Lifecycle v2 + crons |
| [0005](0005-server-actions-not-rest.md) | Server Actions for PMS CRUD |
| [0006](0006-on-site-access-agent.md) | Hikvision via on-site agent |
| [0007](0007-demo-as-backend-adapter.md) | Demo is a backend adapter (one PMS, two deploys; no shell fork) |

Template: problem, decision, consequences. One decision per file.
