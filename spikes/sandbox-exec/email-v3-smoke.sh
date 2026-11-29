#!/usr/bin/env bash
# Smoke reproducible del email V3 (el borde / punto de integración #44) sobre el
# broker (#55) + mailpit. Cierra el flujo del email diferido de H0.4: la app
# migrada manda el email de confirmacion por SMTP; el FlowVerificationService
# maneja el flujo y, con un paso de borde, le pregunta a mailpit si el email
# salio. Fiel -> V3 passed; divergente (no manda) -> V3 failed en el paso del borde.
#
# Prerrequisitos: stack dev con cak-exec-broker y cak-mailpit levantados, y el
# core construido.  bash email-v3-smoke.sh
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
docker cp "$HERE/email-v3.mjs" cak-node:/tmp/email-v3.mjs
docker exec -e CAK_EXEC_BROKER_URL=http://cak-exec-broker:8077 cak-node node /tmp/email-v3.mjs
docker exec cak-node rm -f /tmp/email-v3.mjs
