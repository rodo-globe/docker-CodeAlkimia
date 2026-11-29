#!/usr/bin/env bash
# Smoke de la V3 de una PANTALLA (H0.3): extraer→spec→GENERAR(LLM real)→RENDERIZAR
# (Chromium headless)→VERIFICAR V3. El LLM migra una pantalla JSF a React; se
# transpila y renderiza en un browser aislado contra React UMD vendorizado; el
# sondeo del DOM se compara contra el contrato observable de la pantalla origen.
# Sin pantalla destino escrita a mano.
#
# Requiere: stack dev levantado, el core construido (make build), Chromium horneado
# en cak-node (ya lo usa make screenshots), y el modelo local sirviendo. Pasar la
# key por entorno (NO queda en disco del repo):
#   CAK_STATION_LLM_KEY=... CAK_OPENAI_BASE_URL=http://<host>:8094/v1 \
#   CAK_LOCAL_CODE_MODEL='unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF:Q6_K' \
#   bash screen-v3-smoke.sh
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
: "${CAK_STATION_LLM_KEY:?set CAK_STATION_LLM_KEY}"
: "${CAK_OPENAI_BASE_URL:?set CAK_OPENAI_BASE_URL}"
: "${CAK_LOCAL_CODE_MODEL:?set CAK_LOCAL_CODE_MODEL}"

# React UMD vendorizado (offline) para el render del componente generado.
docker exec cak-node sh -c 'mkdir -p /tmp/vendor'
docker cp "$HERE/vendor/react.production.min.js" cak-node:/tmp/vendor/react.production.min.js
docker cp "$HERE/vendor/react-dom.production.min.js" cak-node:/tmp/vendor/react-dom.production.min.js
docker cp "$HERE/screen-v3.mjs" cak-node:/tmp/screen-v3.mjs

docker exec \
  -e CAK_STATION_LLM_KEY="$CAK_STATION_LLM_KEY" \
  -e CAK_OPENAI_BASE_URL="$CAK_OPENAI_BASE_URL" \
  -e CAK_LOCAL_CODE_MODEL="$CAK_LOCAL_CODE_MODEL" \
  -e PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
  -w /workspace/console \
  cak-node node /tmp/screen-v3.mjs

docker exec cak-node sh -c 'rm -f /tmp/screen-v3.mjs /tmp/vendor/react*.js'
