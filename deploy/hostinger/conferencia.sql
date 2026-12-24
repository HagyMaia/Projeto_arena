-- Contagem e soma de verificação por tabela, só leitura. Rode na origem e na cópia antes das migrations: as saídas devem ser iguais.
SET timezone = 'UTC';
SELECT format('SELECT %L, count(*), coalesce(md5(string_agg(md5(x::text), '''' ORDER BY id)), ''-'') FROM public.%I x', t, t)
FROM unnest(ARRAY['organizations','organization_members','users','venues','courts','operating_hours','court_blocks','bookings','payments','payment_event_logs',
  'venue_payment_accounts','plans','subscriptions','arena_requests','whatsapp_contacts']) t WHERE to_regclass('public.' || t) IS NOT NULL \gexec
