// Spike (HOM-001 it.4b-ii): the FULL Angular V3 screen path, end-to-end, without
// the LLM. A known-good migrated «listado» Angular component is built with the
// console's own toolchain (@angular/build:application), the bundle is served and
// rendered in an isolated Chromium (Playwright), the SAME shared DOM probe reads
// the data-* hooks, and the SAME shared oracle (screenMatches) compares the
// render against the REAL Django template's observable contract. Proves option A
// (production-faithful Angular build) for V3, so the live LLM path only swaps the
// component source. Plus a contraprueba (drop an action → V3 failed).
import { buildAngularScreenProject } from '/workspace/core/dist/modules/equivalence/angular-render.js';
import { DOM_PROBE_SCRIPT } from '/workspace/core/dist/modules/equivalence/screen-render.js';
import { screenMatches } from '/workspace/core/dist/modules/equivalence/screen-equivalence.service.js';
import { parseDjangoTemplate } from '/workspace/core/dist/modules/analysis/django-template.js';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const { chromium } = createRequire('/workspace/console/package.json')('playwright');

const DIR = '/tmp/cak-ng-v3';
rmSync(DIR, { recursive: true, force: true });
mkdirSync(DIR, { recursive: true });

// The oracle: the REAL Django «listado» template's observable contract.
const LISTADO_HTML = `{% extends "pedidos/base.html" %}
{% block content %}
<div class="card">
  <form method="get" class="toolbar">
    <label for="estado">Estado:</label>
    <select id="estado" name="estado">
      <option value="">Todos</option>
      <option value="pendiente">Pendiente</option>
      <option value="confirmado">Confirmado</option>
    </select>
    <button type="submit" class="btn">Filtrar</button>
  </form>
  <table>
    <thead><tr><th>ID</th><th>Cliente</th><th>Monto</th><th>Estado</th><th>Fecha</th><th>Acciones</th></tr></thead>
    <tbody>
      {% for pedido in pedidos %}
      <tr><td>{{ pedido.id }}</td>
        <td><form method="post" action="x"><button type="submit">Confirmar</button></form></td>
      </tr>
      {% endfor %}
    </tbody>
  </table>
</div>
{% endblock %}`;
const oracle = parseDjangoTemplate(LISTADO_HTML);
console.log('origen (Django template) ->', oracle.fields.length, 'campos,', oracle.actions.length, 'acciones:', oracle.actions.map((a) => a.id).join(','), '| tabla cols:', oracle.tables[0]?.columns.length);

// A known-good migrated «listado» Angular component matching that contract:
// standalone, default export, data-* hooks, the four inputs, the static estado
// select, a Filtrar action, a 6-column table over `rows`, and a per-row Confirmar.
const COMPONENT = `import { CommonModule } from '@angular/common';
import { Component, Input } from '@angular/core';

@Component({
  standalone: true,
  imports: [CommonModule],
  template: \`
    <form>
      <label for="estado">Estado:</label>
      <select id="estado" data-field="estado" (change)="onInput('estado', $event)">
        <option value="">Todos</option>
        <option value="pendiente">Pendiente</option>
        <option value="confirmado">Confirmado</option>
      </select>
      <button type="button" data-action="filtrar" (click)="onAction && onAction('filtrar', values)">Filtrar</button>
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
        <tr *ngFor="let row of rows">
          <td>{{ row['id'] }}</td><td>{{ row['cliente'] }}</td><td>{{ row['monto'] }}</td>
          <td>{{ row['estado'] }}</td><td>{{ row['fecha'] }}</td>
          <td><button type="button" data-action="confirmar" (click)="onAction && onAction('confirmar', row)">Confirmar</button></td>
        </tr>
      </tbody>
    </table>
  \`,
})
export default class ListadoScreen {
  @Input() initial: Record<string, unknown> = {};
  @Input() rows: Array<Record<string, unknown>> = [];
  @Input() options: Record<string, Array<{ value: unknown; label: string }>> = {};
  @Input() onAction?: (actionId: string, values: Record<string, unknown>) => void;
  values: Record<string, unknown> = {};
  onInput(id: string, e: Event): void { this.values[id] = (e.target as HTMLSelectElement).value; }
}
`;

for (const f of buildAngularScreenProject(COMPONENT)) {
  const p = join(DIR, f.path);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, f.content);
}
writeFileSync(join(DIR, 'package.json'), JSON.stringify({ name: 'cak-angular-screen', version: '0.0.0' }));
symlinkSync('/workspace/console/node_modules', join(DIR, 'node_modules'));

console.log('== ng build ==');
execFileSync('/workspace/console/node_modules/.bin/ng', ['build'], { cwd: DIR, stdio: 'inherit' });

// Serve the built bundle (module scripts need correct JS mime; file:// won't do).
const ROOT = join(DIR, 'dist/browser');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.map': 'application/json', '.ico': 'image/x-icon' };
const server = createServer((req, res) => {
  const rel = (req.url === '/' ? '/index.html' : req.url).split('?')[0];
  const file = join(ROOT, rel);
  if (!existsSync(file)) { res.statusCode = 404; res.end('nf'); return; }
  const ext = rel.slice(rel.lastIndexOf('.'));
  res.setHeader('content-type', MIME[ext] ?? 'application/octet-stream');
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/index.html`;

// Render in Chromium + probe the DOM (the real V3), with rows so the per-row
// Confirmar action renders.
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
let rendered;
try {
  const page = await browser.newPage();
  await page.addInitScript(() => { window.__CAK_PROPS__ = { rows: [{ id: 1, cliente: 'Ada', monto: '1250.00', estado: 'confirmado', fecha: '2026-01-15' }], options: {} }; });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction('window.__screenRendered === true || window.__screenError', { timeout: 20000 }).catch(() => {});
  rendered = await page.evaluate(DOM_PROBE_SCRIPT);
  await page.close();
} finally {
  await browser.close();
  server.close();
}

console.log('renderizado (Angular) ->', rendered.fields.length, 'campos,', rendered.actions.length, 'acciones,', rendered.tables.length, 'tablas');
if (rendered.error) console.log('error de render:', String(rendered.error).slice(0, 400));

const result = screenMatches(oracle, rendered);
console.log('V3 ->', result.verdict);
if (result.verdict !== 'passed') console.log('mismatches:', result.mismatches.slice(0, 8).join(' | '));

// Contraprueba: el mismo oraculo sobre un render al que le falta la accion filtrar -> failed.
const divergent = { ...rendered, actions: rendered.actions.filter((a) => a.id !== 'filtrar') };
const counter = screenMatches(oracle, divergent);
console.log('contraprueba (sin accion filtrar) -> V3', counter.verdict, '|', counter.mismatches[0] ?? '');

const ok = result.verdict === 'passed' && counter.verdict === 'failed';
console.log('== result ==');
console.log(ok
  ? 'ANGULAR V3 OK: el componente Angular migrado se buildeo con el toolchain real de la consola, se renderizo en Chromium, y la V3 (oraculo compartido) confirmo el contrato observable del template Django — y atrapa la divergencia. Build fiel a prod.'
  : 'ANGULAR V3 FALLO');
process.exit(ok ? 0 : 1);
