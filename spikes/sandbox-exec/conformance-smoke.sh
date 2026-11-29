#!/usr/bin/env bash
# Smoke del chequeo de conformidad (doc 11 §3.2 / #49): el piso determinístico de
# la generación LLM-first. Compila codigo valido y roto en el sandbox (via el
# broker, solo javac) y acepta/rechaza. No necesita LLM.
#   bash conformance-smoke.sh
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
docker cp "$HERE/conformance.mjs" cak-node:/tmp/conformance.mjs
docker exec -e CAK_EXEC_BROKER_URL=http://cak-exec-broker:8077 cak-node node /tmp/conformance.mjs
docker exec cak-node rm -f /tmp/conformance.mjs
