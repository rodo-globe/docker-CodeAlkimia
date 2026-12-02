# Evidence — US-039 it.4: el modelo real (qwen38) propone el «plano» del proyecto

Cierra la etapa de **propuesta** del pipeline del plano de punta a punta con el
**modelo real**: arma el mensaje con un **digest de ingesta** (la «Pedidos»
canónica — modelo de datos **completo** + integración email + comunidades) + un
perfil de destino + las **restricciones/drivers del arquitecto** (US-038), llama a
**qwen38** por el provider OpenAI-compatible, **valida** la forma `{prose, rules,
tensions}` con el contrato de la tarea, y **persiste** la propuesta por
`proposeFromModel` (reglas del arquitecto con autoridad + reglas del modelo).

## La prueba clave: el modelo levanta la TENSIÓN, no la viola

Se le dio a propósito una restricción del arquitecto que **choca con la ingesta**:
«sin claves foráneas en la base destino». El modelo de datos del digest tiene una
FK (`pedido.cliente_id → cliente.id`). El modelo **detectó el conflicto y devolvió
una tensión** en vez de violar la restricción o descartarla — exactamente la
conducta que exige el diseño (§3.6):

```
tensión: No foreign keys in the destination base and relationships resolved in
         service layer -> The source digest defines pedido.cliente_id as a foreign
         key to cliente.id, so [hay tensión] …
```

## Correr

```
CAK_STATION_LLM_KEY=... make hom-plan-proposal
```

La key de qwen38 vive en station-ai (`/home/dev/models/qwen38.env`, `API_KEY`) y se
pasa por env a la invocación, nunca a disco. `cak-node` alcanza el server por IP
(`172.23.0.214:8092`). Requiere el core construido (`make build`). qwen38 es un
modelo *thinking*: el spike lo pone en modo respuesta directa (`/no_think`) para que
emita el JSON (el razonamiento de arquitectura igual se refleja en `prose`/`rules`).

## Resultado (2026-12-01)

```
== proponiendo el plano con unsloth/Qwen3.8-27B-GGUF:Q6_K ==
raw len: 4889 | cleaned len: 4889
propuesta válida -> prose 863 chars | rules 13 | tensions 1
  tensión: No foreign keys in the destination base and relationships resolved in service layer -> …
persistido: v1 proposed | architect 3 | model 13 | ledger plan.proposed
IT.4 LIVE OK: qwen38 propuso el plano, válido y persistido (architect con autoridad + model proposed).
```

La `prose` describió una arquitectura Spring por capas (web→service→repository,
DTOs en el borde, sin asociaciones JPA ni FKs, relación resuelta en el servicio,
listado de solo lectura con proyección para baja latencia) — respetando las
restricciones del arquitecto y ponderando el driver de latencia.

## Qué queda probado

1. **La etapa de propuesta corre con el modelo real**: digest → mensaje → qwen38 →
   validación de forma → persistencia, todo end-to-end.
2. **La autoridad se respeta**: las restricciones/drivers del arquitecto entran con
   `provenance:'architect'`/`status:'approved'`; las del modelo, `proposed`.
3. **Las tensiones funcionan**: una restricción inviable contra la ingesta se
   **levanta** como tensión, no se viola ni se descarta.
4. **El contrato tipado aguanta un LLM real**: el `CheckSpec` completo (incl. capas)
   y el prompt con las formas exactas producen reglas válidas.

## Qué NO cubre (siguiente)

- **El digest desde el DB real** (leer grafo/specs/modelo de datos de un proyecto
  analizado): acá el digest es un fixture de «Pedidos». El armado desde la ingesta
  persistida es un paso de I/O sobre análisis ya probado.
- **El lazo de reintento** (`AgenticTaskRunner`) ante una respuesta malformada: el
  spike hace una sola llamada; el runner realimentaría el error de `validate`.
- **La consola de aprobación** del plano (US-044, Fase 2).
