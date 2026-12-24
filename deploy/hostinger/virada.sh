#!/usr/bin/env bash
# Virada do Neon para a Hostinger. Rode na VPS, como root.
#   virada.sh ensaiar VERSAO                  só leitura: confere tudo o que a virada exige
#   virada.sh executar VERSAO --autorizado    congela o Neon, copia, confere, migra e sobe a API
#   virada.sh descongelar                     volta a aceitar gravações no Neon (recusa se a V6 já estiver no site)
# Qualquer falha em "executar" descongela o Neon sozinha: o site continua onde estava.
set -Eeuo pipefail
umask 077
BASE=${BASE:-/opt/arenago}; SITE=${SITE:-https://projetoarena.vercel.app}; IMG=postgres:18
ORIGEM=${ORIGEM:-ep-steep-thunder-b489dz1y}; REDE_ORIGEM=${REDE_ORIGEM:-bridge}; export PGSSLMODE=${PGSSLMODE:-require}
DB=arenago-db; BANCO=arenago; CONGELADO=0; D=$BASE/backups/api/virada-$(date +%Y%m%d-%H%M%S)
ok(){ echo "OK  $*"; }
erro(){ echo "ERRO  $*" >&2; exit 1; }

conexao(){ # a senha vai só para o ambiente do processo, nunca para argumentos ou arquivos
  local u; read -rsp 'Endereço do Neon com a role neondb_owner (não aparece na tela): ' u; echo
  [[ $u =~ ^postgres(ql)?://([^:/@]+):([^@/%]+)@([^:/?]+)(:([0-9]+))?/([^?]+) ]] || erro "endereço em formato inesperado"
  export PGUSER=${BASH_REMATCH[2]} PGPASSWORD=${BASH_REMATCH[3]} PGHOST=${BASH_REMATCH[4]/-pooler/} PGPORT=${BASH_REMATCH[6]:-5432} PGDATABASE=${BASH_REMATCH[7]}
  [[ $PGHOST == "$ORIGEM"* ]] || erro "este não é o servidor da produção ($ORIGEM)"
  [ "$PGUSER" = neondb_owner ] || erro "use a role neondb_owner: só ela congela as gravações"
}
cliente(){ docker run --rm -i --network "$REDE_ORIGEM" -e PGUSER -e PGPASSWORD -e PGHOST -e PGPORT -e PGDATABASE -e PGSSLMODE -e PGCONNECT_TIMEOUT=20 $IMG "$@"; }
neon(){ cliente psql -X -qAt -v ON_ERROR_STOP=1; }
vps(){ docker exec -i $DB sh -c 'exec psql -U "${POSTGRES_USER:-postgres}" -X -qAt -v ON_ERROR_STOP=1 -d "$1"' _ $BANCO; }
# Todas as tabelas, com contagem e soma de verificação do conteúdo
TODAS="SET timezone='UTC'; SET extra_float_digits=1; SELECT format('SELECT %L, count(*), coalesce(md5(string_agg(md5(x::text), '''' ORDER BY x::text COLLATE \"C\")), ''-'') FROM public.%I x', tablename, tablename) FROM pg_tables WHERE schemaname='public' ORDER BY tablename COLLATE \"C\" \\gexec"
versao_site(){ curl -s -m 20 -o /dev/null -w '%{http_code}' "$SITE/api/v1/health/ready" || true; } # 404 = ainda no código antigo

ensaiar(){
  local v=$1 n; AR=$BASE/api/releases/$v/deploy/hostinger/arenago.sh
  [ -r "$AR" ] || erro "a versão $v não está nesta VPS"
  [ "$(versao_site)" = 404 ] || erro "o site oficial não está no código antigo, ou não respondeu: a virada pode já ter ocorrido"
  ok "site oficial ainda usa o Neon"
  [ "$(sed -n 's/^TAG=//p' "$BASE/api/.env")" = "$v" ] && docker exec arenago-api python -c "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/api/v1/health/ready', timeout=6)" || erro "a API $v não está saudável nesta VPS"
  ok "API $v saudável na VPS"
  grep -q "^SUBSCRIPTION_BILLING='off'" "$BASE/api/api.env" || erro "SUBSCRIPTION_BILLING precisa estar 'off' na virada"
  [ "$(neon <<<"SELECT count(*) FROM pg_tables WHERE schemaname='public' AND tableowner <> current_user")" = 0 ] || erro "neondb_owner não é dona de todas as tabelas"
  [ "$(neon <<<"SELECT pg_get_userbyid(datdba) = current_user FROM pg_database WHERE datname = current_database()")" = t ] || erro "neondb_owner não é dona do banco"
  [ "$(neon <<<"SELECT count(*) FROM pg_roles WHERE rolname='arenago_app'")" = 1 ] || erro "arenago_app não existe na origem"
  ok "acesso ao Neon com a role dona das tabelas"
  n=$(neon <<<"SELECT (SELECT count(*) FROM bookings WHERE status LIKE 'PENDING%') + (SELECT count(*) FROM payments WHERE status IN ('PENDING','PROCESSING','IN_PROCESS','AUTHORIZED') AND created_at > now() - interval '1 day')")
  [ "$n" = 0 ] || erro "$n reserva(s) ou pagamento(s) em andamento: espere 10 minutos e repita"
  ok "nenhuma reserva ou pagamento em andamento"
  tokens "$(neon <<<"SELECT encrypted_access_token FROM venue_payment_accounts WHERE coalesce(encrypted_access_token,'') <> ''")"
  # CHAVES é a impressão do conjunto cadastrado na Vercel: prova que as duas pontas usam os mesmos valores
  docker exec -i -e CHAVES="${CHAVES:-}" arenago-api python - <<'PY' || erro "as chaves da VPS diferem das da Vercel: compare os itens acima e corrija em $BASE/api/api.env"
import hashlib, os
r = []
for k in ("ENCRYPTION_KEY", "API_PROXY_SECRET", "MERCADOPAGO_CLIENT_ID", "MERCADOPAGO_CLIENT_SECRET", "MERCADOPAGO_WEBHOOK_SECRET", "MERCADOPAGO_ACCESS_TOKEN"):
    v = os.getenv(k, ""); r.append(k + " " + (hashlib.sha256(f"arenago-virada:{k}:{v}".encode()).hexdigest()[:10] if v else "VAZIA"))
for k in ("MERCADOPAGO_SANDBOX", "LIVE_PILOT_ENABLED"): r.append(k + " " + (os.getenv(k, "").lower() or "VAZIA"))
total = hashlib.sha256("\n".join(r).encode()).hexdigest()[:16]
if os.environ["CHAVES"] == total: print("OK  chaves idênticas às da Vercel"); raise SystemExit
print("   ", "\n    ".join(r)); raise SystemExit(1)
PY
}
tokens(){ # a ENCRYPTION_KEY da VPS precisa abrir as contas Mercado Pago das arenas
  docker exec -i -e T="$1" arenago-api python -c "
import os
from app.services.mercadopago_service import decrypt_token
t = os.environ['T'].split(); n = 0
for x in t:
    try: n += bool(decrypt_token(x)) and decrypt_token(x) != x
    except Exception: pass
print(f'OK  ENCRYPTION_KEY da VPS abre {n} de {len(t)} contas Mercado Pago'); raise SystemExit(n != len(t))" </dev/null || erro "a ENCRYPTION_KEY da VPS é diferente da original: corrija em $BASE/api/api.env"
}

congelar(){
  CONGELADO=1
  # REVOKE vale na hora, inclusive para conexões já abertas; o LOCK espera terminar o que estava gravando
  neon >/dev/null <<SQL
SET default_transaction_read_only = off;
BEGIN;
ALTER DATABASE "$PGDATABASE" SET default_transaction_read_only = on;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON ALL TABLES IN SCHEMA public FROM arenago_app;
COMMIT;
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = current_user AND datname = current_database() AND pid <> pg_backend_pid();
SET lock_timeout = '60s';
SELECT 'BEGIN' UNION ALL SELECT format('LOCK TABLE public.%I IN SHARE MODE', tablename) FROM pg_tables WHERE schemaname='public' \gexec
COMMIT;
SQL
  [ "$(neon <<<"SELECT count(*) FILTER (WHERE has_table_privilege('arenago_app', c.oid, 'INSERT') OR has_table_privilege('arenago_app', c.oid, 'UPDATE') OR has_table_privilege('arenago_app', c.oid, 'DELETE')) || current_setting('default_transaction_read_only') FROM pg_class c WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p')")" = 0on ] || erro "o congelamento não ficou completo"
  ok "Neon congelado às $(date +%H:%M:%S): consultas funcionam, gravações são recusadas"
}
descongelar(){
  [ "$(versao_site)" = 404 ] || { echo "ERRO  o site não respondeu como código antigo. Se a V6 já estiver no ar, NÃO descongele: as reservas novas estão na Hostinger" >&2; return 1; }
  neon >/dev/null <<SQL || { echo "ERRO  não consegui descongelar. Rode agora: bash $0 descongelar" >&2; return 1; }
SET default_transaction_read_only = off;
BEGIN;
ALTER DATABASE "$PGDATABASE" RESET default_transaction_read_only;
GRANT INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO arenago_app;
COMMIT;
SQL
  CONGELADO=0; ok "Neon voltou a aceitar gravações às $(date +%H:%M:%S)"
}
ao_sair(){ local rc=$?; trap - EXIT; if [ $CONGELADO = 1 ]; then echo "FALHA  a virada foi interrompida; desfazendo o congelamento" >&2; descongelar || true; fi; exit $rc; }

externo(){ # só segue com uma cópia íntegra fora da VPS
  local soma resp; soma=$(cut -d' ' -f1 "$D/neon.dump.sha256")
  echo; echo "BACKUP EXTERNO. Em OUTRA janela do Git Bash, no seu computador, rode:"
  echo "  scp root@${IP_VPS:-IP_DA_VPS}:$D/neon.dump ~/arenago-neon-final.dump && sha256sum ~/arenago-neon-final.dump"
  for _ in 1 2 3; do
    read -rt 900 -p "Cole aqui os 64 caracteres mostrados: " resp || erro "sem confirmação do backup externo em 15 minutos"
    [ "${resp%% *}" = "$soma" ] && { ok "cópia externa íntegra"; return; }; echo "Não confere com o arquivo da VPS."
  done; erro "o backup externo não foi comprovado"
}

executar(){
  local v=$1 inicio=$SECONDS; [ "${2:-}" = --autorizado ] || erro "congela a produção: repita com --autorizado"
  ensaiar "$v"; mkdir -p "$D"
  trap ao_sair EXIT; trap 'exit 1' HUP INT TERM
  congelar
  neon <<<"$TODAS" >"$D/origem.txt"; [ -s "$D/origem.txt" ] || erro "conferência da origem vazia"
  cliente pg_dump -Fc --no-owner --no-acl </dev/null >"$D/neon.dump"; (cd "$D" && sha256sum neon.dump >neon.dump.sha256)
  neon <<<"$TODAS" | cmp -s - "$D/origem.txt" || erro "a origem mudou durante a cópia"
  ok "dump final $(du -h "$D/neon.dump" | cut -f1), SHA256 $(cut -c1-64 "$D/neon.dump.sha256")"
  externo
  bash "$AR" importar "$D/neon.dump" --autorizado </dev/null
  vps <<<"$TODAS" >"$D/copia.txt"
  diff "$D/origem.txt" "$D/copia.txt" || erro "a cópia difere da origem"
  ok "INTEGRIDADE: $(wc -l <"$D/origem.txt") tabelas idênticas às do Neon"; sed 's/^/    /' "$D/origem.txt" | cut -d'|' -f1,2
  bash "$AR" migrar --autorizado </dev/null
  # A 006 atualiza o catálogo de planos; o resto só pode ganhar colunas
  vps <<<"$TODAS" | cut -d'|' -f1,2 | grep -Fxf <(cut -d'|' -f1,2 "$D/origem.txt" | grep -v '^plans|') | wc -l | grep -qx "$(grep -vc '^plans|' "$D/origem.txt")" || erro "alguma contagem mudou após as migrations"
  ok "contagens preservadas após 005, 006 e 007"
  bash "$AR" implantar "$v" </dev/null
  tokens "$(vps <<<"SELECT encrypted_access_token FROM venue_payment_accounts WHERE coalesce(encrypted_access_token,'') <> ''")"
  bash "$AR" backup </dev/null; bash "$AR" testar-backup </dev/null
  CONGELADO=0; trap - EXIT
  echo; echo "MIGRADO em $(( (SECONDS-inicio)/60 )) min. O Neon segue congelado e o site ainda não recebe reservas."
  echo "Agora: promover a V6 na Vercel. Para desistir ANTES de promover: bash $0 descongelar"
}

c=${1:-}; shift || true
case $c in
  ensaiar) [ -n "${1:-}" ] || erro "informe a versão"; conexao; ensaiar "$1"; echo "PRONTO  nada foi alterado";;
  executar) [ -n "${1:-}" ] || erro "informe a versão"; conexao; executar "$@";;
  descongelar) conexao; descongelar;;
  *) sed -n 2,6p "$0"; exit 2;;
esac
