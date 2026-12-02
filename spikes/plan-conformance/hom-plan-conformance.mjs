// US-040 it.4 — e2e LIVE por el camino de producción: un plano APROBADO guía la
// generación de una unidad (el modelo real qwen3coder), y el CONFORMANCE-AL-PLANO
// verifica el código generado. Más una contraprueba con un artefacto que viola una
// restricción → el gate bloquea y levanta la excepción.
import { NestFactory } from '/workspace/core/node_modules/@nestjs/core/index.js';
import { AppModule } from '/workspace/core/dist/app.module.js';
import { SecretsClient } from '/workspace/core/dist/modules/openbao/secrets-client.js';
import { TenantContextService } from '/workspace/core/dist/modules/persistence/tenant-context.service.js';
import { GenerationService } from '/workspace/core/dist/modules/generation/generation.service.js';
import { PlanConformanceGateService } from '/workspace/core/dist/modules/architecture/plan-conformance-gate.service.js';
import { ArchitecturePlanService } from '/workspace/core/dist/modules/architecture/architecture-plan.service.js';
import { MigrationUnitService } from '/workspace/core/dist/modules/domain/migration-unit.service.js';

const KEY = (process.env.CAK_STATION_LLM_KEY ?? '').trim();
const TENANT = '00000000-0000-0000-0000-000000000001';
const PROJECT = process.env.PROJECT;
const USER = process.env.USER_ID;
if (!KEY || !PROJECT || !USER || !process.env.CAK_OPENAI_BASE_URL) { console.log('faltan env'); process.exit(2); }

const SPEC = {
  schemaVersion: 1, unitKey: 'cliente', summary: 'Tabla cliente',
  behaviors: [
    { id: 'column:id', kind: 'column', description: 'Column id bigint PK NOT NULL', attributes: { columnName: 'id', fieldType: 'bigint', nullable: false } },
    { id: 'column:nombre', kind: 'column', description: 'Column nombre varchar(120) NOT NULL', attributes: { columnName: 'nombre', fieldType: 'varchar(120)', nullable: false } },
    { id: 'column:email', kind: 'column', description: 'Column email varchar(200) NOT NULL', attributes: { columnName: 'email', fieldType: 'varchar(200)', nullable: false } },
  ], provenance: [],
};
const RULES = [
  { id: 'c1', dimension: 'persistence', kind: 'constraint', statement: 'No usar un ORM por anotaciones (nada de @Entity).', provenance: 'architect', scope: 'global', check: { kind: 'forbidden-symbol', symbol: '@Entity' }, status: 'approved' },
  { id: 'm1', dimension: 'transactions', kind: 'constraint', statement: 'Revisar los límites transaccionales.', provenance: 'architect', scope: 'global', check: { kind: 'manual', hint: 'review tx' }, status: 'approved' },
];

console.log('== booteando el app ==');
const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
await app.get(SecretsClient).writeSecret(`cak/tenants/${TENANT}/llm-keys/openai`, { value: KEY });
const ctx = app.get(TenantContextService);
const gen = app.get(GenerationService);
const gate = app.get(PlanConformanceGateService);
const plans = app.get(ArchitecturePlanService);
const units = app.get(MigrationUnitService);

let code = 1;
try {
  await ctx.run({ tenantId: TENANT }, async () => {
    // Aprobar el plano (restricción sin-@Entity + un manual).
    const plan = await plans.propose(PROJECT, { prose: 'Persistencia con SQL explícito (node-postgres), sin ORM pesado.', rules: RULES, tensions: [] }, USER);
    await plans.approve(plan.id, USER);

    // Generar la unidad guiada por el plano (el modelo trae el plano del prompt).
    const unit = await units.create(PROJECT, 'cliente', 'table');
    console.log('== generando la unidad guiada por el plano (qwen3coder) ==');
    const res = await gen.generate({ tenantId: TENANT, projectId: PROJECT, unitId: unit.id, spec: SPEC, profileId: 'node-persistence' });
    if (res.status !== 'completed') { console.log('generación bloqueada:', res.reason); return; }
    const artifacts = res.output.artifacts.map((a) => ({ path: a.path, language: a.language || 'typescript', content: a.content }));
    console.log('artefactos:', artifacts.map((a) => `${a.path} (${a.language})`).join(', '));

    // Conformance sobre lo generado.
    const report = await gate.gate(PROJECT, unit.id, artifacts);
    console.log('conformance:', report.conformant ? 'OK' : 'VIOLA', '| results', report.results.map((r) => `${r.ruleId}:${r.conformance}`).join(', '));
    const noEntity = !artifacts.some((a) => /@Entity\b/.test(a.content));

    // Contraprueba: un artefacto que VIOLA (tiene @Entity) → el gate bloquea.
    const unit2 = await units.create(PROJECT, 'cliente-bad', 'table');
    const bad = [{ path: 'Bad.ts', language: 'typescript', content: '@Entity()\nexport class Cliente {}' }];
    const badReport = await gate.gate(PROJECT, unit2.id, bad);
    const blocked = badReport.conformant === false && badReport.questionId && (await units.get(unit2.id)).state === 'blocked';
    console.log('contraprueba (artefacto con @Entity):', blocked ? 'bloqueada + excepción (ok)' : 'NO bloqueó (mal)');

    const ok = res.status === 'completed' && artifacts.length > 0 && report.conformant && noEntity && blocked;
    console.log(ok ? 'IT.4 LIVE OK: el plano guió la generación (sin @Entity), el conformance pasó, y la contraprueba violatoria se bloqueó con excepción.' : 'IT.4 LIVE: no pasó (ver arriba).');
    code = ok ? 0 : 1;
  });
} catch (e) {
  console.log('ERROR', e && e.message ? e.message : e);
  if (e && e.cause) console.log('CAUSA:', e.cause.code ?? '', e.cause.message ?? '');
  code = 1;
} finally {
  await app.close();
  process.exit(code);
}
