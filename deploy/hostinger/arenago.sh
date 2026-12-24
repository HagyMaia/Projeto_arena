#!/usr/bin/env bash
# Operação do backend ArenaGo na Hostinger. Só cria e altera recursos próprios (arenago-api).
# Nunca usa prune, down, nem recria o arenago-db ou qualquer contêiner de outro sistema.
set -Eeuo pipefail
umask 077
BASE=${BASE:-/opt/arenago}; AQUI=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
RAIZ=$(cd "$AQUI/../.." && pwd); MIG=$RAIZ/migrations
CFG=$BASE/api; BKP=$BASE/backups/api; ENVF=$CFG/api.env
DB=arenago-db; BANCO=arenago; REDE=arenago_internal; HML=arenago-homolog; RETENCAO=14

ok(){ echo "OK  $*"; }
erro(){ echo "ERRO  $*" >&2; exit 1; }
trap 'echo "ERRO  falha na linha $LINENO" >&2' ERR

no_banco(){ local c=$1; shift; docker exec -i "$c" sh -c 'cmd=$1; shift; exec "$cmd" -U "${POSTGRES_USER:-postgres}" "$@"' _ "$@"; }
sql(){ local c=$1 b=$2; shift 2; no_banco "$c" psql -X -qAt -v ON_ERROR_STOP=1 -d "$b" "$@"; }
colunas_005="SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='bookings' AND column_name IN ('customer_name','customer_phone','recurrence_id')"
tem_005(){ [ "$(sql "$1" "$2" -c "$colunas_005" </dev/null)" = 3 ]; }
vizinhos(){ docker ps -aq --no-trunc | xargs -r docker inspect -f '{{.Name}} {{.Id}} {{.State.StartedAt}} {{.State.Status}}' | grep -vE '^/(arenago-api|arenago-homolog[a-z-]*) ' | sort; }
autorizado(){ [ "${1:-}" = --autorizado ] || erro "altera o banco de produção: repita com --autorizado"; }
valor(){ sed -nE "s/^$1='(.*)'\$/\1/p" "$ENVF" | tail -1; }
compor(){ docker compose --project-directory "$CFG" -f "$CFG/compose.yml" "$@"; }

verificar(){
  docker compose version >/dev/null 2>&1 || erro "docker compose não encontrado"
  [ "$(docker inspect -f '{{.State.Running}}' $DB 2>/dev/null)" = true ] || erro "contêiner $DB não está em execução"
  docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' $DB | tr ' ' '\n' | grep -qx $REDE || erro "$DB não está na rede $REDE"
  [ -z "$(docker port $DB)" ] || erro "$DB publica porta no servidor ($(docker port $DB | tr '\n' ' ')). Remova a publicação antes de continuar"
  [ "$(sql $DB postgres -c "SELECT 1 FROM pg_database WHERE datname='$BANCO'" </dev/null)" = 1 ] || erro "banco $BANCO não existe"
  [ "$(df -Pk "$BASE" | awk 'NR==2{print $4}')" -gt 3000000 ] || erro "menos de 3 GB livres em $BASE"
  local livre; livre=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)
  [ "$livre" -gt 1200 ] || erro "só ${livre} MB de memória livre: a implantação poderia afetar os outros sistemas"
  mkdir -p "$CFG" "$BKP"
  PORTA=$(sed -n 's/^PORTA=//p' "$CFG/.env" 2>/dev/null || true); PORTA=${PORTA:-${PORTA_API:-8010}}
  if ! docker port arenago-api 2>/dev/null | grep -q ":$PORTA\$" && (exec 3<>"/dev/tcp/127.0.0.1/$PORTA") 2>/dev/null; then
    erro "porta $PORTA em uso por outro sistema. Escolha outra: PORTA_API=8011"
  fi
  ok "servidor: $DB ativo e sem porta exposta, porta $PORTA disponível, ${livre} MB livres"
}

backup(){ # backup [prefixo]; prefixo diferente de "diario" não entra na limpeza automática
  mkdir -p "$BKP"; local f=$BKP/${1:-diario}-$(date +%Y%m%d-%H%M%S).dump
  no_banco $DB pg_dump -Fc -d $BANCO </dev/null >"$f.parcial"
  docker exec -i $DB pg_restore -l <"$f.parcial" | grep -c 'TABLE DATA' >/dev/null || erro "backup ilegível: $f.parcial"
  mv "$f.parcial" "$f"; (cd "$BKP" && sha256sum "$(basename "$f")" >"$f.sha256")
  find "$BKP" -maxdepth 1 -name 'diario-*.dump*' -mtime +$RETENCAO -delete
  ok "backup $f ($(du -h "$f" | cut -f1))"
}

