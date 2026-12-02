#!/usr/bin/env bash
# US-039 it.4 — spike LIVE por el CAMINO DE PRODUCCIÓN: bootea el app y corre
# `ProposePlanService` (digest desde el DB real + runner con reintento + ModelRouter
# + BYOK) contra un proyecto REAL analizado. El modelo (qwen38) se enruta por
# CAK_LLM_ROUTING (taskType architecture-plan → provider openai) y la key BYOK se
# siembra en el SecretsClient (en dev, en memoria). Requiere el core construido
# (make build) y CAK_STATION_LLM_KEY (qwen38). cak-node alcanza qwen38 por IP.
#   CAK_STATION_LLM_KEY=... bash run.sh
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
: "${CAK_STATION_LLM_KEY:?falta CAK_STATION_LLM_KEY (station-ai /home/dev/models/qwen38.env API_KEY)}"

# Un proyecto de la seed demo que YA está analizado (unidades + specs en la base).
PROJECT="${CAK_PLAN_PROJECT:-00000000-0000-0000-0000-000000000102}"
USER_ID='00000000-0000-0000-0000-0000000000a1'
PSQL() { docker exec cak-postgres psql -U cak_user -d codealkimia -tAc "$1"; }

# Restricción del arquitecto que CHOCA con la ingesta (hay FK) → debe dar tensión.
CONSTRAINT='No usar claves foráneas en la base destino; las relaciones se resuelven en la capa de servicio.'
ORIG="$(PSQL "SELECT coalesce(architecture_constraints,'') FROM projects WHERE id='$PROJECT'")"
restore() {
  if [ -z "$ORIG" ]; then PSQL "UPDATE projects SET architecture_constraints=NULL WHERE id='$PROJECT'" >/dev/null || true
  else PSQL "UPDATE projects SET architecture_constraints='$ORIG' WHERE id='$PROJECT'" >/dev/null || true; fi
  PSQL "DELETE FROM project_architecture_plans WHERE project_id='$PROJECT'" >/dev/null || true
  docker exec cak-node rm -f /tmp/hom-plan-proposal.mjs 2>/dev/null || true
}
trap restore EXIT
PSQL "UPDATE projects SET architecture_constraints='$CONSTRAINT' WHERE id='$PROJECT'" >/dev/null
echo "==> Proyecto real analizado: $PROJECT (restricción temporal con FK → tensión esperada)"

docker cp "$HERE/hom-plan-proposal.mjs" cak-node:/tmp/hom-plan-proposal.mjs

docker exec -u "$(id -u):$(id -g)" -e HOME=/tmp \
  -e CAK_DATABASE_URL=postgresql://cak_app:app_password@postgres:5432/codealkimia \
  -e CAK_OWNER_DATABASE_URL=postgresql://cak_user:password@postgres:5432/codealkimia \
  -e CAK_S3_ENDPOINT=http://seaweedfs:8333 -e CAK_S3_ACCESS_KEY=cak-dev-key \
  -e CAK_S3_SECRET_KEY=cak-dev-secret -e CAK_S3_BUCKET=cak-source -e CAK_S3_REGION=us-east-1 \
  -e CAK_OPENAI_BASE_URL="${CAK_OPENAI_BASE_URL:-http://172.23.0.214:8092/v1}" \
  -e CAK_LLM_ROUTING='{"architecture-plan":{"provider":"openai","model":"unsloth/Qwen3.8-27B-GGUF:Q6_K"}}' \
  -e CAK_STATION_LLM_KEY="$CAK_STATION_LLM_KEY" \
  -e PROJECT="$PROJECT" -e USER_ID="$USER_ID" \
  cak-node node /tmp/hom-plan-proposal.mjs
