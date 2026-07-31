# Contenedor de build del monorepo CodeAlkimia.
# Node LTS + corepack habilitado (pnpm disponible en PATH para cualquier uid;
# la versión concreta de pnpm la fija el packageManager del package.json raíz).
FROM node:22-bookworm

RUN corepack enable

# Dependencias del SO para Chromium (headless), horneadas en la imagen, para el
# harness de validación visual / e2e de la consola (Playwright). El binario de
# Chromium se baja con `make screenshots` (versión pineada del repo) hacia
# PLAYWRIGHT_BROWSERS_PATH, un directorio escribible por cualquier uid.
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN npx -y playwright install-deps chromium \
    && mkdir -p /ms-playwright \
    && chmod -R 0777 /ms-playwright
