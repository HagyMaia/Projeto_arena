-- Rollback 004
DROP INDEX IF EXISTS idx_bookings_sport_type;
DROP INDEX IF EXISTS idx_court_images_court_primary;
ALTER TABLE bookings DROP COLUMN IF EXISTS sport_type;
ALTER TABLE venues DROP COLUMN IF EXISTS timezone;
ALTER TABLE court_images DROP COLUMN IF EXISTS is_primary;
ALTER TABLE courts DROP COLUMN IF EXISTS sport_types;
