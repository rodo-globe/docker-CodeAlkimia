#!/usr/bin/env bash
# Smoke reproducible del deploy de la app destino vía el broker (decisión #53/#55).
# El BrokerDeployer real del core (en cak-node, sin socket) le pide al broker
# construir+correr una app Java mínima; el broker la levanta en su red PROPIA del deploy
# (aislada de cak-network y de otros deploys, #62) con un puerto publicado, y el cliente la ALCANZA. Luego la baja.
#
# Prerrequisitos: stack dev con cak-exec-broker levantado y el core construido.
#   bash broker-app-smoke.sh
set -eu
# Secreto compartido con el broker de ejecución (make broker-token): sin él el broker responde 401.
BROKER_TOKEN_FILE="${CAK_EXEC_BROKER_TOKEN_FILE:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/openbao/.secrets/exec-broker.env}"
[ -s "$BROKER_TOKEN_FILE" ] || { echo "Falta $BROKER_TOKEN_FILE: correr 'make broker-token' y recrear el broker (make broker-refresh)." >&2; exit 2; }
HERE="$(cd "$(dirname "$0")" && pwd)"
BROKER_URL="http://cak-exec-broker:8077"
PORT=14300

docker cp "$HERE/broker-deploy.mjs" cak-node:/tmp/broker-deploy.mjs

echo "== up: el motor levanta la app destino vía el broker =="
docker exec --env-file "$BROKER_TOKEN_FILE" -e CAK_EXEC_BROKER_URL="$BROKER_URL" cak-node node /tmp/broker-deploy.mjs up

echo "== la app responde en el puerto publicado del host =="
sleep 4
BODY="$(curl -s -m 8 "http://localhost:${PORT}/")"
echo "respuesta: ${BODY}"

echo "== postura: red por-deploy (aislada, #62), caps dropeadas, sin privilegios =="
docker inspect cak-app-hello-demo --format 'net={{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}| CapDrop={{.HostConfig.CapDrop}} | Privileged={{.HostConfig.Privileged}}'

echo "== down: el motor baja la app =="
docker exec --env-file "$BROKER_TOKEN_FILE" -e CAK_EXEC_BROKER_URL="$BROKER_URL" cak-node node /tmp/broker-deploy.mjs down

if echo "$BODY" | grep -q 'corriendo via el broker'; then
  echo "SMOKE DE APP OK: el motor levanto la app destino, respondio y se bajo"
else
  echo "SMOKE DE APP FALLO"; exit 1
fi
