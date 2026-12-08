# =============================================================================
# Makefile — docker-CodeAlkimia
#
# Orquesta el entorno de desarrollo y los builds del monorepo CodeAlkimia.
# Política del proyecto: en el host solo Docker; build, tests y runtime
# pasan por containers.
# =============================================================================

.PHONY: help up down down-wipe ps logs unseal stop-core source-db-up source-db-down source-db-ps \
        build install arch test typecheck check shell-node \
        run-core serve-console stop-dev seed screenshots compare broker-smoke screen-v3-smoke hom-screen-v3-smoke confirmar-v1-smoke alta-v1-smoke confirmar-diff-smoke hom-app-v3-smoke hom-ui-flow-v3-smoke hom-spa-v3-smoke hom-alta-options-v3-smoke hom-sidecar-smoke hom-springboot-v3-smoke hom-data-migration hom-angular-spa hom-chain hom-sqlserver hom-plan-proposal hom-plan-conformance

COMPOSE := docker compose

# Config de infra activa (la misma que lee compose): puertos y política de destinos de red.
-include .env

# Los builds corren como el uid/gid del host para que node_modules y artefactos
# queden owned por el usuario, no por root. HOME=/tmp evita depender del home
# de root; pnpm se invoca vía corepack (cache en ./node-cache, bind del host).
# Con las credenciales AppRole presentes, los tests contra la bóveda real se ejecutan.
VAULT_ENV := $(if $(wildcard openbao/.secrets/cak-core.env),--env-file openbao/.secrets/cak-core.env,)
# Secreto compartido con el broker de ejecución (make broker-token).
BROKER_TOKEN_FILE := openbao/.secrets/exec-broker.env
BROKER_TOKEN_ENV = $(if $(wildcard $(BROKER_TOKEN_FILE)),--env-file $(BROKER_TOKEN_FILE),)
# Motores que hacen de base del origen (profile `source-db`): las pruebas de integración de los
# adaptadores de DBMS los usan con la cuenta administradora, por nombre de servicio. Las pruebas
# sondean el servidor: si no está levantado (make source-db-up) se saltean diciendo por qué.
SQLSERVER_SA_PASSWORD ?= Cak.Dev.Passw0rd
MYSQL_ROOT_PASSWORD ?= password
SOURCE_DB_TEST_ENV := -e CAK_TEST_MSSQL_ADMIN_URL=sqlserver://sa:$(SQLSERVER_SA_PASSWORD)@sqlserver:1433/ \
                      -e CAK_TEST_MYSQL_ADMIN_URL=mysql://root:$(MYSQL_ROOT_PASSWORD)@mysql:3306/
NODE := docker exec -u $(shell id -u):$(shell id -g) -e HOME=/tmp $(VAULT_ENV) $(BROKER_TOKEN_ENV) $(SOURCE_DB_TEST_ENV) cak-node

help:
	@echo "Makefile docker-CodeAlkimia — comandos disponibles:"
	@echo ""
	@echo "Entorno:"
	@echo "  make up               Levanta postgres, seaweedfs, openbao, observabilidad y cak-node"
	@echo "  make down             Apaga todos los services (mantiene datos)"
	@echo "  make down-wipe        Apaga y borra volúmenes (¡pierde datos!)"
	@echo "  make ps               Estado de los services"
	@echo "  make logs             Logs en vivo de todos los services"
	@echo "  make unseal           Desella OpenBao tras un restart del container (DEV)"
	@echo ""
	@echo "Motores que hacen de base del origen (profile source-db; pruebas reales de los adaptadores de DBMS):"
	@echo "  make source-db-up     Levanta SQL Server 2022 Developer (:11433) y MySQL 8.0 (:13306) y espera a que respondan"
	@echo "  make source-db-down   Los detiene (mantiene datos)"
	@echo "  make source-db-ps     Estado de los dos motores"
	@echo ""
	@echo "Build del monorepo (corre dentro de cak-node):"
	@echo "  make install          pnpm install"
	@echo "  make build            arquitectura (dependency-cruiser) + build de todos los paquetes"
	@echo "  make arch             solo la verificación de arquitectura"
	@echo "  make test             tests (Vitest) de todos los paquetes"
	@echo "  make typecheck        tsc --noEmit de todos los paquetes"
	@echo "  make check            arquitectura + tipos + tests + build, en un solo comando"
	@echo ""
	@echo "Verificación en ejecución (broker, decisión #55):"
	@echo "  make broker-smoke     verificación auto-disparada + app corriendo + V3 (flujo y borde)"
	@echo "  make screen-v3-smoke  pantalla JSF->React->V3 (render real, LLM) — requiere env del modelo"
	@echo "  make hom-screen-v3-smoke  V3 de las pantallas REALES de «Pedidos» (alta+listado) — requiere env del modelo"
	@echo "  make confirmar-v1-smoke  V1 de Pedido.confirmar (funcion con colaborador) — requiere env del modelo"
	@echo "  make alta-v1-smoke       V1 de PedidoService.alta (DB + borde, con dobles) — requiere env del modelo"
	@echo "  make confirmar-diff-smoke V1 DIFERENCIAL de confirmar (corre el origen Seam, oraculo empirico) — requiere env del modelo"
	@echo "  make hom-app-v3-smoke  ENSAMBLADO: app «Pedidos» corriendo + 3 flujos reales por V3 — requiere env del modelo"
	@echo "  make hom-ui-flow-v3-smoke EVIDENCIA #61: video+trace de un flujo de UI real sobre el full-stack ensamblado"
	@echo "  make hom-spa-v3-smoke  SPA React MIGRADA: el «listado» migrado a React, ensamblado y driveado (Filtrar) + evidencia — requiere env del modelo"
	@echo "  make hom-sidecar-smoke DEPLOY MULTI-CONTENEDOR (#62): el broker levanta app + sidecar (allowlisted) en red por-deploy; app lo alcanza por alias"
	@echo "  make hom-data-migration MIGRACIÓN DE DATOS REAL (HOM-002): MySQL del Seam → PostgreSQL + V2 en vivo sobre ambas bases (no usa el seed)"
	@echo "  make hom-angular-spa   SPA ANGULAR ENSAMBLADA (HOM-001): listado+alta en una app ruteada + backend §3.4, driveada por los 3 flujos canónicos con V3"
	@echo "  make hom-chain         ENCADENADO full-stack SOBRE DATOS MIGRADOS (HOM): migración real → backend destino que lee los datos migrados → SPA ensamblada + V2/V3"
	@echo "  make hom-sqlserver     MIGRACIÓN SQL Server → PostgreSQL (HOM-003, lado datos): prueba de la decisión #68 (un DBMS nuevo = un adapter + register), SQL Server efímero sembrado §3.4 + V2"
	@echo "  make hom-plan-proposal PROPUESTA DEL PLANO con qwen38 (US-039 it.4): el modelo propone la arquitectura destino (prose+rules+tensions), valida y persiste; prueba que levanta la tensión. Requiere CAK_STATION_LLM_KEY"
	@echo "  make hom-plan-conformance CONFORMANCE-AL-PLANO e2e (US-040 it.4): un plano aprobado guía la generación (qwen3coder) y el conformance verifica; contraprueba violatoria bloquea. Requiere CAK_STATION_LLM_KEY"
	@echo ""
	@echo "Shells de utilidad:"
	@echo "  make shell-node       Shell en el container cak-node"

