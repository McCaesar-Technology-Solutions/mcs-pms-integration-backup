-- 088: allow emergency_gap reservation channel for temporary fill-in stays
ALTER TABLE reservations DROP CONSTRAINT IF EXISTS reservations_channel_check;

ALTER TABLE reservations
  ADD CONSTRAINT reservations_channel_check
  CHECK (channel IS NULL OR channel IN (
    'airbnb',
    'booking_com',
    'direct',
    'walk_in',
    'other',
    'emergency_gap'
  ));
