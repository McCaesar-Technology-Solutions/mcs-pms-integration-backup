# SPEC: Emergency checkout + gap stay

Status: Implemented  
Loop: Full  
ADRs: (none — stays within existing reservation lifecycle)

## Problem

Ops sometimes need to clear an in-house guest quickly and put a temporary person in the same room without the full desk checkout ceremony or an invisible “shadow” occupant.

## Locked decisions

| Topic | Decision |
|-------|----------|
| Departing money | **Walkout-like:** end stay without collecting balance. Invoice refreshed for the **full booked stay** (no unused-night credit/refund). Departure date → today when leaving early. |
| Fill-in money | Real stay at room **nightly rate**; stay invoice created at check-in **pending**. Payment deferred (no check-in minimum gate on this path). Collect at normal checkout. |
| Roles | **Owner and manager only** (not receptionist). |
| Access | Provision door access / portal PIN like a normal check-in; suppress welcome SMS (`quiet`). |
| Duration | Default **one night** (today → tomorrow). Staff may set check-out up to **7 nights** ahead. |
| Shape | One compound action: release departing stay, then create + check in gap stay on the same room. No untracked guest. |

## Constraints

- Tenancy remains `hotel_id`. No REST CRUD for core PMS domain.
- One occupying stay at a time; inventory via reservation date clash.
- Out of scope: soft-parking the original stay while someone else sleeps in the room; receptionist-run emergency; auto-refund of departing guest.

## Acceptance criteria

- [x] Spec locks money, roles, access, duration.
- [x] Channel `emergency_gap` allowed on `reservations.channel`.
- [x] Manager/owner can run emergency checkout with required gap guest (name, phone, check-out).
- [x] Departing stay ends as walkout + early-departure date rules; full bill retained; room freed then re-occupied by gap stay.
- [x] Gap stay appears on front desk / occupancy; welcome SMS suppressed; invoice pending.
- [x] Guides + Help updated in lockstep.

## Test plan

- Unit: channel maps / Zod schema for emergency input.
- Manual: manager emergency-checkouts an in-house stay into a gap guest; receptionist cannot; balance due remains on original invoice; room shows occupied by gap stay.
