# =============================================================================
# cak-docs-builder — construye el sitio estático de la documentación que el
# producto genera de un sistema (PLAN 3.11).
#
# La construcción ejecuta una herramienta (MkDocs) sobre contenido derivado del
# código de un cliente; por eso no corre en el core sino en un runner efímero
# del broker de ejecución: sin red, sin privilegios, raíz de solo lectura. La
# imagen trae TODO lo que la construcción necesita, porque dentro del runner no
# hay red: MkDocs, el tema, el segmentador para la búsqueda en chino, Mermaid
# (que el tema, por defecto, descargaría de un CDN al abrir cada página) y el
# adaptador con el que el tema hace funcionar la búsqueda al abrir el sitio
# desde el disco (que el tema también referencia en un CDN). El sitio que sale
# de acá no carga nada de fuera de sí mismo.
#
# Versiones fijas. Licencias: MkDocs (BSD-2-Clause), Material for MkDocs (MIT),
# PyMdown Extensions (MIT), jieba (MIT), Mermaid (MIT), iframe-worker (MIT).
#
# Entrada: el proyecto MkDocs en un zip, en /in/project.zip (lo coloca el broker).
# Salida: el sitio construido en un zip, en /out/site.zip (lo lee el broker).
# Ninguno pasa por las entradas/salidas estándar: no hay tope de tamaño más que
# los de la instalación. El registro de la construcción va por la salida de error.
# =============================================================================
FROM node:22-bookworm-slim AS mermaid
WORKDIR /fetch
RUN npm pack mermaid@11.12.1 --silent \
 && tar -xzf mermaid-11.12.1.tgz package/dist/mermaid.min.js package/LICENSE \
 && mkdir shim && npm pack iframe-worker@1.0.3 --silent \
 && tar -xzf iframe-worker-1.0.3.tgz -C shim package/shim/index.js package/LICENSE

FROM squidfunk/mkdocs-material:9.6.23

RUN pip install --no-cache-dir jieba==0.42.1 \
 && pip show mkdocs | grep -q '^Version: 1.6.1$' \
 && pip show mkdocs-material | grep -q '^Version: 9.6.23$'

COPY --from=mermaid /fetch/package/dist/mermaid.min.js /opt/cak/assets/mermaid.min.js
COPY --from=mermaid /fetch/package/LICENSE /opt/cak/assets/mermaid.LICENSE
COPY --from=mermaid /fetch/shim/package/shim/index.js /opt/cak/assets/iframe-worker-shim.js
COPY --from=mermaid /fetch/shim/package/LICENSE /opt/cak/assets/iframe-worker.LICENSE
COPY build_site.py harden.py /opt/cak/

# Directorios del intercambio de archivos con el broker: son volúmenes del
# contenedor; la salida debe poder escribirla el usuario sin privilegios del runner.
RUN mkdir -p /in /out && chown 65534:65534 /out

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1
WORKDIR /work
# La imagen base arranca `mkdocs`; acá el punto de entrada es el comando del job.
ENTRYPOINT []
CMD ["python", "/opt/cak/build_site.py"]
