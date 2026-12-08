# docker-CodeAlkimia

Entorno de desarrollo local e infraestructura de despliegue contenedorizada para **CodeAlkimia** (repo de aplicación: [`CodeAlkimia`](https://github.com/rodo-globe/CodeAlkimia)).

## Filosofía

- **En el host solo Docker**: build, tests y ejecución ocurren en contenedores. Los comandos viven en el `Makefile` (`make help`).
- **Un container por componente** de infraestructura, con healthchecks y volúmenes nombrados.
- **El compose es el artefacto**: el mismo entorno sirve para desarrollo y despliegue; entre entornos cambian certificados y secretos, nunca el mecanismo.
- **Configs bind-monteados**: tras editar uno, `docker compose restart <servicio>` — los editores atómicos cambian el inode y el hot-reload puede mentir.

> **Convivencia con MTF**: CodeAlkimia publica sus puertos en una banda dedicada **1xxxx** (15432, 18200, 19090, 13000…, parametrizable por `CAK_*_PORT` en `.env`), por lo que **convive con MTF** (puertos estándar) en la misma máquina sin colisión. El wiring interno entre containers no cambia.

## Estructura

```
docker-codealkimia/
├── docker-compose.yml     # todos los servicios (ver abajo)
├── dev.env                # valores de desarrollo; dev-up.sh los copia a .env
├── Makefile               # targets de entorno, build y utilidades
├── scripts/               # dev-up.sh (bootstrap incluido) / dev-down.sh [--wipe]
├── openbao/               # config.hcl (Raft+TLS), bootstrap.sh, unseal.sh, gen-tls.sh, policies/
├── seaweedfs/             # s3.json (identidades S3; en prod lo reemplaza el operador)
├── prometheus/            # prometheus.yml (scrape) + alert-rules.yml (alertas)
├── alertmanager/          # ruteo de alertas (email → Mailpit en dev)
├── grafana/               # provisioning (datasource + dashboards) y tableros JSON
└── spikes/                # experimentos con evidencia reproducible (seaweedfs/, sqlserver-origin/, …)
```

## Servicios

| Servicio | Imagen | Puerto | Rol |
|---|---|---|---|
| postgres | postgres:17-alpine | 5432 | Base primaria: dominio, ledger, cola pg-boss (`cak_user`/`password`, db `codealkimia`) |
| seaweedfs | chrislusf/seaweedfs:4.39 | 8333 | Object storage S3 (blobs); métricas nativas en :9324 |
| openbao | openbao/openbao:2.6.0 | 8200 | Bóveda de secretos + firma del ledger (Raft + TLS 1.3, **HTTPS**) |
| prometheus | prom/prometheus:v3.0.1 | 9090 | Métricas y evaluación de alertas |
| alertmanager | prom/alertmanager:v0.28.0 | 9093 | Agrupa, inhibe y rutea alertas |
| mailpit | axllent/mailpit:v1.30.5 | 8025 / 1025 | Bandeja de correo de dev (alertas; luego harness y consola) |
| grafana | grafana/grafana:11.4.0 | 3000 | Tableros aprovisionados desde archivo (`admin`/`admin`) |
| postgres-exporter | prometheuscommunity/postgres-exporter | 9187 | Métricas de Postgres (`pg_up`) |
| node-exporter | prom/node-exporter:v1.12.1 | 9100 | Métricas del host (CPU/RAM/disco/red) |
| cadvisor | gcr.io/cadvisor/cadvisor:v0.55.1 | 8081 | Uso por contenedor |
| cak-node | node:22-bookworm | — | Contenedor de build del monorepo (idle; `make build`) |

## Uso

```bash
make up          # levanta todo + bootstrap idempotente de OpenBao
make ps          # estado (todo "(healthy)")
make build       # build del monorepo en cak-node (placeholder hasta US-002)
make unseal      # desella OpenBao tras un reinicio del container (DEV)
make down        # apaga manteniendo datos
make down-wipe   # apaga y borra volúmenes
```

Tras `make up`, los secretos de desarrollo de OpenBao quedan en `openbao/.secrets/` (gitignored): `init.json` (unseal key + root token) y `cak-core.env` (AppRole de la aplicación).

## Bases de datos de origen para pruebas (profile `source-db`)

El producto lee la base del sistema origen por un adaptador de cada motor. Para verificar esos adaptadores contra servidores reales, el profile opcional `source-db` levanta dos motores de desarrollo. No forman parte de `make up`: se levantan solo cuando hacen falta.

| Servicio | Imagen | Puerto publicado | Nombre en `cak-network` | Rol |
|---|---|---|---|---|
| sqlserver | mcr.microsoft.com/mssql/server:2022-CU27-ubuntu-22.04 (edición Developer) | `CAK_SQLSERVER_PORT` (11433) | `sqlserver:1433` | SQL Server como base de un origen |
| mysql | mysql:8.0.42 | `CAK_MYSQL_PORT` (13306) | `mysql:3306` | MySQL como base de un origen |

```bash
make source-db-up     # levanta SQL Server y MySQL y espera a que estén sanos
make source-db-ps     # estado de los dos servicios
make source-db-down   # los detiene; los datos quedan en sus volúmenes
```

Las credenciales (`SQLSERVER_SA_PASSWORD`, `MYSQL_ROOT_PASSWORD` en `dev.env`) son de desarrollo; ninguna es un secreto real. La edición Developer de SQL Server es gratuita para desarrollo y pruebas y no admite uso productivo.

No hay un target que borre los datos de estos motores. Para descartarlos, con los servicios detenidos, se eliminan sus volúmenes a mano: `docker-codealkimia_sqlserver_data` y `docker-codealkimia_mysql_data`.

**Pruebas de integración.** `make test` y `make check` pasan a las pruebas del core las variables `CAK_TEST_MSSQL_ADMIN_URL` y `CAK_TEST_MYSQL_ADMIN_URL`, que apuntan a estos servidores por nombre de servicio. Antes de correr, la suite comprueba si cada servidor responde: si responde, las pruebas en vivo de ese motor corren (crean y eliminan sus propias bases `cak_it_*`); si no, se omiten y el motivo queda escrito en la salida (`[integration skipped] SQL Server, live: …`) y en el nombre de cada bloque omitido.

**Verificación desde el producto.** `spikes/sqlserver-origin/` contiene la verificación de punta a punta de SQL Server como base del origen, hecha por la API del producto:

```bash
make source-db-up
spikes/sqlserver-origin/seed.sh                      # base cak_origen_prueba y cuentas de solo lectura
CAK_PASSWORD=… spikes/sqlserver-origin/run.sh        # proyecto de prueba, acceso, prueba de acceso, ingesta, modelo de datos
CAK_PASSWORD=… spikes/sqlserver-origin/shots.sh      # capturas de «Modelo de datos» en spikes/sqlserver-origin/shots/
```

El esquema sembrado es el de las pruebas de integración (`codealkimia/core/test/fixtures/sqlserver-origin/schema.sql`); no pertenece a ninguna aplicación de referencia.

**Política de red.** El producto rechaza como destino de un origen las redes de la propia plataforma. Por eso un proyecto no puede declarar estos motores por su nombre de servicio (`sqlserver:1433` se rechaza con `network.destination_denied`): los declara como lo haría con el servidor de un cliente, por la dirección del host y el puerto publicado (por ejemplo `172.23.0.166:11433`). Esos puertos no figuran en `CAK_NETWORK_DENY` y no hace falta ninguna excepción en `CAK_NETWORK_ALLOW` ni en la lista de la organización; la política que protege a los servicios de la plataforma queda como estaba. Las pruebas de integración, que no pasan por la política del producto, sí usan el nombre de servicio.

## Broker de ejecución: decisiones de la instalación

El broker de ejecución (`cak-exec-broker`) es el único componente con acceso al motor de Docker. Su código impone el aislamiento de todo lo que ejecuta; lo que sigue son los puntos que dependen de cómo se instala y que cada instalación decide de forma explícita.

| Tema | Comportamiento del producto | Decisión de la instalación |
|---|---|---|
| Publicación de las apps desplegadas | Cada app se publica en una sola dirección del host (`CAK_APP_PUBLISH_BIND`; sin valor, `127.0.0.1`). El navegador nunca llega a ese puerto: el core autoriza cada pedido y hace de intermediario. El core acepta el destino solo si figura en su `CAK_APP_UPSTREAM_HOSTS`. | Con el core en un contenedor, `CAK_APP_PUBLISH_BIND=network:<red>` publica en la dirección del host en esa red (su gateway). Esa dirección no es alcanzable desde otras redes salvo para un equipo del mismo segmento que agregue una ruta hacia el host; donde eso importe, se cierra con una regla del cortafuegos del host o publicando en loopback con el core en el propio host. Publicar en `0.0.0.0` deja la app sin autenticación a la vista de toda la red y el broker lo advierte al arrancar. |
| Vida de un despliegue | Todo despliegue lleva su vencimiento (`CAK_APP_DEFAULT_LIFETIME_MS`, 24 h; tope `CAK_APP_MAX_LIFETIME_MS`, 7 días) y el broker lo elimina al cumplirse, y de inmediato si quien lo pidió corta la conexión mientras se levanta. | Ajustar los dos valores a la duración real de las sesiones de validación. |
| Destinos de red de los runners | Además de `CAK_NETWORK_DENY`, el broker niega las redes de Docker del host y todo rango privado no listado en `CAK_NETWORK_PRIVATE_ALLOW`. `CAK_NETWORK_ALLOW` es la excepción explícita a todo. | Listar en `CAK_NETWORK_PRIVATE_ALLOW` las direcciones o rangos privados donde viven los sistemas de origen y los repositorios del cliente. |
| Tope de disco de builds, operaciones de git y sidecars | El broker mide desde fuera tamaño y cantidad de entradas y falla cerrado (lo que no puede medir cuenta como excedido). La medición es periódica: entre dos mediciones un proceso puede superar el tope por unos segundos antes de ser terminado. | Donde `/var/lib/docker` está en XFS con cuota de proyecto (`pquota`), `CAK_SCRATCH_VOLUME_QUOTA=1` agrega el tope del kernel a cada volumen de trabajo y elimina esa ventana. En otros sistemas de archivos la opción hace fallar la creación del volumen. |
| Imágenes | El broker arranca todo contenedor con `--pull never`: no descarga imágenes. Las imágenes propias fijan su base por digest. | Las imágenes de terceros (proxy de publicación y sidecars) se traen de forma deliberada con `make broker-images-pull` o desde un registro propio fijadas por digest; la etiqueta que se trae queda bajo control de la instalación. |
| Token y credenciales en tránsito | El core se autentica con un token compartido; el token y las credenciales de git viajan por HTTP dentro de la red interna de la plataforma. | En producción, el core y el broker se comunican por una red dedicada que no comparte ningún otro contenedor, o detrás de TLS mutuo. |
| Privilegios del broker | En desarrollo el broker corre como root con el socket de Docker y el código del producto montado de solo lectura. | En producción, motor rootless o sysbox, y el `dist` del broker horneado en su imagen en lugar de montado. |

## Convenciones

- **Sin secretos reales en este repo** — las credenciales de acá son de desarrollo. En producción los secretos viven en OpenBao y los certificados los provee el operador.
- Versiones de imágenes **pinneadas**; healthchecks en todos los servicios en línea; volúmenes nombrados.
- La documentación de arquitectura y decisiones vive en el repo de aplicación: [`docs/`](https://github.com/rodo-globe/CodeAlkimia/tree/main/docs) (en particular `04-arquitectura.md` y `anexo-aprovechamiento-mtf.md`).
