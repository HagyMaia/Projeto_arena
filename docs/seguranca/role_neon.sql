-- Rode no SQL Editor do Neon, no banco da produção. Troque a senha por uma nova, só com letras e números
-- (gere com: openssl rand -hex 32). Não altera nenhum dado e não afeta a API atual.
CREATE ROLE arenago_app LOGIN NOCREATEDB NOCREATEROLE PASSWORD 'TROQUE_AQUI';
GRANT USAGE ON SCHEMA public TO arenago_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO arenago_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO arenago_app;