# -----------------------------------------------------------------------------
# Entorno
# -----------------------------------------------------------------------------

up:
	@./scripts/dev-up.sh

down:
	@./scripts/dev-down.sh

down-wipe:
	@./scripts/dev-down.sh --wipe

ps:
	@$(COMPOSE) ps

logs:
	@$(COMPOSE) logs -f

# Motores que hacen de base del origen (SQL Server y MySQL), fuera del arranque normal.
# Con ellos levantados, `make test` y `make check` ejecutan de verdad las pruebas de
# integración de los adaptadores de DBMS; sin ellos, esas pruebas se saltean con el motivo.
# `--wait` vuelve cuando el healthcheck de cada motor pasó (SQL Server tarda ~30 s la primera vez).
SOURCE_DB := $(COMPOSE) --profile source-db
SOURCE_DB_SERVICES := sqlserver mysql

source-db-up:
	@$(SOURCE_DB) up -d --wait $(SOURCE_DB_SERVICES)
	@echo "SQL Server en :$${CAK_SQLSERVER_PORT:-11433} (sa) y MySQL en :$${CAK_MYSQL_PORT:-13306} (root). Credenciales de desarrollo en dev.env."

source-db-down:
	@$(SOURCE_DB) stop $(SOURCE_DB_SERVICES)

source-db-ps:
	@$(SOURCE_DB) ps $(SOURCE_DB_SERVICES)

# Desella OpenBao tras un restart del container (arranca sellado en Raft+Shamir).
# Sólo DEV: lee la unseal key de openbao/.secrets/init.json. En prod lo hace el
# seal stanza (KMS/HSM). Ver CodeAlkimia/docs/06-seguridad.md §3.
unseal:
	@docker exec cak-openbao sh /openbao/unseal.sh

# -----------------------------------------------------------------------------
# Build del monorepo (en container cak-node; pnpm vía corepack, versión fijada
# por el packageManager del package.json raíz)
# -----------------------------------------------------------------------------

install:
	@$(NODE) pnpm install

# `pnpm run build` = verificación de arquitectura (dependency-cruiser) + build
# de todos los paquetes. Una violación de límites ROMPE el build.
build:
	@$(NODE) sh -c 'pnpm install && pnpm run build'

arch:
	@$(NODE) pnpm run arch

test:
	@$(NODE) sh -c 'CI=1 pnpm run test'

typecheck:
	@$(NODE) pnpm run typecheck

# Verificación completa con un solo comando: límites de arquitectura, tipos, tests y build
# de todos los paquetes. Es el criterio de «verde» del repositorio (PLAN, fase 0).
check:
	@$(NODE) sh -c 'pnpm run arch && pnpm run typecheck && CI=1 pnpm run test && pnpm -r build'

# -----------------------------------------------------------------------------
# Runtime de desarrollo (dentro de cak-node)
# -----------------------------------------------------------------------------

# Correo saliente del core (invitaciones). Por defecto el Mailpit del stack, cuya bandeja se ve en
# http://<host>:$(CAK_MAILPIT_UI_PORT). Con CAK_SMTP_URL= (vacío) el core queda sin correo y la
# API devuelve el enlace de cada invitación al administrador.
CAK_SMTP_URL ?= smtp://mailpit:1025

# Clave de desarrollo para licencias: el core la recibe si el archivo existe.
LICENSE_DEV_KEY_FILE := openbao/.secrets/license-dev.env
LICENSE_DEV_ENV = $(if $(wildcard $(LICENSE_DEV_KEY_FILE)),--env-file $(LICENSE_DEV_KEY_FILE),)

