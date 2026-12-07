# cak-runner-browser — runner efímero que maneja una aplicación web del sistema
# origen con un navegador (tarea 3.20, decisión #81). Lo arranca SOLO el broker
# de ejecución, una vez por caso, en una red interna sin salida; lo único que
# alcanza es el proxy de egreso de la corrida, que reenvía exclusivamente al
# origen declarado por el proyecto.
#
# La imagen contiene el navegador (Chromium de Playwright, versión fijada), el
# intérprete genérico de pasos (`run-case.mjs`) y el proxy de egreso
# (`egress-proxy.mjs`). No contiene secretos ni conocimiento de ninguna
# aplicación: el caso y la credencial del usuario de prueba llegan por la
# entrada estándar del contenedor, que corre con usuario sin privilegios,
# raíz de solo lectura y sin capacidades (postura en @cak/spi, origin-execution).
#
# Contexto de build: ../codealkimia/exec-broker/runners/browser (ver Makefile,
# target `runner-browser-image`). Al cambiar la versión de Playwright o el
# contrato del runner, subir la etiqueta en ORIGIN_RUNNER_IMAGES (@cak/spi).
FROM node:22-bookworm-slim

ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    NODE_ENV=production
WORKDIR /runner
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund \
    && npx playwright install --with-deps chromium \
    && chmod -R a+rX /ms-playwright /runner \
    && rm -rf /var/lib/apt/lists/* /root/.npm
COPY run-case.mjs egress-proxy.mjs trace-scrub.mjs ./
# Directorio de salida: el broker lo monta como volumen del contenedor y lo lee
# cuando el runner terminó. Debe pertenecer al usuario sin privilegios.
RUN mkdir /out && chown 65534:65534 /out && chmod a+r /runner/*.mjs
USER 65534:65534
CMD ["node", "/runner/run-case.mjs"]
