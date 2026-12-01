# Evidence — encadenado full-stack sobre DATOS MIGRADOS (HOM)

Une en **un único flujo** las tres capas que los spikes `data-migration` y
`angular-spa` dejaban como "siguiente": la **migración de datos real**, el
**backend de la app destino** y la **SPA Angular ensamblada**, todo corriendo
**sobre los datos migrados** — no sobre el seed.

```
fuente viva (Seam/JSF + MySQL, «Pedidos» §3.4)
  → migración REAL por el motor (DataMigrationService: lee el MySQL vivo,
    convierte por el DataMapping, crea el esquema destino y carga el PostgreSQL)
  → el backend de la app destino LEE ese Postgres migrado (node-postgres, no el seed)
  → la SPA Angular ENSAMBLADA (listado + alta ruteadas) corre sobre ese backend
  → V2 (datos, dos lecturas vivas) + V3 (los 3 flujos canónicos) sobre la SPA
```

El punto que Rodo fijó se cumple de punta a punta: **no se siembra el destino con
el `seed.json`**. Los datos salen de la app origen de referencia y se migran de
verdad entre dos motores; la app destino (backend + SPA) corre **sobre los datos
migrados**. El núcleo de conversión (US-026) y el scaffold de la SPA
(`angular-spa-render`) se reutilizan **sin cambios**; lo nuevo es sólo el
**ensamblado de las capas** en un flujo.

## Correr

```
make hom-chain
```

Levanta la app origen (**Seam/JSF + MySQL**, sembrada §3.4), migra sus datos a un
PostgreSQL destino (schema efímero aislado), y corre el backend + la SPA ensamblada
sobre esos datos, con V2/V3. Requiere el stack dev (`make up`), el core construido
(`make build`) y Chromium horneado en `cak-node`. No usa el modelo.

## Resultado (2026-12-01)

```
== 1) migración real: Seam MySQL (vivo) → Postgres destino (schema chain_target) ==
   migrado -> [{"table":"pedidos_cliente","rows":4},{"table":"pedidos_pedido","rows":6}] | total 10
   V2 -> passed [{"table":"pedidos_cliente","matched":true},{"table":"pedidos_pedido","matched":true}] | contraprueba -> failed(ok)
   destino migrado -> 4 clientes, 6 pedidos (3 pendientes)
== 3) ng build (SPA ensamblada: 2 pantallas + routing) ==
Application bundle generation complete. [5.009 seconds]

== encadenado: V2 (datos) + V3 (flujos) sobre DATOS MIGRADOS ==
  OK  V2 datos (MySQL origen ↔ PG destino migrado)
  OK  V2 contraprueba (fila adulterada) → failed
  OK  listado muestra 6 pedidos migrados
  OK  V3 pantalla listado (screenMatches)
  OK  filtro pendiente -> 3 filas
  OK  alta: select con 4 clientes migrados
  OK  alta inválida (monto 0) -> error y no navega
  OK  alta válida -> listado con 7 filas (pedido nuevo persistido)
  OK  confirmar nuevo pedido -> confirmado (persistido)
  OK  borde email: 1 confirmación a ada@example.com
  OK  sin errores de runtime en la SPA
  OK  contraprueba pantalla (sin filtrar) -> V3 failed
```

## Qué queda probado

1. **Las tres capas encadenadas sobre datos migrados**: la app origen se migra de
   verdad (Seam MySQL → PostgreSQL destino, cross-DBMS) y el backend destino **lee
   esos datos migrados** (no el seed); la SPA ensamblada corre sobre ese backend.
2. **V2 (datos) sobre dos lecturas vivas**: el `DataReconciler` concilia el MySQL
   origen contra el PostgreSQL destino migrado (`passed`); la contraprueba (una fila
   adulterada) da `failed`. El mismo núcleo puro de US-026, sin cambios.
3. **V3 (flujos) sobre la SPA ensamblada contra datos migrados**: los 3 flujos
   canónicos (listado + filtro, alta + validación + creación, confirmar) end-to-end;
   el **alta y el confirmar se persisten en el Postgres migrado** (no en memoria), y
   el borde del email se ejerce. Counts **leídos del destino migrado**, no
   hardcodeados. Más la V3 de pantalla (oráculo compartido) y su contraprueba.
4. **El motor no cambió**: la migración entra por los `DbmsAdapter` del registry
   (decisión #68); el backend es node-postgres contra el MER destino (nombres
   físicos Django, decisión #3); la SPA es el scaffold `angular-spa-render` reusado.

## Alcance (honestidad) y qué NO cubre

- **El backend corre en el propio spike** (HTTP + node-postgres), **no desplegado
  por el broker**. El deploy por el broker contra datos migrados es la **decisión de
  cutover del producto**: el sidecar Postgres del broker es efímero y **aislado por
  egress** (per-deploy `--internal`, #62/#65), así que el motor de migración (en
  `cak-node`) no lo alcanza por diseño. Encadenar migración + deploy real exige
  elegir el modelo de cutover (p. ej. un job de migración previo al app dentro del
  deploy, con egress controlado al origen; o una **DB destino provista** compartida
  en vez del sidecar efímero) — una **bifurcación de arquitectura/seguridad**
  pendiente de decisión. Este spike prueba la capa de datos de ese encadenado sin
  tomar esa decisión.
- **Backend known-good** (determinístico), para aislar el aporte nuevo (el origen de
  los datos). El backend generado por el LLM ya está probado aparte (full-live Node);
  combinar "lógica generada por el LLM" + "datos migrados" es el paso natural que
  sigue, una vez decidido el modelo de cutover.
- Evidencia video+trace del recorrido (como en los spikes hermanos).