limpar_homolog(){ docker rm -fv $HML-api $HML >/dev/null 2>&1 || true; docker network rm $HML-net >/dev/null 2>&1 || true; }
subir_homolog(){ # PostgreSQL descartável, na mesma imagem do banco real e em rede sem saída
  limpar_homolog; trap limpar_homolog EXIT
  docker network create --internal $HML-net >/dev/null
  docker run -d --name $HML --network $HML-net --memory 512m --cpus 1 -e POSTGRES_PASSWORD="$(openssl rand -hex 16)" \
    "$(docker inspect -f '{{.Config.Image}}' $DB)" >/dev/null
  # O entrypoint sobe um servidor temporário só no socket: TCP indica o definitivo
  for _ in $(seq 60); do docker exec $HML pg_isready -qh 127.0.0.1 && break; sleep 1; done
  sql $HML postgres -c "CREATE DATABASE $BANCO" </dev/null
}
esquema(){ no_banco $HML pg_dump -s --no-owner --no-acl -d $BANCO </dev/null | grep -vE '^(--|\\|SET|SELECT|$)'; }
reservas(){ sql $HML $BANCO -c "SELECT count(*), md5(string_agg((to_jsonb(b) - 'customer_name' - 'customer_phone' - 'recurrence_id')::text, '' ORDER BY id)) FROM bookings b" </dev/null; }

homologar(){ # copia somente o ESQUEMA de produção; os registros são sintéticos
  local tag=$1 senha segredo antes linhas; senha=$(openssl rand -hex 24); segredo=$(openssl rand -hex 32)
  subir_homolog
  no_banco $DB pg_dump -s --no-owner --no-acl -d $BANCO </dev/null | sql $HML $BANCO >/dev/null
  if tem_005 $HML $BANCO; then sql $HML $BANCO <"$MIG/005_rollback_counter_customers_and_recurrence.sql"; fi
  sql $HML $BANCO <<'SQL'
SET session_replication_role = replica;
INSERT INTO bookings (id, court_id, user_id, booking_type, start_time, end_time, total_amount, status, payment_status)
SELECT 'homolog-' || n, 'quadra-' || n % 3, 'pessoa', 'BALCAO_SINGLE', t, t + interval '1 hour', 100, 'CONFIRMED', 'PAID'
FROM generate_series(1, 300) n, LATERAL (SELECT timestamptz '2030-01-01Z' + n * interval '1 hour' AS t) x;
SQL
  antes=$(esquema); linhas=$(reservas)
  for _ in 1 2; do PGOPTIONS= sql $HML $BANCO <"$MIG/005_counter_customers_and_recurrence.sql" 2>/dev/null; done
  tem_005 $HML $BANCO && [ "$(reservas)" = "$linhas" ] || erro "migration 005 não preservou os registros"
  ok "migration 005 aplicada duas vezes, registros preservados"
  sql $HML $BANCO <"$MIG/005_rollback_counter_customers_and_recurrence.sql"
  [ "$(esquema)" = "$antes" ] && [ "$(reservas)" = "$linhas" ] || erro "rollback 005 não voltou ao esquema original"
  ok "rollback 005 volta ao esquema e aos registros originais"
  sql $HML $BANCO <"$MIG/005_counter_customers_and_recurrence.sql"
  if sql $HML $BANCO -c "SET session_replication_role = replica" -c "INSERT INTO bookings (id, court_id, user_id, booking_type, start_time, end_time, total_amount, status, payment_status) SELECT 'conflito', court_id, user_id, booking_type, start_time, end_time, 1, 'CONFIRMED', 'PAID' FROM bookings LIMIT 1" </dev/null >/dev/null 2>&1; then
    erro "o banco aceitou reservas sobrepostas: falta a restrição da migration 001"
  fi
  ok "restrição de sobreposição ativa"
  { echo "\\set senha '$senha'"; cat "$AQUI/role_app.sql"; } | sql $HML $BANCO
  if docker exec $HML psql -XqU arenago_app -d $BANCO -c 'CREATE TABLE proibida (id int)' >/dev/null 2>&1; then erro "a role da aplicação conseguiu criar tabela"; fi
  ok "role arenago_app sem superusuário e sem DDL"
  docker run -d --name $HML-api --network $HML-net --memory 512m --read-only --tmpfs /tmp --cap-drop ALL \
    -e DATABASE_URL="postgresql://arenago_app:$senha@$HML:5432/$BANCO" -e SECRET_KEY="$segredo" -e ENCRYPTION_KEY="hml$segredo" \
    "arenago-api:$tag" >/dev/null
  esperar_saude $HML-api || { docker logs --tail 30 $HML-api >&2; erro "a API não subiu na homologação"; }
  docker exec -i $HML-api python - <<'PY'
import json, urllib.error as e, urllib.parse as p, urllib.request as u
B = "http://127.0.0.1:8000/api/v1"
def st(path, data=None):
    try: return u.urlopen(u.Request(B + path, data)).status
    except e.HTTPError as x: return x.code
assert st("/venues") == 200
assert st("/auth/login", p.urlencode({"username": "x@example.com", "password": "errada-123"}).encode()) == 401
assert st("/manager/venues") == 401
body = json.dumps({"email": "homolog@example.com", "password": "Senha-homolog-1", "full_name": "Homologação"}).encode()
r = u.urlopen(u.Request(B + "/auth/register", body, {"content-type": "application/json"}))
assert r.status == 201
PY
  ok "API da V6 lê e grava com a role restrita"
  limpar_homolog; trap - EXIT
}

