-- Rollback da migração 007. Recusa quando já existe fatura ou aceite registrado: apagá-los destruiria
-- prova contratual e histórico financeiro. Nesse caso, volte apenas a API (as colunas são compatíveis).
DO $$
BEGIN
  IF to_regclass('subscription_invoices') IS NULL THEN
    RAISE NOTICE 'Migração 007 não aplicada: nada a desfazer.';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM subscription_invoices) OR EXISTS (SELECT 1 FROM subscription_contracts WHERE accepted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'Há faturas ou aceites registrados: volte apenas a API, sem desfazer a 007.';
  END IF;
  DROP TABLE subscription_notices;
  DROP TABLE subscription_invoices;
  ALTER TABLE subscription_contracts DROP COLUMN terms_sha256, DROP COLUMN accepted_by_name, DROP COLUMN accepted_by_email,
    DROP COLUMN accepted_ip, DROP COLUMN previous_end_reason;
  ALTER TABLE subscriptions DROP COLUMN suspended_at, DROP COLUMN mp_preapproval_id, DROP COLUMN recurring_status;
  ALTER TABLE plans DROP COLUMN sale_starts_on, DROP COLUMN sale_ends_on;
END $$;
