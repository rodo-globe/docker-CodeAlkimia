#!/bin/bash
# docker-CodeAlkimia — levanta el entorno de desarrollo local
#
# Uso:
#   ./scripts/dev-up.sh                    # levanta TODOS los servicios
#   ./scripts/dev-up.sh postgres seaweedfs # levanta solo los indicados
#
# Desde la raíz del repo docker-codealkimia.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if ! docker info > /dev/null 2>&1; then
    echo "❌ Docker no está corriendo."
    exit 1
fi

echo "🚀 Levantando entorno docker-CodeAlkimia desde: $ROOT_DIR"

# Config de infra: si no existe `.env`, se crea desde dev.env (compose lo auto-lee).
# Para prod: `cp prod.env .env` con los valores reales (prod.env está gitignored).
if [ ! -f "$ROOT_DIR/.env" ]; then
    cp "$ROOT_DIR/dev.env" "$ROOT_DIR/.env"
    echo "📋 Creado .env desde dev.env (config de dev)."
fi

# OpenBao (modo prod): cert TLS self-signed para dev + dir de secrets.
"$ROOT_DIR/openbao/gen-tls.sh"
mkdir -p "$ROOT_DIR/openbao/.secrets"

# Secreto compartido entre el core y el broker de ejecución: se genera una vez.
BROKER_TOKEN_FILE="$ROOT_DIR/openbao/.secrets/exec-broker.env"
if [ ! -s "$BROKER_TOKEN_FILE" ]; then
    ( umask 077; printf 'CAK_EXEC_BROKER_TOKEN=%s\n' "$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')" > "$BROKER_TOKEN_FILE" )
    echo "🔑 Secreto del broker de ejecución generado."
fi

# Cache del contenedor de build, owned por el usuario del host.
mkdir -p "$ROOT_DIR/node-cache"

if [ "$#" -gt 0 ]; then
    docker compose up -d "$@"
else
    docker compose up -d
fi

echo ""
echo "⏳ Esperando healthchecks..."
sleep 3
docker compose ps

# OpenBao: bootstrap idempotente (init/unseal + transit + claves + kv-v2 + AppRole).
if docker ps --format '{{.Names}}' | grep -q '^cak-openbao$'; then
    echo ""
    echo "🔐 Esperando a que OpenBao responda y corriendo bootstrap..."
    for _ in $(seq 1 30); do
        docker exec cak-openbao sh -c 'bao status 2>&1 | grep -q Sealed' && break
        sleep 2
    done
    docker exec cak-openbao sh /openbao/bootstrap.sh || echo "⚠️  Bootstrap de OpenBao falló (revisar 'docker logs cak-openbao')."
fi

cat <<'EOF'

🎉 Entorno listo. Endpoints expuestos (banda CAK 1xxxx; convive con MTF):

  Datos
    PostgreSQL .......... localhost:15432   (cak_user / password / db: codealkimia)
    SeaweedFS S3 ........ http://localhost:18333   (cak-dev-key / cak-dev-secret)

  Secrets + KMS
    OpenBao ............. https://localhost:18200  (Raft+TLS; AppRole en openbao/.secrets/cak-core.env)

  Build
    cak-node ............. container idle, listo para `make build`

  Ejecución (motor → contenedores, decisión #55)
    cak-exec-broker ..... interno :8077 (único con acceso a Docker; API angosta)
                          las apps destino se publican en la banda 143xx

  Observabilidad
    Prometheus .......... http://localhost:19090
    Grafana ............. http://localhost:13000   (admin / admin)
    Alertmanager ........ http://localhost:19093
    Mailpit ............. http://localhost:18025   (bandeja de alertas en dev)
    cAdvisor ............ http://localhost:18081   (uso por contenedor)

📋 Comandos útiles:
  make ps / make logs                  # estado y logs
  make unseal                          # desella OpenBao si se reinició el container (DEV)
  ./scripts/dev-down.sh                # apagar todo (mantiene datos)

EOF
