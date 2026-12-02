#!/usr/bin/env bash
# HOM-002 — migración de datos REAL cross-DBMS (MySQL del Seam → PostgreSQL) y V2
# en vivo sobre AMBAS bases.
#
# Levanta la app ORIGEN de referencia (Seam/JSF + MySQL, que nace sembrada §3.4
# por Hibernate al desplegar), corre la migración real por el motor
# (DataMigrationService: lee el MySQL vivo → convierte por el mapping → crea el
# esquema destino y carga los datos en un PostgreSQL destino efímero) y verifica
# la equivalencia de datos leyendo las DOS bases vivas (verifyV2Live). No se
# siembra el destino: los datos se migran de verdad entre dos motores reales.
#
# Prerrequisitos: stack dev del producto levantado (make up) con cak-node y
# cak-postgres, y el core instalado (make install). Docker en el host; nada más.
#   bash run.sh
set -eu

REF_DIR="${CAK_REFAPPS_DIR:-/home/rodo/develop/source_code/globe/codealkimia-reference-apps}"

echo "==> Levantando las apps origen de referencia (Seam/JSF + MySQL; Django + PostgreSQL)…"
( cd "$REF_DIR" && docker compose --profile seam --profile django up -d >/dev/null )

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

echo "==> Esperando el seed en el PostgreSQL origen (Django)…"
dj=0
for _ in $(seq 1 30); do
  dj="$(docker exec cak-refapps-postgres-1 psql -U pedidos -d pedidos -tAc \
        'SELECT count(*) FROM pedidos_pedido' 2>/dev/null || true)"
  [ "${dj:-0}" -ge 6 ] 2>/dev/null && break
  sleep 4
done
if ! [ "${dj:-0}" -ge 6 ] 2>/dev/null; then
  echo "ERROR: el PostgreSQL origen (Django) no quedó sembrado (pedidos_pedido=${dj:-0})." >&2
  exit 1
fi
echo "    PostgreSQL origen (Django) sembrado: ${dj} pedidos (§3.4 + altas previas, si hubo)."

# Los DBMS origen publican sus puertos en el host (MySQL 19306, PG Django 19432);
# cak-node los alcanza por el gateway del bridge de cak-network (portable).
GW="$(docker network inspect cak-network --format '{{range .IPAM.Config}}{{.Gateway}}{{end}}')"
MYSQL_URL="mysql://pedidos:pedidos@${GW}:19306/pedidos"
PG_SOURCE_URL="postgresql://pedidos:pedidos@${GW}:19432/pedidos"
PG_URL="postgresql://cak_user:password@postgres:5432/codealkimia"

echo "==> Migración real + V2 en vivo (Seam MySQL ${GW}:19306 → PG destino; Django PG ${GW}:19432 → PG destino)…"
docker exec -u "$(id -u):$(id -g)" -e HOME=/tmp \
  -e CAK_TEST_MYSQL_URL="$MYSQL_URL" \
  -e CAK_TEST_PG_SOURCE_URL="$PG_SOURCE_URL" \
  -e CAK_TEST_OWNER_PG_URL="$PG_URL" \
  -w /workspace/core cak-node \
  sh -c 'CI=1 ./node_modules/.bin/vitest run test/data-migration-live.spec.ts test/data-migration-run-live.spec.ts'

echo
echo "OK — migración de datos (cross-DBMS MySQL→PG y same-engine Django PG→PG con rename de tablas) + V2 en vivo verificadas sobre bases reales."
