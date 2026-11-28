# Serving de los modelos locales (Station AI)

Registro reproducible de **cómo se sirven** los modelos del shootout. La fuente
original (`deploy/llm/` + `make desplegar-llm`, del admin que configuró el equipo)
**no está en ninguna máquina que alcancemos**; esto es nuestra copia versionada.

## Máquina

**Station AI** (`ssh station-ai`, 172.23.0.214): Ryzen AI Max (**Strix Halo**),
GPU AMD con **memoria unificada (~96 GB)**. Preferida sobre la NVIDIA 24 GB externa
(apagada) por capacidad + consumo. Inferencia por **Vulkan** (no ROCm directo).

## Mecanismo (repetible)

En `~/models` (= `/home/dev/models`, user `dev`): un **compose genérico** +
**un `.env` por modelo**. Imagen oficial `ghcr.io/ggml-org/llama.cpp:server-vulkan`,
GPU por `/dev/dri`, grupos `video`(44)/`render`(992), `restart: unless-stopped`.

```bash
# en la Station AI, dentro de ~/models:
docker compose --env-file <modelo>.env up -d
docker compose --env-file <modelo>.env logs -f
```

## Endpoints (OpenAI-compatible, requieren API key)

Todos exponen `/v1/...` y necesitan `Authorization: Bearer $CAK_STATION_LLM_KEY`.
La key vive en los `.env` del server (`~/models/*.env`); **no se commitea**.

| Contenedor | Modelo | Tipo | Puerto host | Estado |
|---|---|---|---|---|
| `qwen38` | Qwen3.8-27B (Q6_K) | genérico | 8092 | corriendo |
| `qwen3coder` | Qwen3-Coder-30B-A3B-Instruct (Q6_K) | código | 8094 | corriendo (ctx 32K) |
| `devstral` | Devstral-24B (GGUF) | código | 8096 (previsto) | pendiente |

> **Un modelo residente por vez**: el shootout corre la tanda completa contra un
> modelo y después contra el otro, así que no hace falta tenerlos a los dos
> cargados (`docker start`/`docker stop <nombre>` para alternar).

## `qwen3coder.env` (clon de `qwen38.env`, key redactada)

```
NAME=qwen3coder
MODEL=unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF:Q6_K
CTX_SIZE=32768        # bajado de 204800: el shootout no necesita contexto grande
PARALLEL=1            # 1 slot (un caso por vez) → menos KV cache
THINKING=off          # Coder = instruct, no-razonador
PORT=8094
API_KEY=<en ~/models/qwen3coder.env del server; no se commitea>
VIDEO_GID=44
RENDER_GID=992
EXTRA_ARGS=           # sin speculative (el draft-mtp es propio de qwen38)
```

> Para servir Devstral: clonar este `.env` con `NAME=devstral`,
> `MODEL=<repo GGUF de Devstral>:Q6_K`, `PORT=8096`, `THINKING=off`, y
> `docker compose --env-file devstral.env up -d`.
