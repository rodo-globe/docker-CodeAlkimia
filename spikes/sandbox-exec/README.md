# Spike — ejecución real del sandbox de validación (decisión #53 / US-015)

Prueba reproducible de que el **sandbox de validación** del motor corre **de verdad**
el código generado, con la postura de aislamiento del `DockerRunner` del core, y
da el veredicto de comportamiento correcto.

## Qué demuestra

`smoke.sh` compila + corre, dentro de un contenedor aislado, el código migrado de
una función (`validarMonto`, el contrato `monto > 0`) más un **harness de
caracterización**, y:

- **pasa** el migrado **fiel** → `OK`, exit 0;
- **caza** el migrado **divergente** (un bug: usa `< 0` en vez de `<= 0`, así el 0
  no lanza) → `FAIL m=0`, exit 1.

La postura del contenedor es la misma que arma `DockerRunner.buildArgs`:
`--network none --read-only --user 65534:65534 --cap-drop ALL
--security-opt no-new-privileges --pids-limit 256`, con un **scratch escribible**
`--tmpfs /work:rw,nosuid,nodev,size=256m,mode=1777` bajo el root read-only. Los
fuentes se **inyectan por la línea de comando** (base64), sin montar nada del host.

## Hallazgo

Sin `mode=1777` el usuario no-privilegiado (`nobody`) **no puede escribir** en el
tmpfs (`Permission denied`). Ya está reflejado en el `DockerRunner` del core
(`RunnerJob.writableDirs` → `--tmpfs ...,mode=1777`).

## Correr

```
bash smoke.sh
```

Necesita `docker` y red para **pullear** la imagen JDK una vez (la verificación en
sí corre con `--network none`). Resultado esperado: `SMOKE OK`.

## Lo que falta (para que el motor lo invoque solo)

Darle a `cak-node` acceso a un **motor de contenedores** (en dev, el daemon de Mac
Pro). Acá el `docker run` se dispara desde el host; en el producto lo dispara el
`DockerRunner` desde dentro de `cak-node`.