# Arranca el core: migraciones como owner, app como cak_app (RLS aplica)
# El core se conecta a OpenBao igual que en producción: secreto de sesión y keys de LLM en kv-v2,
# firma de las anclas del libro por transit. Las credenciales AppRole las deja el bootstrap de
# OpenBao en openbao/.secrets/cak-core.env (gitignored). La frecuencia de las anclas se ajusta al
# arrancar, por ejemplo:
#   make run-core CAK_LEDGER_ANCHOR_MAX_ENTRIES=3 CAK_LEDGER_ANCHOR_SWEEP_SECONDS=5
export CAK_LEDGER_ANCHOR_MAX_ENTRIES CAK_LEDGER_ANCHOR_MAX_HOURS CAK_LEDGER_ANCHOR_SWEEP_SECONDS
# Roles del proceso (decisión #93): CAK_ROLE es una lista separada por comas de
# web, orchestrator y worker; sin definir, el proceso cumple los tres. Ajustes de
# los trabajos del motor: CAK_JOB_WORKERS (2), CAK_JOB_HEARTBEAT_SECONDS (10),
# CAK_JOB_STALLED_SECONDS (60) y CAK_JOB_SUPERVISOR_SECONDS (15).
# Los ejecutores se reparten en carriles por clase de recurso (llamadas al modelo,
# ejecuciones en el broker, cómputo del core): CAK_JOB_WORKERS es la cantidad de
# ejecutores de cada carril y CAK_JOB_WORKERS_MODEL, CAK_JOB_WORKERS_BROKER y
# CAK_JOB_WORKERS_CORE la de un carril en particular. Una tarea de un carril nunca
# espera por ejecutores de otro.
# CAK_LLM_RESPONSE_TIMEOUT_MS: cuánto puede tardar un proveedor de modelos en responder
# (por defecto 600000); un modelo local lento que razona necesita más.
# Tareas programadas y avisos (decisión #94), en el rol orchestrator:
# CAK_SCHEDULE_TICK_SECONDS (20), CAK_NOTIFICATION_SWEEP_SECONDS (20) y
# CAK_QUOTA_ALERT_SWEEP_SECONDS (300); 0 desactiva cada pasada.
# Ingesta del código: CAK_SOURCE_WATCH_SECONDS (300; 0 desactiva la detección de
# versiones nuevas en el repositorio), límites CAK_SOURCE_ARCHIVE_MAX_BYTES,
# CAK_SOURCE_MAX_FILES, CAK_SOURCE_MAX_FILE_BYTES y CAK_SOURCE_MAX_TOTAL_BYTES.
# CAK_SOURCE_GIT_ALLOW_FILE=1 admite repositorios file:// (solo para pruebas).
# CAK_EXEC_BROKER_URL: broker de ejecución por el que el core arranca los runners
# efímeros (decisión #55); el core no tiene socket de Docker.
# CAK_EXEC_BROKER_TOKEN: secreto compartido con el broker (openbao/.secrets/exec-broker.env,
# generado por `make broker-token`); el core lo presenta en cada pedido.
# Destinos de red (política de la instalación, ver dev.env): CAK_NETWORK_DENY,
# CAK_NETWORK_ALLOW, CAK_NETWORK_PLATFORM_HOSTS (nombres de servicios de la plataforma
# además de los que el core deduce de su propia configuración) y
# CAK_NETWORK_DENY_OWN_NETWORKS (1; 0 deja de negar las redes del propio proceso).
# CAK_SOURCE_MAX_DOWNLOAD_BYTES: tope de lo que baja un clon del repositorio (4 GiB).
# Lectura de la base de origen: CAK_SOURCE_DB_CONNECT_TIMEOUT_MS (15000) y
# CAK_SOURCE_DB_STATEMENT_TIMEOUT_MS (600000). Lectura del catálogo (prueba de acceso y
# estructura): CAK_SOURCE_DB_CATALOG_TIMEOUT_MS (60000).
CAK_EXEC_BROKER_URL ?= http://cak-exec-broker:8077
export CAK_NETWORK_DENY CAK_NETWORK_ALLOW
# Carpetas del servidor con código (ver dev.env): CAK_SOURCE_FOLDER_ROOTS (raíces permitidas) y
# CAK_SOURCE_FOLDER_EXCLUDE (nombres que se omiten). CAK_PLATFORM_DIRECTORIES agrega directorios
# de la plataforma que una raíz no puede ser ni contener.
export CAK_SOURCE_FOLDER_ROOTS CAK_SOURCE_FOLDER_EXCLUDE CAK_PLATFORM_DIRECTORIES
# Aplicaciones desplegadas (CAK_APP_UPSTREAM_HOSTS: hosts por los que el core acepta alcanzar una
# aplicación desplegada), administración de la plataforma (CAK_PLATFORM_TENANT, CAK_PLATFORM_ADMINS)
# y raíces de entrega a carpeta (CAK_TARGET_FOLDER_ROOTS). Ver dev.env.
export CAK_APP_UPSTREAM_HOSTS CAK_PLATFORM_TENANT CAK_PLATFORM_ADMINS CAK_TARGET_FOLDER_ROOTS
run-core: broker-token
	@docker exec -d -u $(shell id -u):$(shell id -g) -e HOME=/tmp \
		-e CAK_DATABASE_URL=postgresql://cak_app:app_password@postgres:5432/codealkimia \
		-e CAK_OWNER_DATABASE_URL=postgresql://cak_user:password@postgres:5432/codealkimia \
		-e CAK_S3_ENDPOINT=http://seaweedfs:8333 \
		-e CAK_S3_ACCESS_KEY=cak-dev-key -e CAK_S3_SECRET_KEY=cak-dev-secret \
		-e CAK_S3_BUCKET=cak-source -e CAK_S3_REGION=us-east-1 \
		--env-file openbao/.secrets/cak-core.env -e CAK_OPENBAO_ADDR=https://openbao:8200 \
		-e CAK_LEDGER_ANCHOR_MAX_ENTRIES -e CAK_LEDGER_ANCHOR_MAX_HOURS -e CAK_LEDGER_ANCHOR_SWEEP_SECONDS \
		-e CAK_SMTP_URL=$(CAK_SMTP_URL) -e CAK_MAIL_FROM -e CAK_MAIL_LOCALE -e CAK_CONSOLE_URL \
		-e CAK_ROLE -e CAK_LLM_RESPONSE_TIMEOUT_MS -e CAK_JOB_WORKERS -e CAK_JOB_WORKERS_MODEL -e CAK_JOB_WORKERS_BROKER -e CAK_JOB_WORKERS_CORE -e CAK_JOB_HEARTBEAT_SECONDS -e CAK_JOB_STALLED_SECONDS -e CAK_JOB_SUPERVISOR_SECONDS \
		-e CAK_SCHEDULE_TICK_SECONDS -e CAK_NOTIFICATION_SWEEP_SECONDS -e CAK_QUOTA_ALERT_SWEEP_SECONDS \
		-e CAK_SOURCE_GIT_ALLOW_FILE -e CAK_SOURCE_WATCH_SECONDS -e CAK_SOURCE_ARCHIVE_MAX_BYTES \
		-e CAK_SOURCE_MAX_FILES -e CAK_SOURCE_MAX_FILE_BYTES -e CAK_SOURCE_MAX_TOTAL_BYTES \
		-e CAK_EXEC_BROKER_URL=$(CAK_EXEC_BROKER_URL) --env-file $(BROKER_TOKEN_FILE) \
		-e CAK_NETWORK_DENY -e CAK_NETWORK_ALLOW -e CAK_NETWORK_PLATFORM_HOSTS -e CAK_NETWORK_DENY_OWN_NETWORKS \
		-e CAK_SOURCE_FOLDER_ROOTS -e CAK_SOURCE_FOLDER_EXCLUDE -e CAK_PLATFORM_DIRECTORIES \
		-e CAK_APP_UPSTREAM_HOSTS -e CAK_PLATFORM_TENANT -e CAK_PLATFORM_ADMINS -e CAK_TARGET_FOLDER_ROOTS \
		-e CAK_SOURCE_MAX_DOWNLOAD_BYTES -e CAK_SOURCE_DB_CONNECT_TIMEOUT_MS -e CAK_SOURCE_DB_STATEMENT_TIMEOUT_MS -e CAK_SOURCE_DB_CATALOG_TIMEOUT_MS \
		$(LICENSE_DEV_ENV) \
		cak-node sh -c 'cd core && node dist/main.js'
	@echo "cak-core arrancando en :3001 (interno). Logs: docker exec cak-node sh -c 'true' — usar make stop-core para detener."

