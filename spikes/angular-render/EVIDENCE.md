# Evidence — Angular render harness para V3 (HOM-001 it.4b-ii, opción A)

Prueba, en el daemon real, el mecanismo de render de V3 para las pantallas Angular
migradas: se **buildea el componente con el mismo toolchain que la consola**
(`@angular/build:application`, esbuild + AOT) y se renderiza el bundle en un
Chromium aislado, reusando el **mismo probe de DOM y el mismo oráculo
`screenMatches`** que las pantallas React. Es el enfoque **fiel a producción**
(decisión de Rodo, opción A: "una sola solución probada dev = prod").

## Correr

```
# build-only (de-risk del build Angular real):
docker exec -u $(id -u):$(id -g) -e HOME=/tmp cak-node sh -c 'cd /workspace && node /tmp/build-check.mjs'

# V3 end-to-end (build + render + oráculo compartido), sin el modelo:
make hom-angular-v3-check
```

Ambas son offline respecto del LLM: usan un componente «listado» **known-good**
(escrito a mano, conforme al perfil Angular) para aislar y probar el camino de
build+render. El path live (el LLM migra la pantalla) solo intercambia el fuente
del componente.

## Resultado (2026-12-01)

```
origen (Django template) -> 1 campos, 2 acciones: filtrar,confirmar | tabla cols: 6
== ng build ==
Application bundle generation complete. [6.172 seconds]
renderizado (Angular) -> 1 campos, 2 acciones, 1 tablas
V3 -> passed
contraprueba (sin accion filtrar) -> V3 failed | missing action "filtrar"
ANGULAR V3 OK: el componente Angular migrado se buildeo con el toolchain real de la
consola, se renderizo en Chromium, y la V3 (oraculo compartido) confirmo el contrato
observable del template Django — y atrapa la divergencia. Build fiel a prod.
```

## Qué queda probado

1. **El build Angular real funciona**: el proyecto que arma el scaffolder
   (`buildAngularScreenProject`) compila con `@angular/build:application` (el builder
   de la consola) a `dist/browser/{index.html,main.js}` en ~6 s.
2. **El render + V3 funcionan**: el bundle se sirve y se renderiza en Chromium; el
   componente se instancia **sin conocer su selector** (`createComponent`+`setInput`)
   con los 4 inputs; expone los mismos globals que el harness React.
3. **El oráculo es compartido y agnóstico del framework**: el mismo `DOM_PROBE_SCRIPT`
   y `screenMatches` que verifican React verifican Angular sin cambios, porque el
   perfil Angular reproduce los mismos hooks `data-field`/`data-action`/`data-table`/
   `data-col` y el contrato de la pantalla origen (el template Django real).
4. **Tiene dientes**: la contraprueba (quitar una acción del render) da **V3 failed**.

El build usa el toolchain instalado de la consola (resuelto por un symlink de
`node_modules`), así que es idéntico al de dev/prod; no se reinstala nada.
