# Evidence — migración de datos real cross-DBMS + V2 en vivo (HOM-002)

Prueba la **migración de datos de verdad**: el motor lee el **MySQL** de la app
origen de referencia (Seam/JSF, «Pedidos»), convierte por el `DataMapping` y
**carga los datos en un PostgreSQL destino**; después verifica la equivalencia de
datos (V2) leyendo **las dos bases vivas** — no el `seed.json`. Es el paso que el
test en memoria `equivalence-v2.spec.ts` dejaba para "Bloque E (HOM), donde estas
bases realmente corren".

El núcleo puro (US-026: `DataConverter` + `DataReconciler` + `Normalizer`) se
reutiliza **sin cambios**. Lo nuevo son sólo los bordes de E/S:

- `MysqlSourceReader` / `PostgresSourceReader` — leen un DBMS vivo a un `Dataset`,
  canonicalizando el escalar en el borde (p. ej. `pg` devuelve `bigint`/`numeric`
  como string; `mysql2` devuelve `BIGINT` como número y `DECIMAL` como string) para
  que una lectura MySQL y una PostgreSQL de datos equivalentes comparen byte a byte.
- `PostgresTargetWriter` — crea el esquema destino (el MER destino) y carga el
  `Dataset` convertido; idempotente (drop-and-recreate), migración repetible.
- `DataMigrationService.migrate` — orquesta leer → convertir → escribir.
- `DataEquivalenceService.verifyV2Live` — lee ambas bases vivas y reconcilia/registra
  con el mismo mecanismo que `verifyV2`.

## Correr

```
make hom-data-migration
```

Levanta la app origen de referencia (Seam/JSF + MySQL, sembrada §3.4 por Hibernate),
corre la migración real hacia un Postgres destino efímero y verifica V2 en vivo.
Requiere el stack dev del producto (`make up`) y el core instalado (`make install`).

## Resultado (2026-12-01)

```
==> Levantando la app origen de referencia (Seam/JSF + MySQL)…
==> Esperando el seed canónico §3.4 en el MySQL origen…
    MySQL origen sembrado: 4 clientes, 6 pedidos.
==> Migración real + V2 en vivo (MySQL 172.22.0.1:19306 → PostgreSQL destino)…
 ✓ test/data-migration-live.spec.ts (2 tests) 1172ms
 Test Files  1 passed (1)
      Tests  2 passed (2)
OK — migración cross-DBMS + V2 en vivo verificadas sobre bases reales.
```

- **Migración**: 4 `cliente` + 6 `pedido` leídos del MySQL del Seam y materializados
  en el PostgreSQL destino (10 filas, `totalRows === 10`).
- **V2 en vivo (equivalente)**: `verifyV2Live` lee ambas bases, reconcilia por
  proyección canónica y registra el veredicto `passed` (coverage 1, 2 tablas).
- **V2 en vivo (divergente)**: al corromper una fila destino (`monto` alterado que la
  migración nunca produciría), `verifyV2Live` da `failed` con `mismatches ≥ 1`.

## Qué queda probado

1. **El motor migra datos de verdad entre dos motores reales** (MySQL → PostgreSQL),
   no siembra el destino: lee el origen vivo, convierte y escribe el destino.
2. **V2 se ancla en las dos bases vivas** (`verifyV2Live`), no en el seed; el mismo
   mecanismo de equivalencia detecta la divergencia introducida.
3. **El núcleo de conversión/reconciliación no cambia**: la migración real es sólo
   E/S en los bordes, lo que valida el diseño de decisión #6 a escala de homologación.

## Qué NO cubre (siguiente)

- Preservación del esquema destino con claves foráneas/índices más allá de la PK
  (acá el MER destino preserva tablas/columnas; FK como constraint queda para el
  caso con cambio de MER por el plano de arquitectura).
- El origen PostgreSQL de HOM-001 (Django): el `PostgresSourceReader` ya existe; falta
  el smoke análogo contra la app Django de referencia.
- Encadenar la migración de datos dentro del ensamblado full-live (datos migrados +
  app destino corriendo sobre ellos) en un único flujo.
