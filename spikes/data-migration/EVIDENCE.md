# Evidence — migración de datos real cross-DBMS + V2 en vivo (HOM-002)

Prueba la **migración de datos de verdad**: el motor lee el **MySQL** de la app
origen de referencia (Seam/JSF, «Pedidos»), convierte por el `DataMapping` y
**carga los datos en un PostgreSQL destino**; después verifica la equivalencia de
datos (V2) leyendo **las dos bases vivas** — no el `seed.json`. Es el paso que el
test en memoria `equivalence-v2.spec.ts` dejaba para "Bloque E (HOM), donde estas
bases realmente corren".

El núcleo puro (US-026: `DataConverter` + `DataReconciler` + `Normalizer`) se
reutiliza **sin cambios**. Lo nuevo son sólo los bordes de E/S, que entran como
**extensiones por SPI** (decisión #68): un `DbmsAdapter` por motor registrado en el
`DbmsAdapterRegistry`; el motor resuelve el adapter por id y **nunca nombra un DBMS
concreto**. Agregar un DBMS (SQL Server para homologación #3, Oracle, …) = un adapter
+ una línea `register(...)`, sin tocar el motor. Un adapter keyed por motor sirve
**ambos roles** (PostgreSQL es origen de HOM-001 y destino de todas las migraciones):

- `MysqlSourceReader` / `PostgresSourceReader` (tras `MysqlAdapter`/`PostgresAdapter`) — leen un DBMS vivo a un `Dataset`,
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

Levanta las apps origen de referencia (**Seam/JSF + MySQL** y **Django +
PostgreSQL**, sembradas §3.4), corre la migración real hacia un Postgres destino
efímero y verifica V2 en vivo. Requiere el stack dev del producto (`make up`) y el
core instalado (`make install`).

## Resultado (2026-12-01)

```
==> Levantando las apps origen de referencia (Seam/JSF + MySQL; Django + PostgreSQL)…
    MySQL origen (Seam) sembrado: 4 clientes, 6 pedidos.
    PostgreSQL origen (Django) sembrado: 8 pedidos (§3.4 + altas previas, si hubo).
==> Migración real + V2 en vivo (Seam MySQL → PG destino; Django PG → PG destino)…
 ✓ test/data-migration-live.spec.ts (3 tests) 2194ms
 Test Files  1 passed (1)
      Tests  3 passed (3)
OK — migración de datos (cross-DBMS MySQL→PG y same-engine Django PG→PG con rename
de tablas) + V2 en vivo verificadas sobre bases reales.
```

- **HOM-002 (cross-DBMS)**: 4 `cliente` + 6 `pedido` leídos del **MySQL** del Seam y
  materializados en el PostgreSQL destino; `verifyV2Live` reconcilia ambas bases vivas
  → `passed`; corromper una fila destino → `failed`.
- **HOM-001 (same-engine, rename de tablas)**: la fuente **Django/PostgreSQL** (tablas
  `pedidos_cliente`/`pedidos_pedido`) migra al destino `cliente`/`pedido` — el mapping
  **renombra** las tablas (el MER origen difiere del destino) y V2 reconcilia igual.
  Count-agnóstico: la fuente puede tener filas extra de altas previas; se copia lo que
  está vivo y V2 compara contra esa misma fuente.

## Qué queda probado

1. **El motor migra datos de verdad entre motores reales**, no siembra el destino:
   lee el origen vivo, convierte y escribe el destino — cross-DBMS (MySQL→PG) y
   same-engine con cambio de nombres (Django PG→PG).
2. **V2 se ancla en las dos bases vivas** (`verifyV2Live`), no en el seed; el mismo
   mecanismo de equivalencia detecta la divergencia introducida.
3. **El núcleo de conversión/reconciliación no cambia**: la migración real es sólo
   E/S en los bordes, lo que valida el diseño de decisión #6 a escala de homologación.
4. **El `DataMapping` soporta MER distinto** (rename de tablas Django→destino),
   confirmando en concreto que el modelo destino no es siempre idéntico al origen.

## Qué NO cubre (siguiente)

- Preservación del esquema destino con claves foráneas/índices más allá de la PK
  (acá el MER destino preserva columnas; FK como constraint queda para el caso con
  cambio de MER por el plano de arquitectura).
- Encadenar la migración de datos dentro del ensamblado full-live (datos migrados +
  app destino corriendo sobre ellos) en un único flujo.
