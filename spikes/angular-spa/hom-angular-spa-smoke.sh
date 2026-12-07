#!/usr/bin/env bash
# Smoke HOM-001 — SPA Angular ENSAMBLADA driveada por V3 de flujo. Compone dos
# pantallas migradas de «Pedidos» (listado + alta) en una app Angular ruteada
# (zoneless, build fiel a prod con el toolchain real de la consola), cableada a un
# backend §3.4, y la maneja por los tres flujos canónicos (listado+filtro,
# alta+validación+creación, borde email) con V3 — análogo al full-live Node, del
# lado del frente. El scaffold determinista ensambla; las pantallas honran el
# contrato de ensamblado (la generación per-pantalla por el LLM está cerrada en
# hom-angular-v3-live).
#
# Requiere: stack dev levantado, el core construido (make build), Chromium horneado
# en cak-node.
#   bash hom-angular-spa-smoke.sh
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"

docker cp "$HERE/hom-angular-spa.mjs" cak-node:/tmp/hom-angular-spa.mjs
docker cp "$HERE/angular-spa-scaffold.mjs" cak-node:/tmp/angular-spa-scaffold.mjs

set +e
docker exec \
  -e PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
  -u "$(id -u):$(id -g)" -e HOME=/tmp -w /workspace/console \
  cak-node node /tmp/hom-angular-spa.mjs
rc=$?
set -e

docker exec cak-node rm -f /tmp/hom-angular-spa.mjs /tmp/angular-spa-scaffold.mjs
exit $rc
