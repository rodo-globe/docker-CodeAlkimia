// Prueba e2e del broker de ejecución (decisión #55): el motor se auto-dispara.
// El BrokerRunner REAL del core (corriendo en cak-node, SIN socket docker) pide
// al broker correr el sandbox de validación; el broker lo corre aislado en el
// daemon y devuelve el veredicto. Pasa el migrado correcto, caza el divergente.
//
//   docker exec -e CAK_EXEC_BROKER_URL=http://cak-exec-broker:8077 cak-node \
//     node /tmp/broker-e2e.mjs      (ver broker-smoke.sh)
import { BrokerRunner } from '/workspace/core/dist/modules/runner/broker-runner.js';

const runner = new BrokerRunner(process.env.CAK_EXEC_BROKER_URL);
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');

const HARNESS = `import java.math.BigDecimal;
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
}`;
const GOOD = `import java.math.BigDecimal;
public class Validador { public void validar(BigDecimal m){ if(m==null || m.signum()<=0) throw new IllegalArgumentException("monto"); } }`;
const BAD = `import java.math.BigDecimal;
public class Validador { public void validar(BigDecimal m){ if(m==null || m.signum()<0) throw new IllegalArgumentException("monto"); } }`;

function job(src){
  const script = [
    'set -e','cd /work',
    `printf %s '${b64(src)}' | base64 -d > Validador.java`,
    `printf %s '${b64(HARNESS)}' | base64 -d > TestValidar.java`,
    'javac *.java','java TestValidar',
  ].join('\n');
  return { image:'eclipse-temurin:21-jdk', command:['bash','-lc',script], workdir:'/work', writableDirs:['/work'], env:{ HOME:'/work' }, timeoutMs:120000 };
}

const good = await runner.run(job(GOOD));
const bad  = await runner.run(job(BAD));
console.log('GOOD -> exit', good.exitCode, '| stdout:', good.stdout.trim());
console.log('BAD  -> exit', bad.exitCode,  '| out:', (bad.stdout+bad.stderr).trim().split('\n').pop());
const ok = good.exitCode===0 && /\bOK\b/.test(good.stdout) && bad.exitCode!==0;
console.log(ok ? 'E2E OK: el motor (BrokerRunner) disparo la verificacion via el broker; paso el correcto y cazo el divergente' : 'E2E FALLO');
process.exit(ok?0:1);
