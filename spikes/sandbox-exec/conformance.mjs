// Chequeo de conformidad (doc 11 §3.2 / #49): el piso determinístico de la
// generación LLM-first. Compila el código en el sandbox aislado (vía el broker,
// solo javac, sin correr) y acepta/rechaza. Sin LLM: usa código válido y roto.
//   docker exec -e CAK_EXEC_BROKER_URL=http://cak-exec-broker:8077 cak-node \
//     node /tmp/conformance.mjs    (ver conformance-smoke.sh)
import { ConformanceCheckService } from '/workspace/core/dist/modules/verification/conformance-check.service.js';
import { BrokerRunner } from '/workspace/core/dist/modules/runner/broker-runner.js';

const svc = new ConformanceCheckService(new BrokerRunner(process.env.CAK_EXEC_BROKER_URL));
const GOOD = [{ name: 'Valid', content: 'import java.math.BigDecimal;\npublic class Valid { public void f(BigDecimal m){ if(m.signum()<=0) throw new IllegalArgumentException("x"); } }' }];
const BROKEN = [{ name: 'Broken', content: 'public class Broken { public void f(){ return 1 } }' }]; // sin tipo de retorno + sin ; -> no compila

const a = await svc.check(GOOD);
const b = await svc.check(BROKEN);
console.log('codigo VALIDO -> conformant', a.conformant, '|', a.detail);
console.log('codigo ROTO   -> conformant', b.conformant, '|', (b.detail.split('\n').find((l) => /error/.test(l)) || b.detail).slice(0, 80));
const ok = a.conformant === true && b.conformant === false;
console.log(ok ? 'CONFORMIDAD OK: el piso deterministico acepta lo que compila y rechaza lo que no' : 'CONFORMIDAD FALLO');
process.exit(ok ? 0 : 1);
