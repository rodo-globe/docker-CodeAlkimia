// US-039 it.4 — SPIKE LIVE: el modelo real (qwen38) PROPONE el «plano» del proyecto.
// Arma el mensaje con un digest de ingesta (la «Pedidos» canónica: modelo de datos
// completo + integración email + comunidades) + un perfil de destino + las
// restricciones/drivers del arquitecto (US-038, con una restricción que puede
// generar TENSIÓN), llama a qwen38 por el provider OpenAI-compatible, valida la
// forma {prose, rules, tensions} con el contrato de la tarea, y PERSISTE la
// propuesta por `proposeFromModel` (reglas del arquitecto con autoridad + reglas del
// modelo), verificando que el plano vigente quede bien armado. Cierra la etapa de
// propuesta end-to-end con el modelo real.
import { OpenAiCompatibleProvider } from '/workspace/core/dist/modules/llm/openai-compatible-provider.js';
import { buildPlanProposalUserMessage, validateCheckSpec } from '/workspace/core/dist/modules/architecture/plan-proposal.js';
import { PLAN_PROPOSAL_TASK, PLAN_PROPOSAL_PROMPT } from '/workspace/core/dist/modules/architecture/plan-proposal-task.js';
import { ArchitecturePlanService } from '/workspace/core/dist/modules/architecture/architecture-plan.service.js';
import { LedgerService } from '/workspace/core/dist/modules/ledger/ledger.service.js';
import { LedgerHasher } from '/workspace/core/dist/modules/ledger/ledger-hasher.js';
import { DatabaseService } from '/workspace/core/dist/modules/persistence/database.service.js';
import { TenantContextService } from '/workspace/core/dist/modules/persistence/tenant-context.service.js';
import { createRequire } from 'node:module';
const { Pool } = createRequire('/workspace/core/package.json')('pg');

const KEY = (process.env.CAK_STATION_LLM_KEY ?? '').trim();
const MODEL = process.env.CAK_PLAN_MODEL;
const TENANT = '00000000-0000-0000-0000-000000000001';
const PROJECT = process.env.PROJECT;
const USER = process.env.USER_ID;
if (!KEY || !MODEL || !process.env.CAK_OPENAI_BASE_URL || !PROJECT || !USER) {
  console.log('faltan env: CAK_STATION_LLM_KEY, CAK_PLAN_MODEL, CAK_OPENAI_BASE_URL, PROJECT, USER_ID');
  process.exit(2);
}

// ---- Digest de ingesta (DATO): «Pedidos» canónica, modelo de datos COMPLETO. ----
const digest = {
  units: { table: 2, func: 4, screen: 2, other: 0 },
  integrations: ['email'],
  dataModel: [
    { table: 'cliente', columns: [
      { name: 'id', type: 'bigint', nullable: false },
      { name: 'nombre', type: 'varchar(120)', nullable: false },
      { name: 'email', type: 'varchar(200)', nullable: false },
    ], foreignKeys: [] },
    { table: 'pedido', columns: [
      { name: 'id', type: 'bigint', nullable: false },
      { name: 'cliente_id', type: 'bigint', nullable: false },
      { name: 'monto', type: 'numeric(12,2)', nullable: false },
      { name: 'estado', type: 'varchar(20)', nullable: false },
      { name: 'fecha_creacion', type: 'timestamp', nullable: false },
    ], foreignKeys: [{ column: 'cliente_id', references: 'cliente(id)' }] },
  ],
  communities: [{ id: 'c1', size: 4, label: 'pedidos' }],
};
const profile = {
  displayName: 'Spring Boot + JPA (Java)',
  guidance: 'Idiomatic Spring: a service layer, repositories, DTOs at the web boundary, @Transactional on services.',
};
const constraints = 'Nada de claves foráneas en la base destino (las relaciones se resuelven en la capa de servicio).\nLa capa web no debe depender directamente del repositorio.';
const drivers = 'Priorizar baja latencia de lectura del listado de pedidos.';

