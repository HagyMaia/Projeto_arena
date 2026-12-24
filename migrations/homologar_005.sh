#!/usr/bin/env bash
# Homologa backup, migration 005 e rollback em um PostgreSQL local descartável. Nunca aponta para produção.
#   ./homologar_005.sh BANCO_DE_ORIGEM [CONTAINER]
# A origem deve estar no esquema anterior (001 a 004). Ela não é alterada: tudo ocorre em uma cópia restaurada.
set -euo pipefail
exec </dev/null
SRC=$1; C=${2:-arenago-v6-test}; COPY=${SRC}_copia
cd "$(dirname "$0")"
q(){ docker exec -i "$C" psql -U t -v ON_ERROR_STOP=1 -qAt -d "$1" "${@:2}"; }
soma(){ # contagem e hash por tabela em uma só consulta, ignorando as colunas da 005
  q "$1" <<'SQL'
SELECT tablename, (xpath('/row/r/text()', query_to_xml(format(
  $f$SELECT count(*) || ' ' || md5(coalesce(string_agg(h, '' ORDER BY h), '')) AS r FROM
     (SELECT md5((to_jsonb(x) - 'customer_name' - 'customer_phone' - 'recurrence_id')::text) h FROM %I x) s$f$, tablename), false, true, '')))[1]
FROM pg_tables WHERE schemaname = 'public' ORDER BY 1;
SQL
}
# O pg_restore reescreve casts equivalentes (varchar[]::text[]); a comparação ignora apenas isso.
esquema(){ docker exec "$C" pg_dump -U t -s --no-owner "$1" | grep -vE '^(--|\\|SET|SELECT|$)' | sed -E 's/::(text|character varying)(\[\])?//g; s/[()]//g'; }
antes=$(soma "$SRC"); esq=$(esquema "$SRC")
q postgres -c "DROP DATABASE IF EXISTS $COPY" -c "CREATE DATABASE $COPY"
docker exec "$C" sh -c "pg_dump -U t -Fc $SRC > /tmp/b.dump && pg_restore -l /tmp/b.dump > /dev/null && pg_restore -U t --no-owner --exit-on-error -d $COPY /tmp/b.dump"
[ "$(soma "$COPY")" = "$antes" ] && [ "$(esquema "$COPY")" = "$esq" ] && echo "OK  backup restaurado idêntico ($(echo "$antes" | wc -l) tabelas)" || { echo "FALHOU na linha $LINENO"; exit 1; }
q "$COPY" < 005_counter_customers_and_recurrence.sql; q "$COPY" < 005_counter_customers_and_recurrence.sql 2>/dev/null
[ "$(soma "$COPY")" = "$antes" ] && echo "OK  migration aplicada duas vezes, dados preservados" || { echo "FALHOU na linha $LINENO"; exit 1; }
[ "$(q "$COPY" -c "SELECT count(*) FROM information_schema.columns WHERE table_name='bookings' AND column_name IN ('customer_name','customer_phone','recurrence_id') AND is_nullable='YES'")" = 3 ] && echo "OK  três colunas opcionais criadas" || { echo "FALHOU na linha $LINENO"; exit 1; }
q "$COPY" < 005_rollback_counter_customers_and_recurrence.sql
[ "$(soma "$COPY")" = "$antes" ] && [ "$(esquema "$COPY")" = "$esq" ] && echo "OK  rollback volta ao esquema e aos dados originais" || { echo "FALHOU na linha $LINENO"; exit 1; }
q "$COPY" < 005_counter_customers_and_recurrence.sql && echo "OK  migration reaplicada após o rollback"
[ "$(soma "$SRC")" = "$antes" ] && echo "OK  origem intacta" || { echo "FALHOU na linha $LINENO"; exit 1; }
