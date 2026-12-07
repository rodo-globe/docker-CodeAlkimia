#!/usr/bin/env bash
# Smoke HOM-001 it.4b-iii (Node, LIVE) — una función Django REAL migrada a NODE por el
# LLM y verificada por V1 sobre ejecución real por el broker: el modelo (qwen3coder)
# migra clean_monto (validación del monto) al destino Node con NODE_SERVICE_PROFILE, y
# el harness de caracterización TS la corre en un node:22-bookworm aislado
# (type-stripping, sin red). El mecanismo ya quedó probado con una unidad known-good
# (it.4b-iv); acá el único cambio es que la unidad la genera el modelo. Con contraprueba.
#
# Requiere: stack dev con cak-exec-broker (dist actualizado), core construido, y el
# modelo local sirviendo. Pasar la key por entorno (NO queda en disco del repo):
#   CAK_STATION_LLM_KEY=... CAK_OPENAI_BASE_URL=http://<host>:8094/v1 \
#   CAK_LOCAL_CODE_MODEL='unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF:Q6_K' \
#   bash hom-node-v1-live-smoke.sh
set -eu
# Secreto compartido con el broker de ejecución (make broker-token): sin él el broker responde 401.
BROKER_TOKEN_FILE="${CAK_EXEC_BROKER_TOKEN_FILE:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/openbao/.secrets/exec-broker.env}"
[ -s "$BROKER_TOKEN_FILE" ] || { echo "Falta $BROKER_TOKEN_FILE: correr 'make broker-token' y recrear el broker (make broker-refresh)." >&2; exit 2; }
HERE="$(cd "$(dirname "$0")" && pwd)"
: "${CAK_STATION_LLM_KEY:?set CAK_STATION_LLM_KEY}"
: "${CAK_OPENAI_BASE_URL:?set CAK_OPENAI_BASE_URL}"
: "${CAK_LOCAL_CODE_MODEL:?set CAK_LOCAL_CODE_MODEL}"

docker cp "$HERE/hom-node-v1-live.mjs" cak-node:/tmp/hom-node-v1-live.mjs

set +e
docker exec \
  -e CAK_STATION_LLM_KEY="$CAK_STATION_LLM_KEY" \
  -e CAK_OPENAI_BASE_URL="$CAK_OPENAI_BASE_URL" \
  -e CAK_LOCAL_CODE_MODEL="$CAK_LOCAL_CODE_MODEL" \
  --env-file "$BROKER_TOKEN_FILE" -e CAK_EXEC_BROKER_URL=http://cak-exec-broker:8077 \
  cak-node node /tmp/hom-node-v1-live.mjs
rc=$?
set -e

docker exec cak-node rm -f /tmp/hom-node-v1-live.mjs
exit $rc
