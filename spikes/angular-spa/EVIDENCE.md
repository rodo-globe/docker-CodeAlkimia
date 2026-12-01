# Evidence — SPA Angular ensamblada, driveada por V3 de flujo (HOM-001)

Prueba el **ensamblado del lado del frente**: dos pantallas migradas de «Pedidos»
(**listado + alta**) compuestas en **una sola aplicación Angular ruteada** y
corriendo, cableada a un backend §3.4, manejada de punta a punta por los **tres
flujos canónicos** (§3.2) con **V3** (equivalencia de flujo). Es el análogo del
**full-live Node**, del lado del frente: el **scaffold determinista** ensambla
(routing + datos + navegación); las pantallas son las **unidades presentacionales**.

- Build con el **toolchain real de la consola** (`@angular/build:application`,
  esbuild + AOT, **zoneless**) — lo mismo que se desplegaría.
- `core/src/modules/equivalence/angular-spa-render.ts` es el scaffold **puro**:
  shell (`app`, rutas, páginas) + la API (`/api`) + las dos pantallas, como set de
  archivos (test offline `angular-spa-render.spec.ts`).
- **Contrato de ensamblado** (la misma idea que el contrato del full-live Node):
  cada pantalla migrada es standalone, default export, con selector fijo
  (`app-listado` / `app-alta`), `@Input() rows`/`options` y `@Output() action`.
  La generación **per-pantalla** por el LLM ya está cerrada en `hom-angular-v3-live`;
  acá las pantallas son known-good que honran ese contrato, y el aporte nuevo es el
  **ensamblado + los flujos**.

## Correr

```
make hom-angular-spa
```

Requiere el stack dev (`make up`), el core construido (`make build`) y Chromium
horneado en `cak-node`. No usa el modelo.

## Resultado (2026-12-01)

```
== ng build (SPA ensamblada: 2 pantallas + routing) ==
Application bundle generation complete. [4.961 seconds]

== flujos V3 sobre la SPA ensamblada ==
  OK  listado muestra 6 pedidos
  OK  V3 pantalla listado (screenMatches)
  OK  filtro pendiente -> 3 filas
  OK  alta: select con 4 clientes
  OK  alta inválida (monto 0) -> error y no navega
  OK  alta válida -> listado con 7 filas (pedido nuevo)
  OK  borde email: 1 confirmación a ada@example.com
  OK  sin errores de runtime en la SPA
  OK  contraprueba (sin filtrar) -> V3 failed
```

## Qué queda probado

1. **Ensamblado multi-pantalla**: dos pantallas migradas compuestas en una app
   Angular ruteada que compila con el toolchain de prod y corre sin errores.
2. **V3 de flujo sobre la app ensamblada**: los tres flujos canónicos (lectura con
   filtro, alta con validación y creación, borde del email) reproducidos end-to-end.
3. **V3 de pantalla** (oráculo compartido `screenMatches`) sobre el listado del
   ensamblado, con contraprueba (quitar la acción `filtrar` → `failed`).
4. **El contrato de ensamblado funciona**: las pantallas presentacionales se cablean
   al shell por selector + inputs + `action`, sin tocar su interior.

## Qué NO cubre (siguiente)

- Generar **las dos pantallas en vivo por el LLM** honrando el contrato de ensamblado
  en una sola corrida: requiere un perfil de pantalla Angular que emita el selector
  fijo + `@Output action` (hoy el `ANGULAR_SCREEN_PROFILE` emite el contrato del
  render aislado). La generación per-pantalla en vivo ya está cerrada aparte.
- Cablear la SPA al **destino Node real** (full-live Node) en lugar del backend §3.4
  en proceso, para un ensamblado front+back en una sola pieza.
- Evidencia video+trace (como #61) del recorrido de la SPA.