testar_backup(){ # restaura o backup mais recente em banco descartável e sem rede
  local f; f=$(ls -1t "$BKP"/*.dump 2>/dev/null | head -1); [ -n "$f" ] || erro "nenhum backup em $BKP"
  (cd "$BKP" && sha256sum -c --quiet "$(basename "$f").sha256") || erro "SHA256 não confere"
  subir_homolog
  no_banco $HML pg_restore --no-owner --no-acl --exit-on-error -d $BANCO <"$f"
  ok "$(basename "$f") restaurado: $(sql $HML $BANCO -c "SELECT count(*) || ' tabelas, ' || (SELECT count(*) FROM bookings) || ' reservas' FROM pg_tables WHERE schemaname='public'" </dev/null)"
  limpar_homolog; trap - EXIT
}

esperar_saude(){ local s; for _ in $(seq 45); do s=$(docker inspect -f '{{.State.Health.Status}}' "$1"); docker exec "$1" python -c "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/api/v1/health/ready', timeout=6)" >/dev/null 2>&1 && return 0; [ "$s" = unhealthy ] && return 1; sleep 1; done; return 1; }

ambiente(){ # cria api.env na primeira execução e nunca sobrescreve valores existentes
  if [ ! -f "$ENVF" ]; then
    local s; s=$(openssl rand -hex 24)
    sed -e "s|^DATABASE_URL=.*|DATABASE_URL='postgresql://arenago_app:$s@$DB:5432/$BANCO'|" \
        -e "s|^SECRET_KEY=.*|SECRET_KEY='$(openssl rand -hex 32)'|" \
        -e "s|^API_PROXY_SECRET=.*|API_PROXY_SECRET='$(openssl rand -hex 32)'|" "$AQUI/api.env.example" >"$ENVF"
    ok "$ENVF criado com chaves novas"
  fi
  chmod 600 "$ENVF"
}
role(){
  local s; s=$(valor DATABASE_URL | sed -nE 's|^postgresql://arenago_app:([0-9a-f]+)@.*|\1|p'); [ -n "$s" ] || erro "DATABASE_URL de $ENVF não usa a role arenago_app"
  { echo "\\set senha '$s'"; cat "$AQUI/role_app.sql"; } | sql $DB $BANCO
  ok "role arenago_app configurada no banco $BANCO"
}
pendencias(){
  local v falta=
  for v in ENCRYPTION_KEY MERCADOPAGO_{CLIENT_ID,CLIENT_SECRET,WEBHOOK_SECRET,ACCESS_TOKEN,PUBLIC_KEY,SANDBOX} LIVE_PILOT_ENABLED GOOGLE_CLIENT_ID; do [ -n "$(valor $v)" ] || falta+=" $v"; done
  [ -z "$falta" ] || { echo "PENDENTE  preencha em $ENVF:$falta"; return 1; }
}
subir(){ # subir TAG
  printf 'TAG=%s\nPORTA=%s\nANTERIOR=%s\n' "$1" "$PORTA" "${2:-}" >"$CFG/.env"; compor up -d --no-build --pull never >/dev/null; esperar_saude arenago-api
}

implantar(){
  local tag=${1:?informe a versão} antes atual pend=0; verificar; antes=$(vizinhos)
  docker build -q -t "arenago-api:$tag" "$RAIZ/apps/api" >/dev/null; ok "imagem arenago-api:$tag"
  homologar "$tag"
  backup
  printf '15 3 * * * root /bin/bash %s/arenago.sh backup >>%s/backup.log 2>&1\n' "$AQUI" "$BKP" >/etc/cron.d/arenago-api-backup; chmod 644 /etc/cron.d/arenago-api-backup
  ok "backup diário às 3h15, $RETENCAO dias"
  ambiente; role
  pendencias || pend=1
  tem_005 $DB $BANCO || { echo "PENDENTE  migration 005 em produção, com autorização: bash $AQUI/arenago.sh migrar-005 --autorizado"; pend=1; }
  if [ $pend = 1 ]; then
    [ "$(vizinhos)" = "$antes" ] || erro "outro contêiner mudou durante a execução: verifique docker ps"
    echo "PREPARADO  a API não foi iniciada. Resolva as pendências e repita o mesmo comando."; exit 3
  fi
  atual=$(sed -n 's/^TAG=//p' "$CFG/.env" 2>/dev/null || true); [ "$atual" = "$tag" ] && atual=$(sed -n 's/^ANTERIOR=//p' "$CFG/.env")
  install -m 600 "$AQUI/compose.yml" "$CFG/compose.yml"
  if ! subir "$tag" "$atual"; then
    compor logs --tail 40 api >&2 || true
    if [ -n "$atual" ] && subir "$atual"; then erro "a versão $tag falhou; $atual foi restaurada"; fi
    compor stop api >/dev/null; erro "a versão $tag falhou e não havia versão anterior saudável; API parada"
  fi
  [ "$(vizinhos)" = "$antes" ] || erro "a API está no ar, mas outro contêiner mudou durante a execução: verifique docker ps"
  ok "arenago-api:$tag em 127.0.0.1:$PORTA; demais contêineres intactos"
}

voltar(){
  verificar; local a t; a=$(sed -n 's/^ANTERIOR=//p' "$CFG/.env"); t=$(sed -n 's/^TAG=//p' "$CFG/.env"); [ -n "$a" ] || erro "não há versão anterior"
  subir "$a" "$t" || erro "a versão $a não ficou saudável"; ok "voltou de $t para $a. O banco não foi alterado"
}

migrar_005(){
  autorizado "${1:-}"; verificar
  if tem_005 $DB $BANCO; then ok "migration 005 já aplicada"; return; fi
  backup antes-005
  { echo "SET lock_timeout='5s';"; cat "$MIG/005_counter_customers_and_recurrence.sql"; } | sql $DB $BANCO -1 2>/dev/null
  tem_005 $DB $BANCO || erro "migration 005 incompleta"; ok "migration 005 aplicada"
}

importar(){ # restaura um dump em banco novo e troca os nomes; o banco atual é preservado
  local f=${1:?informe o arquivo .dump} antigo n; autorizado "${2:-}"; verificar; antigo=${BANCO}_antes_$(date +%Y%m%d_%H%M%S); n=${BANCO}_novo
  [ -r "$f" ] || erro "arquivo não encontrado: $f"
  [ -z "$(sql $DB postgres -c "SELECT 1 FROM pg_database WHERE datname='$n'" </dev/null)" ] || erro "o banco $n já existe de uma tentativa anterior: confira o conteúdo e remova"
  backup antes-importacao
  sql $DB postgres -c "CREATE DATABASE $n" </dev/null
  no_banco $DB pg_restore --no-owner --no-acl --exit-on-error -d $n <"$f"
  for t in users venues courts bookings payments; do echo "    $t: atual $(sql $DB $BANCO -c "SELECT count(*) FROM $t" </dev/null), novo $(sql $DB $n -c "SELECT count(*) FROM $t" </dev/null)"; done
  if docker inspect arenago-api >/dev/null 2>&1; then docker stop -t 25 arenago-api >/dev/null; fi
  sql $DB postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN ('$BANCO','$n')" </dev/null >/dev/null
  sql $DB postgres -1 -c "ALTER DATABASE $BANCO RENAME TO $antigo" -c "ALTER DATABASE $n RENAME TO $BANCO" </dev/null
  ok "importado. Banco anterior preservado como $antigo. API parada: rode migrar-005 e depois implantar"
}

status(){
  docker ps -a --filter name='^arenago-(api|db)$' --format '{{.Names}}  {{.Status}}  {{.Image}}'
  docker stats --no-stream --format '{{.Name}}  {{.CPUPerc}}  {{.MemUsage}}' arenago-db $(docker ps -q --filter name='^arenago-api$')
  ls -1t "$BKP"/*.dump 2>/dev/null | head -1 | sed 's/^/último backup: /'
  command -v ss >/dev/null && echo "portas 80 e 443:" && ss -ltnp '( sport = :80 or sport = :443 )' | tail -n +2 | awk '{print "   ",$4,$6}'
}

mkdir -p "$BASE/api"; exec 9>"$BASE/api/.trava"; flock -n 9 || erro "outra operação está em andamento"
c=${1:-}; shift || true
case $c in
  implantar) implantar "$@";; voltar) voltar;; backup) backup;; testar-backup) testar_backup;;
  migrar-005) migrar_005 "$@";; importar) importar "$@";; status) status;;
  homologar) verificar; homologar "${1:?informe a versão}";;
  *) echo "uso: arenago.sh implantar VERSAO | voltar | status | backup | testar-backup | homologar VERSAO | migrar-005 --autorizado | importar ARQUIVO --autorizado"; exit 2;;
esac
