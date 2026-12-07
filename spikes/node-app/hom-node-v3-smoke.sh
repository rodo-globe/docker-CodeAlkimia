#!/usr/bin/env bash
# Smoke HOM-001 it.5 — el «Pedidos» destino REAL: Node/TypeScript + node-postgres,
# desplegado por el broker MULTI-CONTENEDOR (#62) con una Postgres de verdad como
# SIDECAR en la red por-deploy, sembrada desde seed.json con los NOMBRES FÍSICOS Django
# (pedidos_cliente/pedidos_pedido/cliente_id), driveado por V3 (los 3 flujos: listar,
# alta, confirmar) con video + captions (#63) + V2 (reconciliación cross-naming de las
# dos tablas físicas contra el seed, con contraprueba). El deploy spec se arma con el
# engine (ContainerGenerationService.appDeploySpec('node-persistence', …)). NO usa el
# modelo local — la app es known-good para aislar build+deploy+persistencia.
#
# Requiere: stack dev con cak-exec-broker (dist actualizado), core construido, Chromium
# en cak-node, y red en cak-node (npm) + en el daemon del broker (build npm ci + tsc).
#   [CAK_EVIDENCE_LOCALE=es|en] bash hom-node-v3-smoke.sh
# La evidencia queda en spikes/node-app/_evidence/ (gitignored).
set -eu
# Secreto compartido con el broker de ejecución (make broker-token): sin él el broker responde 401.
BROKER_TOKEN_FILE="${CAK_EXEC_BROKER_TOKEN_FILE:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/openbao/.secrets/exec-broker.env}"
[ -s "$BROKER_TOKEN_FILE" ] || { echo "Falta $BROKER_TOKEN_FILE: correr 'make broker-token' y recrear el broker (make broker-refresh)." >&2; exit 2; }
HERE="$(cd "$(dirname "$0")" && pwd)"
LOCALE="${CAK_EVIDENCE_LOCALE:-es}"

docker cp "$HERE/hom-node-v3.mjs" cak-node:/tmp/hom-node-v3.mjs

set +e
docker exec \
  --env-file "$BROKER_TOKEN_FILE" -e CAK_EXEC_BROKER_URL=http://cak-exec-broker:8077 \
  -e CAK_EVIDENCE_LOCALE="$LOCALE" \
  -e PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
  -w /workspace/console \
  cak-node node /tmp/hom-node-v3.mjs
rc=$?
set -e

mkdir -p "$HERE/_evidence"
docker cp cak-node:/tmp/evidence-node/node-3-flujos.webm "$HERE/_evidence/" 2>/dev/null || true
docker cp "cak-node:/tmp/evidence-node/node-3-flujos.$LOCALE.vtt" "$HERE/_evidence/" 2>/dev/null || true
docker cp cak-node:/tmp/evidence-node/trace.zip "$HERE/_evidence/node-trace.zip" 2>/dev/null || true
docker exec cak-node sh -c 'rm -rf /tmp/evidence-node /tmp/hom-node-v3.mjs'
echo "evidencia -> $HERE/_evidence/ (node-3-flujos.webm + .$LOCALE.vtt + node-trace.zip)"
exit $rc
