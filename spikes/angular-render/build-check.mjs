// Spike (HOM-001 it.4b-ii, de-risk): build a known-good migrated Angular «listado»
// screen with the SAME toolchain the console uses (@angular/build:application,
// esbuild+AOT), via the pure scaffolder, and assert it produces a browser bundle.
// Proves option A (production-faithful Angular build) before wiring the live render.
import { buildAngularScreenProject } from '/workspace/core/dist/modules/equivalence/angular-render.js';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const DIR = '/tmp/cak-ng-check';
rmSync(DIR, { recursive: true, force: true });
mkdirSync(DIR, { recursive: true });

// A known-good «listado» component matching the Angular screen profile contract:
// standalone, default export, data-* hooks, the four inputs, a 6-column table over
// `rows`, the static `estado` select, and a Filtrar action.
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
          <th [attr.data-col]="'ID'">ID</th>
          <th [attr.data-col]="'Cliente'">Cliente</th>
          <th [attr.data-col]="'Monto'">Monto</th>
          <th [attr.data-col]="'Estado'">Estado</th>
          <th [attr.data-col]="'Fecha'">Fecha</th>
          <th [attr.data-col]="'Acciones'">Acciones</th>
        </tr>
      </thead>
      <tbody>
        <tr *ngFor="let row of rows">
          <td>{{ row['id'] }}</td>
          <td>{{ row['cliente'] }}</td>
          <td>{{ row['monto'] }}</td>
          <td>{{ row['estado'] }}</td>
          <td>{{ row['fecha'] }}</td>
          <td></td>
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
  onInput(id: string, e: Event): void {
    this.values[id] = (e.target as HTMLSelectElement).value;
  }
}
`;

for (const f of buildAngularScreenProject(COMPONENT)) {
  const p = `${DIR}/${f.path}`;
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, f.content);
}
writeFileSync(`${DIR}/package.json`, JSON.stringify({ name: 'cak-angular-screen', version: '0.0.0' }, null, 2));
// Resolve the Angular toolchain from the console's installed deps (no reinstall).
symlinkSync('/workspace/console/node_modules', `${DIR}/node_modules`);

console.log('== ng build ==');
execFileSync('/workspace/console/node_modules/.bin/ng', ['build'], { cwd: DIR, stdio: 'inherit' });

const out = `${DIR}/dist/browser`;
const bundle = existsSync(out) ? readdirSync(out) : [];
const ok = bundle.includes('index.html') && bundle.some((f) => /^main.*\.js$/.test(f));
console.log('== result ==');
console.log('dist/browser:', bundle.join(', ') || '(empty)');
console.log(ok ? 'BUILD OK — the migrated Angular screen built with @angular/build:application' : 'BUILD FAILED — no bundle');
process.exit(ok ? 0 : 1);
