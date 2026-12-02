# Evidence — US-040 it.4: el plano guía la generación + el conformance la verifica (e2e live)

Cierra el lazo verificable del motor de la Fase 1: un **plano aprobado** guía la
generación de una unidad con el modelo real (qwen3coder), y el **conformance-al-plano**
verifica el código generado — con una contraprueba que demuestra los dientes del gate.

Por el **camino de producción**: bootea el app (DI real), aprueba un plano, genera la
unidad por `GenerationService` (que mete el plano en el prompt) y la pasa por
`PlanConformanceGateService`.

## Qué prueba

1. **El plano guía la generación**: con una restricción del arquitecto «sin @Entity»
   en el plano aprobado, qwen3coder generó la persistencia TS **sin @Entity**
   (node-postgres, SQL explícito) — respetando el plano + el perfil de destino.
2. **El conformance verifica**: la regla `forbidden-symbol @Entity` da **conforme**;
   el `manual` se expone (revisión humana), sin falso verde.
3. **El gate tiene dientes**: un artefacto que viola la restricción (tiene `@Entity`)
   **bloquea la unidad y levanta la excepción** (US-011), no pasa a V1/V2/V3.

## Correr

```
CAK_STATION_LLM_KEY=... make hom-plan-conformance
```

La key de qwen3coder vive en station-ai (`/home/dev/models/qwen3coder.env`, `API_KEY`)
y se pasa por env, nunca a disco. `cak-node` alcanza el server por IP
(`172.23.0.214:8094`). Requiere el core construido (`make build`).

## Resultado (2026-12-02)

```
== booteando el app ==
== generando la unidad guiada por el plano (qwen3coder) ==
artefactos: src/domain/Cliente.ts (typescript), src/repositories/ClienteRepository.ts (typescript)
conformance: OK | results c1:yes, m1:manual
contraprueba (artefacto con @Entity): bloqueada + excepción (ok)
IT.4 LIVE OK: el plano guió la generación (sin @Entity), el conformance pasó, y la contraprueba violatoria se bloqueó con excepción.
```

## Qué NO cubre (otras US)

- **Consola de aprobación** del plano (US-044, Fase 2).
- Overrides por cluster + re-validación por cambio estructural → iteraciones posteriores.
