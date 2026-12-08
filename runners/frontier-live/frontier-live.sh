#!/usr/bin/env bash
# Suite en vivo de la frontera de ejecución de la fase 6 (build fuera de línea,
# despliegue sin build, base de trabajo y runner de git) contra Docker real.
#
# Levanta una instancia PROPIA del broker de ejecución —otro nombre, otro puerto,
# otra banda de puertos y un token generado en el momento, fuera del repositorio—
# compilada a un directorio aparte, junto con un servidor git de prueba y las
# imágenes de build de prueba. Nunca toca el broker ni las imágenes del entorno
# de desarrollo. `down` elimina todo lo que `up` creó.
#
#   frontier-live.sh up     construye imágenes de prueba y levanta la instancia
#   frontier-live.sh test   ejecuta las suites (broker y clientes del core)
#   frontier-live.sh down   elimina contenedores, imágenes, token y compilado
#   frontier-live.sh all    up + test + down (down también si test falla)
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INFRA="$(cd "$HERE/../.." && pwd)"
PRODUCT="$(cd "$INFRA/../codealkimia" && pwd)"
LIVE="$PRODUCT/exec-broker/test/live"
STATE="${CAK_F6A_STATE_DIR:-/tmp/cak-f6a}"
HOST_ADDRESS="${CAK_F6A_HOST_ADDRESS:-172.23.0.166}"
BROKER=cak-f6a-broker
BROKER_PORT=18177
NETWORK=cak-network
RUNNER_IMAGE=cak-runner-git:f6a-test
TEST_IMAGES=(cak-f6a-build-java:test cak-f6a-build-node:test cak-f6a-gitserver:test "$RUNNER_IMAGE")
# Imágenes de build y de ejecución de los stacks destino (`make stack-build-image-*` y `stack-run-image-*`): el broker de prueba las
# admite para ensamblar, compilar y desplegar el andamiaje de cada stack. Son las del producto: no se eliminan.
STACK_IMAGES=cak-build-angular-node:1,cak-run-angular-node:1,cak-build-react-spring-boot:1,cak-run-react-spring-boot:1
# Espacios de nombres de los despliegues de la suite del destino (el proyecto de cada uno, fijo en la suite).
TARGET_NAMESPACES=(f6e0000000004000800000000000a001 f6e0000000004000800000000000a002)
node_exec() { docker exec -u "$(id -u):$(id -g)" -e HOME=/tmp -e CI=1 "$@"; }

up() {
  mkdir -p "$STATE" && chmod 700 "$STATE"
  if [ ! -s "$STATE/broker.env" ]; then
    ( umask 077; printf 'CAK_EXEC_BROKER_TOKEN=%s\n' "$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')" > "$STATE/broker.env" )
  fi
  docker build -q -t cak-f6a-build-java:test "$LIVE/images/build-java" >/dev/null
  docker build -q -t cak-f6a-build-node:test "$LIVE/images/build-node" >/dev/null
  docker build -q -t cak-f6a-gitserver:test "$LIVE/images/git-server" >/dev/null
  docker build -q -t "$RUNNER_IMAGE" -f "$INFRA/runners/git/Dockerfile" "$PRODUCT/exec-broker/runners" >/dev/null
  # El broker bajo prueba se compila a un directorio propio: el `dist` del entorno de desarrollo no se toca.
  node_exec cak-node sh -c 'pnpm --filter @cak/spi build >/dev/null && cd exec-broker && pnpm exec tsc -p tsconfig.build.json --outDir test/live/dist'
  docker rm -f "$BROKER" cak-f6a-gitserver cak-f6a-squatter >/dev/null 2>&1 || true
  docker run -d --name cak-f6a-gitserver -e GIT_SERVER_SSH_PUBLISHED=18322 -e GIT_SERVER_HTTPS_PUBLISHED=18343 \
    -p 18322:22 -p 18343:443 -p 18344:8080 cak-f6a-gitserver:test >/dev/null
  # Un puerto de la banda ocupado por algo que no es un despliegue del broker.
  docker run -d --name cak-f6a-squatter -p 18318:80 alpine/socat:1.8.0.1 TCP-LISTEN:80,fork,reuseaddr EXEC:/bin/true >/dev/null
  docker run -d --name "$BROKER" --network "$NETWORK" -p "$BROKER_PORT:8077" -w /workspace \
    --env-file "$STATE/broker.env" \
    -e CAK_EXEC_BROKER_PORT=8077 \
    `# Las apps de la suite se publican en UNA dirección del host: la que alcanza quien corre las pruebas.` \
    -e CAK_APP_PUBLISH_BIND="$HOST_ADDRESS" \
    `# El servidor git de prueba vive en esa misma dirección privada: se lista; el resto de lo privado queda negado.` \
    -e CAK_NETWORK_PRIVATE_ALLOW="$HOST_ADDRESS" \
    -e CAK_BUILD_MAX_SCRATCH_INODES=200000 \
    -e CAK_APP_PORT_MIN=18300 -e CAK_APP_PORT_MAX=18319 \
    -e CAK_SANDBOX_IMAGES_EXTRA=cak-f6a-build-java:test,cak-f6a-build-node:test,node:22-alpine,cak-f6a-absent:never,$STACK_IMAGES \
    -e CAK_GIT_RUNNER_IMAGE="$RUNNER_IMAGE" \
    -e CAK_NETWORK_DENY=10.99.0.0/16 \
    -e CAK_BROKER_SPOOL_BASE=/tmp/cak-f6a-spool \
    -v "$PRODUCT:/workspace:ro" \
    -v /var/run/docker.sock:/var/run/docker.sock \
    cak-exec-broker:local node /workspace/exec-broker/test/live/dist/main.js >/dev/null
  for _ in $(seq 1 30); do
    if curl -fs "http://127.0.0.1:$BROKER_PORT/healthz" >/dev/null 2>&1 && curl -fs "http://127.0.0.1:18344/material" >/dev/null 2>&1; then
      echo "Instancia de prueba del broker en http://$HOST_ADDRESS:$BROKER_PORT (contenedor $BROKER)."
      return 0
    fi
    sleep 1
  done
  echo "La instancia de prueba no respondió." >&2
  docker logs --tail 20 "$BROKER" >&2 || true
  return 1
}