# Clave de desarrollo para firmar licencias (ed25519). Se genera una vez y queda
# fuera de git; el core la usa para verificar y `issue-license` para firmar.
license-dev-key:
	@test -f $(LICENSE_DEV_KEY_FILE) || { \
		mkdir -p $(dir $(LICENSE_DEV_KEY_FILE)); \
		docker exec cak-node node -e "const {generateKeyPairSync}=require('node:crypto'); \
			const k=generateKeyPairSync('ed25519').privateKey.export({format:'der',type:'pkcs8'}); \
			console.log('CAK_LICENSE_DEV_KEY='+k.toString('base64'))" > $(LICENSE_DEV_KEY_FILE); \
		chmod 600 $(LICENSE_DEV_KEY_FILE); \
		echo "Clave de licencias de desarrollo generada en $(LICENSE_DEV_KEY_FILE). Reiniciar el core para que la tome."; }

# Emite una licencia firmada con la clave de desarrollo y la imprime en JSON.
# Uso: make issue-license QUOTA=7000 [TENANT=…] [FROM=…] [UNTIL=…] [MODALITY=on_premise|cloud] [CONTACT=…]
issue-license: license-dev-key
	@docker exec -u $(shell id -u):$(shell id -g) -e HOME=/tmp --env-file $(LICENSE_DEV_KEY_FILE) \
		-e QUOTA=$(QUOTA) -e TENANT=$(TENANT) -e FROM=$(FROM) -e UNTIL=$(UNTIL) -e MODALITY=$(MODALITY) -e CONTACT=$(CONTACT) \
		cak-node sh -c 'cd core && node scripts/issue-license.ts'

# Detiene el core
stop-core:
	@docker exec cak-node pkill -f dist/main && echo "cak-core detenido." || echo "cak-core no estaba corriendo."

# Sirve la consola en http://<host>:14200 (ng serve interno :4200, publicado como
# CAK_CONSOLE_PORT; proxy /api → core :3001)
serve-console:
	@docker exec -d -u $(shell id -u):$(shell id -g) -e HOME=/tmp \
		cak-node sh -c 'cd console && node_modules/.bin/ng serve --host 0.0.0.0 --port 4200'
	@echo "Consola sirviéndose en http://localhost:14200 (o http://macpro:14200)."

stop-dev:
	@docker exec -u root cak-node sh -c 'pkill -f "node dist/mai[n].js" || true; pkill -f "ng serv[e]" || true; true'
	@echo "Procesos de desarrollo detenidos."

# Carga datos de demo idempotentes en la base (consola con datos reales).
# Corre core/scripts/seed.ts (TS ejecutado por node vía type-stripping, sin
# compilar) conectando como owner/superuser (cak_user), que bypassea RLS. El
# script aplica migraciones pendientes antes de sembrar y es repetible. Siembra
# solo datos de plataforma (tenant demo, clientes, usuarios, proyectos, licencias);
# nada de lo que produce el motor. Borra y rehace todo el tenant demo.
# Credenciales de login demo: las imprime el script al terminar.
seed:
	@docker exec -u $(shell id -u):$(shell id -g) -e HOME=/tmp \
		-e CAK_OWNER_DATABASE_URL=postgresql://cak_user:password@postgres:5432/codealkimia \
		cak-node sh -c 'cd core && node scripts/seed.ts'

# Validación visual / e2e de la consola: loguea de forma determinista con las
# credenciales del seed, recorre todas las páginas y abre cada drawer, captura
# screenshots en console/e2e/_shots/ y FALLA ante errores de consola/runtime.
# Requiere la app corriendo (make run-core && make serve-console) con el seed
# cargado (make seed). Chromium (browser + deps del SO) viene horneado en la
# imagen cak-node; no se descarga nada en runtime.
screenshots:
	@docker exec -u $(shell id -u):$(shell id -g) -e HOME=/tmp -e PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
		cak-node sh -c 'cd console && node e2e/screenshots.mjs'
	@echo "Screenshots en console/e2e/_shots/."

# Comparación lado a lado de la consola con el diseño acordado
# (docs/ui-final/claude): una imagen por vista y tema en console/e2e/_compare/,
# con su índice. Requiere la app corriendo con el seed. CASES=<texto> limita los
# casos a los que contienen ese texto.
compare:
	@docker exec -u $(shell id -u):$(shell id -g) -e HOME=/tmp -e PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
		cak-node sh -c 'cd console && node e2e/compare.mjs $(CASES)'

# Smokes reproducibles del broker de ejecución (decisión #55): el motor dispara
# la verificación (sandbox aislado), levanta la app destino (accesible) y verifica
# el flujo V3 incluido el borde del email (mailpit). Requiere el stack levantado
# (make up) y el core construido (make build).
broker-smoke:
	@bash spikes/sandbox-exec/broker-smoke.sh
	@bash spikes/sandbox-exec/conformance-smoke.sh
	@bash spikes/sandbox-exec/broker-app-smoke.sh
	@bash spikes/sandbox-exec/v3-flow-smoke.sh
	@bash spikes/sandbox-exec/email-v3-smoke.sh
	@echo "✅ Broker: verificación auto-disparada + conformidad + app corriendo + V3 (flujo y borde) OK."

# V3 de una pantalla (H0.3): el LLM migra una pantalla JSF a React, se renderiza en
# un Chromium aislado (Playwright, horneado en cak-node) y la V3 compara el DOM
# contra el contrato de la pantalla origen. Gated por el modelo local: pasar
# CAK_STATION_LLM_KEY, CAK_OPENAI_BASE_URL y CAK_LOCAL_CODE_MODEL por entorno.
# Requiere el core construido (make build).
screen-v3-smoke:
	@bash spikes/sandbox-exec/screen-v3-smoke.sh

