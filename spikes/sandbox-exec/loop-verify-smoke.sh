#!/usr/bin/env bash
# Smoke del lazo completo extraer→spec→GENERAR(LLM real)→correr→VERIFICAR V1 sobre
# el broker (#55). El LLM migra una funcion de negocio; el harness de
# caracterizacion se arma DESDE el codigo generado; el broker lo compila+corre
# aislado y da V1. Sin codigo destino escrito a mano.
#
# Requiere: stack dev con cak-exec-broker levantado, el core construido, y el
# modelo local sirviendo. Pasar la key del modelo por entorno (NO queda en disco
# del repo):
#   CAK_STATION_LLM_KEY=... CAK_OPENAI_BASE_URL=http://<host>:8094/v1 \
#   CAK_LOCAL_CODE_MODEL='unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF:Q6_K' \
#   bash loop-verify-smoke.sh
set -eu
# Secreto compartido con el broker de ejecución (make broker-token): sin él el broker responde 401.
BROKER_TOKEN_FILE="${CAK_EXEC_BROKER_TOKEN_FILE:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/openbao/.secrets/exec-broker.env}"
[ -s "$BROKER_TOKEN_FILE" ] || { echo "Falta $BROKER_TOKEN_FILE: correr 'make broker-token' y recrear el broker (make broker-refresh)." >&2; exit 2; }
HERE="$(cd "$(dirname "$0")" && pwd)"
: "${CAK_STATION_LLM_KEY:?set CAK_STATION_LLM_KEY}"
: "${CAK_OPENAI_BASE_URL:?set CAK_OPENAI_BASE_URL}"
: "${CAK_LOCAL_CODE_MODEL:?set CAK_LOCAL_CODE_MODEL}"

run_loop () {
  docker cp "$HERE/$1" cak-node:/tmp/"$1"
  docker exec \
    -e CAK_STATION_LLM_KEY="$CAK_STATION_LLM_KEY" \
    -e CAK_OPENAI_BASE_URL="$CAK_OPENAI_BASE_URL" \
    -e CAK_LOCAL_CODE_MODEL="$CAK_LOCAL_CODE_MODEL" \
    --env-file "$BROKER_TOKEN_FILE" -e CAK_EXEC_BROKER_URL=http://cak-exec-broker:8077 \
    cak-node node /tmp/"$1"
  docker exec cak-node rm -f /tmp/"$1"
}

echo "== validación de negocio (throw/no-throw) =="
run_loop loop-verify.mjs
echo "== cálculo bug-for-bug (valor de retorno, trunca no redondea) =="
run_loop loop-verify-calc.mjs
