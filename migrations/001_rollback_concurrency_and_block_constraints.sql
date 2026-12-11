-- =============================================================================
-- Rollback 001: Reversão da Prevenção de Concorrência e Bloqueios
-- =============================================================================
ALTER TABLE bookings DROP CONSTRAINT IF EXISTS prevent_overlapping_active_bookings;
ALTER TABLE court_blocks DROP CONSTRAINT IF EXISTS prevent_overlapping_court_blocks;

DROP INDEX IF EXISTS idx_bookings_court_times;
DROP INDEX IF EXISTS idx_court_blocks_court_times;
DROP INDEX IF EXISTS idx_payments_status_venue;
