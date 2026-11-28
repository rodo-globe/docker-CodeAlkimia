import { MODELS, adapterFor, isUp } from './models.ts';
import { CASES } from './cases.ts';
import { mkdirSync, writeFileSync } from 'node:fs';

/**
 * Vuelca la SALIDA COMPLETA de cada modelo para un caso dado (texto + razonamiento),
 * para poder leer y juzgar a mano las respuestas "subjetivas" (ej. arquitectura).
 * No chequea nada: solo guarda. Reusa la misma maquinaria que el shootout.
 *
 *   node --experimental-strip-types src/dump.ts arquitectura-propuesta
 */

const caseId = process.argv[2] ?? 'arquitectura-propuesta';
const c = CASES.find((x) => x.id === caseId);
if (!c) {
  console.log(`no existe el caso '${caseId}'. Casos: ${CASES.map((x) => x.id).join(', ')}`);
  process.exit(1);
}

mkdirSync('out', { recursive: true });
console.log(`== dump de '${caseId}' ==`);

for (const def of MODELS) {
  if (!(await isUp(def))) {
    console.log(`·  ${def.id}: no disponible`);
    continue;
  }
  const adapter = adapterFor(def);
  const r = await adapter.complete(
    [
      { role: 'system', content: c.system },
      { role: 'user', content: c.user },
    ],
    { maxTokens: 3072 },
  );
  const head =
    `# ${caseId} — ${def.id} (${def.kind})\n` +
    `modelo: ${def.model}\n` +
    `tok/s: ${r.tokensPerSec.toFixed(0)}  wall: ${(r.wallMs / 1000).toFixed(1)}s  ` +
    `prompt_tok: ${r.promptTokens ?? '?'}  compl_tok: ${r.completionTokens ?? '?'}  finish: ${r.finishReason}\n`;
  const body =
    (r.reasoning ? `\n## razonamiento (thinking)\n\n${r.reasoning}\n` : '') +
    `\n## respuesta\n\n${r.text}\n`;
  const path = `out/${caseId}.${def.id}.md`;
  writeFileSync(path, head + body);
  console.log(`✓  ${def.id} -> ${path}  (${(r.text.length)} chars resp, ${(r.reasoning?.length ?? 0)} chars thinking)`);
}
