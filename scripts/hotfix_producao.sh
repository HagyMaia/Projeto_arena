#!/usr/bin/env bash
# Publicação do hotfix sem parada. Uso no Git Bash, na raiz do repositório.
#   scripts/hotfix_producao.sh preparar       cria 2 deploys de Production SEM domínio: hotfix e volta
#   scripts/hotfix_producao.sh validar URL    só leitura
# Nenhum comando daqui troca o domínio: isso é feito com "vercel promote URL".
set -euo pipefail
export MSYS_NO_PATHCONV=1
ESCOPO=hagy-maia-s-projects; PROJETO=projeto_arena
HOTFIX=hotfix/seguranca-credenciais; ATUAL=d698266
T=$(mktemp -d); command -v cygpath >/dev/null && T=$(cygpath -m "$T"); trap 'rm -rf "$T"' EXIT
vincular() { mkdir -p "$1"; (cd "$1" && vercel link --yes --scope $ESCOPO --project $PROJETO >/dev/null 2>&1; rm -f .env.local); }
em_espera() { # commit nome
  git archive "$1" | tar -x -C "$T/$2"
  (cd "$T/$2" && vercel deploy --prod --skip-domain --yes -m commit="$(git -C "$RAIZ" rev-parse "$1")" >"$T/$2.url" 2>"$T/$2.log") || { tail -15 "$T/$2.log"; return 1; }
  grep -oE 'https://[a-z0-9-]+\.vercel\.app' "$T/$2.url" | head -1
}

validar() {
  local base=${1%/} falhas=0 cod
  case $base in https://projetoarena.vercel.app|http://127.0.0.1*) ;; *) vincular "$T/v"; cd "$T/v";; esac
  pedir() { # caminho [args do curl]: imprime o status e grava o corpo em $T/corpo
    local p=$1; shift
    if [ -d "$T/v" ]; then vercel curl "$p" --deployment "$base" -- -s -m 30 -D "$T/cab" -o "$T/corpo" "$@" >/dev/null 2>&1 || true
    else curl -s -m 30 -D "$T/cab" -o "$T/corpo" "$@" "$base$p" || true; fi
    awk 'NR==1{print $2}' "$T/cab"
  }
  conferir() { local n=$1 q=$2 p=$3; shift 3; : >"$T/cab"; cod=$(pedir "$p" "$@")
    if [ "$cod" = "$q" ]; then echo "ok    $cod $n"; else echo "FALHA $cod (esperado $q) $n"; falhas=$((falhas+1)); fi; }
  # Token com a antiga chave pública e usuário inexistente: não dá acesso a nenhuma conta.
  local b64='openssl base64 -A' h p s
  h=$(printf '{"alg":"HS256","typ":"JWT"}' | $b64 | tr '+/' '-_' | tr -d =)
  p=$(printf '{"sub":"00000000-0000-0000-0000-000000000000","role":"PLAYER","exp":%s}' $(($(date +%s)+300)) | $b64 | tr '+/' '-_' | tr -d =)
  s=$(printf '%s.%s' "$h" "$p" | openssl dgst -sha256 -hmac arenago_super_jwt_secret_key_change_in_production -binary | $b64 | tr '+/' '-_' | tr -d =)
  for pg in ${PAGINAS-/ /login /manager /admin /cadastrar-arena}; do conferir "página $pg" 200 "$pg"; done
  conferir "API no ar" 200 /api/v1/health
  conferir "banco: lista de arenas" 200 /api/v1/venues
  grep -q '"slug"' "$T/corpo" || { echo "FALHA lista de arenas vazia"; falhas=$((falhas+1)); }
  conferir "sem token" 401 /api/v1/auth/me
  conferir "token da chave pública recusado" 401 /api/v1/auth/me -H "Authorization: Bearer $h.$p.$s"
  conferir "webhook existe e só aceita POST" 405 /api/v1/payments/webhook
  conferir "retorno OAuth sem código" 302 /api/v1/payments/oauth/callback
  echo "Falhas: $falhas"; [ "$falhas" = 0 ]
}

RAIZ=$(git rev-parse --show-toplevel)
case ${1:-} in
  preparar)
    vincular "$T/hotfix"; vincular "$T/volta"
    nomes=$(cd "$T/hotfix" && vercel env ls production 2>/dev/null)
    for v in DATABASE_URL SECRET_KEY ENCRYPTION_KEY; do
      grep -qE "^ *$v " <<<"$nomes" || { echo "Falta $v em Production. Nada foi publicado."; exit 3; }
    done
    em_espera $HOTFIX hotfix >"$T/a" & a=$!; em_espera $ATUAL volta >"$T/b" & b=$!
    wait $a || { cat "$T/a"; exit 1; }; wait $b || { cat "$T/b"; exit 1; }
    echo "HOTFIX: $(cat "$T/a")"; echo "VOLTA:  $(cat "$T/b")"
    validar "$(cat "$T/a")" ;;
  validar) validar "${2:?informe a URL}" ;;
  *) sed -n 2,5p "$0"; exit 2 ;;
esac
