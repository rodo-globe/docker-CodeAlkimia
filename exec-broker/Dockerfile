# Broker de ejecución (decisión #55) — la frontera "analizar vs. ejecutar" (#2)
# hecha servicio. Es el ÚNICO contenedor con acceso a Docker: expone una API
# angosta por la que el core le pide correr sandboxes aislados, sin que el core
# toque nunca el socket.
#
# Imagen = node + SOLO el cliente de docker (copiado del oficial, estático, sin
# apt). El binario del cliente habla con el socket del daemon montado en runtime.
# Dev: el socket del daemon de Mac Pro, montado SOLO en este contenedor. Prod:
# el motor se endurece a rootless/sysbox (defensa en profundidad) sin cambiar el
# contrato ni el core.
FROM docker:27.5.1-cli AS dockercli

FROM node:22-bookworm
# El cliente de docker (estático) — nada más. No daemon, no apt.
COPY --from=dockercli /usr/local/bin/docker /usr/local/bin/docker
WORKDIR /workspace
# El código del broker se corre desde el workspace bind-monteado (igual que
# cak-node); en prod se hornea su propio dist. Idle hasta que el compose lo arranca.
CMD ["node", "/workspace/exec-broker/dist/main.js"]
