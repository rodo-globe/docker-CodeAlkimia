# cak-runner-git — runner efímero de git para el repositorio destino (fase 6,
# S5). Lo arranca SOLO el broker de ejecución, una vez por operación (probar
# acceso, publicar un árbol como commit, leer una carpeta), en una red interna
# sin salida; lo único que alcanza es el proxy de egreso de la corrida — el
# mismo código que usa el runner del origen —, que reenvía exclusivamente al
# servidor del repositorio, en la dirección que aceptó la política de destinos
# de red del core.
#
# La imagen contiene git, el cliente de ssh, el intérprete de la operación
# (`git-runner.mjs`), el túnel por el proxy para ssh (`egress-connect.mjs`), la
# respuesta de la frase de la clave (`askpass.mjs`) y el proxy de egreso
# (`egress-proxy.mjs`, la misma fuente que la del runner de navegador). No
# contiene secretos: el pedido y la credencial llegan por la entrada estándar
# del contenedor, que corre con usuario sin privilegios, raíz de solo lectura y
# sin capacidades (postura en @cak/spi, target-runners).
#
# Contexto de build: ../codealkimia/exec-broker/runners (ver Makefile, target
# `runner-git-image`). Al cambiar el contrato del runner, subir la etiqueta en
# GIT_RUNNER_IMAGE (@cak/spi).
FROM node:22.23.5-alpine3.24@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a

# Package versions pinned: Alpine keeps only the latest build of a package in a
# branch, so when one is superseded this build fails and the pin is updated on
# purpose (apk policy <package> in the base image tells the current one).
RUN apk add --no-cache git=2.54.1-r0 openssh-client-default=10.3_p1-r2 ca-certificates=20261020-r0 \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn*
ENV NODE_ENV=production
WORKDIR /runner
COPY browser/egress-proxy.mjs git/git-runner.mjs git/egress-connect.mjs git/askpass.mjs ./
# /work (clon de la corrida), /in (árbol a publicar) y /out (resultado) son
# volúmenes del contenedor: deben pertenecer al usuario sin privilegios.
RUN chmod a+r /runner/*.mjs && chmod a+x /runner/egress-connect.mjs /runner/askpass.mjs \
    && mkdir /work /in /out && chown 65534:65534 /work /in /out
USER 65534:65534
CMD ["node", "/runner/git-runner.mjs"]
