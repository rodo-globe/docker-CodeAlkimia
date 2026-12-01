# Evidence — migración de datos SQL Server → PostgreSQL (homologación #3, lado datos)

La **prueba concreta de la decisión #68**: incorporar un DBMS nuevo es **un archivo
adapter + una línea `register(...)`**, sin tocar el motor de migración/equivalencia.
Acá el DBMS nuevo es **Microsoft SQL Server** (el origen de homologación #3, ASP.NET).

No necesita la app ASP.NET completa: levanta un **SQL Server efímero** (Developer
Edition, en Docker) sembrado con los datos canónicos §3.4, migra sus datos a un
**PostgreSQL destino** por el motor (`DataMigrationService` resolviendo el
`SqlServerAdapter` del registry) y verifica **V2 leyendo las DOS bases vivas**
(`DataReconciler` sobre el SQL Server origen ↔ el PostgreSQL destino migrado), con
contraprueba. Deja el host limpio (el contenedor efímero se derriba al terminar).

## Qué se agregó (y qué NO cambió)

- **Nuevo** (`core/src/modules/data/`): `sqlserver-source-reader.ts` (`SqlServerSourceReader`, driver `mssql`) + `adapters/sqlserver.adapter.ts` (`SqlServerAdapter`, id `sqlserver`, dialectos `sqlserver`/`mssql`, **source-only** — PostgreSQL es el destino de las migraciones). **Una línea** en `DataModule`: `registry.register(new SqlServerAdapter())`. Deps: `mssql` (MIT) + `@types/mssql`.
- **Sin cambios**: `DataMigrationService`, `DataReconciler`/`DataConverter`, `verifyV2Live`, el registry. El motor resuelve el adapter **por id** y nunca nombra un motor concreto.
- **Canonicalización del borde**: `mssql` devuelve `DECIMAL`/`MONEY` como **número** de JS (p. ej. `1250.00` → `1250`), lo que perdería la escala que el `numeric` de PostgreSQL preserva. El reader reformatea cada columna numérica a su **escala declarada** (de la metadata de columnas del driver) antes de la canonicalización compartida → `1250` → `"1250.00"`, byte-idéntico al destino. El resto (bigints, fechas, nulls) pasa por el mismo canonicalizador que MySQL/PostgreSQL.

## Correr

```
make hom-sqlserver
```

Requiere el stack dev (`make up`) con `cak-node` y `cak-postgres`, y el core
construido (`make build`) con la dep `mssql`. Baja la imagen de SQL Server la
primera vez (~1.5 GB). No usa el modelo.

## Resultado (2026-12-01)

```
==> Levantando un SQL Server efímero (Developer Edition) en cak-network…
==> Esperando a que SQL Server acepte conexiones…
    SQL Server listo (sqlcmd: /opt/mssql-tools18/bin/sqlcmd).
==> Sembrando §3.4 (4 clientes, 6 pedidos) en el SQL Server origen…
(4 rows affected)
(6 rows affected)
==> Migración real SQL Server → PostgreSQL + V2 en vivo sobre las dos bases…
 ✓ test/data-migration-live.spec.ts (4 tests | 3 skipped) 458ms
 Test Files  1 passed (1)
      Tests  1 passed | 3 skipped (4)
OK — migración de datos SQL Server → PostgreSQL (homologación #3, lado datos) + V2 en vivo verificadas.
```

El test (`HOM-003` en `core/test/data-migration-live.spec.ts`, gated por
`CAK_TEST_MSSQL_URL`) migra los 4 `cliente` + 6 `pedido` del SQL Server a un
PostgreSQL destino efímero, reconcilia **origen ↔ destino** en vivo (`passed`) y la
**contraprueba** (una fila con `monto` adulterado) da `failed`.

## Qué queda probado

1. **La extensibilidad por DBMS de la decisión #68 es real y verificada con un
   segundo motor de origen** (SQL Server, además de MySQL y PostgreSQL): el adapter
   + la línea `register` bastaron; el motor no cambió.
2. **El dinero reconcilia byte-exacto cross-engine**: la canonicalización de escala
   del borde SQL Server casa con el `numeric` de PostgreSQL (decisión #3).
3. **Pre-arma homologación #3 (ASP.NET/SQL Server)** del lado de datos: cuando entre
   la app de referencia ASP.NET, la lectura de su DBMS ya está construida y probada.

## Qué NO cubre (siguiente)

- La homologación #3 **completa** (extractores de C#/ASP.NET → spec, perfiles destino
  Angular + .NET Core / Node): esto es sólo el **borde de datos**.
- SQL Server como **destino** (`openWriter`): hoy innecesario — PostgreSQL es el
  destino de todas las migraciones; agregarlo sería una ampliación del mismo adapter.
