/**
 * Captures the screen «Modelo de datos» of the console for the test project
 * of verify-from-product.mjs: the list of tables, the detail of two tables
 * and the diagram. It runs inside `cak-node`, from `/workspace/console`
 * (Playwright lives there); see shots.sh.
 */
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.env.CAK_BASE_URL ?? 'http://localhost:4200';
const API = process.env.CAK_API ?? 'http://localhost:3001';
const OUT = process.env.CAK_SHOTS ?? '/tmp/cak-sqlserver-shots';
const PROJECT_NAME = process.env.CAK_PROJECT_NAME ?? 'Origen SQL Server · proyecto de prueba';

const login = await fetch(`${API}/api/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    tenantId: process.env.CAK_TENANT ?? '00000000-0000-0000-0000-000000000001',
    email: process.env.CAK_EMAIL ?? 'admin@demo.io',
    password: process.env.CAK_PASSWORD,
  }),
});
if (!login.ok) {
  throw new Error(`sign-in failed (${login.status})`);
}
const { token } = await login.json();
const get = async (path) => (await fetch(`${API}/api${path}`, { headers: { authorization: `Bearer ${token}` } })).json();
const project = (await get(`/projects?state=all&pageSize=100&q=${encodeURIComponent(PROJECT_NAME)}`)).items.find((p) => p.name === PROJECT_NAME);
if (!project) {
  throw new Error('the test project does not exist: run verify-from-product.mjs first');
}
const tables = (await get(`/projects/${project.id}/data-model/tables?pageSize=100`)).items;
const idOf = (name) => tables.find((t) => t.name === name)?.id;

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1680, height: 1050 }, locale: 'es' });
await context.addInitScript(
  ([sessionToken, projectId]) => {
    localStorage.setItem('cak.session.token', sessionToken);
    localStorage.setItem('cak.project.active', projectId);
  },
  [token, project.id],
);
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));

const shot = async (name, query, settle = 2500) => {
  await page.goto(`${BASE}/data-model?projectId=${project.id}${query}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(settle);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
  console.log(`${name}.png`);
};

await shot('modelo-de-datos-tablas', '');
await shot('modelo-de-datos-tabla-order', `&table=${idOf('Order')}`);
await shot('modelo-de-datos-tabla-articulo', `&table=${idOf('Artículo')}`);
await shot('modelo-de-datos-tabla-deposito', `&table=${idOf('Depósito')}`);
await shot('modelo-de-datos-diagrama', '&view=diagram&focus=all', 4000);
await browser.close();
if (errors.length > 0) {
  console.error(`page errors:\n${errors.join('\n')}`);
  process.exit(1);
}
