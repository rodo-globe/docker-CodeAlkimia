#!/usr/bin/env bash
# US-039 it.4 — spike LIVE: qwen38 propone el «plano» del proyecto y se persiste.
# Requiere el core construido (make build) y la key del modelo en el env
# CAK_STATION_LLM_KEY (se lee de station-ai al invocar, nunca a disco). El server
# qwen38 lo alcanza cak-node por IP (172.23.0.214:8092).
#   CAK_STATION_LLM_KEY=... bash run.sh
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
: "${CAK_STATION_LLM_KEY:?falta CAK_STATION_LLM_KEY (leerla de station-ai: /home/dev/models/qwen38.env API_KEY)}"

BASE_URL="${CAK_OPENAI_BASE_URL:-http://172.23.0.214:8092/v1}"
MODEL="${CAK_PLAN_MODEL:-unsloth/Qwen3.8-27B-GGUF:Q6_K}"
TENANT='00000000-0000-0000-0000-000000000001'
CLIENT='00000000-0000-0000-0000-0000000000c0'
USER_ID='00000000-0000-0000-0000-0000000000a1'

echo "==> Creando proyecto temporal para el spike…"
PID=$(docker exec cak-postgres psql -U cak_user -d codealkimia -tAc \
  "INSERT INTO projects (tenant_id, client_id, name) VALUES ('$TENANT','$CLIENT','US-039 plan spike') RETURNING id" \
  | grep -oE '[0-9a-f-]{36}' | head -1)
cleanup() { docker exec cak-postgres psql -U cak_user -d codealkimia -tAc "DELETE FROM projects WHERE id='$PID'" >/dev/null 2>&1 || true; docker exec cak-node rm -f /tmp/hom-plan-proposal.mjs 2>/dev/null || true; }
trap cleanup EXIT
echo "    proyecto tmp: $PID"

docker cp "$HERE/hom-plan-proposal.mjs" cak-node:/tmp/hom-plan-proposal.mjs

echo "==> Proponiendo el plano con el modelo real ($MODEL)…"
docker exec -u "$(id -u):$(id -g)" -e HOME=/tmp \
  -e CAK_STATION_LLM_KEY="$CAK_STATION_LLM_KEY" \
  -e CAK_OPENAI_BASE_URL="$BASE_URL" \
  -e CAK_PLAN_MODEL="$MODEL" \
  -e PROJECT="$PID" \
  -e USER_ID="$USER_ID" \
  cak-node node /tmp/hom-plan-proposal.mjs
