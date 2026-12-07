#!/usr/bin/env bash
# Smoke HOM-002 it.5b-i — EVIDENCIA (#61): captura de VIDEO + TRACE de un flujo de UI
# real sobre el full-stack ENSAMBLADO corriendo. El backend ensamblado (dominio +
# ports + repositorio sembrado desde el fixture canonico + servicio) sirve ademas la
# UI (listado 6 columnas + alta + confirmar, §3.5); se despliega por el broker y
# Playwright (horneado en cak-node) maneja el flujo (crear -> pendiente -> confirmar
# -> confirmado) grabando video y trace. NO requiere el modelo (servicio known-good).
#
# Requiere: stack dev con cak-exec-broker, core construido, Chromium en cak-node.
# La evidencia queda en cak-node:/tmp/evidence (video .webm + trace.zip); este script
# la vuelca a spikes/sandbox-exec/_evidence/ (gitignored).
set -eu
# Secreto compartido con el broker de ejecución (make broker-token): sin él el broker responde 401.
BROKER_TOKEN_FILE="${CAK_EXEC_BROKER_TOKEN_FILE:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/openbao/.secrets/exec-broker.env}"
[ -s "$BROKER_TOKEN_FILE" ] || { echo "Falta $BROKER_TOKEN_FILE: correr 'make broker-token' y recrear el broker (make broker-refresh)." >&2; exit 2; }
HERE="$(cd "$(dirname "$0")" && pwd)"

docker cp "$HERE/hom-ui-flow-v3.mjs" cak-node:/tmp/hom-ui-flow-v3.mjs
# Los subtitulos se queman en el idioma del proyecto (CAK_EVIDENCE_LOCALE, default es);
# ademas se emite un WebVTT sidecar para subtitulos conmutables en el reproductor.
docker exec \
  --env-file "$BROKER_TOKEN_FILE" -e CAK_EXEC_BROKER_URL=http://cak-exec-broker:8077 \
  -e PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
  -e CAK_EVIDENCE_LOCALE="${CAK_EVIDENCE_LOCALE:-es}" \
  cak-node node /tmp/hom-ui-flow-v3.mjs
rc=$?
mkdir -p "$HERE/_evidence"
docker cp cak-node:/tmp/evidence/flujo-alta-confirmar.webm "$HERE/_evidence/" 2>/dev/null || true
docker cp cak-node:/tmp/evidence/trace.zip "$HERE/_evidence/" 2>/dev/null || true
for vtt in $(docker exec cak-node sh -c 'ls /tmp/evidence/flujo-alta-confirmar.*.vtt 2>/dev/null'); do
  docker cp "cak-node:$vtt" "$HERE/_evidence/" 2>/dev/null || true
done
docker exec cak-node rm -rf /tmp/evidence /tmp/hom-ui-flow-v3.mjs
echo "evidencia -> $HERE/_evidence/ (flujo-alta-confirmar.webm + .vtt + trace.zip)"
exit $rc
