// HOM — ENCADENADO full-stack SOBRE DATOS MIGRADOS: la pieza que ambos spikes
// (migración de datos y SPA ensamblada) marcaban como "siguiente". Une las tres
// capas en un único flujo:
//
//   fuente viva (Seam/JSF + MySQL, «Pedidos» §3.4)
//     → migración REAL por el motor (DataMigrationService: lee el MySQL vivo,
//       convierte por el DataMapping, crea el esquema destino y carga el PostgreSQL)
//     → el backend de la app destino LEE ese Postgres migrado (no el seed)
//     → la SPA Angular ENSAMBLADA (listado + alta ruteadas) corre sobre ese backend
//     → V2 (datos) sobre DOS lecturas vivas + V3 (los 3 flujos canónicos) sobre la SPA.
//
// El punto que Rodo fijó: NO se siembra el destino con el seed. Los datos salen de
// la app origen de referencia y se migran de verdad entre dos motores; la app
// destino (backend + SPA) corre SOBRE los datos migrados. El núcleo de conversión
// (US-026) y el scaffold de la SPA (angular-spa-render) se reutilizan sin cambios;
// lo nuevo es sólo el ENSAMBLADO de las capas en un flujo.
//
// Alcance (honestidad): el backend corre en el propio spike (HTTP + node-postgres),
// no desplegado por el broker. El deploy real por el broker consumiendo datos
// migrados es la DECISIÓN DE CUTOVER del producto (sidecar efímero aislado por
// egress #62/#65 vs. DB destino provista) — pendiente de Rodo, ver EVIDENCE.
import { DbmsAdapterRegistry } from '/workspace/packages/spi/dist/index.js';
import { DataConverter, DataReconciler } from '/workspace/core/dist/modules/data/data-mapping.js';
import { DataMigrationService } from '/workspace/core/dist/modules/data/data-migration.service.js';
import { MysqlAdapter } from '/workspace/core/dist/modules/data/adapters/mysql.adapter.js';
import { PostgresAdapter } from '/workspace/core/dist/modules/data/adapters/postgres.adapter.js';
import { Normalizer } from '/workspace/core/dist/modules/harness/normalizer.js';
import { buildAngularSpaProject } from '/workspace/core/dist/modules/equivalence/angular-spa-render.js';
import { DOM_PROBE_SCRIPT } from '/workspace/core/dist/modules/equivalence/screen-render.js';
import { screenMatches } from '/workspace/core/dist/modules/equivalence/screen-equivalence.service.js';
import { parseDjangoTemplate } from '/workspace/core/dist/modules/analysis/django-template.js';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const { Pool } = createRequire('/workspace/core/package.json')('pg');
const { chromium } = createRequire('/workspace/console/package.json')('playwright');

const MYSQL_URL = (process.env.CAK_TEST_MYSQL_URL ?? '').trim();
const OWNER_URL = (process.env.CAK_TEST_OWNER_PG_URL ?? '').trim();
if (!MYSQL_URL || !OWNER_URL) {
  console.log('faltan env: CAK_TEST_MYSQL_URL, CAK_TEST_OWNER_PG_URL');
  process.exit(2);
}

function mysqlConfig(url) {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 3306),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, ''),
  };
}

