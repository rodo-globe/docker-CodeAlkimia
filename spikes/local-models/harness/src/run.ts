import { MODELS, adapterFor, isUp, type ModelDef } from './models.ts';
import { CASES } from './cases.ts';

/**
 * Corrida del shootout: todos los casos contra un modelo (o contra cada modelo
 * disponible), con pass/no-pass + métricas de performance. Un modelo residente
 * por vez: se corre la tanda completa contra uno, después contra el otro.
 *   --model=qwen3coder   corre solo ese sabor
 *   (sin flag)           corre los que estén disponibles
 */

const only = process.argv.find((a) => a.startsWith('--model='))?.split('=')[1];
const targets: ModelDef[] = MODELS.filter((m) => !only || m.id === only);

interface Row {
  model: string;
  caseId: string;
  pass: boolean;
  score: number;
  tokensPerSec: number;
  wallMs: number;
}
const rows: Row[] = [];

for (const def of targets) {
  if (!(await isUp(def))) {
    console.log(`·  ${def.id}: no disponible (levantalo y reintentá)`);
    continue;
  }
  const adapter = adapterFor(def);
  console.log(`\n== ${def.id} (${def.kind}) ==`);
  for (const c of CASES) {
    try {
      const r = await adapter.complete(
        [
          { role: 'system', content: c.system },
          { role: 'user', content: c.user },
        ],
        { maxTokens: 3072 },
      );
      const v = c.check(r.text);
      rows.push({ model: def.id, caseId: c.id, pass: v.pass, score: v.score, tokensPerSec: r.tokensPerSec, wallMs: r.wallMs });
      console.log(
        `${v.pass ? '✓' : '✗'}  ${c.id.padEnd(20)} score=${(v.score * 100).toFixed(0).padStart(3)}%  ${r.tokensPerSec.toFixed(0).padStart(3)} tok/s  ${(r.wallMs / 1000).toFixed(1)}s  ${v.detail}`,
      );
    } catch (e) {
      const cause = (e as { cause?: { message?: string; code?: string } }).cause;
      console.log(`✗  ${c.id.padEnd(20)} ERROR  ${(e as Error).message}  ${cause?.code ?? ''} ${cause?.message ?? ''}`);
    }
  }
}

// Matriz comparable (correctitud + performance).
if (rows.length) {
  console.log('\n=== resumen ===');
  for (const def of targets) {
    const mine = rows.filter((r) => r.model === def.id);
    if (!mine.length) continue;
    const passRate = mine.filter((r) => r.pass).length / mine.length;
    const avgScore = mine.reduce((a, r) => a + r.score, 0) / mine.length;
    const avgTps = mine.reduce((a, r) => a + r.tokensPerSec, 0) / mine.length;
    console.log(
      `${def.id.padEnd(12)} (${def.kind.padEnd(7)})  pass=${(passRate * 100).toFixed(0)}%  score=${(avgScore * 100).toFixed(0)}%  ${avgTps.toFixed(0)} tok/s`,
    );
  }
}
