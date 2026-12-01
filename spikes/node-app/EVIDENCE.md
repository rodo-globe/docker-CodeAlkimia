# Evidence — el «Pedidos» destino NODE real (HOM-001 it.5)

Prueba, en el daemon real, el **entregable destino Node** de HOM-001 de punta a punta,
**sin el LLM** (app known-good para aislar build+deploy+persistencia): el destino es el
**stack real** del perfil `node-persistence` — un repositorio `pg` con SQL explícito,
empaquetado en la imagen `node:22-bookworm` del perfil (Dockerfile multi-stage), desplegado
por el **broker multi-contenedor** (#62) contra una **Postgres de verdad como sidecar** en
la red por-deploy, sembrada desde el **mismo `seed.json` canónico** (§3.4). El deploy spec
lo arma el **engine** (`ContainerGenerationService.appDeploySpec('node-persistence', …)`),
no a mano. Es el análogo Node del destino Spring de HOM-002 (`hom-springboot-v3.mjs`).

## Correr

```
make hom-node-v3-smoke
```

(Requiere el stack dev arriba con `cak-exec-broker` (dist actualizado), el core construido,
Chromium horneado en cak-node, y red en cak-node (npm) + en el daemon del broker (build).)

## Resultado (2026-12-01)

```
deploy spec (del engine): internalPort 8080 | deps [{"name":"db","image":"postgres:16",...}] | env.DATABASE_URL postgres://app:app@db:5432/app
app Node corriendo en http://172.23.0.166:14317
DB product -> PostgreSQL | pedidos sembrados -> 6
V2 (fiel) -> passed | tablas: [{"table":"pedidos_cliente","matched":true},{"table":"pedidos_pedido","matched":true}]
V2 contraprueba (monto adulterado) -> failed (detectado)
listar pendientes -> 3 | confirmados -> 4
resultados -> DB: true | V2: true | V2-dientes: true | alta: true | confirmar: true | listar: true
NODE V3+V2 OK: ...
```

Evidencia (gitignored): `_evidence/node-3-flujos.webm` + `node-3-flujos.es.vtt` + `node-trace.zip`.

## Qué queda probado

1. **El Dockerfile `node:22-bookworm` del perfil buildea y levanta una app Node real**:
   `npm ci` (lockfile generado desde el `package.json`) + `tsc` en el stage de build,
   `npm ci --omit=dev` + `node dist/main.js` en el stage de runtime. La imagen del perfil
   `node-persistence` no era andamiaje de test: empaqueta el entregable.
2. **El repositorio `pg` siembra y lee Postgres con los NOMBRES FÍSICOS Django**
   (`pedidos_cliente`/`pedidos_pedido`/`cliente_id`), como manda el perfil (decisión #3).
   El `monto` es `numeric(12,2)` (pg lo devuelve como string → precisión byte-exacta);
   la siembra sale del `seed.json` único (#58).
3. **V2 reconcilia cross-naming**: a diferencia del destino Spring (que elige `cliente`/
   `pedido`, mapping identidad), el destino Node preserva los físicos Django, así que el
   `DataMapping` mapea `cliente → pedidos_cliente` y `pedido → pedidos_pedido` **de verdad**;
   la proyección canónica (`DataReconciler` + `Normalizer`) concilia las dos tablas contra
   el seed y la **contraprueba** (una fila con `monto` adulterado) da **V2 failed**.
4. **Los 3 flujos por V3 contra la app real** (Playwright, video + captions #63): listar
   los 6 sembrados → alta persistida en **PENDIENTE** (id 7) → confirmar a **CONFIRMADO**;
   el filtro por estado devuelve 3 pendientes / 4 confirmados.
5. **Deploy por el broker multi-contenedor con egress-isolation** (#62/#65): app + sidecar
   Postgres en la red `--internal` por-deploy, accesible por el proxy publicador; el mismo
   mecanismo que el destino Spring, reusado sin cambios para Node.

## Qué NO cubre (el path live)

La app es **known-good** (andamiaje = conocimiento del destino, determinístico). El **path
live** (it.4b-iii) solo intercambia el fuente de las unidades de negocio (el modelo de datos
y el servicio) por el que **genera el LLM** con `node-persistence`/`node-service`; el resto
—build, deploy, persistencia, V2, V3— queda probado acá. (La key del modelo station se lee
de `/tmp/llmkey` en cak-node, como los smokes de H0.3.)