// ---------------------------------------------------------------------------
// El MER destino = el de HOM-001 Node (nombres FÍSICOS Django: pedidos_cliente /
// pedidos_pedido, cliente_id), aislado en un schema para no pisar nada. El mapping
// lleva la fuente Seam (cliente/pedido) a ese MER (decisión #3: forma observable).
// ---------------------------------------------------------------------------
const SCHEMA = 'chain_target';
const TARGET_SCHEMA = {
  tables: [
    { name: 'pedidos_cliente', primaryKey: ['id'], columns: [
      { name: 'id', type: 'bigint' }, { name: 'nombre', type: 'varchar(120)' }, { name: 'email', type: 'varchar(200)' },
    ] },
    { name: 'pedidos_pedido', primaryKey: ['id'], columns: [
      { name: 'id', type: 'bigint' }, { name: 'cliente_id', type: 'bigint' }, { name: 'monto', type: 'numeric(12,2)' },
      { name: 'estado', type: 'varchar(20)' }, { name: 'fecha_creacion', type: 'timestamp' },
    ] },
  ],
};
const MAPPING = {
  version: 1,
  tables: [
    { source: 'cliente', target: 'pedidos_cliente', columns: [
      { source: 'id', target: 'id' }, { source: 'nombre', target: 'nombre' }, { source: 'email', target: 'email' },
    ] },
    { source: 'pedido', target: 'pedidos_pedido', columns: [
      { source: 'id', target: 'id' }, { source: 'cliente_id', target: 'cliente_id' }, { source: 'monto', target: 'monto' },
      { source: 'estado', target: 'estado' }, { source: 'fecha_creacion', target: 'fecha_creacion' },
    ] },
  ],
};
const SOURCE_TABLES = [
  { table: 'cliente', columns: ['id', 'nombre', 'email'], orderBy: 'id' },
  { table: 'pedido', columns: ['id', 'cliente_id', 'monto', 'estado', 'fecha_creacion'], orderBy: 'id' },
];
const TARGET_TABLES = [
  { table: 'pedidos_cliente', columns: ['id', 'nombre', 'email'], orderBy: 'id' },
  { table: 'pedidos_pedido', columns: ['id', 'cliente_id', 'monto', 'estado', 'fecha_creacion'], orderBy: 'id' },
];

const registry = new DbmsAdapterRegistry();
registry.register(new PostgresAdapter());
registry.register(new MysqlAdapter());
const targetConfig = { connectionString: OWNER_URL, schema: SCHEMA };

// ---------------------------------------------------------------------------
// 1) Migración REAL: Seam MySQL vivo → Postgres destino (por el motor, no el seed).
// ---------------------------------------------------------------------------
console.log('== 1) migración real: Seam MySQL (vivo) → Postgres destino (schema', SCHEMA + ') ==');
const migrator = new DataMigrationService(new DataConverter(), registry);
const report = await migrator.migrate({
  mapping: MAPPING,
  source: { dbms: 'mysql', config: mysqlConfig(MYSQL_URL), tables: SOURCE_TABLES },
  target: { dbms: 'postgresql', config: targetConfig, schema: TARGET_SCHEMA },
});
console.log('   migrado ->', JSON.stringify(report.tables), '| total', report.totalRows);

// ---------------------------------------------------------------------------
// 2) V2 (datos): reconciliar DOS lecturas VIVAS — MySQL origen vs Postgres destino
//    migrado — por el núcleo puro (DataReconciler + Normalizer). Más contraprueba.
// ---------------------------------------------------------------------------
const srcReader = registry.resolve('mysql').openReader(mysqlConfig(MYSQL_URL));
const tgtReader = registry.resolve('postgresql').openReader(targetConfig);
const sourceDs = await srcReader.read(SOURCE_TABLES);
const targetDs = await tgtReader.read(TARGET_TABLES);
await srcReader.close();
await tgtReader.close();
const reconciler = new DataReconciler(new DataConverter(), new Normalizer());
const v2 = reconciler.reconcile(MAPPING, sourceDs, targetDs);
const tampered = JSON.parse(JSON.stringify(targetDs));
if (tampered.pedidos_pedido[0]) tampered.pedidos_pedido[0].monto = '9999.99';
const v2Teeth = reconciler.reconcile(MAPPING, sourceDs, tampered);
console.log('   V2 ->', v2.ok ? 'passed' : 'failed', JSON.stringify(v2.tables),
  '| contraprueba ->', v2Teeth.ok ? 'passed(MAL)' : 'failed(ok)');

