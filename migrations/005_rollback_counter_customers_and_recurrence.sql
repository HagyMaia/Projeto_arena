-- Rollback da migração 005. Exporte customer_name/customer_phone antes: os dados são perdidos.
DROP INDEX IF EXISTS idx_bookings_recurrence;
ALTER TABLE bookings DROP COLUMN IF EXISTS recurrence_id;
ALTER TABLE bookings DROP COLUMN IF EXISTS customer_phone;
ALTER TABLE bookings DROP COLUMN IF EXISTS customer_name;