# V3 de las pantallas REALES de «Pedidos» (HOM-002 it.4a): las vistas Seam/JSF del
# repo de apps de referencia migradas a React y verificadas por V3 sobre render
# real. Gated por el modelo local (mismo env que screen-v3-smoke). Requiere el
# core construido (make build).
hom-screen-v3-smoke:
	@bash spikes/sandbox-exec/hom-screen-v3-smoke.sh

# V1 de una funcion REAL con colaboradores (HOM-002 it.4b): la maquina de estados
# Pedido.confirmar() migrada, con el enum EstadoPedido compilado al lado y el
# harness corriendo aislado en el broker. Gated por el modelo local.
confirmar-v1-smoke:
	@bash spikes/sandbox-exec/confirmar-v1-smoke.sh

# V1 de una funcion REAL con DB y borde (HOM-002 it.4b-ii): PedidoService.alta
# migrada contra ports, verificada con un doble de repositorio (fixture) y un spy
# de notificacion (cuenta de emails). Gated por el modelo local.
alta-v1-smoke:
	@bash spikes/sandbox-exec/alta-v1-smoke.sh

# V1 DIFERENCIAL (HOM-002 it.4d, estrategia de oraculo mas fuerte #57-1): corre la
# funcion ORIGEN (Seam, saneada) y la DESTINO (migrada) con la misma bateria y
# compara. El oraculo es empirico (ejecutar el origen), no un valor a mano. «Pedidos»
# Seam es Java, por eso el origen es corrible. Gated por el modelo local.
confirmar-diff-smoke:
	@bash spikes/sandbox-exec/confirmar-diff-smoke.sh

# ENSAMBLADO (HOM-002 it.5a): la app «Pedidos» destino armada (servicio orquestador
# migrado por el LLM + dominio/andamiaje del perfil de destino + repositorio sembrado
# desde el fixture canonico) y CORRIENDO, manejada por los 3 flujos reales (alta ->
# confirmar -> listar, con estado hilado) via el FlowVerificationService real (V3).
# Gated por el modelo local. Requiere el stack (make up) y el core construido.
hom-app-v3-smoke:
	@bash spikes/sandbox-exec/hom-app-v3-smoke.sh

# EVIDENCIA (HOM-002 it.5b-i, decision #61): el full-stack ensamblado corriendo, con
# una UI (§3.5) servida por el backend; Playwright maneja el flujo real (crear ->
# pendiente -> confirmar -> confirmado) grabando VIDEO + TRACE como evidencia. No
# requiere el modelo (servicio known-good). Requiere el stack (make up) y el core
# construido. La evidencia queda en spikes/sandbox-exec/_evidence/ (gitignored).
hom-ui-flow-v3-smoke:
	@bash spikes/sandbox-exec/hom-ui-flow-v3-smoke.sh

# SPA React MIGRADA (HOM-002 it.5b-ii): la pantalla «listado» real migrada a un
# componente React por el LLM (it.4a), transpilada, ensamblada en una SPA servida por
# el backend ensamblado y driveada por Playwright (mostrar sembrados + Filtrar por su
# propia accion), con video + trace como evidencia (#61). Gated por el modelo local.
hom-spa-v3-smoke:
	@bash spikes/sandbox-exec/hom-spa-v3-smoke.sh

# OPCIONES DINAMICAS DE SELECT (HOM-002 it.5b-ii-b): migra el `alta` real a React con el
# contrato de pantalla ampliado (prop `options` + marca `optionsFrom` del extractor),
# lo ensambla proveyendo las opciones de cliente (clientes sembrados) y Playwright
# comprueba placeholder + 4 clientes y la delegacion onAction('crear', {cliente}), con
# video + captions (#63). Cierra el hallazgo de it.5b-ii. Gated por el modelo local.
hom-alta-options-v3-smoke:
	@bash spikes/sandbox-exec/hom-alta-options-v3-smoke.sh

# EL «PEDIDOS» DESTINO REAL (HOM-002 it.5b-iii-b): Spring Boot + Maven + JPA desplegado
# por el broker multi-contenedor (#62) con una Postgres de verdad como sidecar en la red
# por-deploy, sembrada desde seed.json, y driveado por V3 (listar + alta + confirmar) con
# video + captions (#63). El deploy spec se arma con el engine (appDeploySpec). El build
# Maven corre en el daemon del broker (puede tardar la 1ra vez). No usa el modelo local.
hom-springboot-v3-smoke:
	@bash spikes/sandbox-exec/hom-springboot-v3-smoke.sh

# DEPLOY MULTI-CONTENEDOR (HOM-002 it.5b-iii-a, decisión #62): el broker levanta la app
# destino JUNTO a un sidecar de dependencia (imagen del allowlist CAK) en una red PROPIA
# del deploy, aislada de cak-network y de otros deploys; la app alcanza al sidecar por su
# alias. Prueba conectividad app<->sidecar y que una imagen no-allowlisted se rechaza. No
# requiere el modelo. Requiere el stack (make up) y el broker con el dist actualizado.
hom-sidecar-smoke:
	@docker cp spikes/sandbox-exec/hom-sidecar-smoke.mjs cak-node:/tmp/hom-sidecar-smoke.mjs
	@docker exec --env-file $(BROKER_TOKEN_FILE) -e CAK_EXEC_BROKER_URL=http://cak-exec-broker:8077 cak-node node /tmp/hom-sidecar-smoke.mjs; rc=$$?; docker exec cak-node rm -f /tmp/hom-sidecar-smoke.mjs; exit $$rc

# RENDER ANGULAR V3 (HOM-001 it.4b-ii, opción A): buildea un componente «listado»
# known-good con el MISMO toolchain que la consola (@angular/build:application,
# esbuild+AOT) y lo renderiza en Chromium, verificando V3 con el probe + oráculo
# COMPARTIDOS (los mismos que React). Build fiel a prod. No usa el modelo local.
# Requiere el core y la consola construidos (make build) y Chromium horneado.
hom-angular-v3-check:
	@docker cp spikes/angular-render/angular-v3-check.mjs cak-node:/tmp/angular-v3-check.mjs
	@docker exec -u $(shell id -u):$(shell id -g) -e HOME=/tmp -e PLAYWRIGHT_BROWSERS_PATH=/ms-playwright -w /workspace cak-node node /tmp/angular-v3-check.mjs; rc=$$?; docker exec cak-node rm -f /tmp/angular-v3-check.mjs; exit $$rc