// Counts robustos leídos del DESTINO MIGRADO (no hardcodeados), para el V3.
const nPedidos = targetDs.pedidos_pedido.length;
const nPendientes = targetDs.pedidos_pedido.filter((p) => String(p.estado) === 'pendiente').length;
const nClientes = targetDs.pedidos_cliente.length;
const cliente1 = targetDs.pedidos_cliente.find((c) => Number(c.id) === 1);
const cliente1Email = cliente1 ? String(cliente1.email) : '';
console.log(`   destino migrado -> ${nClientes} clientes, ${nPedidos} pedidos (${nPendientes} pendientes)`);

// ---------------------------------------------------------------------------
// Las DOS pantallas migradas (known-good que honran el contrato de ensamblado:
// standalone, default export, selector fijo, @Input rows/options, @Output action).
// Idénticas a hom-angular-spa; lo nuevo del encadenado es el ORIGEN de los datos.
// ---------------------------------------------------------------------------
const LISTADO = `import { Component, EventEmitter, Input, Output, signal } from '@angular/core';

@Component({
  selector: 'app-listado',
  template: \`
    <form>
      <label for="estado">Estado:</label>
      <select id="estado" data-field="estado" (change)="estado.set($any($event.target).value)">
        <option value="">Todos</option>
        <option value="pendiente">Pendiente</option>
        <option value="confirmado">Confirmado</option>
      </select>
      <button type="button" data-action="filtrar" (click)="action.emit({ id: 'filtrar', values: { estado: estado() } })">Filtrar</button>
    </form>
    <table [attr.data-table]="'pedidos'">
      <thead>
        <tr>
          <th [attr.data-col]="'ID'">ID</th><th [attr.data-col]="'Cliente'">Cliente</th>
          <th [attr.data-col]="'Monto'">Monto</th><th [attr.data-col]="'Estado'">Estado</th>
          <th [attr.data-col]="'Fecha'">Fecha</th><th [attr.data-col]="'Acciones'">Acciones</th>
        </tr>
      </thead>
      <tbody>
        @for (row of rows; track row['id']) {
          <tr [attr.data-row]="row['id']">
            <td>{{ row['id'] }}</td><td>{{ row['cliente'] }}</td><td>{{ row['monto'] }}</td>
            <td>{{ row['estado'] }}</td><td>{{ row['fecha'] }}</td>
            <td>
              @if (row['estado'] === 'pendiente') {
                <button type="button" data-action="confirmar" (click)="action.emit({ id: 'confirmar', values: row })">Confirmar</button>
              }
            </td>
          </tr>
        }
      </tbody>
    </table>
  \`,
})
export default class ListadoScreen {
  @Input() rows: Array<Record<string, unknown>> = [];
  @Input() options: Record<string, Array<{ value: unknown; label: string }>> = {};
  @Output() action = new EventEmitter<{ id: string; values: Record<string, unknown> }>();
  estado = signal('');
}
`;

const ALTA = `import { Component, EventEmitter, Input, Output, signal } from '@angular/core';

@Component({
  selector: 'app-alta',
  template: \`
    <form>
      <div class="form-row">
        <label for="cliente">Cliente</label>
        <select id="cliente" data-field="cliente" (change)="cliente.set($any($event.target).value)">
          <option value="">—</option>
          @for (c of options['clientes'] ?? []; track c.value) {
            <option [value]="c.value">{{ c.label }}</option>
          }
        </select>
      </div>
      <div class="form-row">
        <label for="monto">Monto</label>
        <input id="monto" type="number" data-field="monto" (input)="monto.set($any($event.target).value)" />
        @if (error()) { <span class="error" data-error="monto">{{ error() }}</span> }
      </div>
      <button type="button" data-action="crear" (click)="crear()">Crear pedido</button>
    </form>
  \`,
})
export default class AltaScreen {
  @Input() options: Record<string, Array<{ value: unknown; label: string }>> = {};
  @Output() action = new EventEmitter<{ id: string; values: Record<string, unknown> }>();
  cliente = signal('');
  monto = signal('');
  error = signal('');
  crear(): void {
    const monto = Number(this.monto());
    if (!(monto > 0)) { this.error.set('El monto debe ser mayor que 0.'); return; }
    this.error.set('');
    this.action.emit({ id: 'crear', values: { cliente: this.cliente(), monto: this.monto() } });
  }
}
`;

