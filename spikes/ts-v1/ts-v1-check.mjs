// Spike (HOM-001, de-risk): V1 de una unidad Node/TypeScript end-to-end por el
// broker, SIN el LLM (unidad known-good). Prueba el sandbox de ejecución TS: el
// broker corre el harness de caracterización en un node:22-bookworm aislado con
// type-stripping (node --experimental-strip-types) — sin toolchain image, sin
// red —, y verifica que la unidad migrada preserva throw/no-throw. Es el análogo
// Node del lazo javac de H0.2. El path live solo cambia el fuente de la unidad
// (lo genera el LLM).
import { BrokerRunner } from '/workspace/core/dist/modules/runner/broker-runner.js';
import { buildTsCharacterizationHarness } from '/workspace/core/dist/modules/equivalence/ts-characterization-harness.js';
import { buildTsHarnessJob } from '/workspace/core/dist/modules/equivalence/ts-verification-jobs.js';

const runner = new BrokerRunner(process.env.CAK_EXEC_BROKER_URL || 'http://cak-exec-broker:8077');

// Oracle cases from the Django `clean_monto` behavior (DATA): monto <= 0 throws.
const { source: harness } = buildTsCharacterizationHarness({
  methodName: 'validarMonto',
  sutExpr: 'new __unit.default()',
  cases: [
    { argExpr: '"0"', mustThrow: true, label: 'cero' },
    { argExpr: '"-5"', mustThrow: true, label: 'negativo' },
    { argExpr: '"10"', mustThrow: false, label: 'positivo' },
  ],
});

// A faithful migration of `clean_monto` to Node/TypeScript (known-good).
const UNIT = `export default class MontoValidator {
  validarMonto(monto: string): string {
    if (Number(monto) <= 0) {
      throw new Error('El monto debe ser mayor que 0.');
    }
    return monto;
  }
}
`;

const faithful = await runner.run(buildTsHarnessJob(UNIT, harness));
const passed = faithful.exitCode === 0 && /(^|\n)OK\s*$/.test((faithful.stdout || '').trim());
console.log('V1 (migracion fiel) ->', passed ? 'passed' : 'failed', '| exit', faithful.exitCode, '| out:', (faithful.stdout || faithful.stderr || '').trim().slice(-160));

// Contraprueba: una migracion que NO valida el monto -> V1 failed.
const BAD = `export default class MontoValidator {
  validarMonto(monto: string): string {
    return monto;
  }
}
`;
const divergent = await runner.run(buildTsHarnessJob(BAD, harness));
const caught = divergent.exitCode !== 0 && /FAIL/.test(divergent.stdout || '');
console.log('contraprueba (no valida) -> V1', caught ? 'failed (detectado)' : 'NO detectado', '| out:', (divergent.stdout || divergent.stderr || '').trim().slice(-160));

const ok = passed && caught;
console.log('== result ==');
console.log(ok
  ? 'TS V1 OK: el broker corrio el harness de caracterizacion en un node:22-bookworm aislado (type-stripping, sin toolchain image), la unidad Node migrada preservo el comportamiento (valida monto <= 0) y la contraprueba fue detectada. Sandbox de ejecucion TS/Node andando.'
  : 'TS V1 FALLO');
process.exit(ok ? 0 : 1);
