#!/usr/bin/env bash
# Smoke del chequeo de conformidad (doc 11 §3.2 / #49): el piso determinístico de
# la generación LLM-first. Compila codigo valido y roto en el sandbox (via el
# broker, solo javac) y acepta/rechaza. No necesita LLM.
#   bash conformance-smoke.sh
set -eu
# Secreto compartido con el broker de ejecución (make broker-token): sin él el broker responde 401.
BROKER_TOKEN_FILE="${CAK_EXEC_BROKER_TOKEN_FILE:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/openbao/.secrets/exec-broker.env}"
[ -s "$BROKER_TOKEN_FILE" ] || { echo "Falta $BROKER_TOKEN_FILE: correr 'make broker-token' y recrear el broker (make broker-refresh)." >&2; exit 2; }
HERE="$(cd "$(dirname "$0")" && pwd)"
docker cp "$HERE/conformance.mjs" cak-node:/tmp/conformance.mjs
docker exec --env-file "$BROKER_TOKEN_FILE" -e CAK_EXEC_BROKER_URL=http://cak-exec-broker:8077 cak-node node /tmp/conformance.mjs
docker exec cak-node rm -f /tmp/conformance.mjs
