// US-039 it.4 — SPIKE LIVE por el CAMINO DE PRODUCCIÓN: bootea el app (DI real) y
// corre `ProposePlanService` contra un proyecto REAL analizado (sus unidades/specs
// en la base). Eso ejercita todo el camino: el **digest desde el DB real**
// (IngestDigestService), el **runner agéntico** con su lazo de reintento
// (AgenticTaskRunner), el ModelRouter (taskType architecture-plan → qwen38 por
// CAK_LLM_ROUTING) y la key BYOK desde OpenBao (en dev, el SecretsClient en memoria
// — la sembramos acá). Persiste el plano por proposeFromModel.
import { NestFactory } from '/workspace/core/node_modules/@nestjs/core/index.js';
import { AppModule } from '/workspace/core/dist/app.module.js';
import { SecretsClient } from '/workspace/core/dist/modules/openbao/secrets-client.js';
import { TenantContextService } from '/workspace/core/dist/modules/persistence/tenant-context.service.js';
import { ProposePlanService } from '/workspace/core/dist/modules/architecture/propose-plan.service.js';

const KEY = (process.env.CAK_STATION_LLM_KEY ?? '').trim();
const TENANT = '00000000-0000-0000-0000-000000000001';
const PROJECT = process.env.PROJECT; // un proyecto real analizado (unidades + specs)
const USER = process.env.USER_ID;
if (!KEY || !PROJECT || !USER || !process.env.CAK_OPENAI_BASE_URL) {
  console.log('faltan env: CAK_STATION_LLM_KEY, PROJECT, USER_ID, CAK_OPENAI_BASE_URL');
  process.exit(2);
}

console.log('== booteando el app (DI real) ==');
const app = await NestFactory.createApplicationContext(AppModule, { logger: false });

// Sembrar la key BYOK del provider 'openai' para el tenant (en dev = SecretsClient en memoria).
await app.get(SecretsClient).writeSecret(`cak/tenants/${TENANT}/llm-keys/openai`, { value: KEY });

const ctx = app.get(TenantContextService);
const propose = app.get(ProposePlanService);

let code = 1;
try {
  await ctx.run({ tenantId: TENANT }, async () => {
    console.log('== proponiendo el plano por el runner (ProposePlanService) ==');
    const res = await propose.propose({
      projectId: PROJECT,
      tenantId: TENANT,
      profile: { displayName: 'Spring Boot + JPA (Java)', guidance: 'Idiomatic Spring: service layer, repositories, DTOs at the web boundary, @Transactional on services.' },
      actor: USER,
    });
    if (res.status !== 'proposed') {
      console.log('propuesta bloqueada:', res.reason);
      return;
    }
    const plan = res.plan;
    const architect = plan.rules.filter((r) => r.provenance === 'architect').length;
    const model = plan.rules.filter((r) => r.provenance === 'model').length;
    console.log(`plano v${plan.version} ${plan.status} | prose ${plan.prose.length} chars | architect ${architect} | model ${model} | tensions ${plan.tensions.length} | ingestHash ${plan.basedOnIngestHash?.slice(0, 12)}`);
    for (const t of plan.tensions) console.log('  tensión:', t.statement, '->', String(t.reason).slice(0, 80));
    const ok = plan.status === 'proposed' && model >= 1 && plan.basedOnIngestHash && plan.rules.every((r) => r.provenance !== 'model' || (r.status === 'proposed' && r.scope === 'global'));
    console.log(ok ? 'IT.4 LIVE (camino de producción) OK: digest del DB real → runner → qwen38 → plano válido y persistido.' : 'IT.4 LIVE: no pasó (ver arriba).');
    code = ok ? 0 : 1;
  });
} catch (e) {
  console.log('ERROR', e && e.message ? e.message : e);
  if (e && e.cause) console.log('CAUSA:', e.cause.code ?? '', e.cause.message ?? e.cause);
  if (e && e.stack) console.log(String(e.stack).split('\n').slice(0, 4).join('\n'));
  code = 1;
} finally {
  await app.close();
  process.exit(code);
}
