#!/usr/bin/env bash
# Captura la pantalla «Modelo de datos» del proyecto de prueba (screenshots.mjs)
# dentro de cak-node y deja los PNG en ./shots. Requiere la consola sirviendo
# (make serve-console) y CAK_PASSWORD como en run.sh.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
: "${CAK_PASSWORD:?definir CAK_PASSWORD (usuario administrador del seed de desarrollo)}"
docker exec -i -w /workspace/console -u "$(id -u):$(id -g)" -e HOME=/tmp \
  -e PLAYWRIGHT_BROWSERS_PATH=/ms-playwright -e CAK_PASSWORD="$CAK_PASSWORD" -e CAK_SHOTS=/tmp/cak-sqlserver-shots \
  cak-node node --input-type=module - < "$HERE/screenshots.mjs"
mkdir -p "$HERE/shots"
docker cp cak-node:/tmp/cak-sqlserver-shots/. "$HERE/shots/"
