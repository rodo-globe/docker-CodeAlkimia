#!/usr/bin/env bash
# Smoke HOM-002 it.5b-ii-b — OPCIONES DINAMICAS DE SELECT: migra el `alta` real de
# «Pedidos» a React con el LLM (contrato ampliado: prop `options` + marca `optionsFrom`),
# lo ensambla proveyendo las opciones de cliente (clientes sembrados) y Playwright
# comprueba placeholder + 4 clientes y la delegacion onAction('crear', {cliente}) — con
# video + captions (#63) como evidencia. No usa el broker (render por setContent).
#
# Requiere: core construido, Chromium + React UMD en cak-node, el modelo local. La key va
# por entorno (NO queda en disco del repo):
#   CAK_STATION_LLM_KEY=... CAK_OPENAI_BASE_URL=http://<host>:8094/v1 \
#   CAK_LOCAL_CODE_MODEL='unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF:Q6_K' \
#   [CAK_EVIDENCE_LOCALE=es|en] bash hom-alta-options-v3-smoke.sh
# La evidencia queda en spikes/sandbox-exec/_evidence/ (gitignored).
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
: "${CAK_STATION_LLM_KEY:?set CAK_STATION_LLM_KEY}"
: "${CAK_OPENAI_BASE_URL:?set CAK_OPENAI_BASE_URL}"
: "${CAK_LOCAL_CODE_MODEL:?set CAK_LOCAL_CODE_MODEL}"
LOCALE="${CAK_EVIDENCE_LOCALE:-es}"

docker exec cak-node sh -c 'mkdir -p /tmp/vendor'
docker cp "$HERE/vendor/react.production.min.js" cak-node:/tmp/vendor/react.production.min.js
docker cp "$HERE/vendor/react-dom.production.min.js" cak-node:/tmp/vendor/react-dom.production.min.js
docker cp "$HERE/hom-alta-options-v3.mjs" cak-node:/tmp/hom-alta-options-v3.mjs

set +e
docker exec \
  -e CAK_STATION_LLM_KEY="$CAK_STATION_LLM_KEY" \
  -e CAK_OPENAI_BASE_URL="$CAK_OPENAI_BASE_URL" \
  -e CAK_LOCAL_CODE_MODEL="$CAK_LOCAL_CODE_MODEL" \
  -e CAK_EVIDENCE_LOCALE="$LOCALE" \
  -e PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
  -w /workspace/console \
  cak-node node /tmp/hom-alta-options-v3.mjs
rc=$?
set -e

mkdir -p "$HERE/_evidence"
docker cp cak-node:/tmp/evidence-alta/alta-opciones-dinamicas.webm "$HERE/_evidence/" 2>/dev/null || true
docker cp "cak-node:/tmp/evidence-alta/alta-opciones-dinamicas.$LOCALE.vtt" "$HERE/_evidence/" 2>/dev/null || true
docker cp cak-node:/tmp/evidence-alta/trace.zip "$HERE/_evidence/alta-trace.zip" 2>/dev/null || true
# cleanup sin glob (zsh del host expandiria /tmp/vendor/react*.js localmente)
docker exec cak-node sh -c 'rm -rf /tmp/evidence-alta /tmp/hom-alta-options-v3.mjs /tmp/vendor/react.production.min.js /tmp/vendor/react-dom.production.min.js'
echo "evidencia -> $HERE/_evidence/ (alta-opciones-dinamicas.webm + .$LOCALE.vtt + alta-trace.zip)"
exit $rc
