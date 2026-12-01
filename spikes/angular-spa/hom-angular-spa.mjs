// HOM-001 — SPA Angular ENSAMBLADA, driveada de punta a punta por V3 (flujo).
//
// Compone DOS pantallas migradas de «Pedidos» (listado + alta) en UNA aplicación
// Angular ruteada, cableada a un backend §3.4, y la maneja por los TRES flujos
// canónicos (§3.2): listado + filtro, alta + validación + creación, y el borde
// del email. Build con el toolchain real de la consola (@angular/build:application,
// zoneless) y render real en Chromium (Playwright). Es el análogo del full-live
// Node, del lado del frente: el scaffold determinista ensambla; las pantallas son
// las unidades presentacionales (acá known-good que honran el contrato de
// ensamblado; la generación per-pantalla por el LLM está cerrada en
// hom-angular-v3-live). Más una contraprueba (quitar una acción → V3 failed).
import { buildAngularSpaProject } from '/workspace/core/dist/modules/equivalence/angular-spa-render.js';
import { DOM_PROBE_SCRIPT } from '/workspace/core/dist/modules/equivalence/screen-render.js';
import { screenMatches } from '/workspace/core/dist/modules/equivalence/screen-equivalence.service.js';
import { parseDjangoTemplate } from '/workspace/core/dist/modules/analysis/django-template.js';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const { chromium } = createRequire('/workspace/console/package.json')('playwright');

// ---------------------------------------------------------------------------
// Las DOS pantallas migradas, honrando el CONTRATO DE ENSAMBLADO: standalone,
// default export, selector fijo (app-listado / app-alta), @Input() rows/options,
// @Output() action. Mismos ganchos data-* que el oráculo compartido. Control de
// flujo nativo (@for/@if, Angular 22, sin CommonModule).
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
// Scaffold + build con el toolchain real de la consola.
// ---------------------------------------------------------------------------
const DIR = '/tmp/cak-ng-spa';
rmSync(DIR, { recursive: true, force: true });
mkdirSync(DIR, { recursive: true });
for (const f of buildAngularSpaProject({ listado: LISTADO, alta: ALTA })) {
  const p = join(DIR, f.path);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, f.content);
}
writeFileSync(join(DIR, 'package.json'), JSON.stringify({ name: 'cak-angular-spa', version: '0.0.0' }));
symlinkSync('/workspace/console/node_modules', join(DIR, 'node_modules'));

