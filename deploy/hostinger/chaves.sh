#!/usr/bin/env bash
# Compara as chaves da API na VPS com as da Vercel, sem mostrar valores, e corrige uma por vez.
#   ESPERADO="NOME=impressao ..." chaves.sh comparar
#   ESPERADO="NOME=impressao ..." chaves.sh corrigir NOME [NOME...]
# Um valor só é gravado se a impressão for idêntica à da Vercel. ENCRYPTION_KEY nunca é alterada aqui.
set -Eeuo pipefail
umask 077
ENVF=${ENVF:-/opt/arenago/api/api.env}; API=${API:-arenago-api}
SEGREDOS="API_PROXY_SECRET MERCADOPAGO_CLIENT_ID MERCADOPAGO_CLIENT_SECRET MERCADOPAGO_WEBHOOK_SECRET MERCADOPAGO_ACCESS_TOKEN"
erro(){ echo "ERRO  $*" >&2; exit 1; }
esperado(){ tr ' ' '\n' <<<"${ESPERADO:-}" | sed -n "s/^$1=//p"; }
impressao(){ [ -n "$2" ] && printf 'arenago-virada:%s:%s' "$1" "$2" | sha256sum | cut -c1-10 || echo VAZIA; } # printf é interno: o valor não vai para a lista de processos
arquivo(){ sed -nE "s/^$1='(.*)'\$/\1/p" "$ENVF" | tail -1; }
[ -r "$ENVF" ] || erro "não encontrei $ENVF"
[ -n "$(esperado ENCRYPTION_KEY)" ] || erro "informe ESPERADO com as impressões da Vercel"

comparar(){
  docker exec -i -e ESPERADO="$ESPERADO" -e ARQUIVO="$(for k in ENCRYPTION_KEY $SEGREDOS; do echo "$k=$(impressao "$k" "$(arquivo "$k")")"; done; for k in MERCADOPAGO_SANDBOX LIVE_PILOT_ENABLED; do echo "$k=$(arquivo $k | tr A-Z a-z)"; done)" "$API" python - <<'PY'
import hashlib, os
esp = dict(x.split("=", 1) for x in os.environ["ESPERADO"].split()); arq = dict(x.split("=", 1) for x in os.environ["ARQUIVO"].split())
f = lambda k, v: hashlib.sha256(f"arenago-virada:{k}:{v}".encode()).hexdigest()[:10] if v else "VAZIA"
linhas, dif = [], []
for k in esp:
    v = os.getenv(k, ""); claro = k in ("MERCADOPAGO_SANDBOX", "LIVE_PILOT_ENABLED"); a = (v.lower() or "VAZIA") if claro else f(k, v)
    linhas.append(f"{k} {a}"); nota = ""
    if a != esp[k]:
        dif.append(k)
        if not claro and v and f(k, v.strip().strip("'\"").strip()) == esp[k]: nota = "  (mesmo valor, com espaço ou aspas a mais)"
        elif arq.get(k) == esp[k]: nota = "  (api.env já está certo; falta recriar o contêiner)"
    print(f"{'IGUAL  ' if a == esp[k] else 'DIVERGE'}  {k:<28} Vercel {esp[k]:<11} VPS {a}{nota}")
print("SUBSCRIPTION_BILLING:", os.getenv("SUBSCRIPTION_BILLING", "off") or "off")
if not dif: print("RESULTADO  tudo igual")
elif dif == ["LIVE_PILOT_ENABLED"] and linhas[-1].endswith(" false") and os.getenv("SUBSCRIPTION_BILLING", "off") == "off":
    print("RESULTADO  a única diferença é LIVE_PILOT_ENABLED=false, intencional.\nCHAVES=" + hashlib.sha256("\n".join(linhas).encode()).hexdigest()[:16])
else: print("RESULTADO  corrija antes de continuar:", " ".join(k for k in dif if k != "LIVE_PILOT_ENABLED"))
PY
}

corrigir(){
  [ $# -gt 0 ] || erro "informe a variável"; local k v copia
  for k in "$@"; do grep -qw -- "$k" <<<"$SEGREDOS" || erro "$k não pode ser alterada por aqui"; [ "$(grep -c "^$k=" "$ENVF")" = 1 ] || erro "$k deveria aparecer uma vez em $ENVF"; done
  novo=$(mktemp "$ENVF.novo.XXXX"); trap 'rm -f "${novo:-}" "${novo:-}.x"' EXIT; cp -p "$ENVF" "$novo"
  for k in "$@"; do
    read -rsp "Cole o valor de $k da Vercel (não aparece na tela): " v; echo; v=${v%$'\r'}
    [ "$(impressao "$k" "$v")" = "$(esperado "$k")" ] || erro "$k não é igual ao da Vercel. Nada foi gravado"
    [[ $v != *"'"* ]] || erro "$k contém aspas simples. Nada foi gravado"
    K=$k V=$v awk 'index($0, ENVIRON["K"] "=") == 1 { print ENVIRON["K"] "=\047" ENVIRON["V"] "\047"; next } { print }' "$novo" >"$novo.x"; cat "$novo.x" >"$novo"; rm -f "$novo.x"
    echo "OK  $k confere com a Vercel"
  done
  copia=$ENVF.antes-$(date +%Y%m%d-%H%M%S); cp -p "$ENVF" "$copia"; mv "$novo" "$ENVF"; chmod 600 "$ENVF" "$copia"
  echo "GRAVADO  cópia anterior em $copia. Falta recriar a API: arenago.sh implantar VERSAO"
}
c=${1:-}; shift || true
case $c in comparar) comparar;; corrigir) corrigir "$@";; *) sed -n 2,6p "$0"; exit 2;; esac
