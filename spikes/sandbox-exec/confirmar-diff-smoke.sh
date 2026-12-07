#!/usr/bin/env bash
# Smoke HOM-002 it.4d — V1 DIFERENCIAL de Pedido.confirmar: la estrategia de oraculo
# mas fuerte (decision #57-1). Corre la misma bateria (modo grabador) sobre la
# funcion ORIGEN (Seam, saneada de JPA) y sobre la funcion DESTINO (migrada por el
# LLM), cada una aislada en el broker, y compara las salidas. El oraculo es
# EMPIRICO: lo que el origen realmente hace, no un valor afirmado a mano.
#
# Requiere: stack dev con cak-exec-broker, core construido, y el modelo local.
# Pasar la key por entorno (NO queda en disco del repo):
#   CAK_STATION_LLM_KEY=... CAK_OPENAI_BASE_URL=http://<host>:8094/v1 \
#   CAK_LOCAL_CODE_MODEL='unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF:Q6_K' \
#   bash confirmar-diff-smoke.sh
set -eu
# Secreto compartido con el broker de ejecución (make broker-token): sin él el broker responde 401.
BROKER_TOKEN_FILE="${CAK_EXEC_BROKER_TOKEN_FILE:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/openbao/.secrets/exec-broker.env}"
[ -s "$BROKER_TOKEN_FILE" ] || { echo "Falta $BROKER_TOKEN_FILE: correr 'make broker-token' y recrear el broker (make broker-refresh)." >&2; exit 2; }
HERE="$(cd "$(dirname "$0")" && pwd)"
: "${CAK_STATION_LLM_KEY:?set CAK_STATION_LLM_KEY}"
: "${CAK_OPENAI_BASE_URL:?set CAK_OPENAI_BASE_URL}"
: "${CAK_LOCAL_CODE_MODEL:?set CAK_LOCAL_CODE_MODEL}"

docker cp "$HERE/confirmar-diff.mjs" cak-node:/tmp/confirmar-diff.mjs
docker exec \
  -e CAK_STATION_LLM_KEY="$CAK_STATION_LLM_KEY" \
  -e CAK_OPENAI_BASE_URL="$CAK_OPENAI_BASE_URL" \
  -e CAK_LOCAL_CODE_MODEL="$CAK_LOCAL_CODE_MODEL" \
  --env-file "$BROKER_TOKEN_FILE" -e CAK_EXEC_BROKER_URL=http://cak-exec-broker:8077 \
  cak-node node /tmp/confirmar-diff.mjs
docker exec cak-node rm -f /tmp/confirmar-diff.mjs
