# Evidence — egress isolation por red `--internal` + proxy publicador (decisión #65)

Spike que prueba, en el daemon real, el mecanismo de egress-isolation del deploy:
la app corre en una red `--internal` (sin salida) y un proxy publicador mapea su
puerto al host. Reproduce los argv exactos que generan los builders de `@cak/spi`.

## Correr

```
bash spikes/egress-internal-proxy/run.sh
```

Es idempotente (limpia antes y al salir). Usa `node:22-alpine` como app de prueba
(servidor HTTP de una línea + `fetch` como sonda de egress) y `alpine/socat:1.8.0.1`
como proxy.

## Resultado (2026-11-30)

```
== claims ==
PASS  2. host -> proxy -> app
PASS  3. app -> db (intra-internal, alias DNS)
PASS  1a. app -> 1.1.1.1 (public IP) (blocked, exit 1)
PASS  1b. app -> example.com (public name) (blocked, exit 1)
PASS  4. app has no published port
== result ==
PASS=5 FAIL=0
```

## Qué queda probado

1. **Sin egress a internet**: la app no alcanza ni una IP pública (`1.1.1.1`) ni un
   nombre público (`example.com`) — la red `--internal` lo bloquea en la capa de Docker.
2. **Alcanzable por el proxy**: `host:14390 → proxy → app` responde — el puerto
   publicado funciona aunque la app esté en una red sin egress.
3. **Conectividad intra-interna**: la app alcanza su sidecar `db` por su alias DNS
   en la red interna (los backing services siguen funcionando).
4. **La app no publica puerto propio**: solo el proxy mapea un puerto al host.

Es un bloqueo **estructural y declarativo** (no toca el firewall del host, no pide
privilegios sobre el host), por lo que es idéntico en la máquina de dev y en
cualquier host de cliente (on-premise); en cloud el equivalente es una NetworkPolicy
/ egress del VPC.
