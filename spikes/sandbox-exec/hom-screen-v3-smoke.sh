#!/usr/bin/env bash
# Smoke HOM-002 it.4a — V3 de las pantallas REALES de «Pedidos» (alta + listado):
# las vistas Seam/JSF del repo de apps de referencia (fixtures en el repo del
# producto) se migran a React con el LLM y se verifican por V3 sobre render real
# en un Chromium aislado. Reusa la maquinaria de H0.3 sobre fuente real.
#
# Requiere: stack dev, core construido (make build), Chromium horneado en cak-node,
# el modelo local sirviendo. Pasar la key por entorno (NO queda en disco del repo):
#   CAK_STATION_LLM_KEY=... CAK_OPENAI_BASE_URL=http://<host>:8094/v1 \
#   CAK_LOCAL_CODE_MODEL='unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF:Q6_K' \
#   bash hom-screen-v3-smoke.sh
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
: "${CAK_STATION_LLM_KEY:?set CAK_STATION_LLM_KEY}"
: "${CAK_OPENAI_BASE_URL:?set CAK_OPENAI_BASE_URL}"
: "${CAK_LOCAL_CODE_MODEL:?set CAK_LOCAL_CODE_MODEL}"

docker exec cak-node sh -c 'mkdir -p /tmp/vendor'
docker cp "$HERE/vendor/react.production.min.js" cak-node:/tmp/vendor/react.production.min.js
docker cp "$HERE/vendor/react-dom.production.min.js" cak-node:/tmp/vendor/react-dom.production.min.js
docker cp "$HERE/hom-screen-v3.mjs" cak-node:/tmp/hom-screen-v3.mjs

docker exec \
  -e CAK_STATION_LLM_KEY="$CAK_STATION_LLM_KEY" \
  -e CAK_OPENAI_BASE_URL="$CAK_OPENAI_BASE_URL" \
  -e CAK_LOCAL_CODE_MODEL="$CAK_LOCAL_CODE_MODEL" \
  -e PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
  -w /workspace/console \
  cak-node node /tmp/hom-screen-v3.mjs

docker exec cak-node sh -c 'rm -f /tmp/hom-screen-v3.mjs /tmp/vendor/react*.js'
