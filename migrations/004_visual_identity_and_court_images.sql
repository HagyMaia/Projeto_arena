-- =============================================================================
-- Migração 004: Identidade Visual, Galeria, Imagens de Quadras e Modalidades
-- =============================================================================

-- 1. Suporte a múltiplas modalidades por quadra
ALTER TABLE courts ADD COLUMN IF NOT EXISTS sport_types TEXT DEFAULT 'FOOTBALL';

-- 2. Suporte a imagem principal na gestão de fotos de quadra
ALTER TABLE court_images ADD COLUMN IF NOT EXISTS is_primary BOOLEAN DEFAULT FALSE;

-- 3. Suporte a fuso horário configurado pela arena
ALTER TABLE venues ADD COLUMN IF NOT EXISTS timezone VARCHAR(50) DEFAULT 'America/Sao_Paulo';

-- 4. Persistência da modalidade escolhida no checkout para a reserva
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS sport_type VARCHAR(50);

-- 5. Índices de performance
CREATE INDEX IF NOT EXISTS idx_court_images_court_primary ON court_images (court_id, is_primary);
CREATE INDEX IF NOT EXISTS idx_bookings_sport_type ON bookings (sport_type);
