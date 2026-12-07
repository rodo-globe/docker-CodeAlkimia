#!/usr/bin/env bash
# Corre verify-from-product.mjs dentro de cak-node contra el core de desarrollo.
# Requiere: make source-db-up, ./seed.sh y el core corriendo (make run-core).
#   CAK_PASSWORD           clave del usuario administrador del seed de desarrollo
#   CAK_ORIGIN_ACCOUNT     cak_lector (por defecto) o cak_lector_minimo
#   CAK_ONLY_ACCESS=1      solo declara la base y corre la prueba de acceso
#   CAK_TRY_SERVICE_NAME=1 intenta antes declararla por nombre de servicio (la política de red la rechaza)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
[ -f "$ROOT/.env" ] && set -a && . "$ROOT/.env" && set +a
: "${CAK_PASSWORD:?definir CAK_PASSWORD (usuario administrador del seed de desarrollo)}"
docker exec -i \
  -e CAK_PASSWORD="$CAK_PASSWORD" \
  -e CAK_ORIGIN_PASSWORD="${CAK_SQLSERVER_READER_PASSWORD:-Cak.Lector.Passw0rd}" \
  -e CAK_ORIGIN_PORT="${CAK_SQLSERVER_PORT:-11433}" \
  -e CAK_ORIGIN_ACCOUNT="${CAK_ORIGIN_ACCOUNT:-cak_lector}" \
  -e CAK_ORIGIN_HOST="${CAK_ORIGIN_HOST:-172.23.0.166}" \
  -e CAK_ONLY_ACCESS="${CAK_ONLY_ACCESS:-}" \
  -e CAK_TRY_SERVICE_NAME="${CAK_TRY_SERVICE_NAME:-}" \
  -e CAK_UPLOAD="${CAK_UPLOAD:-}" \
  -e CAK_PROJECT_NAME="${CAK_PROJECT_NAME:-Origen SQL Server · proyecto de prueba}" \
  cak-node node --input-type=module - < "$HERE/verify-from-product.mjs"
