# Evidence — documentación del sistema migrado (walking skeleton)

Prueba la **funcionalidad de producto**: el motor **genera documentación MkDocs del
sistema que migra**, anclada al **comportamiento verificado** (las specs + el plan + los
veredictos de equivalencia), no a la documentación legada (que se trata como evidencia
débil). Mismo formato MkDocs que los manuales del producto (enfoque MTF).

El generador (`core/src/modules/documentation/system-docs-generator.ts`) es una función
**pura y paradigma-agnóstica**: toma el plan (unidades + spec + nivel) y los veredictos, y
produce el árbol MkDocs (una página por eje: modelo de datos, operaciones, pantallas,
verificación + `mkdocs.yml`). Lee los behaviors genéricos de la spec, así que documenta
cualquier sistema migrado —Java/Seam o Python/Django— con las mismas formas de spec.

## Correr

```
make gen-migrated-docs
```

(Requiere el core construido y la imagen `cak-docs` — `make docs-image`.)

## Resultado (2026-12-01)

```
unidades enumeradas: 11 | tablas: 2 | funciones: 7 | pantallas: 2
archivos generados: contenido/index.md, contenido/modelo-de-datos.md,
  contenido/operaciones.md, contenido/pantallas.md, contenido/verificacion.md, mkdocs.yml
...
Documentation built in 1.06 seconds   (mkdocs build --strict)
```

El sitio generado para «Pedidos» (enumerado de los fixtures reales Seam/JSF del motor)
buildea con `--strict` sin enlaces rotos, y la página **Verificación de equivalencia** lista
las 11 unidades con su veredicto por nivel (tablas→V2, funciones→V1, pantallas→V3).

## Qué queda probado

1. **El motor produce docs frescas del sistema migrado** desde su comportamiento extraído,
   en el mismo pipeline que la migración (`enumerateUnits` → `planMigration` → generador).
2. **Paradigma-agnóstico**: el generador lee behaviors genéricos; el mismo código documenta
   un sistema Java o Django.
3. **Ancladas a la verificación**: la página de verificación muestra, por unidad, el nivel y
   el veredicto de equivalencia (en el producto, de los `equivalence_results` persistidos).
4. **El sitio generado es MkDocs real** y compila con el mismo tooling que los manuales.

## Diagrama del modelo de datos (mermaid)

La página de modelo de datos incluye un **diagrama entidad-relación** (mermaid `erDiagram`)
derivado de las columnas y sus claves: entidades, columnas, PK y —para specs que exponen la
FK como atributo— las relaciones. **Hallazgo**: el extractor **Django** expone atributos
estructurados (`fieldType`, `foreignKey`, `isId`) → el diagrama sale rico (tipos + FK); el
extractor **JPA/Seam** los expone más pobres (sólo `isId`/`nullable`; el tipo y la FK quedan
en la descripción) → el diagrama muestra entidades+columnas+PK pero tipos genéricos y sin la
relación FK. Normalizar los atributos de FK/tipo en los extractores (o inferirlos) es el
follow-up que empareja la riqueza entre paradigmas.

## Qué NO cubre (iteraciones siguientes)

- Leer las specs/veredictos **persistidos** de un proyecto (acá se enumera en vivo y los
  veredictos se dan como DATO de HOM-002); el wiring a `migration_units`/`equivalence_results`.
- Un diagrama del grafo de unidades/comunidades.
- Una página por unidad (acá se agrupa por eje) y el detalle de cada columna/firma.
- Capturas de las pantallas migradas en la doc.
- Emparejar la riqueza del diagrama ER entre paradigmas (FK/tipo como atributo también en JPA).
