-- =============================================================================
-- Migração 002: Índices de Reconciliação Financeira, Auditoria e Horários Dinâmicos
-- =============================================================================
-- Finalidade:
-- 1. Otimizar reconciliação de pagamentos tardios e status PENDING_RECONCILIATION.
-- 2. Acelerar verificações de idempotência de webhooks do Mercado Pago.
-- 3. Acelerar consultas de horários de funcionamento dinâmicos por dia da semana.
-- 4. Otimizar relatórios e fluxo de caixa do gestor por status de pagamento.

-- 1. Índice para consultas financeiras por status de pagamento e data
CREATE INDEX IF NOT EXISTS idx_payments_status_created
ON payments (status, created_at DESC);

-- 2. Índice para identificação rápida de transações no gateway (mp_payment_id)
CREATE INDEX IF NOT EXISTS idx_payments_mp_payment_id
ON payments (mp_payment_id);

-- 3. Índice para rastreabilidade e idempotência de logs de eventos e webhooks
CREATE INDEX IF NOT EXISTS idx_payment_event_logs_provider_event
ON payment_event_logs (provider_event_id, event_type);

CREATE INDEX IF NOT EXISTS idx_payment_event_logs_payment_id
ON payment_event_logs (payment_id, created_at DESC);

-- 4. Índice para busca de horários de funcionamento por arena e dia da semana
CREATE INDEX IF NOT EXISTS idx_operating_hours_venue_dow
ON operating_hours (venue_id, day_of_week);

-- 5. Índice composto para concorrência de reservas e checagem de expiração com SKIP LOCKED
CREATE INDEX IF NOT EXISTS idx_bookings_pending_expiration
ON bookings (status, expires_at)
WHERE status = 'PENDING';
