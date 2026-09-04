# SPEC: Manager property expenses

Status: Implemented  
Loop: Full  
ADRs: (tenancy via `hotel_id`; writes via server actions)

## Problem

Managers run daily ops including inventory and payroll drafts but cannot log or correct property expenses. Owners alone use `/owner/expenses`, so operating costs are delayed when the owner is offline.

## Constraints

- Tenancy remains `hotel_id` (active `profiles.hotel_id` for managers; owner portfolio for owners).
- Roles: `owner` and `manager` only. Receptionist and technician stay out.
- No new `/api` CRUD. Reads via `lib/data/*`; writes via `app/actions/*` + Zod.
- Out of scope: GRA exports, analytics, invoice refunds, receptionist expenses.

## Acceptance criteria

- [x] Managers can open `/manager/expenses`, list, create, and delete expenses for their active hotel.
- [x] Owners retain `/owner/expenses` with the same behaviour.
- [x] RLS allows `owner` and `manager` on matching `hotel_id`; other roles denied.
- [x] Managers may optionally record a purchase expense when receiving inventory stock.
- [x] Nav, role guides, FEATURES/docs matrix, and Help stay in lockstep.

## Test plan

- Unit / integration: migration count; expense summary; nav includes manager Expenses; help surfaces expenses for manager.
- Manual: manager create/delete on `/manager/expenses`; inventory receive with “record expense”; receptionist cannot open expenses; owner path unchanged.
