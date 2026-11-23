-- Optional annual rate alongside nightly, weekly, and monthly.
-- Staff must set reservations.rate_type = 'annual'. Stay length never selects it.
-- Annual is a manager-set amount for one billing period (check-in through the same calendar date next year). It is not derived from nightly, weekly, or monthly rates and is not divided by 365.

SET lock_timeout = '15s';
SET deadlock_timeout = '1s';

LOCK TABLE room_categories, rooms, reservations IN ACCESS EXCLUSIVE MODE;

ALTER TABLE room_categories
  ADD COLUMN IF NOT EXISTS default_annual_rate numeric(10,2);

ALTER TABLE rooms
  ADD COLUMN IF NOT EXISTS annual_rate numeric(10,2);

ALTER TABLE reservations
  ADD COLUMN IF NOT EXISTS annual_rate numeric(10,2);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'room_categories_default_annual_rate_check'
  ) THEN
    ALTER TABLE room_categories
      ADD CONSTRAINT room_categories_default_annual_rate_check
      CHECK (default_annual_rate IS NULL OR default_annual_rate >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'rooms_annual_rate_check'
  ) THEN
    ALTER TABLE rooms
      ADD CONSTRAINT rooms_annual_rate_check
      CHECK (annual_rate IS NULL OR annual_rate >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'reservations_annual_rate_check'
  ) THEN
    ALTER TABLE reservations
      ADD CONSTRAINT reservations_annual_rate_check
      CHECK (annual_rate IS NULL OR annual_rate >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'reservations_annual_rate_when_selected_check'
  ) THEN
    ALTER TABLE reservations
      ADD CONSTRAINT reservations_annual_rate_when_selected_check
      CHECK (
        rate_type IS DISTINCT FROM 'annual'
        OR (annual_rate IS NOT NULL AND annual_rate > 0)
      );
  END IF;
END $$;

ALTER TABLE reservations DROP CONSTRAINT IF EXISTS reservations_rate_type_check;
ALTER TABLE reservations
  ADD CONSTRAINT reservations_rate_type_check
  CHECK (rate_type IN ('nightly', 'weekly', 'monthly', 'annual'));

COMMENT ON COLUMN reservations.rate_type IS
  'nightly = per night; weekly = weekly_rate / 7; monthly = monthly_rate / 30; annual = the configured annual amount for one calendar year from check-in. Annual is never chosen from stay length and is not prorated.';
