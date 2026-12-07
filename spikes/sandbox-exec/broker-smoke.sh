#!/usr/bin/env bash
# Smoke reproducible del broker de ejecución (decisión #55 / #2 / #53).
# Prueba que el motor se AUTO-DISPARA: el BrokerRunner real del core (en cak-node,
# sin socket docker) le pide al broker correr un sandbox de validación aislado; el
# broker lo corre en el daemon y devuelve el veredicto. Más la prueba adversaria
# de que el broker rechaza toda forma insegura con 400.
#
# Prerrequisitos: el stack dev levantado con el servicio cak-exec-broker
# (docker compose up -d --build cak-exec-broker) y el core construido
# (make build). Corre desde la máquina con acceso al daemon:
#
#   bash broker-smoke.sh
set -eu
# Secreto compartido con el broker de ejecución (make broker-token): sin él el broker responde 401.
BROKER_TOKEN_FILE="${CAK_EXEC_BROKER_TOKEN_FILE:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/openbao/.secrets/exec-broker.env}"
[ -s "$BROKER_TOKEN_FILE" ] || { echo "Falta $BROKER_TOKEN_FILE: correr 'make broker-token' y recrear el broker (make broker-refresh)." >&2; exit 2; }
HERE="$(cd "$(dirname "$0")" && pwd)"
BROKER_URL="http://cak-exec-broker:8077"

docker pull -q eclipse-temurin:21-jdk >/dev/null

echo "== e2e: el motor dispara la verificación vía el broker =="
docker cp "$HERE/broker-e2e.mjs" cak-node:/tmp/broker-e2e.mjs
docker exec --env-file "$BROKER_TOKEN_FILE" -e CAK_EXEC_BROKER_URL="$BROKER_URL" cak-node node /tmp/broker-e2e.mjs

echo
echo "== adversaria: el broker rechaza formas inseguras (400) =="
docker cp "$HERE/broker-teeth.mjs" cak-node:/tmp/broker-teeth.mjs
docker exec --env-file "$BROKER_TOKEN_FILE" cak-node node /tmp/broker-teeth.mjs

echo
echo "SMOKE DEL BROKER OK"
