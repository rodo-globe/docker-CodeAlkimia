#!/usr/bin/env bash
# Homologación #3 (lado datos) — migración REAL cross-DBMS SQL Server → PostgreSQL,
# la prueba concreta de la decisión #68: un DBMS nuevo entra como UN adapter + UNA
# línea `register(...)`, sin tocar el motor. No necesita la app ASP.NET completa:
# levanta un **SQL Server efímero** (Developer Edition, en Docker) sembrado con los
# datos §3.4, migra sus datos a un PostgreSQL destino por el motor (`SqlServerAdapter`
# en el registry) y verifica V2 leyendo las DOS bases vivas. Deja el host limpio.
#
# Requiere: stack dev del producto levantado (make up) con cak-node y cak-postgres,
# el core construido (make build) con la dep `mssql` instalada. Docker en el host.
#   bash run.sh
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"

SS_NAME="cak-mssql-ephemeral"
SS_PASS="Cak.Str0ng.Pass1"   # cumple la complejidad de SQL Server; URL-safe.
SS_IMAGE="mcr.microsoft.com/mssql/server:2022-latest"

cleanup() { docker rm -f "$SS_NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

echo "==> Levantando un SQL Server efímero (Developer Edition) en cak-network…"
docker rm -f "$SS_NAME" >/dev/null 2>&1 || true
docker run -d --name "$SS_NAME" --network cak-network \
  -e ACCEPT_EULA=Y -e MSSQL_SA_PASSWORD="$SS_PASS" -e MSSQL_PID=Developer \
  "$SS_IMAGE" >/dev/null

echo "==> Esperando a que SQL Server acepte conexiones…"
SQLCMD=""
ready=0
for _ in $(seq 1 60); do
  SQLCMD="$(docker exec "$SS_NAME" bash -c 'ls /opt/mssql-tools*/bin/sqlcmd 2>/dev/null | head -1' 2>/dev/null || true)"
  if [ -n "$SQLCMD" ] && docker exec "$SS_NAME" "$SQLCMD" -S localhost -U sa -P "$SS_PASS" -C -l 2 -Q "SELECT 1" >/dev/null 2>&1; then
    ready=1; break
  fi
  sleep 3
done
if [ "$ready" != "1" ]; then
  echo "ERROR: el SQL Server efímero no quedó listo." >&2
  docker logs --tail 30 "$SS_NAME" >&2 || true
  exit 1
fi
echo "    SQL Server listo (sqlcmd: $SQLCMD)."

echo "==> Sembrando §3.4 (4 clientes, 6 pedidos) en el SQL Server origen…"
docker cp "$HERE/seed.sql" "$SS_NAME:/tmp/seed.sql"
docker exec "$SS_NAME" "$SQLCMD" -S localhost -U sa -P "$SS_PASS" -C -b -i /tmp/seed.sql

# cak-node alcanza el SQL Server efímero por nombre de contenedor en cak-network.
MSSQL_URL="sqlserver://sa:${SS_PASS}@${SS_NAME}:1433/pedidos"
PG_URL="postgresql://cak_user:password@postgres:5432/codealkimia"

echo "==> Migración real SQL Server → PostgreSQL + V2 en vivo sobre las dos bases…"
docker exec -u "$(id -u):$(id -g)" -e HOME=/tmp \
  -e CAK_TEST_MSSQL_URL="$MSSQL_URL" \
  -e CAK_TEST_OWNER_PG_URL="$PG_URL" \
  -w /workspace/core cak-node \
  sh -c 'CI=1 ./node_modules/.bin/vitest run test/data-migration-live.spec.ts'

echo
echo "OK — migración de datos SQL Server → PostgreSQL (homologación #3, lado datos) + V2 en vivo verificadas. Un DBMS nuevo = un adapter + una línea register (decisión #68)."
