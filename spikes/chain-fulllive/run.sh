#!/usr/bin/env bash
# HOM — encadenado full-stack SOBRE DATOS MIGRADOS: migra de verdad la app origen
# (Seam/JSF + MySQL, «Pedidos» §3.4) a un PostgreSQL destino, y corre el backend +
# la SPA Angular ensamblada SOBRE esos datos migrados, con V2 (datos) + V3 (flujos).
# NO se siembra el destino con el seed: los datos salen de la fuente viva.
#
# Requiere: stack dev del producto levantado (make up) con cak-node y cak-postgres,
# el core construido (make build), y Chromium horneado en cak-node. Docker en el
# host; nada más.
#   bash run.sh
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
REF_DIR="${CAK_REFAPPS_DIR:-/home/rodo/develop/source_code/globe/codealkimia-reference-apps}"

echo "==> Levantando la app origen de referencia (Seam/JSF + MySQL, sembrada §3.4)…"
( cd "$REF_DIR" && docker compose --profile seam up -d >/dev/null )

echo "==> Esperando el seed canónico §3.4 en el MySQL origen (Seam)…"
n=0
for _ in $(seq 1 30); do
  n="$(docker exec cak-refapps-mysql-1 mysql -upedidos -ppedidos pedidos -N \
        -e 'SELECT COUNT(*) FROM pedido' 2>/dev/null || true)"
  [ "${n:-0}" = "6" ] && break
  sleep 4
done
if [ "${n:-0}" != "6" ]; then
  echo "ERROR: el MySQL origen no quedó sembrado (pedido=${n:-0})." >&2
  exit 1
fi
echo "    MySQL origen (Seam) sembrado: 4 clientes, 6 pedidos."

# El MySQL origen publica su puerto en el host (19306); cak-node lo alcanza por el
# gateway del bridge de cak-network (portable). El Postgres destino es el interno.
GW="$(docker network inspect cak-network --format '{{range .IPAM.Config}}{{.Gateway}}{{end}}')"
MYSQL_URL="mysql://pedidos:pedidos@${GW}:19306/pedidos"
PG_URL="postgresql://cak_user:password@postgres:5432/codealkimia"

echo "==> Encadenado: migración real (Seam MySQL ${GW}:19306 → PG destino) + backend + SPA + V2/V3…"
docker cp "$HERE/hom-chain.mjs" cak-node:/tmp/hom-chain.mjs
docker cp "$HERE/../angular-spa/angular-spa-scaffold.mjs" cak-node:/tmp/angular-spa-scaffold.mjs

set +e
docker exec \
  -e PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
  -e CAK_TEST_MYSQL_URL="$MYSQL_URL" \
  -e CAK_TEST_OWNER_PG_URL="$PG_URL" \
  -u "$(id -u):$(id -g)" -e HOME=/tmp -w /workspace/console \
  cak-node node /tmp/hom-chain.mjs
rc=$?
set -e

docker exec cak-node rm -f /tmp/hom-chain.mjs /tmp/angular-spa-scaffold.mjs
if [ "$rc" -eq 0 ]; then
  echo
  echo "OK — encadenado full-stack sobre datos migrados verificado (migración real + backend destino + SPA ensamblada + V2/V3)."
fi
exit $rc
