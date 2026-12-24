-- =============================================================================
-- Migração 005: Cliente de balcão e séries recorrentes (V6)
-- =============================================================================
-- Aditiva e compatível com a versão anterior da API: apenas colunas opcionais.
-- DEVE ser aplicada ANTES do deploy da V6 (a API passa a ler estas colunas).

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS customer_name VARCHAR(255);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS customer_phone VARCHAR(30);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS recurrence_id VARCHAR(36);

CREATE INDEX IF NOT EXISTS idx_bookings_recurrence ON bookings (recurrence_id) WHERE recurrence_id IS NOT NULL;