# RENDER ANGULAR V3 LIVE (HOM-001 it.4b-iii): como hom-angular-v3-check pero el LLM
# (qwen3coder) migra la pantalla Django REAL a Angular con ANGULAR_SCREEN_PROFILE; se
# buildea con el toolchain real y se verifica por V3 (oráculo compartido). Cierra el
# path live del render Angular. Gated por el modelo local: pasar CAK_STATION_LLM_KEY,
# CAK_OPENAI_BASE_URL y CAK_LOCAL_CODE_MODEL por entorno. Requiere el core construido.
hom-angular-v3-live:
	@bash spikes/angular-render/hom-angular-v3-live-smoke.sh

# V1 DEL DESTINO NODE (HOM-001): el broker corre el harness de caracterizacion TS
# en un node:22-bookworm aislado con type-stripping (sin toolchain image, sin red),
# verificando que una unidad Node migrada known-good preserva el comportamiento, con
# contraprueba. Analogo Node del lazo javac de H0.2. No usa el modelo local.
hom-ts-v1-check:
	@docker cp spikes/ts-v1/ts-v1-check.mjs cak-node:/tmp/ts-v1-check.mjs
	@docker exec --env-file $(BROKER_TOKEN_FILE) -e CAK_EXEC_BROKER_URL=http://cak-exec-broker:8077 cak-node node /tmp/ts-v1-check.mjs; rc=$$?; docker exec cak-node rm -f /tmp/ts-v1-check.mjs; exit $$rc

# EL «PEDIDOS» DESTINO NODE REAL (HOM-001 it.5): Node/TypeScript + node-postgres,
# empaquetado en la imagen node:22-bookworm del perfil (multi-stage), desplegado por el
# broker MULTI-CONTENEDOR (#62) contra una Postgres de verdad como SIDECAR en la red
# por-deploy, sembrada desde seed.json con los NOMBRES FÍSICOS Django. Los 3 flujos por
# V3 (video + captions #63) + V2 (reconciliación cross-naming de las dos tablas físicas
# contra el seed, con contraprueba). El deploy spec lo arma el engine. NO usa el modelo.
hom-node-v3-smoke:
	@bash spikes/node-app/hom-node-v3-smoke.sh

# V1 DEL DESTINO NODE LIVE (HOM-001 it.4b-iii): como hom-ts-v1-check pero el LLM
# (qwen3coder) migra una función Django real (clean_monto) al destino Node con
# NODE_SERVICE_PROFILE; el harness de caracterización la corre aislada por el broker
# y verifica V1. Cierra el path live del lado Node. Gated por el modelo local: pasar
# CAK_STATION_LLM_KEY, CAK_OPENAI_BASE_URL y CAK_LOCAL_CODE_MODEL por entorno.
hom-node-v1-live:
	@bash spikes/ts-v1/hom-node-v1-live-smoke.sh

# ENSAMBLADO NODE FULL-LIVE (HOM-001): el «Pedidos» destino Node corriendo con el
# PedidoService GENERADO POR EL LLM (contra ports, ensamblado con el andamiaje del
# destino), desplegado por el broker contra Postgres sembrada, verificado por V2 + V3
# + borde email. El modelo genera la unidad de negocio y COMPONE en una app que corre.
# Gated por el modelo local: pasar CAK_STATION_LLM_KEY, CAK_OPENAI_BASE_URL,
# CAK_LOCAL_CODE_MODEL por entorno. Diagnóstico de compilación: CAK_BUILD_LOCAL=1.
hom-node-fulllive:
	@docker cp spikes/node-app/hom-node-fulllive.mjs cak-node:/tmp/hom-node-fulllive.mjs
	@docker exec -e CAK_STATION_LLM_KEY="$$CAK_STATION_LLM_KEY" -e CAK_OPENAI_BASE_URL="$$CAK_OPENAI_BASE_URL" -e CAK_LOCAL_CODE_MODEL="$$CAK_LOCAL_CODE_MODEL" --env-file $(BROKER_TOKEN_FILE) -e CAK_EXEC_BROKER_URL=http://cak-exec-broker:8077 -e PLAYWRIGHT_BROWSERS_PATH=/ms-playwright -w /workspace/console cak-node node /tmp/hom-node-fulllive.mjs; rc=$$?; docker exec cak-node rm -f /tmp/hom-node-fulllive.mjs; exit $$rc

# MIGRACIÓN DE DATOS REAL cross-DBMS (HOM-002): el motor lee el MySQL vivo de la app
# origen de referencia (Seam/JSF, «Pedidos», sembrada §3.4), convierte por el mapping
# y carga un PostgreSQL destino; luego verifica V2 leyendo las DOS bases vivas
# (verifyV2Live) — no el seed. No usa el modelo. Requiere el stack dev (make up) y el
# core instalado (make install). Evidencia: spikes/data-migration/EVIDENCE.md.
hom-data-migration:
	@bash spikes/data-migration/run.sh

# SPA ANGULAR ENSAMBLADA (HOM-001, "SPA ensamblada full-live", análogo frontend del
# full-live Node): dos pantallas migradas (listado + alta) compuestas en UNA app
# Angular ruteada (zoneless, build fiel a prod) + backend §3.4, manejada por los tres
# flujos canónicos (listado+filtro, alta+validación+creación, borde email) con V3.
# El scaffold determinista ensambla; las pantallas honran el contrato de ensamblado.
# No usa el modelo. Requiere el stack dev (make up), el core construido y Chromium.
hom-angular-spa:
	@bash spikes/angular-spa/hom-angular-spa-smoke.sh

# ENCADENADO full-stack SOBRE DATOS MIGRADOS (HOM): une las tres capas en un flujo —
# migración real (Seam MySQL vivo → PostgreSQL destino) → el backend destino LEE esos
# datos migrados (node-postgres, no el seed) → la SPA Angular ensamblada corre sobre
# él → V2 (datos, dos lecturas vivas) + V3 (los 3 flujos canónicos). No usa el modelo.
# Requiere el stack dev (make up), el core construido y Chromium. Evidencia:
# spikes/chain-fulllive/EVIDENCE.md.
hom-chain:
	@bash spikes/chain-fulllive/run.sh