run_tests() {
  # El token viaja solo como variable de entorno de la ejecución. Los clientes del core aceptan como destino de
  # una app desplegada solo la dirección en la que el broker de la suite las publica (CAK_APP_UPSTREAM_HOSTS).
  local token
  token="$(sed -n 's/^CAK_EXEC_BROKER_TOKEN=//p' "$STATE/broker.env")"
  node_exec -e "CAK_F6A_BROKER_URL=http://$BROKER:8077" -e "CAK_F6A_BROKER_TOKEN=$token" -e "CAK_F6A_HOST=$HOST_ADDRESS" \
    cak-node sh -c 'cd exec-broker && pnpm exec vitest run test/live/frontier.live.spec.ts'
  # Los hallazgos de la revisión de seguridad de la fase 6, contra Docker real. La otra dirección del host
  # (la de la red del contenedor que corre las pruebas) sirve para comprobar que la app NO se publica ahí.
  local other
  other="$(docker network inspect "$NETWORK" --format '{{(index .IPAM.Config 0).Gateway}}')"
  node_exec -e "CAK_F6A_BROKER_URL=http://$BROKER:8077" -e "CAK_F6A_BROKER_TOKEN=$token" -e "CAK_F6A_HOST=$HOST_ADDRESS" -e "CAK_F6A_OTHER_HOST=$other" \
    cak-node sh -c 'cd exec-broker && pnpm exec vitest run test/live/security-review.live.spec.ts'
  node_exec -e "CAK_F6A_BROKER_URL=http://$BROKER:8077" -e "CAK_EXEC_BROKER_TOKEN=$token" -e "CAK_F6A_HOST=$HOST_ADDRESS" -e "CAK_APP_UPSTREAM_HOSTS=$HOST_ADDRESS" \
    cak-node sh -c 'cd core && pnpm exec vitest run test/runner-frontier-live.spec.ts'
  # El destino del proyecto: puertos de git y de la base de trabajo, y ensamblar, compilar y desplegar el
  # andamiaje de cada stack. La base de datos de la suite es una temporal del servidor de pruebas.
  node_exec -e "CAK_F6A_BROKER_URL=http://$BROKER:8077" -e "CAK_EXEC_BROKER_TOKEN=$token" -e "CAK_F6A_HOST=$HOST_ADDRESS" -e "CAK_APP_UPSTREAM_HOSTS=$HOST_ADDRESS" \
    -e "CAK_TEST_OWNER_PG_URL=${CAK_TEST_OWNER_PG_URL:-postgresql://cak_user:password@postgres:5432/postgres}" \
    cak-node sh -c 'cd core && pnpm exec vitest run test/target-frontier-live.spec.ts'
}

down() {
  docker rm -f "$BROKER" cak-f6a-gitserver cak-f6a-squatter >/dev/null 2>&1 || true
  # Lo que una ejecución interrumpida haya dejado: los despliegues y las bases de las suites (por su espacio
  # de nombres). Los restos de un build o de una operación de git llevan fecha de caducidad y los barre
  # cualquier broker al arrancar y cada diez minutos; no se tocan aquí porque no distinguen de quién son.
  local filters=(label=cak-app-ns=f6alive label=cak-app-ns=f6acore label=cak-app-ns=f6asec label=cak-workdb-ns=f6alive label=cak-workdb-ns=f6acore label=cak-workdb-ns=f6asec)
  for namespace in "${TARGET_NAMESPACES[@]}"; do filters+=("label=cak-app-ns=$namespace"); done
  for filter in "${filters[@]}"; do
    ids="$(docker ps -aq --filter "$filter")"; [ -z "$ids" ] || docker rm -f -v $ids >/dev/null 2>&1 || true
    ids="$(docker volume ls -q --filter "$filter")"; [ -z "$ids" ] || docker volume rm -f $ids >/dev/null 2>&1 || true
    ids="$(docker network ls -q --filter "$filter")"; [ -z "$ids" ] || docker network rm $ids >/dev/null 2>&1 || true
  done
  for image in "${TEST_IMAGES[@]}"; do docker rmi -f "$image" >/dev/null 2>&1 || true; done
  rm -rf "$STATE" "$LIVE/dist"
  echo "Instancia de prueba eliminada."
}

case "${1:-}" in
  up) up ;;
  test) run_tests ;;
  down) down ;;
  all) up; status=0; run_tests || status=$?; down; exit "$status" ;;
  *) echo "uso: $0 up|test|down|all" >&2; exit 2 ;;
esac
