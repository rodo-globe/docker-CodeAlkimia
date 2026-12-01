// HOM-001 it.5 — el «Pedidos» DESTINO REAL: Node/TypeScript (node-postgres) +
// Postgres SEMBRADO, desplegado por el broker MULTI-CONTENEDOR (HOM-002 it.5b-iii-a /
// decisión #62) y driveado por V3 (Playwright) + V2 (reconciliación). Es el análogo
// Node del `hom-springboot-v3.mjs` (destino Spring de HOM-002): a diferencia del
// skeleton en memoria, acá el destino es el STACK REAL del perfil `node-persistence`
// — un repositorio `pg` con SQL explícito, empaquetado en la imagen `node:22-bookworm`
// del perfil (multi-stage), contra una Postgres de verdad como SIDECAR en la red
// por-deploy, sembrada desde el MISMO seed.json canónico (§3.4). El deploy spec lo
// arma el ENGINE (ContainerGenerationService.appDeploySpec('node-persistence', …)),
// no a mano. Sin el LLM: la app es known-good para aislar build+deploy+persistencia;
// el path live solo cambia el fuente de las unidades (modelo + repositorio) por el
// que genera el LLM — los mecanismos (deploy, V3, V2) quedan probados acá.
//
// ENDURECIMIENTO de V2 respecto de HOM-002: el destino Node PRESERVA LOS NOMBRES
// FÍSICOS DJANGO (`pedidos_cliente`/`pedidos_pedido`, `cliente_id`), como manda el
// perfil `node-persistence` (decisión #3). Entonces el DataMapping de V2 mapea
// `cliente → pedidos_cliente` y `pedido → pedidos_pedido` DE VERDAD (no identidad),
// ejercitando la proyección canónica cross-naming.
//   CAK_EXEC_BROKER_URL  (+ opcional CAK_EVIDENCE_LOCALE)
import { ContainerGenerationService } from '/workspace/core/dist/modules/generation/container-generation.service.js';
import { NODE_PERSISTENCE_PROFILE } from '/workspace/core/dist/modules/generation/node-persistence-profile.js';
import { BrokerDeployer } from '/workspace/core/dist/modules/runner/broker-deployer.js';
import { loadSeedDataset } from '/workspace/core/dist/modules/data/seed-loader.js';
import { DataConverter, DataReconciler } from '/workspace/core/dist/modules/data/data-mapping.js';
import { Normalizer } from '/workspace/core/dist/modules/harness/normalizer.js';
import { TargetProfileRegistry } from '/workspace/packages/spi/dist/index.js';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, copyFileSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';

const { chromium } = createRequire('/workspace/console/package.json')('playwright');
if (!process.env.CAK_EXEC_BROKER_URL) { console.log('falta env CAK_EXEC_BROKER_URL'); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- 1) el seed canónico (§3.4) — única fuente; se hornea en la app como seed.ts. ----
const SEED = loadSeedDataset('/workspace/core/test/fixtures/pedidos-seam/seed.json');
const SEED_TS =
  `// Generado desde el seed.json canónico (§3.4) — la ÚNICA fuente (decisión #58).\n` +
  `export interface Cliente { id: number; nombre: string; email: string; }\n` +
  `export interface Pedido { id: number; cliente_id: number; monto: string; estado: string; fecha_creacion: string; }\n` +
  `export const CLIENTES: Cliente[] = ${JSON.stringify(SEED['cliente'], null, 2)};\n` +
  `export const PEDIDOS: Pedido[] = ${JSON.stringify(SEED['pedido'], null, 2)};\n`;

// ---- 2) el proyecto Node destino (known-good; andamiaje = conocimiento del destino). ----
const J = {}; // path -> content

J['package.json'] = JSON.stringify({
  name: 'pedidos-node', version: '1.0.0', private: true,
  scripts: { build: 'tsc' },
  dependencies: { pg: '8.13.1' },
  devDependencies: { typescript: '5.6.3', '@types/node': '22.9.0', '@types/pg': '8.11.10' },
}, null, 2) + '\n';