# MIGRACIÓN DE DATOS SQL Server → PostgreSQL (homologación #3, lado datos): la prueba
# concreta de la decisión #68 — un DBMS nuevo = un adapter + una línea register, sin
# tocar el motor. Levanta un SQL Server efímero (Developer Edition) sembrado §3.4,
# migra sus datos a un PostgreSQL destino por el `SqlServerAdapter` del registry, y
# verifica V2 leyendo las dos bases vivas. Deja el host limpio. No usa el modelo.
# Baja la imagen de SQL Server (~1.5 GB) la primera vez. Evidencia:
# spikes/sqlserver-migration/EVIDENCE.md.
hom-sqlserver:
	@bash spikes/sqlserver-migration/run.sh

# PROPUESTA DEL PLANO con el modelo real (US-039 it.4): qwen38 propone el «plano» de
# arquitectura destino (prose + rules + tensions) desde un digest de ingesta + perfil
# + restricciones del arquitecto; se valida y se persiste por proposeFromModel. Prueba
# que el modelo LEVANTA la tensión (restricción vs. ingesta) en vez de violarla.
# Requiere CAK_STATION_LLM_KEY (qwen38). Evidencia: spikes/plan-proposal/EVIDENCE.md.
hom-plan-proposal:
	@bash spikes/plan-proposal/run.sh

# CONFORMANCE-AL-PLANO e2e (US-040 it.4): un plano aprobado guía la generación de una
# unidad (qwen3coder) y el conformance-al-plano verifica el código generado; la
# contraprueba (artefacto con @Entity) bloquea la unidad + levanta la excepción.
# Requiere CAK_STATION_LLM_KEY (qwen3coder). Evidencia: spikes/plan-conformance/EVIDENCE.md.
hom-plan-conformance:
	@bash spikes/plan-conformance/run.sh

# -----------------------------------------------------------------------------
# Ejecución del sistema origen (tarea 3.20, decisión #81).
# `runner-browser-image` construye la imagen del runner efímero con navegador
# (cak-runner-browser:1) que el broker arranca por caso; su contexto de build es
# el directorio del runner en el repo del producto. `broker-refresh` recompila
# el broker de ejecución y lo reinicia. Ambos son necesarios una vez antes de
# ejecutar casos contra el origen, y otra vez cuando cambia el runner o el broker.
# -----------------------------------------------------------------------------
# `broker-token` genera, una sola vez, el secreto compartido entre el core y el
# broker (fuera de git). El broker lo toma al crearse; el core, al arrancar.
.PHONY: runner-browser-image broker-refresh broker-token
broker-token:
	@test -s $(BROKER_TOKEN_FILE) || { \
		mkdir -p $(dir $(BROKER_TOKEN_FILE)); \
		( umask 077; printf 'CAK_EXEC_BROKER_TOKEN=%s\n' "$$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')" > $(BROKER_TOKEN_FILE) ); \
		echo "Secreto del broker de ejecución generado en $(BROKER_TOKEN_FILE)."; }

runner-browser-image:
	@docker build -t cak-runner-browser:1 -f runners/browser/Dockerfile ../codealkimia/exec-broker/runners/browser

broker-refresh: broker-token
	@$(NODE) sh -c 'pnpm --filter @cak/spi build && pnpm --filter @cak/exec-broker build'
	@$(COMPOSE) up -d --force-recreate --no-deps cak-exec-broker

# -----------------------------------------------------------------------------
# Manuales del producto (MkDocs Material) — docs del repo hermano codealkimia,
# servidos por el contenedor cak-docs (profile `docs`). Mismo enfoque que MTF.
# -----------------------------------------------------------------------------
.PHONY: docs-serve docs-stop docs-build docs-image docs-builder-image

docs-serve:
	@$(COMPOSE) --profile docs up -d cak-docs
	@echo "Manuales en http://localhost:$${CAK_DOCS_PORT:-18000} (o http://macpro:$${CAK_DOCS_PORT:-18000})"

docs-stop:
	@$(COMPOSE) --profile docs stop cak-docs

# La imagen lleva el plugin que arma, por documento, la página que se manda a PDF.
docs-image:
	@$(COMPOSE) --profile docs build cak-docs

# Imagen con la que el broker construye el sitio de la documentación generada de
# un sistema (PLAN 3.11): MkDocs, el tema y Mermaid con versión fija. Hay que
# construirla una vez por máquina (y de nuevo cuando cambia docs-builder/).
docs-builder-image:
	@$(COMPOSE) --profile images build cak-docs-builder

# Genera el sitio estático en codealkimia/docs/old/manuales/sitio; --strict falla ante
# enlaces rotos o archivos omitidos. Corre como el uid del host para poder escribir.
docs-build:
	@$(COMPOSE) --profile docs run --rm --user $(shell id -u):$(shell id -g) \
		cak-docs build --strict -f mkdocs.yml

# DOCUMENTACIÓN DEL SISTEMA MIGRADO (walking skeleton): el motor genera la doc MkDocs
# del sistema que migra, anclada al comportamiento verificado (specs + plan + veredictos).
# Enumera «Pedidos» real, genera el árbol con el generador puro, y buildea el sitio
# generado con la imagen cak-docs. Requiere el core construido y la imagen cak-docs
# (make docs-image). No usa el modelo.
gen-migrated-docs:
	@docker cp spikes/migrated-docs/gen-migrated-docs.mjs cak-node:/tmp/gen-migrated-docs.mjs
	@docker exec -u $(shell id -u):$(shell id -g) -e HOME=/tmp -w /workspace cak-node node /tmp/gen-migrated-docs.mjs
	@docker cp cak-node:/tmp/gen-migrated-docs /tmp/gen-migrated-docs
	@docker run --rm -v /tmp/gen-migrated-docs:/docs cak-docs:local build --strict -f mkdocs.yml
	@echo "Sitio del sistema migrado generado y buildeado OK (en /tmp/gen-migrated-docs/sitio del daemon)."

# -----------------------------------------------------------------------------
# Shells de utilidad
# -----------------------------------------------------------------------------

shell-node:
	@docker exec -it -u $(shell id -u):$(shell id -g) -e HOME=/tmp cak-node bash

