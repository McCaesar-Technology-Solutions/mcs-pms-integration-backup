# CP-A05.26 — Migration proposal (not applied)

These additive migrations are present on branch `feat/cp-a05-26-website-pricing-reconcile` for review. They were **not** applied to any database during this checkpoint.

## Required before production website quote enablement

| File | Purpose |
|---|---|
| `supabase/migrations/20261022000000_website_listing_map_category.sql` | `room_category_id` on `website_listing_maps` with hotel/category/room composite FKs |
| `supabase/migrations/20261112000000_website_enquiry_unallocated.sql` | `reservations.website_property_id` for unallocated inquiry rows |
| `supabase/migrations/20261112000001_allocate_room_on_transition.sql` | `transition_reservation_status(..., p_room_id)` so confirmation can allocate in one update |
| `supabase/migrations/20261112000002_transition_room_hotel_guard.sql` | Hotel/room identity guards on transition |

## Explicitly deferred

Reservation-group / multi-room allocation migrations from the older `025980f` line (`20261112000003`–`0007`) are **not** included. Quantity remains 1 for the initial website integration release.

## Application note

`100_annual_rates.sql` is already on the production pricing baseline and supplies `annual_rate` / `rate_type = 'annual'`. No additional annual schema is required for this checkpoint.