J['tsconfig.json'] = JSON.stringify({
  compilerOptions: {
    target: 'ES2022', module: 'commonjs', moduleResolution: 'node',
    outDir: 'dist', rootDir: 'src', esModuleInterop: true, skipLibCheck: true,
    strict: false, resolveJsonModule: true,
  },
  include: ['src/**/*.ts'],
}, null, 2) + '\n';

J['src/seed.ts'] = SEED_TS;

// db.ts — el esquema con NOMBRES FÍSICOS DJANGO + siembra idempotente desde el seed.
J['src/db.ts'] = `import { Pool } from 'pg';
import { CLIENTES, PEDIDOS } from './seed';

export const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });

// El perfil node-persistence manda PRESERVAR los nombres físicos del origen Django
// (decisión #3): tabla \`pedidos_<modelo>\`, FK \`<campo>_id\`. monto = numeric(12,2)
// (pg lo devuelve como string → precisión byte-exacta); fecha_creacion = text para
// reflejar byte-a-byte el seed §3.4.
export async function initDb() {
  for (let i = 0; i < 60; i++) {
    try { await pool.query('SELECT 1'); break; }
    catch { await sleep(2000); }
  }
  await pool.query(\`CREATE TABLE IF NOT EXISTS pedidos_cliente (
    id integer PRIMARY KEY,
    nombre varchar(200) NOT NULL,
    email varchar(254) NOT NULL)\`);
  await pool.query(\`CREATE TABLE IF NOT EXISTS pedidos_pedido (
    id serial PRIMARY KEY,
    cliente_id integer NOT NULL REFERENCES pedidos_cliente(id),
    monto numeric(12,2) NOT NULL,
    estado varchar(20) NOT NULL,
    fecha_creacion text)\`);
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM pedidos_pedido');
  if (rows[0].n === 0) {
    for (const c of CLIENTES) {
      await pool.query('INSERT INTO pedidos_cliente (id, nombre, email) VALUES ($1, $2, $3)', [c.id, c.nombre, c.email]);
    }
    for (const p of PEDIDOS) {
      await pool.query('INSERT INTO pedidos_pedido (id, cliente_id, monto, estado, fecha_creacion) VALUES ($1, $2, $3, $4, $5)',
        [p.id, p.cliente_id, p.monto, p.estado, p.fecha_creacion]);
    }
    // Los ids sembrados son explícitos; adelantar la secuencia para que el alta genere el próximo.
    await pool.query("SELECT setval(pg_get_serial_sequence('pedidos_pedido','id'), (SELECT MAX(id) FROM pedidos_pedido))");
  }
}
function sleep(ms: number) { return new Promise((r) => setTimeout(r, ms)); }
`;

