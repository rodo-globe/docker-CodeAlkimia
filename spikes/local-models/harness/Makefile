# Shootout de modelos locales. Corre el harness en un container con node + JDK
# (para el check de compilación), con --network host para alcanzar la Station AI.
# La API key viene del entorno: export CAK_STATION_LLM_KEY=... antes de correr.
#
#   make shootout                 # todos los casos x todos los modelos disponibles
#   make shootout ARGS=--model=qwen3coder
#   make smoke                    # prueba de conectividad
#   make image                    # solo construir el runtime

IMAGE := cak-shootout
KEY   ?= $(CAK_STATION_LLM_KEY)
RUN   := docker run --rm --network host -v "$(CURDIR)":/app -w /app -e CAK_STATION_LLM_KEY=$(KEY) $(IMAGE)

.PHONY: image shootout smoke
image:
	docker build -t $(IMAGE) .

shootout: image
	$(RUN) node --experimental-strip-types src/run.ts $(ARGS)

smoke: image
	$(RUN) node --experimental-strip-types src/smoke.ts
