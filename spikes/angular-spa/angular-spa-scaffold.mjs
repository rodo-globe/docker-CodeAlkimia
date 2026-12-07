// Scaffold de la SPA Angular ensamblada de la app de referencia «Pedidos» (HOM-001).
// Vive con los spikes de homologación (hom-angular-spa, hom-chain) y no en el core:
// el producto no contiene conocimiento de una aplicación de referencia. Compone dos
// pantallas migradas (listado + alta), que honran el contrato de ensamblado
// (componente standalone con export default, selectores `app-listado` / `app-alta`,
// `@Input() rows` / `@Input() options`, `@Output() action`), en una app ruteada y
// cableada a `/api/*`. La configuración de build es la del render de pantalla del core.
import { ANGULAR_JSON, TSCONFIG, TSCONFIG_APP } from '/workspace/core/dist/modules/equivalence/angular-render.js';
const INDEX_HTML = `<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><title>pedidos-spa</title><base href="/"></head>
<body><app-root></app-root></body>
</html>
`;

const MAIN_TS = `import { bootstrapApplication } from '@angular/platform-browser';
import { provideRouter, withHashLocation } from '@angular/router';
import App from './app';
import { routes } from './app.routes';

const w = window as unknown as Record<string, unknown>;
bootstrapApplication(App, { providers: [provideRouter(routes, withHashLocation())] })
  .then(() => { w['__spaReady'] = true; })
  .catch((e: unknown) => { w['__spaError'] = String((e as Error)?.stack ?? e); });
`;

const APP_TS = `import { Component } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterOutlet],
  template: \`
    <nav data-app="pedidos">
      <a routerLink="/" data-nav="listado">Listado</a>
      <a routerLink="/nuevo" data-nav="nuevo">Nuevo pedido</a>
    </nav>
    <main><router-outlet></router-outlet></main>
  \`,
})
export default class App {}
`;

const ROUTES_TS = `import { Routes } from '@angular/router';
import ListadoPage from './pages/listado-page';
import AltaPage from './pages/alta-page';

export const routes: Routes = [
  { path: '', component: ListadoPage },
  { path: 'nuevo', component: AltaPage },
];
`;

// A tiny fetch client to the assembled backend (served under /api by the spike).
const API_TS = `const BASE = '/api';

export interface Cliente { id: number; nombre: string; email: string; }
export type Row = Record<string, unknown>;

export async function getPedidos(estado: string): Promise<Row[]> {
  const q = estado ? '?estado=' + encodeURIComponent(estado) : '';
  const r = await fetch(BASE + '/pedidos' + q);
  return (await r.json()) as Row[];
}
export async function getClientes(): Promise<Cliente[]> {
  const r = await fetch(BASE + '/clientes');
  return (await r.json()) as Cliente[];
}
export async function crearPedido(cliente: number, monto: string): Promise<{ ok: boolean }> {
  const r = await fetch(BASE + '/pedidos', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ cliente, monto }),
  });
  return { ok: r.ok };
}
export async function confirmarPedido(id: number): Promise<void> {
  await fetch(BASE + '/pedidos/' + id + '/confirmar', { method: 'POST' });
}
`;

// Listado page: fetches the pedidos, hosts the migrated «listado» screen, and
// wires its actions (filtrar → refetch; confirmar → POST + refetch). Signals so
// the zoneless app re-renders when the data resolves.
const LISTADO_PAGE_TS = `import { Component, signal } from '@angular/core';
import Listado from '../screens/listado';
import { confirmarPedido, getPedidos, type Row } from '../api';

@Component({
  selector: 'app-listado-page',
  imports: [Listado],
  template: \`<section data-page="listado"><app-listado [rows]="rows()" [options]="{}" (action)="onAction($event)"></app-listado></section>\`,
})
export default class ListadoPage {
  rows = signal<Row[]>([]);
  constructor() { void this.load(''); }
  async load(estado: string): Promise<void> {
    this.rows.set(await getPedidos(estado));
    (window as unknown as Record<string, unknown>)['__listadoReady'] = true;
  }
  async onAction(e: { id: string; values: Record<string, unknown> }): Promise<void> {
    if (e.id === 'filtrar') { await this.load(String(e.values?.['estado'] ?? '')); }
    else if (e.id === 'confirmar') { await confirmarPedido(Number(e.values?.['id'])); await this.load(''); }
  }
}
`;

// Alta page: fetches the clientes for the select, hosts the migrated «alta»
// screen, and on a valid 'crear' navigates back to the listado.
const ALTA_PAGE_TS = `import { Component, signal } from '@angular/core';
import { Router } from '@angular/router';
import Alta from '../screens/alta';
import { crearPedido, getClientes } from '../api';

@Component({
  selector: 'app-alta-page',
  imports: [Alta],
  template: \`<section data-page="alta"><app-alta [options]="{ clientes: clientes() }" (action)="onAction($event)"></app-alta></section>\`,
})
export default class AltaPage {
  clientes = signal<{ value: unknown; label: string }[]>([]);
  constructor(private readonly router: Router) { void this.load(); }
  async load(): Promise<void> {
    const cs = await getClientes();
    this.clientes.set(cs.map((c) => ({ value: c.id, label: c.nombre })));
    (window as unknown as Record<string, unknown>)['__altaReady'] = true;
  }
  async onAction(e: { id: string; values: Record<string, unknown> }): Promise<void> {
    if (e.id !== 'crear') return;
    const res = await crearPedido(Number(e.values?.['cliente']), String(e.values?.['monto']));
    if (res.ok) { await this.router.navigateByUrl('/'); }
  }
}
`;

/**
 * Scaffolds the Angular SPA that composes the two migrated screens into a routed,
 * backend-wired application. `screens.listado`/`screens.alta` are the migrated
 * component sources (DATA, default exports honoring the assembly contract).
 * Returns the file set; writing it, `ng build`, serving it with the backend and
 * driving the flow V3 belong to the spike.
 */
export function buildAngularSpaProject(screens) {
  return [
    { path: 'src/screens/listado.ts', content: screens.listado },
    { path: 'src/screens/alta.ts', content: screens.alta },
    { path: 'src/pages/listado-page.ts', content: LISTADO_PAGE_TS },
    { path: 'src/pages/alta-page.ts', content: ALTA_PAGE_TS },
    { path: 'src/api.ts', content: API_TS },
    { path: 'src/app.ts', content: APP_TS },
    { path: 'src/app.routes.ts', content: ROUTES_TS },
    { path: 'src/main.ts', content: MAIN_TS },
    { path: 'src/index.html', content: INDEX_HTML },
    { path: 'angular.json', content: ANGULAR_JSON },
    { path: 'tsconfig.json', content: TSCONFIG },
    { path: 'tsconfig.app.json', content: TSCONFIG_APP },
  ];
}