// repo.ts — repositorio pg con SQL explícito y parametrizado (nunca interpolado).
J['src/repo.ts'] = `import { pool } from './db';

export interface ClienteRow { id: number; nombre: string; email: string; }
export interface PedidoRow { id: number; cliente_id: number; monto: string; estado: string; fecha_creacion: string; }
export interface PedidoView { id: number; cliente_nombre: string; monto: string; estado: string; fecha_creacion: string; }

export async function listClientes(): Promise<ClienteRow[]> {
  return (await pool.query('SELECT id, nombre, email FROM pedidos_cliente ORDER BY id')).rows;
}
export async function findCliente(id: number): Promise<ClienteRow | undefined> {
  return (await pool.query('SELECT id, nombre, email FROM pedidos_cliente WHERE id = $1', [id])).rows[0];
}
export async function findPedido(id: number): Promise<PedidoRow | undefined> {
  return (await pool.query('SELECT id, cliente_id, monto, estado, fecha_creacion FROM pedidos_pedido WHERE id = $1', [id])).rows[0];
}
export async function insertPedido(clienteId: number, monto: string, fecha: string): Promise<PedidoRow> {
  return (await pool.query(
    "INSERT INTO pedidos_pedido (cliente_id, monto, estado, fecha_creacion) VALUES ($1, $2, 'pendiente', $3) RETURNING id, cliente_id, monto, estado, fecha_creacion",
    [clienteId, monto, fecha])).rows[0];
}
export async function setEstado(id: number, estado: string): Promise<PedidoRow> {
  return (await pool.query(
    'UPDATE pedidos_pedido SET estado = $1 WHERE id = $2 RETURNING id, cliente_id, monto, estado, fecha_creacion',
    [estado, id])).rows[0];
}
export async function listPedidosView(estado?: string): Promise<PedidoView[]> {
  const base = 'SELECT p.id, c.nombre AS cliente_nombre, p.monto, p.estado, p.fecha_creacion FROM pedidos_pedido p JOIN pedidos_cliente c ON c.id = p.cliente_id';
  if (estado) return (await pool.query(base + ' WHERE p.estado = $1 ORDER BY p.id', [estado])).rows;
  return (await pool.query(base + ' ORDER BY p.id')).rows;
}
// Lectura cruda de una tabla física (allowlist fijo) — para la reconciliación V2.
export async function rawTable(table: string): Promise<Record<string, unknown>[]> {
  const SQL: Record<string, string> = {
    pedidos_cliente: 'SELECT id, nombre, email FROM pedidos_cliente ORDER BY id',
    pedidos_pedido: 'SELECT id, cliente_id, monto, estado, fecha_creacion FROM pedidos_pedido ORDER BY id',
  };
  const sql = SQL[table];
  if (!sql) return [];
  return (await pool.query(sql)).rows;
}
`;

// service.ts — la LÓGICA de negocio (validación de monto + máquina de estados).
J['src/service.ts'] = `import * as repo from './repo';

export class ValidacionError extends Error {}

function ahora(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return \`\${d.getFullYear()}-\${p(d.getMonth() + 1)}-\${p(d.getDate())} \${p(d.getHours())}:\${p(d.getMinutes())}\`;
}

// clean_monto: monto > 0 (espejo de la validación Django/Seam).
export async function alta(clienteId: number, monto: string): Promise<repo.PedidoRow> {
  if (!(Number(monto) > 0)) throw new ValidacionError('monto');
  const c = await repo.findCliente(clienteId);
  if (!c) throw new ValidacionError('cliente');
  return repo.insertPedido(clienteId, monto, ahora());
}
// Pedido.confirmar(): pendiente → confirmado (idempotencia prohibida).
export async function confirmar(id: number): Promise<repo.PedidoRow> {
  const p = await repo.findPedido(id);
  if (!p) throw new ValidacionError('no existe');
  if (p.estado !== 'pendiente') throw new ValidacionError('ya confirmado');
  return repo.setEstado(id, 'confirmado');
}
export async function listar(estado?: string): Promise<repo.PedidoView[]> {
  return repo.listPedidosView(estado);
}
`;