# -----------------------------------------------------------------------------
# Stacks de destino (fase 6, tarea 6.2): imágenes de build y de ejecución
# -----------------------------------------------------------------------------
# `stack-export` vuelca desde el core las declaraciones de cada stack (manifiesto
# de dependencias, proyectos de precalentamiento por motor de base, andamiaje vacío
# y stack.json) en codealkimia/dist/target-stacks (ignorado por git), y les suma
# los ayudantes y la configuración fija de herramientas (runners/build-common/bin,
# runners/build-common/etc) y los lockfiles versionados del stack
# (runners/build-<stack>/locks). Las imágenes de build hornean el manifiesto
# (dependencias Maven/npm, lockfiles, línea base del modelo efectivo de Maven) para
# compilar y probar SIN red dentro del sandbox; las de ejecución son mínimas y
# reciben el resultado del build. Las imágenes base van fijadas por digest.
# `stack-smoke-<stack>` compila y prueba el andamiaje vacío con `--network none` y
# lo arranca con la imagen de ejecución contra una PostgreSQL de prueba
# (contenedores y red propios, eliminados al terminar).
#
# `stack-lock-<stack>` regenera los lockfiles versionados a partir del manifiesto
# exportado (con red, sin scripts de instalación, con el Node de la imagen de
# build). Es una acción deliberada: se corre cuando cambia el manifiesto, se
# revisa el diff y se versiona; la construcción de la imagen falla mientras el
# lockfile no corresponda al package.json del manifiesto.
#
# `stack-verify-test` prueba el verificador de dependencias contra las imágenes
# de build con la postura del sandbox (casos aceptados y rechazados, y que la
# configuración de herramientas del proyecto no tenga efecto).
STACKS_EXPORT := ../codealkimia/dist/target-stacks

.PHONY: stack-export stack-build-image-react-spring-boot stack-run-image-react-spring-boot \
	stack-build-image-angular-node stack-run-image-angular-node stack-smoke-react-spring-boot stack-smoke-angular-node \
	stack-lock-react-spring-boot stack-lock-angular-node stack-verify-test
stack-export:
	@docker exec -u $(shell id -u):$(shell id -g) -e HOME=/tmp -e CI=1 -e CAK_STACK_EXPORT_DIR=/workspace/dist/target-stacks \
		cak-node sh -c 'cd core && pnpm exec vitest run test/target-stack-export.spec.ts'
	@for s in react-spring-boot angular-node; do ctx=$(STACKS_EXPORT)/$$s/build-context; \
		rm -rf $$ctx/bin $$ctx/etc $$ctx/locks; \
		cp -r runners/build-common/bin $$ctx/bin; cp -r runners/build-common/etc $$ctx/etc; \
		cp -r runners/build-$$s/locks $$ctx/locks; done

stack-build-image-react-spring-boot: stack-export
	@docker build -t cak-build-react-spring-boot:1 -f runners/build-react-spring-boot/Dockerfile.build $(STACKS_EXPORT)/react-spring-boot/build-context

stack-run-image-react-spring-boot:
	@docker build -t cak-run-react-spring-boot:1 -f runners/build-react-spring-boot/Dockerfile.run runners/build-react-spring-boot

stack-build-image-angular-node: stack-export
	@docker build -t cak-build-angular-node:1 -f runners/build-angular-node/Dockerfile.build $(STACKS_EXPORT)/angular-node/build-context

stack-run-image-angular-node:
	@docker build -t cak-run-angular-node:1 -f runners/build-angular-node/Dockerfile.run runners/build-angular-node

stack-smoke-react-spring-boot:
	@bash runners/build-common/stack-smoke.sh $(STACKS_EXPORT) react-spring-boot

stack-smoke-angular-node:
	@bash runners/build-common/stack-smoke.sh $(STACKS_EXPORT) angular-node

stack-lock-react-spring-boot: stack-export
	@bash runners/build-common/stack-lock.sh $(STACKS_EXPORT) react-spring-boot

stack-lock-angular-node: stack-export
	@bash runners/build-common/stack-lock.sh $(STACKS_EXPORT) angular-node

stack-verify-test:
	@python3 runners/build-common/test/verify-dependencies-test.py $(STACKS_EXPORT)

# -----------------------------------------------------------------------------
# Frontera de ejecución de la fase 6 (código generado): build fuera de línea,
# despliegue sin `docker build`, base de trabajo y runner de git.
#
# `runner-git-image` construye la imagen del runner de git (cak-runner-git:1)
# que el broker arranca por operación sobre el repositorio de un proyecto; su
# contexto es el directorio de runners del producto (comparte el proxy de egreso
# del runner del origen). Hace falta una vez antes de usar un repositorio, y
# otra vez cuando cambia el runner.
#
# `frontier-live-test` prueba la frontera contra Docker real con una instancia
# PROPIA del broker (otro nombre, puerto 18177, banda 18300-18319, token
# generado en el momento fuera del repositorio), un servidor git de prueba e
# imágenes de build de prueba; no toca el broker ni las imágenes del entorno de
# desarrollo y elimina todo al terminar. `frontier-live-up` / `-run` / `-down`
# son sus tres pasos por separado, para iterar.
#
# `broker-images-pull` trae las imágenes de terceros que el broker ejecuta (el
# proxy de publicación y los sidecars de la lista del producto). El broker
# arranca todo contenedor con `--pull never`: nunca descarga una imagen por su
# cuenta, así que una imagen que no está en el host hace fallar el pedido en vez
# de traer lo que la etiqueta apunte ese día. Qué versión queda detrás de cada
# etiqueta es decisión de la instalación: se trae con este objetivo (o desde un
# registro propio, fijada por digest) y se actualiza de forma deliberada.
# BROKER_THIRD_PARTY_IMAGES acota la lista a lo que la instalación usa.
BROKER_THIRD_PARTY_IMAGES ?= alpine/socat:1.8.0.1 postgres:16 postgres:17 mysql:8.4 valkey/valkey:8 rabbitmq:4 axllent/mailpit:v1.21 wiremock/wiremock:3.9.2
.PHONY: runner-git-image broker-images-pull frontier-live-test frontier-live-up frontier-live-run frontier-live-down
runner-git-image:
	@docker build -t cak-runner-git:1 -f runners/git/Dockerfile ../codealkimia/exec-broker/runners

broker-images-pull:
	@for image in $(BROKER_THIRD_PARTY_IMAGES); do echo "→ $$image"; docker pull -q "$$image" || exit 1; done
	@docker image inspect --format '{{index .RepoTags 0}}  {{index .RepoDigests 0}}' $(BROKER_THIRD_PARTY_IMAGES)

frontier-live-test:
	@bash runners/frontier-live/frontier-live.sh all

frontier-live-up:
	@bash runners/frontier-live/frontier-live.sh up

frontier-live-run:
	@bash runners/frontier-live/frontier-live.sh test

frontier-live-down:
	@bash runners/frontier-live/frontier-live.sh down
