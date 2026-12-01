#!/usr/bin/env bash
# Smoke HOM-001 it.4b-iii (LIVE) — la pantalla Django REAL migrada a ANGULAR por el
# LLM y verificada por V3 sobre render real: extraer→spec→GENERAR(LLM real con
# ANGULAR_SCREEN_PROFILE)→BUILD(toolchain real @angular/build:application)→RENDER
# (Chromium)→VERIFICAR V3 (oráculo compartido). El mecanismo ya quedó probado en
# it.4b-ii con una unidad known-good; acá el único cambio es que el componente lo
# genera el modelo (qwen3coder). Sin pantalla destino escrita a mano.
#
# Requiere: stack dev levantado, el core construido (make build), Chromium horneado
# en cak-node, y el modelo local sirviendo. Pasar la key por entorno (NO queda en
# disco del repo):
#   CAK_STATION_LLM_KEY=... CAK_OPENAI_BASE_URL=http://<host>:8094/v1 \
#   CAK_LOCAL_CODE_MODEL='unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF:Q6_K' \
#   bash hom-angular-v3-live-smoke.sh
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
: "${CAK_STATION_LLM_KEY:?set CAK_STATION_LLM_KEY}"
: "${CAK_OPENAI_BASE_URL:?set CAK_OPENAI_BASE_URL}"
: "${CAK_LOCAL_CODE_MODEL:?set CAK_LOCAL_CODE_MODEL}"

docker cp "$HERE/hom-angular-v3-live.mjs" cak-node:/tmp/hom-angular-v3-live.mjs

set +e
docker exec \
  -e CAK_STATION_LLM_KEY="$CAK_STATION_LLM_KEY" \
  -e CAK_OPENAI_BASE_URL="$CAK_OPENAI_BASE_URL" \
  -e CAK_LOCAL_CODE_MODEL="$CAK_LOCAL_CODE_MODEL" \
  -e PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
  -u "$(id -u):$(id -g)" -e HOME=/tmp -w /workspace/console \
  cak-node node /tmp/hom-angular-v3-live.mjs
rc=$?
set -e

docker exec cak-node rm -f /tmp/hom-angular-v3-live.mjs
exit $rc