// ui.ts — el contrato de presentación §3.5 (misma UI que el destino Spring).
J['src/ui.ts'] = `export const INDEX_HTML = ${JSON.stringify(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Pedidos</title>
<style>body{font-family:system-ui,sans-serif;margin:2rem;color:#1a1a2e}h1{font-size:1.4rem}
table{border-collapse:collapse;width:100%;margin-top:1rem}th,td{border:1px solid #ccd;padding:.4rem .6rem;text-align:left;font-size:.9rem}
th{background:#eef}form{margin-top:1rem;display:flex;gap:.6rem;align-items:end;flex-wrap:wrap}
label{display:flex;flex-direction:column;font-size:.8rem;gap:.2rem}button{padding:.4rem .8rem;cursor:pointer}
.estado-pendiente{color:#b26a00}.estado-confirmado{color:#1b7a34;font-weight:600}</style></head>
<body><h1>Pedidos</h1>
<form id="alta"><label>Cliente<select id="cliente"></select></label>
<label>Monto<input id="monto" type="number" step="0.01" value="500"></label>
<button type="submit" id="crear">Crear pedido</button></form>
<table id="tabla"><thead><tr><th>ID</th><th>Cliente</th><th>Monto</th><th>Estado</th><th>Fecha</th><th>Acciones</th></tr></thead>
<tbody id="filas"></tbody></table>
<script>
async function cargarClientes(){var r=await fetch('/clientes');var cs=await r.json();
 document.getElementById('cliente').innerHTML=cs.map(function(c){return '<option value="'+c.id+'">'+c.nombre+'</option>';}).join('');}
async function cargar(){var r=await fetch('/pedidos');var ps=await r.json();
 document.getElementById('filas').innerHTML=ps.map(function(p){
  var acc=p.estado==='PENDIENTE'?'<button class="confirmar" data-id="'+p.id+'">Confirmar</button>':'';
  return '<tr data-id="'+p.id+'"><td>'+p.id+'</td><td>'+p.clienteNombre+'</td><td>'+p.monto+'</td>'+
   '<td class="estado-'+p.estado.toLowerCase()+'">'+p.estado+'</td><td>'+p.fecha+'</td><td>'+acc+'</td></tr>';}).join('');
 document.querySelectorAll('.confirmar').forEach(function(b){b.onclick=async function(){
  await fetch('/pedido/'+b.dataset.id+'/confirmar',{method:'POST'});await cargar();};});}
document.getElementById('alta').onsubmit=async function(e){e.preventDefault();
 await fetch('/alta',{method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify({clienteId:Number(document.getElementById('cliente').value),monto:Number(document.getElementById('monto').value)})});
 await cargar();};
cargarClientes();cargar();window.__ready=true;
</script></body></html>`)};
`;

// main.ts — superficie HTTP (node:http; conocimiento del destino, determinístico).
J['src/main.ts'] = `import { createServer, IncomingMessage, ServerResponse } from 'node:http';
import { initDb, pool } from './db';
import * as svc from './service';
import * as repo from './repo';
import { INDEX_HTML } from './ui';

const PORT = Number(process.env.PORT || 8080);
function json(res: ServerResponse, code: number, body: unknown) {
  const s = JSON.stringify(body);
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(s);
}
async function readBody(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const s = Buffer.concat(chunks).toString('utf8');
  return s ? JSON.parse(s) : {};
}
function pedidoDto(p: repo.PedidoRow, nombre: string) {
  return { id: p.id, clienteNombre: nombre, monto: String(p.monto), estado: p.estado.toUpperCase(), fecha: p.fecha_creacion || '' };
}

