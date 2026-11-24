-- Unallocated website enquiries: record the listing so approval can allocate
-- a physical room later. Existing rows stay null; nothing is reclassified.
-- inquiry + null room_id is already excluded from reservations_no_double_booking.

ALTER TABLE reservations
  ADD COLUMN IF NOT EXISTS website_property_id uuid;

CREATE INDEX IF NOT EXISTS idx_reservations_website_property
  ON reservations (website_property_id)
  WHERE website_property_id IS NOT NULL;

COMMENT ON COLUMN reservations.website_property_id IS
  'Website listing UUID for an unallocated enquiry. Room assignment happens at confirmation.';
