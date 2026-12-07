#!/usr/bin/env bash
# Smoke reproducible del motor de nivel V3 (verificación de flujo) sobre el broker
# (US-023, habilitado por #55). El FlowVerificationService real del core levanta
# la app destino vía el broker, la maneja por un flujo de 2 pasos con estado,
# compara contra el oráculo y registra V3; fiel -> passed, divergente -> failed.
#
# Prerrequisitos: stack dev con cak-exec-broker levantado (con CAK_APP_PUBLISH_HOST
# apuntando al host alcanzable) y el core construido.
#   bash v3-flow-smoke.sh
set -eu
# Secreto compartido con el broker de ejecución (make broker-token): sin él el broker responde 401.
BROKER_TOKEN_FILE="${CAK_EXEC_BROKER_TOKEN_FILE:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/openbao/.secrets/exec-broker.env}"
[ -s "$BROKER_TOKEN_FILE" ] || { echo "Falta $BROKER_TOKEN_FILE: correr 'make broker-token' y recrear el broker (make broker-refresh)." >&2; exit 2; }
HERE="$(cd "$(dirname "$0")" && pwd)"
docker cp "$HERE/v3-flow.mjs" cak-node:/tmp/v3-flow.mjs
docker exec --env-file "$BROKER_TOKEN_FILE" -e CAK_EXEC_BROKER_URL=http://cak-exec-broker:8077 cak-node node /tmp/v3-flow.mjs
docker exec cak-node rm -f /tmp/v3-flow.mjs