async function main() {
  await initDb();
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://x');
      const path = url.pathname;
      if (req.method === 'GET' && path === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(INDEX_HTML);
        return;
      }
      if (req.method === 'GET' && path === '/clientes') {
        const cs = await repo.listClientes();
        return json(res, 200, cs.map((c) => ({ id: c.id, nombre: c.nombre })));
      }
      if (req.method === 'GET' && path === '/pedidos') {
        const estado = url.searchParams.get('estado') || undefined;
        const rows = await svc.listar(estado);
        return json(res, 200, rows.map((r) => ({
          id: r.id, clienteNombre: r.cliente_nombre, monto: String(r.monto),
          estado: String(r.estado).toUpperCase(), fecha: r.fecha_creacion || '',
        })));
      }
      if (req.method === 'POST' && path === '/alta') {
        const b = await readBody(req);
        try {
          const p = await svc.alta(Number(b.clienteId), String(b.monto));
          const c = await repo.findCliente(p.cliente_id);
          return json(res, 200, pedidoDto(p, c ? c.nombre : ''));
        } catch (e) { return json(res, 400, { error: (e as Error).message }); }
      }
      const m = path.match(/^\\/pedido\\/(\\d+)\\/confirmar$/);
      if (req.method === 'POST' && m) {
        try {
          const p = await svc.confirmar(Number(m[1]));
          const c = await repo.findCliente(p.cliente_id);
          return json(res, 200, pedidoDto(p, c ? c.nombre : ''));
        } catch (e) { return json(res, 400, { error: (e as Error).message }); }
      }
      if (req.method === 'GET' && path === '/db-info') {
        const r = await pool.query('SELECT version() AS v');
        const v = String(r.rows[0].v);
        return json(res, 200, { product: /PostgreSQL/i.test(v) ? 'PostgreSQL' : v.split(' ')[0], version: v });
      }
      const rm = path.match(/^\\/raw\\/(\\w+)$/);
      if (req.method === 'GET' && rm) {
        return json(res, 200, await repo.rawTable(rm[1]));
      }
      json(res, 404, { error: 'not found' });
    } catch (e) { json(res, 500, { error: (e as Error).message }); }
  });
  server.listen(PORT, () => console.log('pedidos-node on', PORT));
}
main().catch((e) => { console.error(e); process.exit(1); });
`;

// ---- 2b) generar el package-lock.json (el Dockerfile del perfil usa \`npm ci\`). ----
const lockDir = mkdtempSync(join(tmpdir(), 'pedidos-lock-'));
writeFileSync(join(lockDir, 'package.json'), J['package.json']);
console.log('generando package-lock.json...');
execSync('npm install --package-lock-only --no-audit --no-fund', { cwd: lockDir, stdio: 'inherit' });
J['package-lock.json'] = readFileSync(join(lockDir, 'package-lock.json'), 'utf8');

// ---- 3) armar el deploy spec con el ENGINE (perfil node-persistence → Dockerfile + env + sidecar). ----
const registry = new TargetProfileRegistry();
registry.register(NODE_PERSISTENCE_PROFILE);
const containers = new ContainerGenerationService(registry);
const files = Object.entries(J).map(([path, content]) => ({ path, content }));
const appId = 'hom-pedidos-node';
const spec = containers.appDeploySpec('node-persistence', { appId, files, hostPort: 14317 });
console.log('deploy spec (del engine): internalPort', spec.internalPort, '| deps', JSON.stringify(spec.dependencies), '| env.DATABASE_URL', spec.env?.DATABASE_URL);

// Modo diagnóstico: volcar el contexto de build (Dockerfile + files) y salir.
if (process.env.CAK_DUMP_CTX) {
  const base = process.env.CAK_DUMP_CTX;
  writeFileSync(`${base}/Dockerfile`, spec.dockerfile);
  for (const f of files) { const p = `${base}/${f.path}`; mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, f.content); }
  console.log('contexto volcado en', base, '(', files.length, 'files )');
  process.exit(0);
}

// ---- 4) desplegar (build Node + sidecar Postgres + app) y esperar app+DB listos. ----
const deployer = new BrokerDeployer(process.env.CAK_EXEC_BROKER_URL);
const EV = '/tmp/evidence-node'; mkdirSync(EV, { recursive: true });
console.log('desplegando (build npm ci + tsc puede tardar la primera vez)...');
const dep = await deployer.up(spec);
console.log('app Node corriendo en', dep.url);

let dbProduct = '', initialRows = -1;
for (let i = 0; i < 90; i++) {
  try {
    const r = await fetch(dep.url + '/pedidos');
    if (r.ok) {
      const ps = await r.json(); initialRows = ps.length;
      const di = await (await fetch(dep.url + '/db-info')).json(); dbProduct = di.product || '';
      if (initialRows > 0 && dbProduct) break;
    }
  } catch {}
  await sleep(2000);
}
console.log('DB product ->', dbProduct, '| pedidos sembrados ->', initialRows);

// ---- 5) V2: reconciliar las DOS tablas físicas contra el seed canónico (cross-naming). ----
// El destino preserva los nombres físicos Django; el mapping los mapea de verdad.
const MAPPING = {
  version: 1,
  tables: [
    { source: 'cliente', target: 'pedidos_cliente', columns: [
      { source: 'id', target: 'id' }, { source: 'nombre', target: 'nombre' }, { source: 'email', target: 'email' },
    ] },
    { source: 'pedido', target: 'pedidos_pedido', columns: [
      { source: 'id', target: 'id' }, { source: 'cliente_id', target: 'cliente_id' },
      { source: 'monto', target: 'monto' }, { source: 'estado', target: 'estado' },
      { source: 'fecha_creacion', target: 'fecha_creacion' },
    ] },
  ],
};
const reconciler = new DataReconciler(new DataConverter(), new Normalizer());
let v2Ok = false, v2Teeth = false;
try {
  const rawCli = await (await fetch(dep.url + '/raw/pedidos_cliente')).json();
  const rawPed = await (await fetch(dep.url + '/raw/pedidos_pedido')).json();
  const actualTarget = { pedidos_cliente: rawCli, pedidos_pedido: rawPed };
  const report = reconciler.reconcile(MAPPING, SEED, actualTarget);
  v2Ok = report.ok && report.tables.length === 2 && report.tables.every((t) => t.matched);
  console.log('V2 (fiel) ->', v2Ok ? 'passed' : 'failed', '| tablas:', JSON.stringify(report.tables));
  // Contraprueba: una fila migrada con monto divergente -> V2 failed (tiene dientes).
  const tampered = { pedidos_cliente: rawCli, pedidos_pedido: rawPed.map((r, i) => i === 0 ? { ...r, monto: '0.01' } : r) };
  const bad = reconciler.reconcile(MAPPING, SEED, tampered);
  v2Teeth = !bad.ok;
  console.log('V2 contraprueba (monto adulterado) ->', v2Teeth ? 'failed (detectado)' : 'NO detectado');
} catch (e) { console.log('V2 error:', (e && e.message) || e); }

// ---- 6) V3: los 3 flujos contra la app real, con video + captions (#63). ----
const LANG = process.env.CAK_EVIDENCE_LOCALE || 'es';
const CAPTIONS = {
  es: {
    cargado: 'App Node + Postgres real (repositorio pg): se cargan los 6 pedidos sembrados desde la base.',
    alta: 'Alta: se elige el cliente y el monto, y se crea el pedido en Postgres.',
    pendiente: 'El pedido nuevo quedó persistido en PENDIENTE.',
    confirmar: 'Se confirma el pedido desde el listado.',
    confirmado: 'El pedido pasó a CONFIRMADO en la base real.',
  },
  en: {
    cargado: 'Real Node + Postgres app (pg repository): the 6 seeded orders load from the database.',
    alta: 'New order: pick the customer and amount; it is created in Postgres.',
    pendiente: 'The new order is persisted as PENDING.',
    confirmar: 'Confirm the order from the list.',
    confirmado: 'The order is now CONFIRMED in the real database.',
  },
};
const DICT = CAPTIONS[LANG] || CAPTIONS.es;
const cues = []; let recStart = 0;
const cap = async (page, key) => {
  const text = DICT[key] || key;
  cues.push({ t: Math.max(0, Date.now() - recStart), text });
  await page.evaluate((t) => {
    let el = document.getElementById('cak-cap');
    if (!el) { el = document.createElement('div'); el.id = 'cak-cap';
      el.setAttribute('style', 'position:fixed;left:0;right:0;bottom:26px;text-align:center;z-index:99999;pointer-events:none;font-family:system-ui,sans-serif'); document.body.appendChild(el); }
    el.innerHTML = '<span style="background:rgba(16,16,30,.9);color:#fff;padding:.55rem 1.1rem;border-radius:.45rem;font-size:21px;line-height:1.5;box-shadow:0 2px 14px rgba(0,0,0,.45)">' + t + '</span>';
  }, text);
  await page.waitForTimeout(1500);
};
const vtt = () => {
  const fmt = (ms) => new Date(ms).toISOString().substr(11, 12);
  let out = 'WEBVTT\n\n';
  cues.forEach((c, i) => { const end = i + 1 < cues.length ? cues[i + 1].t : c.t + 2500; out += `${fmt(c.t)} --> ${fmt(end)}\n${c.text}\n\n`; });
  return out;
};

let altaOk = false, confirmarOk = false, listarOk = false;
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ recordVideo: { dir: EV, size: { width: 1100, height: 720 } } });
await context.tracing.start({ screenshots: true, snapshots: true, title: 'HOM-001 Node + Postgres — 3 flujos V3' });
const page = await context.newPage();
recStart = Date.now();
try {
  await page.goto(dep.url, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForSelector('#filas tr', { timeout: 15000 });
  const sembrados = await page.locator('#filas tr').count();
  await cap(page, 'cargado');

  // Flujo ALTA: crear un pedido (persistido en Postgres).
  await page.selectOption('#cliente', { index: 0 });
  await page.fill('#monto', '640.00');
  await cap(page, 'alta');
  await page.click('#crear');
  await page.waitForFunction((n) => document.querySelectorAll('#filas tr').length === n, sembrados + 1, { timeout: 10000 });
  const trasAlta = await page.locator('#filas tr').count();
  const nuevaFila = page.locator('#filas tr').last();
  const estadoNuevo = (await nuevaFila.locator('td:nth-child(4)').textContent() || '').trim();
  await cap(page, 'pendiente');
  altaOk = trasAlta === sembrados + 1 && estadoNuevo === 'PENDIENTE';

  // Flujo CONFIRMAR: confirmar el pedido nuevo.
  await cap(page, 'confirmar');
  const nuevoId = await nuevaFila.getAttribute('data-id');
  await nuevaFila.locator('button.confirmar').click();
  await page.waitForFunction((id) => {
    const tr = document.querySelector('#filas tr[data-id="' + id + '"]');
    return tr && /CONFIRMADO/.test(tr.querySelector('td:nth-child(4)').textContent || '');
  }, nuevoId, { timeout: 10000 });
  const estadoConfirmado = (await page.locator('#filas tr[data-id="' + nuevoId + '"] td:nth-child(4)').textContent() || '').trim();
  await cap(page, 'confirmado');
  confirmarOk = estadoConfirmado === 'CONFIRMADO';

  // Flujo LISTAR (filtro): el endpoint devuelve solo los pendientes (consulta pg real).
  const pend = await (await fetch(dep.url + '/pedidos?estado=pendiente')).json();
  const conf = await (await fetch(dep.url + '/pedidos?estado=confirmado')).json();
  console.log('listar pendientes ->', pend.length, '| confirmados ->', conf.length);
  listarOk = pend.every((p) => p.estado === 'PENDIENTE') && conf.every((p) => p.estado === 'CONFIRMADO') && (pend.length + conf.length) === trasAlta;
} finally {
  await context.tracing.stop({ path: `${EV}/trace.zip` });
  await page.close(); await context.close(); await browser.close();
  await deployer.down(appId).catch(() => {});
}

try { writeFileSync(`${EV}/node-3-flujos.${LANG}.vtt`, vtt()); } catch {}
const vids = readdirSync(EV).filter((f) => f.endsWith('.webm'));
if (vids[0]) { try { copyFileSync(`${EV}/${vids[0]}`, `${EV}/node-3-flujos.webm`); } catch {} }
console.log('EVIDENCIA ->', vids[0] ? `${EV}/node-3-flujos.webm` : '(sin video)', '| captions:', `node-3-flujos.${LANG}.vtt`, '| trace:', `${EV}/trace.zip`);

const dbOk = dbProduct === 'PostgreSQL' && initialRows === SEED['pedido'].length;
const ok = dbOk && v2Ok && v2Teeth && altaOk && confirmarOk && listarOk;
console.log('resultados -> DB:', dbOk, '| V2:', v2Ok, '| V2-dientes:', v2Teeth, '| alta:', altaOk, '| confirmar:', confirmarOk, '| listar:', listarOk);
console.log(ok
  ? 'NODE V3+V2 OK: el «Pedidos» destino REAL (Node/TypeScript + node-postgres, imagen node:22-bookworm del perfil) corrió contra una Postgres de verdad (sidecar en la red por-deploy, sembrada desde seed.json con NOMBRES FÍSICOS Django), los 3 flujos (listar los 6, alta persistida en PENDIENTE, confirmar a CONFIRMADO) pasaron por V3, y V2 reconcilió las dos tablas físicas contra el seed (cross-naming, con contraprueba). El entregable destino Node es el stack real, no andamiaje (HOM-001 it.5).'
  : 'NODE V3+V2 FALLO (ver resultados arriba).');
process.exit(ok ? 0 : 1);
