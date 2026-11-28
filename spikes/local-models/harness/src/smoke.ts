import { MODELS, adapterFor, isUp } from './models.ts';

/**
 * Smoke del harness: habla con cada modelo disponible de la Station AI y reporta
 * respuesta + métricas. Prueba conectividad, auth y el camino de inferencia de
 * punta a punta, sin casos ni chequeos todavía.
 *   CAK_STATION_LLM_KEY=... node --experimental-strip-types src/smoke.ts
 */

const PROMPT = 'Respondé únicamente con la palabra LISTO, sin nada más.';

for (const def of MODELS) {
  if (!(await isUp(def))) {
    console.log(`·  ${def.id.padEnd(11)} (${def.kind}): no disponible, se saltea`);
    continue;
  }
  try {
    const r = await adapterFor(def).complete([{ role: 'user', content: PROMPT }], { maxTokens: 64 });
    const out = r.text || `[razonamiento] ${r.reasoning.slice(0, 40)}…`;
    console.log(
      `✓  ${def.id.padEnd(11)} (${def.kind}): "${out.slice(0, 50)}"  ·  ${r.tokensPerSec.toFixed(1)} tok/s  ·  ${r.wallMs}ms  ·  fin=${r.finishReason}`,
    );
  } catch (e) {
    console.log(`✗  ${def.id.padEnd(11)}: ${(e as Error).message}`);
  }
}
