-- 036 added these; some production DBs never received that ALTER.
ALTER TABLE guests
  ADD COLUMN IF NOT EXISTS guest_photo_path text,
  ADD COLUMN IF NOT EXISTS guest_photo_mime text;
