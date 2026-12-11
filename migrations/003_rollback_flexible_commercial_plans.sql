-- =============================================================================
-- Rollback da Migração 003: Planos Comerciais Flexíveis e Contratos Personalizados V4
-- =============================================================================

DROP INDEX IF EXISTS idx_subscriptions_custom;
DROP INDEX IF EXISTS idx_plans_tier_active;

ALTER TABLE subscriptions DROP COLUMN IF EXISTS due_day;
ALTER TABLE subscriptions DROP COLUMN IF EXISTS trial_end_date;
ALTER TABLE subscriptions DROP COLUMN IF EXISTS setup_fee;
ALTER TABLE subscriptions DROP COLUMN IF EXISTS custom_max_courts;
ALTER TABLE subscriptions DROP COLUMN IF EXISTS custom_commission_percentage;
ALTER TABLE subscriptions DROP COLUMN IF EXISTS custom_monthly_price;
ALTER TABLE subscriptions DROP COLUMN IF EXISTS is_custom_contract;

ALTER TABLE plans DROP COLUMN IF EXISTS features;
ALTER TABLE plans DROP COLUMN IF EXISTS promo_months;
ALTER TABLE plans DROP COLUMN IF EXISTS trial_days;
ALTER TABLE plans DROP COLUMN IF EXISTS setup_fee;
ALTER TABLE plans DROP COLUMN IF EXISTS commercial_modality;
ALTER TABLE plans DROP COLUMN IF EXISTS description;
