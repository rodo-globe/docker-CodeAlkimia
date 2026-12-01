# Evidence — sandbox de ejecución TS/Node para V1 (HOM-001)

Prueba, en el daemon real, el lazo de V1 para el destino **Node/TypeScript**: el
broker corre el harness de caracterización en un `node:22-bookworm` aislado con el
**type-stripping nativo de Node** (`node --experimental-strip-types`) — **sin
toolchain image de TypeScript y sin red** —, y verifica que la unidad migrada
preserva el comportamiento (throw/no-throw, valores). Es el análogo Node del lazo
`javac` de H0.2. Sin LLM: usa una unidad **known-good** para aislar el sandbox;
el path live solo cambia el fuente de la unidad (lo genera el modelo).

## Correr

```
make hom-ts-v1-check
```

(Requiere el stack dev arriba y el broker con el dist actualizado.)

## Resultado (2026-12-01)

```
V1 (migracion fiel) -> passed | exit 0 | out: OK
contraprueba (no valida) -> V1 failed (detectado) | out: FAIL cero expected throw=true
TS V1 OK: el broker corrio el harness de caracterizacion en un node:22-bookworm
aislado (type-stripping, sin toolchain image), la unidad Node migrada preservo el
comportamiento (valida monto <= 0) y la contraprueba fue detectada.
```

## Qué queda probado

1. **El sandbox de ejecución TS existe sin infra nueva**: `node:22-bookworm`
   (la misma imagen del perfil de contenedores Node) + `--experimental-strip-types`
   corre TypeScript directo; no hace falta `tsc` ni esbuild en el sandbox sin red.
2. **El harness de caracterización TS funciona**: importa la unidad migrada,
   construye el SUT (selector-free, por `sutExpr`) y ejerce la unidad sobre los
   casos del oráculo, con la misma semántica que el harness Java (throw/no-throw y
   retorno sensible a escala para decimales-como-string).
3. **Tiene dientes**: una migración que no valida el monto da **V1 failed**.
4. **Corre por el broker** (decisión #55): el core no toca Docker; el job va por el
   `BrokerRunner` al broker, que lo corre aislado (`--rm`, sin red, sin secretos).
