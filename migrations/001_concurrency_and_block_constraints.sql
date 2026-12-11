-- =============================================================================
-- Migração 001: Prevenção Atômica de Concorrência e Bloqueios (PostgreSQL 16+)
-- =============================================================================
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- 1. Restrição de Exclusão Mútua para Reservas Ativas (PENDING / CONFIRMED)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'prevent_overlapping_active_bookings'
    ) THEN
        ALTER TABLE bookings
        ADD CONSTRAINT prevent_overlapping_active_bookings
        EXCLUDE USING gist (
            court_id WITH =,
            tstzrange(start_time, end_time, '[)') WITH &&
        ) WHERE (status IN ('PENDING', 'CONFIRMED'));
    END IF;
END $$;

-- 2. Restrição de Exclusão Mútua para Bloqueios Operacionais e Manutenção
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'prevent_overlapping_court_blocks'
    ) THEN
        ALTER TABLE court_blocks
        ADD CONSTRAINT prevent_overlapping_court_blocks
        EXCLUDE USING gist (
            court_id WITH =,
            tstzrange(start_time, end_time, '[)') WITH &&
        );
    END IF;
END $$;

-- 3. Índices adicionais para performance de consultas de concorrência e financeiro
CREATE INDEX IF NOT EXISTS idx_bookings_court_times 
ON bookings (court_id, start_time, end_time);

CREATE INDEX IF NOT EXISTS idx_court_blocks_court_times 
ON court_blocks (court_id, start_time, end_time);

CREATE INDEX IF NOT EXISTS idx_payments_status_venue 
ON payments (venue_id, status);