// Qwen3 es un modelo "thinking": sin desactivarlo gasta el presupuesto en <think>
// y no emite el JSON. `/no_think` lo pone en modo respuesta directa (la razón de
// arquitectura igual se refleja en `prose`/`rules`).
const userMessage = buildPlanProposalUserMessage({ digest, profile, constraints, drivers }) + '\n\n/no_think';

// ---- 1) Llamar a qwen38 (provider OpenAI-compatible). ----
console.log('== proponiendo el plano con', MODEL, '==');
const provider = new OpenAiCompatibleProvider();
const res = await provider.complete({
  model: MODEL,
  messages: [{ role: 'system', content: PLAN_PROPOSAL_PROMPT.system }, { role: 'user', content: userMessage }],
  maxOutputTokens: 6000,
}, KEY);

// Por si igual emite <think>…</think>, lo quitamos antes de validar.
const cleaned = res.text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
console.log('raw len:', res.text.length, '| cleaned len:', cleaned.length);
const v = PLAN_PROPOSAL_TASK.validate(cleaned);
if (!v.ok) {
  console.log('propuesta NO conforme:', v.error);
  // Diagnóstico por regla: qué check usó el modelo y si pasa validateCheckSpec.
  try {
    const p = JSON.parse(cleaned);
    (p.rules ?? []).forEach((r, i) => {
      const okc = r.check === undefined ? '(sin check)' : validateCheckSpec(r.check);
      if (okc !== true) console.log(`rule[${i}] ${r.kind}/${r.dimension} check=`, JSON.stringify(r.check), '-> OK?', okc);
    });
  } catch (e) { console.log('no parsea:', e.message, '\n' + res.text.slice(0, 1000)); }
  process.exit(1);
}
const proposal = v.value;
console.log('propuesta válida -> prose', proposal.prose.length, 'chars | rules', proposal.rules.length, '| tensions', proposal.tensions.length);
for (const t of proposal.tensions) console.log('  tensión:', t.statement, '->', t.reason.slice(0, 80));

// ---- 2) Persistir por proposeFromModel (architect con autoridad + model proposed). ----
const appPool = new Pool({ connectionString: 'postgresql://cak_app:app_password@postgres:5432/codealkimia', max: 3 });
const ctx = new TenantContextService();
const db = new DatabaseService(appPool, ctx);
const svc = new ArchitecturePlanService(db, new LedgerService(db, new LedgerHasher()));

let code = 1;
try {
  await ctx.run({ tenantId: TENANT }, async () => {
    const plan = await svc.proposeFromModel(PROJECT, { proposal, constraints, drivers, basedOnIngestHash: 'live-spike' }, USER);
    const cur = await svc.currentForProject(PROJECT);
    const architect = plan.rules.filter((r) => r.provenance === 'architect');
    const model = plan.rules.filter((r) => r.provenance === 'model');
    const led = (await db.query(`SELECT entry_type FROM ledger_entries WHERE project_id=$1 AND entry_type LIKE 'plan.%' ORDER BY seq`, [PROJECT])).rows.map((r) => r.entry_type);
    console.log('persistido: v' + plan.version, plan.status, '| architect', architect.length, '| model', model.length, '| ledger', led.join(','));

    const ok =
      cur && cur.status === 'proposed' && cur.version === plan.version &&
      architect.length >= 2 && model.length >= 1 &&
      plan.rules[0].provenance === 'architect' &&
      model.every((r) => r.status === 'proposed' && r.scope === 'global') &&
      led.includes('plan.proposed');
    console.log(ok ? 'IT.4 LIVE OK: qwen38 propuso el plano, válido y persistido (architect con autoridad + model proposed).' : 'IT.4 LIVE: no pasó (ver arriba).');
    code = ok ? 0 : 1;
  });
} catch (e) {
  console.log('ERROR', e && e.message ? e.message : e);
  code = 1;
} finally {
  await appPool.end();
  process.exit(code);
}
