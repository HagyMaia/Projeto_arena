-- =============================================================================
-- Migração 006: catálogo de cinco planos, condições contratadas e fidelidade com aceite
-- =============================================================================
-- Aplicar depois da 005 e ANTES do deploy da versão que a exige. Pode ser repetida.
-- Assinaturas existentes mantêm plano, mensalidade, comissão, limite e histórico: as condições atuais são
-- copiadas para contracted_* antes de o catálogo mudar. Nenhuma assinatura é migrada, nada é apagado.

ALTER TABLE plans ADD COLUMN IF NOT EXISTS commitment_months INTEGER NOT NULL DEFAULT 0;
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS contracted_monthly_price NUMERIC(10, 2);
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS contracted_commission_percentage NUMERIC(5, 2);
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS contracted_max_courts INTEGER;
ALTER TABLE arena_requests ADD COLUMN IF NOT EXISTS requested_plan_tier VARCHAR(50);

CREATE TABLE IF NOT EXISTS subscription_contracts (
  id VARCHAR(36) PRIMARY KEY,
  organization_id VARCHAR(36) NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  subscription_id VARCHAR(36) NOT NULL REFERENCES subscriptions(id) ON DELETE RESTRICT,
  status VARCHAR(20) NOT NULL,
  plan_tier VARCHAR(50) NOT NULL,
  plan_name VARCHAR(100) NOT NULL,
  monthly_price NUMERIC(10, 2) NOT NULL,
  commission_percentage NUMERIC(5, 2) NOT NULL,
  max_courts INTEGER NOT NULL,
  trial_days INTEGER NOT NULL DEFAULT 0,
  commitment_months INTEGER NOT NULL DEFAULT 0,
  terms_version VARCHAR(40),
  terms_text TEXT,
  accepted_at TIMESTAMP WITH TIME ZONE,
  accepted_by_user_id VARCHAR(36),
  commitment_start TIMESTAMP WITH TIME ZONE,
  commitment_end TIMESTAMP WITH TIME ZONE,
  ended_at TIMESTAMP WITH TIME ZONE,
  ended_by_user_id VARCHAR(36),
  end_reason VARCHAR(30),
  termination_estimate NUMERIC(10, 2),
  created_by_user_id VARCHAR(36),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_contract_pending ON subscription_contracts (subscription_id) WHERE status = 'PENDING';
CREATE UNIQUE INDEX IF NOT EXISTS uq_contract_active ON subscription_contracts (subscription_id) WHERE status = 'ACTIVE';

-- 1. Congela as condições de quem já assina, com os valores vigentes antes da mudança do catálogo.
UPDATE subscriptions s SET
  contracted_monthly_price = CASE WHEN s.is_custom_contract AND s.custom_monthly_price IS NOT NULL THEN p.monthly_price ELSE s.mrr_amount END,
  contracted_commission_percentage = p.commission_percentage,
  contracted_max_courts = p.max_courts
FROM plans p WHERE p.id = s.plan_id AND s.contracted_commission_percentage IS NULL;

-- 2. Atualiza o catálogo uma única vez. A cópia anterior serve ao rollback e impede que uma repetição
--    desfaça ajustes feitos depois pelo SuperAdmin.
DO $$
BEGIN
  IF to_regclass('public.plans_backup_006') IS NULL THEN
    CREATE TABLE plans_backup_006 AS SELECT * FROM plans;
    INSERT INTO plans (id, tier, name, description, commercial_modality, monthly_price, commission_percentage, max_courts,
                       setup_fee, trial_days, promo_months, commitment_months, features, is_active)
    VALUES
      (gen_random_uuid()::text, 'FLEX', 'Flex', 'Sem mensalidade, com 6% de comissão ArenaGo por reserva.', 'COMMISSION', 0.00, 6.00, 999, 0, 0, 0, 0, 'Quadras ilimitadas,6% de comissão ArenaGo,Sem fidelidade', TRUE),
      (gen_random_uuid()::text, 'START', 'Start', 'Para arenas com até 2 quadras, sem comissão ArenaGo.', 'FIXED', 99.90, 0.00, 2, 0, 14, 0, 0, 'Até 2 quadras,Sem comissão ArenaGo,Sem fidelidade', TRUE),
      (gen_random_uuid()::text, 'PRO', 'Pro', 'Para arenas com até 5 quadras, sem comissão ArenaGo.', 'FIXED', 199.90, 0.00, 5, 0, 14, 0, 0, 'Até 5 quadras,Sem comissão ArenaGo,Sem fidelidade', TRUE),
      (gen_random_uuid()::text, 'PREMIUM', 'Premium', 'Quadras ilimitadas, sem comissão ArenaGo.', 'FIXED', 299.90, 0.00, 999, 0, 14, 0, 0, 'Quadras ilimitadas,Sem comissão ArenaGo,Sem fidelidade', TRUE),
      (gen_random_uuid()::text, 'FUNDADOR', 'Fundador', 'Oferta de lançamento: mesmos recursos do Pro, com fidelidade de 12 meses.', 'FIXED', 159.90, 0.00, 5, 0, 30, 0, 12, 'Até 5 quadras,Mesmos recursos do Pro,Sem comissão ArenaGo,Fidelidade de 12 meses', TRUE)
    ON CONFLICT (tier) DO UPDATE SET
      name = EXCLUDED.name, description = EXCLUDED.description, commercial_modality = EXCLUDED.commercial_modality,
      monthly_price = EXCLUDED.monthly_price, commission_percentage = EXCLUDED.commission_percentage,
      max_courts = EXCLUDED.max_courts, setup_fee = EXCLUDED.setup_fee, trial_days = EXCLUDED.trial_days,
      promo_months = EXCLUDED.promo_months, commitment_months = EXCLUDED.commitment_months,
      features = EXCLUDED.features, is_active = TRUE;
    -- Fora das novas contratações. Quem já assina continua no mesmo plano.
    UPDATE plans SET is_active = FALSE WHERE tier IN ('STARTER', 'BUSINESS', 'ENTERPRISE');
  END IF;
END $$;
