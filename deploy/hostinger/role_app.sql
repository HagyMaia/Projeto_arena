-- Role exclusiva da API: lê e grava dados, sem superusuário, sem DDL e sem acesso a outros bancos.
-- Executada por arenago.sh, que define :senha pela entrada padrão. Pode ser repetida.
SELECT 'CREATE ROLE arenago_app' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'arenago_app') \gexec
ALTER ROLE arenago_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT
  CONNECTION LIMIT 30 PASSWORD :'senha';
ALTER ROLE arenago_app SET statement_timeout = '30s';
ALTER ROLE arenago_app SET idle_in_transaction_session_timeout = '120s';
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database()) \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO arenago_app', current_database()) \gexec
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO arenago_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO arenago_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO arenago_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO arenago_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO arenago_app;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner WHERE r.rolname = 'arenago_app')
     OR EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.member WHERE r.rolname = 'arenago_app')
     OR has_schema_privilege('arenago_app', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'arenago_app é dona de objetos, pertence a outra role ou pode criar tabelas: corrija antes de continuar';
  END IF;
END $$;
