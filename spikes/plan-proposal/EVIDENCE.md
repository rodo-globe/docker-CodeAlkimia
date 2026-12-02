# Evidence — US-039 it.4: el modelo real (qwen38) propone el «plano» por el CAMINO DE PRODUCCIÓN

Cierra la etapa de **propuesta** del pipeline del plano de punta a punta, **por el
camino real del producto** (no un atajo): bootea el app (DI real) y corre
`ProposePlanService` contra un **proyecto REAL analizado**. Eso ejercita todo:

- **digest desde el DB real** (`IngestDigestService`): inventario de unidades,
  integraciones, **modelo de datos en forma completa** y comunidades, leídos del
  análisis guardado — no un fixture;
- el **runner agéntico** (`AgenticTaskRunner`) con su **lazo de reintento** y la
  telemetría a `llm_calls`;
- el **ModelRouter** (taskType `architecture-plan` → provider `openai`/qwen38 por
  `CAK_LLM_ROUTING`) y la **key BYOK desde OpenBao** (en dev, el `SecretsClient` en
  memoria, sembrado en el spike);
- la persistencia/versionado por `proposeFromModel`.

## La prueba clave: el modelo levanta la TENSIÓN, no la viola

Se le pone al proyecto una restricción del arquitecto que **choca con la ingesta**:
«sin claves foráneas en la base destino». El modelo de datos del proyecto tiene FKs.
El modelo **detectó el conflicto y devolvió una tensión** en vez de violar la
restricción (§3.6).

## Correr

```
CAK_STATION_LLM_KEY=... make hom-plan-proposal
```

La key de qwen38 vive en station-ai (`/home/dev/models/qwen38.env`, `API_KEY`) y se
pasa por env, nunca a disco. `cak-node` alcanza el server por IP (`172.23.0.214:8092`).
Requiere el core construido (`make build`). El spike usa el proyecto demo `…102`
(ya analizado), le pone una restricción temporal (→ tensión) y la restaura al final.

## Resultado (2026-12-01)

```
==> Proyecto real analizado: …102 (restricción temporal con FK → tensión esperada)
== booteando el app (DI real) ==
== proponiendo el plano por el runner (ProposePlanService) ==
plano v1 proposed | prose 1618 chars | architect 1 | model 19 | tensions 1 | ingestHash dca39da3…
  tensión: No usar claves foráneas… -> Spring Boot + JPA profiles typically model relations with JPA associations…
IT.4 LIVE (camino de producción) OK: digest del DB real → runner → qwen38 → plano válido y persistido.
```

## Qué queda probado

1. **La etapa de propuesta corre por el camino de producción con el modelo real**:
   digest desde el DB real → runner (reintento) → qwen38 → validación → persistencia.
2. **La autoridad se respeta** (reglas del arquitecto `approved`, del modelo `proposed`).
3. **Las tensiones funcionan**: una restricción inviable contra la ingesta se
   **levanta**, no se viola ni se descarta.
4. **La capa LLM tolera inferencia local lenta**: `headersTimeout` generoso +
   reintento transitorio en el provider; `validate` quita `<think>` de modelos thinking.

## Qué NO cubre (otras US)

- **Conformance-al-plano + wiring a la generación** → US-040.
- **Consola de aprobación** → US-044 (Fase 2).
- Overrides por cluster + re-validación por cambio estructural → iteraciones posteriores.
