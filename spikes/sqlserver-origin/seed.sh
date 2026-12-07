#!/usr/bin/env bash
# Siembra, en el SQL Server del profile `source-db` (make source-db-up), una base
# de prueba que hace de base del origen para verificar el adaptador de SQL Server
# DESDE EL PRODUCTO. El esquema es el mismo de las pruebas de integración del
# adaptador (codealkimia/core/test/fixtures/sqlserver-origin/schema.sql): propio
# de las pruebas, sin relación con ninguna aplicación de referencia.
#
# Crea la base `cak_origen_prueba` y dos cuentas de desarrollo:
#   cak_lector         solo lectura del esquema + VIEW DEFINITION (la cuenta esperada de un origen)
#   cak_lector_minimo  solo lectura de filas (el motor le oculta las definiciones)
# Es repetible: borra y vuelve a crear la base y las cuentas.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
[ -f "$ROOT/.env" ] && set -a && . "$ROOT/.env" && set +a
SA_PASSWORD="${SQLSERVER_SA_PASSWORD:-Cak.Dev.Passw0rd}"
READER_PASSWORD="${CAK_SQLSERVER_READER_PASSWORD:-Cak.Lector.Passw0rd}"   # solo dev
DB=cak_origen_prueba
SCHEMA_FILE="$ROOT/../codealkimia/core/test/fixtures/sqlserver-origin/schema.sql"
SQLCMD=(docker exec -i cak-sqlserver /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -P "$SA_PASSWORD" -C -b -I -f 65001)

"${SQLCMD[@]}" -d master <<SQL
IF DB_ID('$DB') IS NOT NULL BEGIN ALTER DATABASE [$DB] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [$DB]; END;
CREATE DATABASE [$DB];
IF SUSER_ID('cak_lector') IS NOT NULL DROP LOGIN [cak_lector];
IF SUSER_ID('cak_lector_minimo') IS NOT NULL DROP LOGIN [cak_lector_minimo];
CREATE LOGIN [cak_lector] WITH PASSWORD = '$READER_PASSWORD', CHECK_POLICY = OFF;
CREATE LOGIN [cak_lector_minimo] WITH PASSWORD = '$READER_PASSWORD', CHECK_POLICY = OFF;
SQL
"${SQLCMD[@]}" -d "$DB" < "$SCHEMA_FILE" >/dev/null
"${SQLCMD[@]}" -d "$DB" <<'SQL'
CREATE USER [cak_lector] FOR LOGIN [cak_lector] WITH DEFAULT_SCHEMA = [logística];
GRANT SELECT ON SCHEMA::[logística] TO [cak_lector];
GRANT VIEW DEFINITION TO [cak_lector];
CREATE USER [cak_lector_minimo] FOR LOGIN [cak_lector_minimo];
GRANT SELECT ON SCHEMA::[logística] TO [cak_lector_minimo];
SQL
echo "Base $DB sembrada en cak-sqlserver (esquema logística). Cuentas: cak_lector, cak_lector_minimo."
