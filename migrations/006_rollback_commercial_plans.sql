-- Rollback da migração 006. Devolve o catálogo anterior e remove as colunas novas.
-- Recusa quando alguma assinatura já foi contratada, trocada ou aceita na versão nova: desfazer mudaria um
-- contrato em vigor. Nesse caso, volte apenas a API (as colunas são compatíveis com a versão anterior).
DO $$
BEGIN
  IF to_regclass('public.plans_backup_006') IS NULL THEN
    RAISE NOTICE 'Migração 006 não aplicada: nada a desfazer.';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM subscription_contracts) THEN
    RAISE EXCEPTION 'Há contratos registrados após a 006: exporte subscription_contracts e trate-os antes do rollback.';
  END IF;
  UPDATE plans p SET name = b.name, description = b.description, commercial_modality = b.commercial_modality,
    monthly_price = b.monthly_price, commission_percentage = b.commission_percentage, max_courts = b.max_courts,
    setup_fee = b.setup_fee, trial_days = b.trial_days, promo_months = b.promo_months, features = b.features, is_active = b.is_active
  FROM plans_backup_006 b WHERE b.id = p.id;
  DELETE FROM plans p WHERE NOT EXISTS (SELECT 1 FROM plans_backup_006 b WHERE b.id = p.id)
    AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.plan_id = p.id);
  DROP TABLE plans_backup_006;
  DROP TABLE subscription_contracts;
  ALTER TABLE arena_requests DROP COLUMN requested_plan_tier;
  ALTER TABLE subscriptions DROP COLUMN contracted_max_courts, DROP COLUMN contracted_commission_percentage, DROP COLUMN contracted_monthly_price;
  ALTER TABLE plans DROP COLUMN commitment_months;
END $$;
