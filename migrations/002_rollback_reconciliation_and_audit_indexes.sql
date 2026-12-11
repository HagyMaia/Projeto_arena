-- =============================================================================
-- Rollback 002: Reversão dos Índices de Reconciliação, Auditoria e Horários
-- =============================================================================

DROP INDEX IF EXISTS idx_bookings_pending_expiration;
DROP INDEX IF EXISTS idx_operating_hours_venue_dow;
DROP INDEX IF EXISTS idx_payment_event_logs_payment_id;
DROP INDEX IF EXISTS idx_payment_event_logs_provider_event;
DROP INDEX IF EXISTS idx_payments_mp_payment_id;
DROP INDEX IF EXISTS idx_payments_status_created;
