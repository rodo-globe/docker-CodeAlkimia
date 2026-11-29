#!/usr/bin/env bash
# Smoke de la ejecución real del sandbox de validación (decisión #53 / US-015).
# Compila + corre el código migrado + un harness de caracterización dentro de un
# contenedor aislado con la MISMA postura que el DockerRunner del core:
#   --network none --read-only --user 65534:65534 --cap-drop ALL
#   --security-opt no-new-privileges --tmpfs /work:...,mode=1777 (scratch escribible)
# Los fuentes se inyectan por la línea de comando (base64), sin montar nada.
#
# Prueba: el sandbox pasa el migrado CORRECTO (OK) y caza el DIVERGENTE (FAIL).
# Hallazgo del smoke: sin mode=1777 el usuario `nobody` no puede escribir en el
# tmpfs (Permission denied) — ya reflejado en el DockerRunner.
#
#   bash smoke.sh    # necesita docker y red para pullear la imagen JDK una vez
set -u
IMAGE="eclipse-temurin:21-jdk"
docker pull -q "$IMAGE" >/dev/null 2>&1 || { echo "no pude pullear $IMAGE"; exit 2; }

HARNESS='import java.math.BigDecimal;
public class TestValidar {
  public static void main(String[] a){
    Validador v = new Validador();
    expect(v, new BigDecimal("10"), false);
    expect(v, new BigDecimal("0"),  true);
    expect(v, new BigDecimal("-5"), true);
    expect(v, null, true);
    System.out.println("OK");
  }
  static void expect(Validador v, BigDecimal m, boolean mustThrow){
    boolean threw=false;
    try { v.validar(m); } catch (Throwable t){ threw=true; }
    if (threw != mustThrow){ System.out.println("FAIL m="+m+" expected throw="+mustThrow); System.exit(1); }
  }
}'
GOOD='import java.math.BigDecimal;
public class Validador { public void validar(BigDecimal m){ if(m==null || m.signum()<=0) throw new IllegalArgumentException("monto"); } }'
BAD='import java.math.BigDecimal;
public class Validador { public void validar(BigDecimal m){ if(m==null || m.signum()<0) throw new IllegalArgumentException("monto"); } }'

run_sandbox () {
  local src_b64 harness_b64 script
  src_b64=$(printf %s "$1" | base64 | tr -d '\n')
  harness_b64=$(printf %s "$HARNESS" | base64 | tr -d '\n')
  script="set -e
cd /work
echo $src_b64 | base64 -d > Validador.java
echo $harness_b64 | base64 -d > TestValidar.java
javac *.java
java TestValidar"
  docker run --rm --network none --read-only \
    --tmpfs /work:rw,nosuid,nodev,size=256m,mode=1777 \
    --user 65534:65534 --cap-drop ALL --security-opt no-new-privileges \
    --pids-limit 256 --memory 512m --cpus 1 \
    --workdir /work --env HOME=/work \
    "$IMAGE" bash -lc "$script"
}

echo "== caso 1: migrado CORRECTO (OK, exit 0) =="
OUT_GOOD=$(run_sandbox "$GOOD" 2>&1); RC_GOOD=$?
echo "$OUT_GOOD"; echo "exit=$RC_GOOD"
echo
echo "== caso 2: migrado DIVERGENTE (FAIL, exit != 0) =="
OUT_BAD=$(run_sandbox "$BAD" 2>&1); RC_BAD=$?
echo "$OUT_BAD"; echo "exit=$RC_BAD"
echo
if [ "$RC_GOOD" = "0" ] && echo "$OUT_GOOD" | grep -q '\bOK\b' && [ "$RC_BAD" != "0" ] && echo "$OUT_BAD" | grep -q 'FAIL'; then
  echo "SMOKE OK: el sandbox corre el migrado, pasa el correcto y caza la divergencia"
else
  echo "SMOKE FALLO"; exit 1
fi
