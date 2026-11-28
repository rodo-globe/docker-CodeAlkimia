# Spike: shootout de modelos locales de código

**Estado**: 🚧 plan a priori (para revisión) — **sin implementar** — 2026-11-28
**Referencia**: doc `11-generacion-del-destino.md` §5 (modelo agnóstico, local por privacidad, selección empírica) · US-016 (`ModelGrader`) · decisión #50.

## Para qué existe

Elegir **con datos propios** qué LLM local conviene para las tareas agénticas de migración de CodeAlkimia. Los benchmarks públicos están saturados y son "gameables"; la única medición honesta es sobre **nuestra** tarea. Esto es un **experimento independiente del producto**, no una US: su objetivo es un **go/no-go de la premisa del LLM local** y un ranking de modelos, antes de diseñar H0 alrededor de uno.

## Qué es (contrato)

Un **banco de pruebas re-ejecutable y autónomo**: se corre con un comando, prueba **los mismos casos** contra **cada modelo**, y reporta **pasa/no pasa + performance**, de forma comparable.

**Independiente de todo el producto corriendo**: NO depende de PostgreSQL, OpenBao, SeaweedFS, la consola, ni RLS. La única dependencia externa —inherente a "¿generó buen código?"— es el **toolchain destino** (javac/maven para Spring, node/tsc para TS) para compilar y testear la salida, que corre en un container.

## Las 4 piezas

1. **Casos (golden set), como objetos en código.** Fijos y literales: cada caso = `{ id, taskType, tarea, chequeo }`.
   - `tarea`: el prompt de migración armado con un **fixture de fuente + spec + guía de la tecnología destino**, todo literal en el script (ningún acceso a DB).
   - `chequeo`: un **oráculo ejecutable** — el código destino generado **compila y pasa unos asserts/tests**. Pass/fail objetivo (+ score opcional).
   - Casos iniciales (semilla del golden set de US-016): una **tabla/modelo** (entidad + mapeo → entidad destino), una **función** (regla de negocio, p.ej. validación), y una **pantalla** mínima. Derivados de la app canónica «Pedidos», usados como caja negra.
2. **Adaptadores de modelo ("sabores").** Uno por modelo, **misma interfaz**, apuntando al endpoint local de cada uno. **Agregar un modelo mañana = un adaptador + una línea de config; cero cambios en los casos.** Por eso son comparables: mismos casos, mismo prompt, mismo harness.
3. **Corrida + reporte.** Todos los casos × todos los modelos → una **matriz comparable**: pass/fail por `(modelo, caso)` + métricas. Determinístico, re-ejecutable, evidencia guardada acá.
4. **Métricas (dos ejes).**
   - **Correctitud**: `passRate` sobre los casos.
   - **Performance**: latencia mediana por caso, tokens/seg si el endpoint lo reporta, tiempo total, iteraciones del loop.

## Modelos a probar (primera tanda)

| Modelo | Por qué está |
|---|---|
| **Qwen3-Coder-30B** (code-specific, MoE ~3.3B activos) | La apuesta primaria: rápido por MoE, 256K contexto, entrenado para agentic. |
| **Qwen3.8** (genérico, misma familia/tamaño/máquina) | **El control**: aísla *general vs. específico de código* con todo lo demás igual. |
| **Devstral 24B** (code-specific, Mistral, Apache-2.0) | Baseline medido (46.8% SWE-bench Verified) y cross-vendor. |

Comodín de velocidad (Nemotron-3.5-lightning / DeepSeek-Coder-V2) queda para una tanda posterior.

## Enganche con el motor (sin arrastrar el producto)

Se reutilizan solo las estructuras **puras** del motor como librería: la abstracción de proveedor LLM (`LlmProvider`, que ya soporta endpoint local OpenAI-compatible) y el **contrato de tarea agéntica** (el loop de herramientas, US-014). **No** se usa el recorder de telemetría que escribe a `llm_calls` (toca DB): se reemplaza por uno **in-memory/no-op**, o se corre el loop directo. Así se reusa la *forma* del motor sin ninguna conexión a Postgres.

## Pendiente para pasar de plan a código

- **Endpoints de la Station AI**: URL/puerto de cada modelo (Qwen3, Qwen3-Coder, Devstral). La MacBook M tiene **SSH a la Station AI** (igual que a Mac Pro); resolver desde dónde corre el harness para alcanzar los endpoints — directo si hay ruta, o **túnel SSH** si no. (El harness corre en la M o en un container; los modelos sirven HTTP en la Station AI.)
- **Toolchain destino** en el container del spike (javac/maven, node/tsc).
- Definir los **asserts/tests** de cada caso (el oráculo).

## Cómo se corre

El harness está en `harness/` (ver también `serving.md` para los endpoints). Corre
en un container con node + JDK (el JDK es para el check de compilación de los
destinos Java), con `--network host` para alcanzar la Station AI. Desde `harness/`:

```
export CAK_STATION_LLM_KEY=<key del server>
make shootout                      # todos los casos × todos los modelos disponibles
make shootout ARGS=--model=qwen3coder   # un solo sabor
make smoke                         # prueba de conectividad
```

Salida: por modelo, cada caso con `pass/score` (estructural **+ compila**) y
métricas (`tok/s`, tiempo), y una matriz resumen comparable.

**Chequeo**: cada caso corre asserts estructurales sobre el destino generado y,
si hay `javac` (está en el runtime), **compila** el código con `jakarta.persistence`
en el classpath — si no compila, no es código válido. Corriendo el harness suelto
(sin el container, p.ej. en la Mac M con node 22) el check de compilación se saltea
y quedan solo los estructurales.

Para **volcar la salida completa** de un caso (texto + razonamiento) y leerla a
mano — útil en los casos subjetivos como arquitectura, donde el score no captura
la calidad — está `src/dump.ts`:

```
node --experimental-strip-types src/dump.ts arquitectura-propuesta
# escribe out/<caso>.<modelo>.md con la respuesta de cada modelo
```

## Resultado — primera tanda (2026-11-28, decisión #51)

Golden set de **8 casos** (6 migración unitaria con oráculo ejecutable + 2 de
razonamiento) contra `qwen38` (genérico) y `qwen3coder` (código) en la Station AI:

- **Correctitud: empate 100%** en los 8 casos.
- **Performance: `qwen3coder` 10-45× más rápido** (73-75 vs. 17-24 tok/s).
- **Migración unitaria**: el coder domina (misma correctitud, mucho más barato).
- **Arquitectura**: el check por cobertura no diferencia, pero **leídas las dos
  propuestas** (`out/arquitectura-propuesta.*.md`), **`qwen38` es claramente
  superior** — resuelve el email con outbox transaccional (consistencia
  distribuida), separa aplicación/dominio, suma migraciones versionadas e
  idempotencia; el coder manda el email sincrónico y aplana capas.

**Configuración del producto**: `qwen3coder` para migración unitaria, `qwen38`
para arquitectura / paradigm-mapping. El grader de tareas subjetivas (US-016)
necesita **juez LLM/humano**, no un check de keywords.

## Pendiente (post-desarrollo): correr el golden set contra API externa

Cuando el producto esté más maduro, correr **el mismo golden set** contra modelos
de **API** (OpenAI, cuenta de Rodo): un modelo **frontier** para arquitectura y
uno **barato** para migración simple, para comparar **costo/calidad local vs. API**
y **presentar ambos casos al cliente**. Es agregar un sabor más en `src/models.ts`
(un adapter de API externa) — los casos no cambian.
