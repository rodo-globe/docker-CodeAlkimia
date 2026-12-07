#!/usr/bin/env bash
# Smoke HOM-002 it.5a — ENSAMBLADO: la app «Pedidos» destino armada y CORRIENDO,
# manejada por los 3 flujos reales (alta -> confirmar -> listar, con estado hilado)
# via el FlowVerificationService real (V3 de flujo). El servicio orquestador lo
# migra el LLM; el dominio/andamiaje es del perfil de destino; el repositorio se
# siembra desde el fixture canonico seed.json. Walking skeleton del entregable
# (el empaquetado Spring Boot+Maven+Postgres y el front React son it.5b).
#
# Requiere: stack dev con cak-exec-broker, core construido, y el modelo local.
# Pasar la key por entorno (NO queda en disco del repo):
#   CAK_STATION_LLM_KEY=... CAK_OPENAI_BASE_URL=http://<host>:8094/v1 \
#   CAK_LOCAL_CODE_MODEL='unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF:Q6_K' \
#   bash hom-app-v3-smoke.sh
set -eu
# Secreto compartido con el broker de ejecución (make broker-token): sin él el broker responde 401.
BROKER_TOKEN_FILE="${CAK_EXEC_BROKER_TOKEN_FILE:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/openbao/.secrets/exec-broker.env}"
[ -s "$BROKER_TOKEN_FILE" ] || { echo "Falta $BROKER_TOKEN_FILE: correr 'make broker-token' y recrear el broker (make broker-refresh)." >&2; exit 2; }
HERE="$(cd "$(dirname "$0")" && pwd)"
: "${CAK_STATION_LLM_KEY:?set CAK_STATION_LLM_KEY}"
: "${CAK_OPENAI_BASE_URL:?set CAK_OPENAI_BASE_URL}"
: "${CAK_LOCAL_CODE_MODEL:?set CAK_LOCAL_CODE_MODEL}"

docker cp "$HERE/hom-app-v3.mjs" cak-node:/tmp/hom-app-v3.mjs
docker exec \
  -e CAK_STATION_LLM_KEY="$CAK_STATION_LLM_KEY" \
  -e CAK_OPENAI_BASE_URL="$CAK_OPENAI_BASE_URL" \
  -e CAK_LOCAL_CODE_MODEL="$CAK_LOCAL_CODE_MODEL" \
  --env-file "$BROKER_TOKEN_FILE" -e CAK_EXEC_BROKER_URL=http://cak-exec-broker:8077 \
  cak-node node /tmp/hom-app-v3.mjs
docker exec cak-node rm -f /tmp/hom-app-v3.mjs
