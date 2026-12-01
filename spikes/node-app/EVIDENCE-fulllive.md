# Evidence — el «Pedidos» destino Node FULL-LIVE (HOM-001)

Prueba el **ensamblado full-live** del destino Node de HOM-001: el «Pedidos» corriendo con
la **lógica de negocio generada por el LLM** (no known-good), ensamblada con el andamiaje
del destino, desplegada por el broker contra Postgres sembrada, y verificada por **V2**
(datos) + **V3** (los 3 flujos) + el **borde de email**. Es el análogo Node de HOM-002
it.5a: el modelo genera la unidad de negocio y **COMPONE** con el andamiaje en una app real.

**Qué es real vs andamiaje (honestidad de alcance):**
- **REAL (migrado por el LLM, qwen3coder):** `PedidoService` (orquestación alta/confirmar/
  listar), contra ports inyectados, con `NODE_SERVICE_PROFILE`.
- **ANDAMIAJE (conocimiento del destino, determinístico):** el dominio TS, los ports
  (`PersistencePort`/`NotificationPort`), el repositorio `pg` que implementa el port
  (nombres físicos Django), el adaptador de notificación, y la superficie HTTP que cablea
  el servicio.

## Correr

```
make hom-node-fulllive
```

(Requiere el stack dev con `cak-exec-broker`, el core construido, y el modelo local sirviendo.
Diagnóstico de compilación sin el broker: `CAK_BUILD_LOCAL=1`.)

## Resultado (2026-12-01)

```
PedidoService generado -> PedidoService.ts (1376 chars)
app Node full-live en http://172.23.0.166:14318
DB -> PostgreSQL | sembrados -> 6
V2 -> passed [{"table":"pedidos_cliente","matched":true},{"table":"pedidos_pedido","matched":true}]
flujos -> alta: true | confirmar: true | listar: true | borde email: true
HOM-001 NODE FULL-LIVE OK: ...
```

## Hallazgo — el contrato de ensamblado

En la primera pasada, el modelo generó un `PedidoService` **lógicamente correcto** pero que
**renombró los métodos del port** (`findClienteById` en vez de `findCliente`, `createPedido`
en vez de `insertPedido`, …), así que **no compilaba** contra el port (el compilador lo
atrapó, como lo haría el conformance check / el lazo verificar→reintentar en el producto).
Reforzar el **contrato de ensamblado** en el prompt —exigir los nombres de método EXACTOS
del port— hizo que la migración componga a la primera. Confirma que, a escala, el motor
necesita **fijar el contrato de las interfaces** (los ports) para que las unidades generadas
compongan — exactamente lo que el **plano de arquitectura** (doc 11 §3, en diseño) resuelve
de forma sistemática.

## Qué queda probado

1. **El modelo genera una unidad de negocio que COMPONE** con el andamiaje del destino en una
   app Node que corre (no solo que verifica en aislamiento).
2. **Ports/adapters (hexagonal) del perfil Node**: el servicio depende de interfaces inyectadas;
   el repositorio `pg` y la notificación son adaptadores conocidos del destino.
3. **V2 + V3 + borde sobre la app con la unidad del modelo**: datos reconciliados, 3 flujos por
   V3, email notificado en el alta.
4. **Despliegue real** por el broker multi-contenedor contra Postgres sembrada (perfil
   `node-persistence`).
