-- =============================================================================
-- Migração 007: janela de venda, comprovante de aceite, faturas de mensalidade e avisos
-- =============================================================================
-- Aplicar depois da 006 e ANTES do deploy. Pode ser repetida. Só acrescenta colunas e tabelas:
-- nenhuma assinatura existente muda, e só quem aceitar o contrato online passa a receber faturas.

ALTER TABLE plans ADD COLUMN IF NOT EXISTS sale_starts_on DATE;
ALTER TABLE plans ADD COLUMN IF NOT EXISTS sale_ends_on DATE;
UPDATE plans SET sale_starts_on = DATE '2027-01-01', sale_ends_on = DATE '2027-06-30'
  WHERE tier = 'FUNDADOR' AND sale_starts_on IS NULL AND sale_ends_on IS NULL;

ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS mp_preapproval_id VARCHAR(100);
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS recurring_status VARCHAR(30);

ALTER TABLE subscription_contracts ADD COLUMN IF NOT EXISTS terms_sha256 VARCHAR(64);
ALTER TABLE subscription_contracts ADD COLUMN IF NOT EXISTS accepted_by_name VARCHAR(255);
ALTER TABLE subscription_contracts ADD COLUMN IF NOT EXISTS accepted_by_email VARCHAR(255);
ALTER TABLE subscription_contracts ADD COLUMN IF NOT EXISTS accepted_ip VARCHAR(50);
ALTER TABLE subscription_contracts ADD COLUMN IF NOT EXISTS previous_end_reason VARCHAR(30);

CREATE TABLE IF NOT EXISTS subscription_invoices (
  id VARCHAR(36) PRIMARY KEY,
  organization_id VARCHAR(36) NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  subscription_id VARCHAR(36) NOT NULL REFERENCES subscriptions(id) ON DELETE RESTRICT,
  contract_id VARCHAR(36) NOT NULL REFERENCES subscription_contracts(id) ON DELETE RESTRICT,
  plan_name VARCHAR(100) NOT NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  due_date DATE NOT NULL,
  amount NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  status VARCHAR(20) NOT NULL,
  paid_at TIMESTAMP WITH TIME ZONE,
  payment_method VARCHAR(30),
  mp_payment_id VARCHAR(100),
  pix_code TEXT,
  pix_qr_code TEXT,
  pix_expires_at TIMESTAMP WITH TIME ZONE,
  attempts INTEGER NOT NULL DEFAULT 0,
  note VARCHAR(500),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_invoice_period ON subscription_invoices (subscription_id, period_start) WHERE status <> 'CANCELLED';
CREATE UNIQUE INDEX IF NOT EXISTS uq_invoice_payment ON subscription_invoices (mp_payment_id) WHERE status = 'PAID';
CREATE INDEX IF NOT EXISTS ix_invoice_status_due ON subscription_invoices (status, due_date);

CREATE TABLE IF NOT EXISTS subscription_notices (
  id VARCHAR(36) PRIMARY KEY,
  subject_id VARCHAR(36) NOT NULL,
  kind VARCHAR(30) NOT NULL,
  recipient VARCHAR(255) NOT NULL,
  status VARCHAR(20) NOT NULL,
  attempted_at TIMESTAMP WITH TIME ZONE NOT NULL,
  sent_at TIMESTAMP WITH TIME ZONE,
  CONSTRAINT uq_notice UNIQUE (subject_id, kind, recipient)
);
