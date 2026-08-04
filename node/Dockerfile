# Contenedor de build del monorepo CodeAlkimia.
# Node LTS + corepack habilitado (pnpm disponible en PATH para cualquier uid;
# la versión concreta de pnpm la fija el packageManager del package.json raíz).
FROM node:22-bookworm

RUN corepack enable

# Deps del SO + binario de Chromium (headless) horneados en la imagen, para el
# harness de validación visual / e2e de la consola (Playwright). Se hornea el
# navegador (no solo las deps): así `make screenshots` no descarga nada en
# runtime — funciona offline y no se cuelga tras recrear el contenedor. La
# versión de Playwright va pineada a la del lockfile del repo (console usa
# 1.62.1); si se bumpea Playwright, rebuildear la imagen. Todo queda legible +
# ejecutable por cualquier uid (el harness corre con el uid del host).
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN mkdir -p /ms-playwright \
    && npx -y playwright@1.62.1 install --with-deps chromium \
    && chmod -R a+rX /ms-playwright
