# ADR 0001 — Tenancy is `hotel_id`

## Status

Accepted

## Context

The product is a dedicated hospitality PMS. Owners can run several properties; managers may be assigned to more than one; receptionists and technicians work one hotel at a time.

## Decision

Every operational row is scoped by `hotel_id`. RLS helpers (`auth_hotel_id()`, assignments) use the **active** hotel on the staff profile. Owners and assigned managers switch `profiles.hotel_id`. Do not introduce `organization_id` or `property_id` as the row-scope key.

## Consequences

Queries, policies, and PR checklists must say `hotel_id`. SaaS-style org tables may exist as scaffolding but are not the live tenancy model.
