-- =============================================================================
-- Migração 003: Planos Comerciais Flexíveis e Contratos Personalizados V4
-- =============================================================================
-- Finalidade:
-- 1. Suporte a planos com mensalidade fixa e 0% de comissão por reserva.
-- 2. Suporte a modelo FLEX (R$ 0 mensalidade com comissão percentual ex.: 6%).
-- 3. Suporte a períodos de trial (carência), meses promocionais e taxas de setup.
-- 4. Suporte a contratos especiais e negociações diretas por organização/arena.
-- 5. Suporte a flexibilização do dia de vencimento e limites de quadras customizados.

-- 1. Colunas adicionais na tabela de planos (plans)
ALTER TABLE plans ADD COLUMN IF NOT EXISTS description VARCHAR(255);
ALTER TABLE plans ADD COLUMN IF NOT EXISTS commercial_modality VARCHAR(30) DEFAULT 'FIXED';
ALTER TABLE plans ADD COLUMN IF NOT EXISTS setup_fee NUMERIC(10, 2) DEFAULT 0.00;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS trial_days INTEGER DEFAULT 14;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS promo_months INTEGER DEFAULT 0;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS features TEXT;

-- 2. Colunas adicionais na tabela de assinaturas (subscriptions) para contratos personalizados
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS is_custom_contract BOOLEAN DEFAULT FALSE;
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS custom_monthly_price NUMERIC(10, 2);
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS custom_commission_percentage NUMERIC(5, 2);
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS custom_max_courts INTEGER;
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS setup_fee NUMERIC(10, 2) DEFAULT 0.00;
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS trial_end_date TIMESTAMP WITH TIME ZONE;
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS due_day INTEGER DEFAULT 10;

-- 3. Índices de suporte
CREATE INDEX IF NOT EXISTS idx_plans_tier_active ON plans (tier, is_active);
CREATE INDEX IF NOT EXISTS idx_subscriptions_custom ON subscriptions (is_custom_contract, status);