console.log('== ng build (SPA ensamblada: 2 pantallas + routing) ==');
try {
  execFileSync('/workspace/console/node_modules/.bin/ng', ['build'], { cwd: DIR, stdio: 'inherit' });
} catch {
  console.log('\nSPA ANGULAR: la app ensamblada NO compila con ng build. V3 no alcanzado.');
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Backend §3.4 en proceso + servidor estático de la SPA (mismo origen; /api).
// ---------------------------------------------------------------------------
const clientes = [
  { id: 1, nombre: 'Ada Lovelace', email: 'ada@example.com' },
  { id: 2, nombre: 'Alan Turing', email: 'alan@example.com' },
  { id: 3, nombre: 'Grace Hopper', email: 'grace@example.com' },
  { id: 4, nombre: 'Edsger Dijkstra', email: 'edsger@example.com' },
];
let pedidos = [
  { id: 1, cliente_id: 1, monto: '1250.00', estado: 'confirmado', fecha: '2026-01-15 10:30' },
  { id: 2, cliente_id: 2, monto: '890.50', estado: 'pendiente', fecha: '2026-01-16 09:15' },
  { id: 3, cliente_id: 1, monto: '4300.00', estado: 'pendiente', fecha: '2026-01-18 14:05' },
  { id: 4, cliente_id: 3, monto: '275.75', estado: 'confirmado', fecha: '2026-01-20 11:40' },
  { id: 5, cliente_id: 4, monto: '15990.00', estado: 'pendiente', fecha: '2026-02-02 16:20' },
  { id: 6, cliente_id: 2, monto: '60.00', estado: 'confirmado', fecha: '2026-02-05 08:00' },
];
const emails = []; // el borde externo: cada alta envía la confirmación al cliente.
const nombre = (id) => clientes.find((c) => c.id === Number(id))?.nombre ?? '';
const view = (p) => ({ id: p.id, cliente: nombre(p.cliente_id), monto: p.monto, estado: p.estado, fecha: p.fecha });

const ROOT = join(DIR, 'dist/browser');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json', '.ico': 'image/x-icon' };

async function body(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

const server = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const send = (code, obj) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(obj)); };

  if (u.pathname === '/api/clientes') return send(200, clientes);
  if (u.pathname === '/api/pedidos' && req.method === 'GET') {
    const estado = u.searchParams.get('estado') ?? '';
    return send(200, pedidos.filter((p) => !estado || p.estado === estado).map(view));
  }
  if (u.pathname === '/api/pedidos' && req.method === 'POST') {
    const b = await body(req);
    const monto = Number(b.monto);
    if (!(monto > 0)) return send(400, { error: 'monto<=0' }); // validación del dominio (autoridad)
    const id = Math.max(...pedidos.map((p) => p.id)) + 1;
    pedidos.push({ id, cliente_id: Number(b.cliente), monto: Number(monto).toFixed(2), estado: 'pendiente', fecha: '2026-03-01 12:00' });
    emails.push({ to: clientes.find((c) => c.id === Number(b.cliente))?.email, asunto: `Pedido ${id} recibido` }); // borde email
    return send(201, { id });
  }
  const mConfirm = u.pathname.match(/^\/api\/pedidos\/(\d+)\/confirmar$/);
  if (mConfirm && req.method === 'POST') {
    const p = pedidos.find((x) => x.id === Number(mConfirm[1]));
    if (p && p.estado === 'pendiente') p.estado = 'confirmado';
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
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

// ---------------------------------------------------------------------------
// V3 de FLUJO: manejar la SPA ensamblada por los 3 flujos canónicos.
// ---------------------------------------------------------------------------
// Oráculo de pantalla (listado): el contrato observable del template Django real.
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
let listadoRender;
try {
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(`${base}/`, { waitUntil: 'load' });

  // Flujo 1 — Listado (lectura): 6 pedidos.
  await page.waitForFunction('document.querySelectorAll("[data-row]").length === 6', { timeout: 20000 });
  checks.push(['listado muestra 6 pedidos', true]);

  // V3 de pantalla sobre el listado ensamblado (oráculo compartido).
  listadoRender = await page.evaluate(DOM_PROBE_SCRIPT);
  const screen = screenMatches(oracle, listadoRender);
  checks.push(['V3 pantalla listado (screenMatches)', screen.verdict === 'passed']);
  if (screen.verdict !== 'passed') console.log('  mismatches:', screen.mismatches.slice(0, 6).join(' | '));

  // Flujo 1b — filtro por estado: pendiente -> 3 filas.
  await page.selectOption('[data-field="estado"]', 'pendiente');
  await page.click('[data-action="filtrar"]');
  await page.waitForFunction('document.querySelectorAll("[data-row]").length === 3', { timeout: 10000 });
  checks.push(['filtro pendiente -> 3 filas', true]);

  // Navegar a «Nuevo pedido».
  await page.click('[data-nav="nuevo"]');
  await page.waitForFunction('!!document.querySelector("[data-page=\\"alta\\"] [data-field=\\"cliente\\"]")', { timeout: 10000 });
  const opts = await page.$$eval('[data-field="cliente"] option', (os) => os.filter((o) => o.value).length);
  checks.push(['alta: select con 4 clientes', opts === 4]);

  // Flujo 2 — alta con validación: monto <= 0 -> error, sin crear.
  await page.fill('[data-field="monto"]', '0');
  await page.click('[data-action="crear"]');
  await page.waitForSelector('[data-error="monto"]', { timeout: 5000 });
  const stillAlta = await page.$('[data-page="alta"]');
  checks.push(['alta inválida (monto 0) -> error y no navega', Boolean(stillAlta)]);

  // Flujo 2b — alta válida: crea y vuelve al listado con 7 filas.
  await page.selectOption('[data-field="cliente"]', '1'); // Ada
  await page.fill('[data-field="monto"]', '777');
  await page.click('[data-action="crear"]');
  await page.waitForFunction('document.querySelectorAll("[data-row]").length === 7', { timeout: 10000 });
  checks.push(['alta válida -> listado con 7 filas (pedido nuevo)', true]);

  // Flujo 3 (borde) — el alta envió el email de confirmación.
  const sent = await page.evaluate(() => fetch('/api/_emails').then((r) => r.json()));
  checks.push(['borde email: 1 confirmación a ada@example.com', sent.length === 1 && sent[0].to === 'ada@example.com']);

  checks.push(['sin errores de runtime en la SPA', errs.length === 0]);
  if (errs.length) console.log('  pageerror:', errs.slice(0, 3).join(' | '));
  await page.close();
} finally {
  await browser.close();
  server.close();
}

// Contraprueba de pantalla: el mismo oráculo sobre un render sin la acción filtrar -> failed.
const counter = screenMatches(oracle, { ...listadoRender, actions: listadoRender.actions.filter((a) => a.id !== 'filtrar') });
checks.push(['contraprueba (sin filtrar) -> V3 failed', counter.verdict === 'failed']);

console.log('\n== flujos V3 sobre la SPA ensamblada ==');
for (const [name, ok] of checks) console.log(`  ${ok ? 'OK ' : 'XX '} ${name}`);
const allOk = checks.every(([, ok]) => ok);
console.log('\n== result ==');
console.log(allOk
  ? 'HOM-001 SPA ANGULAR OK: dos pantallas migradas de «Pedidos» (listado + alta) ensambladas en UNA app Angular ruteada (zoneless, build fiel a prod), cableada a un backend §3.4, y manejada por los TRES flujos canónicos (listado+filtro, alta+validación+creación, borde email) con V3 — incluida la V3 de pantalla por el oráculo compartido y su contraprueba. El scaffold determinista ensambla; las pantallas honran el contrato de ensamblado.'
  : 'HOM-001 SPA ANGULAR: no pasó (ver arriba).');
process.exit(allOk ? 0 : 1);
