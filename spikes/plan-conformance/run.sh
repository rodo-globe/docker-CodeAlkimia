#!/usr/bin/env bash
# US-040 it.4 — e2e LIVE: un plano aprobado guía la generación de una unidad
# (qwen3coder, el modelo de migración unitaria) y el conformance-al-plano verifica
# el código generado; contraprueba con un artefacto violatorio → el gate bloquea.
# Requiere el core construido (make build) y CAK_STATION_LLM_KEY (qwen3coder, :8094).
#   CAK_STATION_LLM_KEY=... bash run.sh
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
: "${CAK_STATION_LLM_KEY:?falta CAK_STATION_LLM_KEY (station-ai /home/dev/models/qwen3coder.env API_KEY)}"

TENANT='00000000-0000-0000-0000-000000000001'
CLIENT='00000000-0000-0000-0000-0000000000c0'
USER_ID='00000000-0000-0000-0000-0000000000a1'
MODEL="${CAK_CODE_MODEL:-unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF:Q6_K}"
PSQL() { docker exec cak-postgres psql -U cak_user -d codealkimia -tAc "$1"; }

PID=$(PSQL "INSERT INTO projects (tenant_id, client_id, name) VALUES ('$TENANT','$CLIENT','US-040 conformance spike') RETURNING id" | grep -oE '[0-9a-f-]{36}' | head -1)
cleanup() { PSQL "DELETE FROM projects WHERE id='$PID'" >/dev/null 2>&1 || true; docker exec cak-node rm -f /tmp/hom-plan-conformance.mjs 2>/dev/null || true; }
trap cleanup EXIT
echo "==> Proyecto temporal: $PID"

docker cp "$HERE/hom-plan-conformance.mjs" cak-node:/tmp/hom-plan-conformance.mjs

docker exec -u "$(id -u):$(id -g)" -e HOME=/tmp \
  -e CAK_DATABASE_URL=postgresql://cak_app:app_password@postgres:5432/codealkimia \
  -e CAK_OWNER_DATABASE_URL=postgresql://cak_user:password@postgres:5432/codealkimia \
  -e CAK_S3_ENDPOINT=http://seaweedfs:8333 -e CAK_S3_ACCESS_KEY=cak-dev-key \
  -e CAK_S3_SECRET_KEY=cak-dev-secret -e CAK_S3_BUCKET=cak-source -e CAK_S3_REGION=us-east-1 \
  -e CAK_OPENAI_BASE_URL="${CAK_OPENAI_BASE_URL:-http://172.23.0.214:8094/v1}" \
  -e CAK_LLM_ROUTING="{\"unit-migration\":{\"provider\":\"openai\",\"model\":\"$MODEL\"}}" \
  -e CAK_STATION_LLM_KEY="$CAK_STATION_LLM_KEY" \
  -e PROJECT="$PID" -e USER_ID="$USER_ID" \
  cak-node node /tmp/hom-plan-conformance.mjs