// ---------------------------------------------------------------------------
// 3) Build de la SPA ensamblada con el toolchain real de la consola (zoneless).
// ---------------------------------------------------------------------------
const DIR = '/tmp/cak-ng-chain';
rmSync(DIR, { recursive: true, force: true });
mkdirSync(DIR, { recursive: true });
for (const f of buildAngularSpaProject({ listado: LISTADO, alta: ALTA })) {
  const p = join(DIR, f.path);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, f.content);
}
writeFileSync(join(DIR, 'package.json'), JSON.stringify({ name: 'cak-angular-chain', version: '0.0.0' }));
symlinkSync('/workspace/console/node_modules', join(DIR, 'node_modules'));

console.log('== 3) ng build (SPA ensamblada: 2 pantallas + routing) ==');
try {
  execFileSync('/workspace/console/node_modules/.bin/ng', ['build'], { cwd: DIR, stdio: 'inherit' });
} catch {
  console.log('\nSPA ANGULAR: la app ensamblada NO compila con ng build. Encadenado no alcanzado.');
  process.exit(1);
}

// ---------------------------------------------------------------------------
// 4) Backend que LEE el Postgres migrado + sirve la SPA (mismo origen, /api).
//    La autoridad de dominio (monto > 0, email en el alta) vive acá; los DATOS
//    son los migrados, no un seed. node-postgres contra el schema destino.
// ---------------------------------------------------------------------------
const pool = new Pool({ connectionString: OWNER_URL, max: 4 });
const T = (t) => `"${SCHEMA}"."${t}"`;
const emails = [];

