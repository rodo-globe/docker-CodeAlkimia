#!/usr/bin/env bash
# Smoke HOM-002 it.5b-ii — la SPA REACT MIGRADA: la pantalla «listado» real de
# «Pedidos» migrada a un componente React por el LLM (it.4a), ensamblada en una SPA
# servida por el backend ensamblado y driveada con datos reales (mostrar los
# sembrados + Filtrar) por Playwright, con video + trace como evidencia (#61).
#
# Requiere: stack dev con cak-exec-broker, core construido, Chromium en cak-node, el
# modelo local. Pasar la key por entorno (NO queda en disco del repo):
#   CAK_STATION_LLM_KEY=... CAK_OPENAI_BASE_URL=http://<host>:8094/v1 \
#   CAK_LOCAL_CODE_MODEL='unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF:Q6_K' \
#   bash hom-spa-v3-smoke.sh
# La evidencia queda en spikes/sandbox-exec/_evidence/ (gitignored).
set -eu
# Secreto compartido con el broker de ejecución (make broker-token): sin él el broker responde 401.
BROKER_TOKEN_FILE="${CAK_EXEC_BROKER_TOKEN_FILE:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/openbao/.secrets/exec-broker.env}"
[ -s "$BROKER_TOKEN_FILE" ] || { echo "Falta $BROKER_TOKEN_FILE: correr 'make broker-token' y recrear el broker (make broker-refresh)." >&2; exit 2; }
HERE="$(cd "$(dirname "$0")" && pwd)"
: "${CAK_STATION_LLM_KEY:?set CAK_STATION_LLM_KEY}"
: "${CAK_OPENAI_BASE_URL:?set CAK_OPENAI_BASE_URL}"
: "${CAK_LOCAL_CODE_MODEL:?set CAK_LOCAL_CODE_MODEL}"

docker exec cak-node sh -c 'mkdir -p /tmp/vendor'
docker cp "$HERE/vendor/react.production.min.js" cak-node:/tmp/vendor/react.production.min.js
docker cp "$HERE/vendor/react-dom.production.min.js" cak-node:/tmp/vendor/react-dom.production.min.js
docker cp "$HERE/hom-spa-v3.mjs" cak-node:/tmp/hom-spa-v3.mjs

set +e
docker exec \
  -e CAK_STATION_LLM_KEY="$CAK_STATION_LLM_KEY" \
  -e CAK_OPENAI_BASE_URL="$CAK_OPENAI_BASE_URL" \
  -e CAK_LOCAL_CODE_MODEL="$CAK_LOCAL_CODE_MODEL" \
  --env-file "$BROKER_TOKEN_FILE" -e CAK_EXEC_BROKER_URL=http://cak-exec-broker:8077 \
  -e PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
  -w /workspace/console \
  cak-node node /tmp/hom-spa-v3.mjs
rc=$?
set -e

mkdir -p "$HERE/_evidence"
docker cp cak-node:/tmp/evidence-spa/spa-listado-filtrar.webm "$HERE/_evidence/" 2>/dev/null || true
docker cp cak-node:/tmp/evidence-spa/trace.zip "$HERE/_evidence/spa-trace.zip" 2>/dev/null || true
# cleanup sin glob (zsh del host expandiria /tmp/vendor/react*.js localmente)
docker exec cak-node sh -c 'rm -rf /tmp/evidence-spa /tmp/hom-spa-v3.mjs /tmp/vendor/react.production.min.js /tmp/vendor/react-dom.production.min.js'
echo "evidencia -> $HERE/_evidence/ (spa-listado-filtrar.webm + spa-trace.zip)"
exit $rc
