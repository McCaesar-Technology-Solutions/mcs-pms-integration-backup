-- Phase 1: category integrity for website listing maps.
-- Additive only. room_category_id stays nullable so existing maps remain valid.
-- Enquiry ingest, approval, and occupancy push are unchanged.
--
-- Composite foreign keys, not a map-only trigger:
-- a BEFORE trigger on website_listing_maps sees a snapshot of rooms and
-- room_categories and does not keep that snapshot true if those rows change
-- later. Postgres foreign keys take FOR KEY SHARE on the referenced row and
-- recheck on update/delete (NO ACTION). That rejects moving a mapped room to
-- another hotel or category, and rejects moving a mapped category to another
-- hotel, in the same way it rejects a bad insert.
--
-- MATCH SIMPLE: if any column of a composite key is null, that foreign key is
-- not checked. Legacy rows with room_category_id null still pass the category
-- key. They still pass the room key when room_id is set, because that key is
-- (room_id, hotel_id) and both are non-null.
-- ON DELETE SET NULL (room_id) keeps the existing rooms FK behavior: deleting
-- a room clears room_id and leaves hotel_id and room_category_id in place.
-- Requires PostgreSQL 15+ for the column-specific SET NULL list.

ALTER TABLE room_categories
  ADD CONSTRAINT room_categories_id_hotel_key UNIQUE (id, hotel_id);

ALTER TABLE rooms
  ADD CONSTRAINT rooms_id_hotel_key UNIQUE (id, hotel_id);

ALTER TABLE rooms
  ADD CONSTRAINT rooms_id_hotel_category_key UNIQUE (id, hotel_id, category_id);

ALTER TABLE website_listing_maps
  ADD COLUMN room_category_id uuid;

COMMENT ON COLUMN website_listing_maps.room_category_id IS
  'Optional PMS room category for this website listing. Null preserves a legacy hotel-or-room map. When set, the category must belong to hotel_id.';

ALTER TABLE website_listing_maps
  ADD CONSTRAINT website_listing_maps_category_hotel_fk
  FOREIGN KEY (room_category_id, hotel_id)
  REFERENCES room_categories (id, hotel_id);

ALTER TABLE website_listing_maps
  ADD CONSTRAINT website_listing_maps_room_hotel_fk
  FOREIGN KEY (room_id, hotel_id)
  REFERENCES rooms (id, hotel_id)
  ON DELETE SET NULL (room_id);

ALTER TABLE website_listing_maps
  ADD CONSTRAINT website_listing_maps_room_category_fk
  FOREIGN KEY (room_id, hotel_id, room_category_id)
  REFERENCES rooms (id, hotel_id, category_id)
  ON DELETE SET NULL (room_id);

CREATE INDEX idx_website_listing_maps_category
  ON website_listing_maps (room_category_id)
  WHERE room_category_id IS NOT NULL;

COMMENT ON TABLE website_listing_maps IS
  'Links a public website property UUID to this PMS hotel, an optional room category, and an optional room in that category.';