const ROOT = join(DIR, 'dist/browser');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json', '.ico': 'image/x-icon' };
async function body(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}
const fechaStr = (v) => {
  if (v == null) return '';
  const d = v instanceof Date ? v : new Date(String(v));
  if (Number.isNaN(d.getTime())) return String(v);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

const server = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const send = (code, obj) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(obj)); };
  try {
    if (u.pathname === '/api/clientes') {
      const { rows } = await pool.query(`SELECT id, nombre, email FROM ${T('pedidos_cliente')} ORDER BY id`);
      return send(200, rows);
    }
    if (u.pathname === '/api/pedidos' && req.method === 'GET') {
      const estado = u.searchParams.get('estado') ?? '';
      const base = `SELECT p.id, c.nombre AS cliente, p.monto, p.estado, p.fecha_creacion AS fecha
                    FROM ${T('pedidos_pedido')} p JOIN ${T('pedidos_cliente')} c ON c.id = p.cliente_id`;
      const sql = estado ? `${base} WHERE p.estado = $1 ORDER BY p.id` : `${base} ORDER BY p.id`;
      const { rows } = await pool.query(sql, estado ? [estado] : []);
      return send(200, rows.map((r) => ({ id: r.id, cliente: r.cliente, monto: String(r.monto), estado: r.estado, fecha: fechaStr(r.fecha) })));
    }
    if (u.pathname === '/api/pedidos' && req.method === 'POST') {
      const b = await body(req);
      const monto = Number(b.monto);
      if (!(monto > 0)) return send(400, { error: 'monto<=0' }); // autoridad de dominio
      const idRow = (await pool.query(`SELECT COALESCE(MAX(id), 0) + 1 AS id FROM ${T('pedidos_pedido')}`)).rows[0];
      const id = Number(idRow.id);
      await pool.query(
        `INSERT INTO ${T('pedidos_pedido')} (id, cliente_id, monto, estado, fecha_creacion) VALUES ($1, $2, $3, 'pendiente', now())`,
        [id, Number(b.cliente), monto.toFixed(2)],
      );
      const c = (await pool.query(`SELECT email FROM ${T('pedidos_cliente')} WHERE id = $1`, [Number(b.cliente)])).rows[0];
      emails.push({ to: c ? c.email : null, asunto: `Pedido ${id} recibido` }); // borde email
      return send(201, { id });
    }
    const mConfirm = u.pathname.match(/^\/api\/pedidos\/(\d+)\/confirmar$/);
    if (mConfirm && req.method === 'POST') {
      await pool.query(`UPDATE ${T('pedidos_pedido')} SET estado = 'confirmado' WHERE id = $1 AND estado = 'pendiente'`, [Number(mConfirm[1])]);
      return send(200, { ok: true });
    }
    if (u.pathname === '/api/_emails') return send(200, emails);

    // estático de la SPA
    const rel = (u.pathname === '/' ? '/index.html' : u.pathname);
    const file = join(ROOT, rel);
    if (!existsSync(file)) { res.statusCode = 200; res.setHeader('content-type', 'text/html'); res.end(readFileSync(join(ROOT, 'index.html'))); return; }
    const ext = rel.slice(rel.lastIndexOf('.'));
    res.setHeader('content-type', MIME[ext] ?? 'application/octet-stream');
    res.end(readFileSync(file));
  } catch (e) {
    send(500, { error: String(e && e.message ? e.message : e) });
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

// ---------------------------------------------------------------------------
// 5) V3 de FLUJO: manejar la SPA ensamblada por los 3 flujos canónicos, SOBRE los
//    datos migrados. Incluye V3 de pantalla (oráculo compartido) + contraprueba.
// ---------------------------------------------------------------------------
const LISTADO_HTML = `{% extends "pedidos/base.html" %}{% block content %}
<form method="get"><label for="estado">Estado:</label>
<select id="estado" name="estado"><option value="">Todos</option><option value="pendiente">Pendiente</option><option value="confirmado">Confirmado</option></select>
<button type="submit">Filtrar</button></form>
<table><thead><tr><th>ID</th><th>Cliente</th><th>Monto</th><th>Estado</th><th>Fecha</th><th>Acciones</th></tr></thead>
<tbody>{% for pedido in pedidos %}<tr><td>{{ pedido.id }}</td><td><form method="post" action="x"><button type="submit">Confirmar</button></form></td></tr>{% endfor %}</tbody></table>
{% endblock %}`;
const oracle = parseDjangoTemplate(LISTADO_HTML);

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const checks = [];
checks.push(['V2 datos (MySQL origen ↔ PG destino migrado)', v2.ok]);
checks.push(['V2 contraprueba (fila adulterada) → failed', !v2Teeth.ok]);
let listadoRender;
try {
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(`${base}/`, { waitUntil: 'load' });

  // Flujo 1 — Listado (lectura): los N pedidos MIGRADOS.
  await page.waitForFunction((n) => document.querySelectorAll('[data-row]').length === n, nPedidos, { timeout: 20000 });
  checks.push([`listado muestra ${nPedidos} pedidos migrados`, true]);

  // V3 de pantalla sobre el listado ensamblado (oráculo compartido).
  listadoRender = await page.evaluate(DOM_PROBE_SCRIPT);
  const screen = screenMatches(oracle, listadoRender);
  checks.push(['V3 pantalla listado (screenMatches)', screen.verdict === 'passed']);
  if (screen.verdict !== 'passed') console.log('  mismatches:', screen.mismatches.slice(0, 6).join(' | '));

  // Flujo 1b — filtro por estado: pendiente -> N pendientes migrados.
  await page.selectOption('[data-field="estado"]', 'pendiente');
  await page.click('[data-action="filtrar"]');
  await page.waitForFunction((n) => document.querySelectorAll('[data-row]').length === n, nPendientes, { timeout: 10000 });
  checks.push([`filtro pendiente -> ${nPendientes} filas`, true]);

  // Navegar a «Nuevo pedido».
  await page.click('[data-nav="nuevo"]');
  await page.waitForFunction('!!document.querySelector("[data-page=\\"alta\\"] [data-field=\\"cliente\\"]")', { timeout: 10000 });
  const opts = await page.$$eval('[data-field="cliente"] option', (os) => os.filter((o) => o.value).length);
  checks.push([`alta: select con ${nClientes} clientes migrados`, opts === nClientes]);

  // Flujo 2 — alta con validación: monto <= 0 -> error, sin crear.
  await page.fill('[data-field="monto"]', '0');
  await page.click('[data-action="crear"]');
  await page.waitForSelector('[data-error="monto"]', { timeout: 5000 });
  const stillAlta = await page.$('[data-page="alta"]');
  checks.push(['alta inválida (monto 0) -> error y no navega', Boolean(stillAlta)]);

  // Flujo 2b — alta válida: persiste en el Postgres migrado y vuelve al listado con N+1.
  await page.selectOption('[data-field="cliente"]', '1'); // Ada (id 1)
  await page.fill('[data-field="monto"]', '777');
  await page.click('[data-action="crear"]');
  await page.waitForFunction((n) => document.querySelectorAll('[data-row]').length === n, nPedidos + 1, { timeout: 10000 });
  checks.push([`alta válida -> listado con ${nPedidos + 1} filas (pedido nuevo persistido)`, true]);

  // Flujo 3 — confirmar el pedido nuevo: pendiente -> confirmado (persistido).
  const nuevo = page.locator('[data-row]').last();
  const nuevoId = await nuevo.getAttribute('data-row');
  await nuevo.locator('[data-action="confirmar"]').click();
  await page.waitForFunction((id) => {
    const tr = document.querySelector('[data-row="' + id + '"]');
    return tr && /confirmado/.test(tr.children[3].textContent || '');
  }, nuevoId, { timeout: 10000 });
  checks.push(['confirmar nuevo pedido -> confirmado (persistido)', true]);

  // Flujo 3b (borde) — el alta envió el email de confirmación al cliente migrado.
  const sent = await page.evaluate(() => fetch('/api/_emails').then((r) => r.json()));
  checks.push([`borde email: 1 confirmación a ${cliente1Email}`, sent.length === 1 && sent[0].to === cliente1Email]);

  checks.push(['sin errores de runtime en la SPA', errs.length === 0]);
  if (errs.length) console.log('  pageerror:', errs.slice(0, 3).join(' | '));
  await page.close();
} finally {
  await browser.close();
  server.close();
  // Limpieza: el schema destino es efímero (aislado); se recrea en cada corrida.
  await pool.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`).catch(() => {});
  await pool.end();
}

// Contraprueba de pantalla: el mismo oráculo sobre un render sin la acción filtrar -> failed.
const counter = screenMatches(oracle, { ...listadoRender, actions: listadoRender.actions.filter((a) => a.id !== 'filtrar') });
checks.push(['contraprueba pantalla (sin filtrar) -> V3 failed', counter.verdict === 'failed']);

console.log('\n== encadenado: V2 (datos) + V3 (flujos) sobre DATOS MIGRADOS ==');
for (const [name, ok] of checks) console.log(`  ${ok ? 'OK ' : 'XX '} ${name}`);
const allOk = checks.every(([, ok]) => ok);
console.log('\n== result ==');
console.log(allOk
  ? 'HOM ENCADENADO OK: la app origen (Seam/JSF + MySQL §3.4) se MIGRÓ de verdad por el motor a un PostgreSQL destino; el backend de la app destino LEYÓ esos datos migrados (no el seed) y la SPA Angular ensamblada corrió sobre ellos, verificada por V2 (datos, dos lecturas vivas) y V3 (los 3 flujos canónicos). Las tres capas —migración de datos, backend destino y SPA ensamblada— encadenadas en un único flujo.'
  : 'HOM ENCADENADO: no pasó (ver arriba).');
process.exit(allOk ? 0 : 1);
