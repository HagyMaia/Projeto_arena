#!/usr/bin/env bash
# Roda cada arquivo de teste em processo e banco próprios, em paralelo.
#   ./run_tests.sh            -> SQLite temporário
#   ./run_tests.sh postgres   -> PostgreSQL local em 127.0.0.1:55432 (ver docs/MATRIZ_HOMOLOGACAO_V6.md)
set -u
cd "$(dirname "$0")"
PY=.venv/Scripts/python.exe; [ -x "$PY" ] || PY=.venv/bin/python
export ENVIRONMENT=testing DATABASE_URL=sqlite+aiosqlite:///:memory:
out=$(mktemp -d); pids=(); names=(); max=${TEST_JOBS:-3}  # processos simultâneos
for f in tests/test_*.py; do
  n=$(basename "$f" .py); [ "$n" = test_flow_e2e ] && continue
  if [ "${1:-}" = postgres ]; then
    db="test_${n#test_}"
    docker exec arenago-v6-test psql -U t -d postgres -qc "DROP DATABASE IF EXISTS $db" -c "CREATE DATABASE $db" >/dev/null 2>&1
    export TEST_DATABASE_URL="postgresql+asyncpg://t:t@127.0.0.1:55432/$db"
  fi
  while [ "$(jobs -rp | wc -l)" -ge "$max" ]; do sleep 0.3; done
  "$PY" -m pytest -q --tb=short "$f" >"$out/$n" 2>&1 & pids+=($!); names+=("$n")
done
rc=0
for i in "${!pids[@]}"; do
  wait "${pids[$i]}" || { rc=1; cat "$out/${names[$i]}"; }
  echo "${names[$i]}: $(tail -1 "$out/${names[$i]}")"
done
exit $rc
