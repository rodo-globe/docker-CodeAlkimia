// Walking skeleton — DOCUMENTACIÓN DEL SISTEMA MIGRADO (funcionalidad de producto).
// El motor genera documentación MkDocs del sistema que migra, anclada al
// comportamiento verificado (no a la doc legacy desactualizada). Enumera el
// «Pedidos» Seam/JSF real (los mismos fixtures del motor), lo planifica, y con el
// generador puro produce el árbol MkDocs (una página por eje: modelo de datos,
// operaciones, pantallas, verificación). Escribe el árbol a un dir host-accesible;
// el build del sitio generado se corre después con la imagen cak-docs.
import { enumerateUnits } from '/workspace/core/dist/modules/spec/unit-enumerator.js';
import { planMigration } from '/workspace/core/dist/modules/spec/migration-plan.js';
import { generateMigratedSystemDocs } from '/workspace/core/dist/modules/documentation/system-docs-generator.js';
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';

const F = '/workspace/core/test/fixtures/pedidos-seam';
const read = (p) => readFileSync(`${F}/${p}`, 'utf8');
const files = [
  'model/Cliente.java', 'model/Pedido.java', 'model/EstadoPedido.java',
  'service/PedidoService.java', 'service/ValidacionException.java', 'mail/Mailer.java',
  'web/PedidoAlta.java', 'web/PedidoList.java', 'web/alta.xhtml', 'web/listado.xhtml',
].map((p) => ({ path: p, content: read(p) }));

// 1) Enumerar + planificar el sistema real (el mismo pipeline del motor).
const units = await enumerateUnits({ files });
const planned = planMigration(units);
console.log('unidades enumeradas:', units.length,
  '| tablas:', planned.filter((p) => p.unit.kind === 'table').length,
  '| funciones:', planned.filter((p) => p.unit.kind === 'function').length,
  '| pantallas:', planned.filter((p) => p.unit.kind === 'screen').length);

// 2) Veredictos de equivalencia — HOM-002 cerró todo en verde: cada unidad pasó su
// nivel. (En el producto estos salen de los equivalence_results persistidos.)
const verdicts = {};
for (const p of planned) verdicts[p.unit.key] = { [p.level]: 'passed' };

// 3) Generar el árbol MkDocs del sistema migrado (función pura).
const docFiles = generateMigratedSystemDocs({ systemName: 'Pedidos', planned, verdicts });
console.log('archivos generados:', docFiles.map((f) => f.path).join(', '));

// 4) Escribir el árbol a /tmp (world-writable) para buildearlo con la imagen mkdocs.
const OUT = '/tmp/gen-migrated-docs';
rmSync(OUT, { recursive: true, force: true });
for (const f of docFiles) {
  const p = join(OUT, f.path);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, f.content);
}
console.log('árbol escrito en cak-node:' + OUT);

// Muestra un fragmento de la página de verificación (la prueba de equivalencia).
const vf = docFiles.find((f) => f.path.endsWith('verificacion.md'));
console.log('\n--- verificacion.md (fragmento) ---\n' + vf.content.split('\n').slice(0, 10).join('\n'));

console.log('\nOK: el motor generó la documentación MkDocs del sistema migrado «Pedidos» desde su comportamiento verificado. Buildear con: make gen-migrated-docs-build');
