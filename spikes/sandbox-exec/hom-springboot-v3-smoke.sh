#!/usr/bin/env bash
# Smoke HOM-002 it.5b-iii-b — el «Pedidos» destino REAL: Spring Boot + Maven + JPA,
# desplegado por el broker MULTI-CONTENEDOR (#62) con una Postgres de verdad como
# SIDECAR en la red por-deploy, sembrada desde seed.json, y driveado por V3 (los 3
# flujos: listar, alta, confirmar) con video + captions (#63). El deploy spec se arma
# con el engine (ContainerGenerationService.appDeploySpec → el perfil traduce su recipe
# a dependencies[]). NO usa el modelo local.
#
# Requiere: stack dev con cak-exec-broker (dist actualizado), core construido, Chromium
# en cak-node. El build Maven corre en el daemon del broker (puede tardar la 1ra vez).
#   [CAK_EVIDENCE_LOCALE=es|en] bash hom-springboot-v3-smoke.sh
# La evidencia queda en spikes/sandbox-exec/_evidence/ (gitignored).
set -eu
# Secreto compartido con el broker de ejecución (make broker-token): sin él el broker responde 401.
BROKER_TOKEN_FILE="${CAK_EXEC_BROKER_TOKEN_FILE:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/openbao/.secrets/exec-broker.env}"
[ -s "$BROKER_TOKEN_FILE" ] || { echo "Falta $BROKER_TOKEN_FILE: correr 'make broker-token' y recrear el broker (make broker-refresh)." >&2; exit 2; }
HERE="$(cd "$(dirname "$0")" && pwd)"
LOCALE="${CAK_EVIDENCE_LOCALE:-es}"

docker cp "$HERE/hom-springboot-v3.mjs" cak-node:/tmp/hom-springboot-v3.mjs

set +e
docker exec \
  --env-file "$BROKER_TOKEN_FILE" -e CAK_EXEC_BROKER_URL=http://cak-exec-broker:8077 \
  -e CAK_EVIDENCE_LOCALE="$LOCALE" \
  -e PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
  -w /workspace/console \
  cak-node node /tmp/hom-springboot-v3.mjs
rc=$?
set -e

mkdir -p "$HERE/_evidence"
docker cp cak-node:/tmp/evidence-spring/springboot-3-flujos.webm "$HERE/_evidence/" 2>/dev/null || true
docker cp "cak-node:/tmp/evidence-spring/springboot-3-flujos.$LOCALE.vtt" "$HERE/_evidence/" 2>/dev/null || true
docker cp cak-node:/tmp/evidence-spring/trace.zip "$HERE/_evidence/springboot-trace.zip" 2>/dev/null || true
docker exec cak-node sh -c 'rm -rf /tmp/evidence-spring /tmp/hom-springboot-v3.mjs /tmp/springctx'
echo "evidencia -> $HERE/_evidence/ (springboot-3-flujos.webm + .$LOCALE.vtt + springboot-trace.zip)"
exit $rc
