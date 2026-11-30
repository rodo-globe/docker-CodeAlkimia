// HOM-002 it.5b-iii-b — el «Pedidos» DESTINO REAL: Spring Boot + Maven + Postgres
// SEMBRADO, desplegado por el broker MULTI-CONTENEDOR (it.5b-iii-a / decisión #62) y
// driveado por V3 (Playwright). A diferencia del skeleton de it.5a (javac + repositorio
// en memoria), acá el destino es el STACK REAL: entidades JPA (jakarta.persistence),
// Spring Data JPA, controlador REST, empaquetado Maven en una imagen, con una base
// Postgres de verdad como SIDECAR en la red por-deploy, sembrada desde el MISMO
// seed.json canónico (§3.4). El deploy spec se arma con el ENGINE
// (ContainerGenerationService.appDeploySpec → el perfil traduce su compose/recipe a
// dependencies[]), no a mano. Se corren los 3 flujos (listar, alta, confirmar) contra
// esa app real, se prueba que la DB es Postgres de verdad, y queda video + captions (#63).
//   CAK_EXEC_BROKER_URL  (+ opcional CAK_EVIDENCE_LOCALE)
import { ContainerGenerationService } from '/workspace/core/dist/modules/generation/container-generation.service.js';
import { SPRING_BOOT_JPA_PROFILE } from '/workspace/core/dist/modules/generation/spring-boot-jpa-profile.js';
import { BrokerDeployer } from '/workspace/core/dist/modules/runner/broker-deployer.js';
import { loadSeedDataset } from '/workspace/core/dist/modules/data/seed-loader.js';
import { TargetProfileRegistry } from '/workspace/packages/spi/dist/index.js';
import { createRequire } from 'node:module';
import { mkdirSync, readdirSync, copyFileSync, writeFileSync } from 'node:fs';

const { chromium } = createRequire('/workspace/console/package.json')('playwright');
if (!process.env.CAK_EXEC_BROKER_URL) { console.log('falta env CAK_EXEC_BROKER_URL'); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- 1) data.sql sembrado desde el fixture canónico (§3.4) — única fuente. ----
const SEED = loadSeedDataset('/workspace/core/test/fixtures/pedidos-seam/seed.json');
const sq = (s) => `'${String(s).replace(/'/g, "''")}'`;
const clienteRows = SEED['cliente'].map((c) => `(${c.id}, ${sq(c.nombre)}, ${sq(c.email)})`).join(',\n  ');
const pedidoRows = SEED['pedido'].map((p) => `(${p.id}, ${p.cliente_id}, ${p.monto}, ${sq(p.estado)}, ${sq(p.fecha_creacion)})`).join(',\n  ');
const DATA_SQL = [
  `INSERT INTO cliente (id, nombre, email) VALUES\n  ${clienteRows};`,
  `INSERT INTO pedido (id, cliente_id, monto, estado, fecha_creacion) VALUES\n  ${pedidoRows};`,
  // los ids sembrados son explícitos; adelantar la secuencia para que el alta genere el próximo.
  `SELECT setval(pg_get_serial_sequence('pedido','id'), (SELECT MAX(id) FROM pedido));`,
].join('\n');

// ---- 2) el proyecto Spring Boot destino (Maven), app-agnóstico en el recipe. ----
const PKG = 'com/codealkimia/pedidos';
const POM = `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 http://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>org.springframework.boot</groupId>
    <artifactId>spring-boot-starter-parent</artifactId>
    <version>3.3.5</version>
    <relativePath/>
  </parent>
  <groupId>com.codealkimia</groupId>
  <artifactId>pedidos</artifactId>
  <version>1.0.0</version>
  <properties><java.version>21</java.version></properties>
  <dependencies>
    <dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-web</artifactId></dependency>
    <dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-data-jpa</artifactId></dependency>
    <dependency><groupId>org.postgresql</groupId><artifactId>postgresql</artifactId><scope>runtime</scope></dependency>
  </dependencies>
  <build><plugins>
    <plugin><groupId>org.springframework.boot</groupId><artifactId>spring-boot-maven-plugin</artifactId></plugin>
  </plugins></build>
</project>
`;

const APP_PROPS = [
  'server.port=8080',
  // Hibernate crea el esquema de las entidades; data.sql se corre después (defer) para sembrar.
  'spring.jpa.hibernate.ddl-auto=create',
  'spring.jpa.defer-datasource-initialization=true',
  'spring.sql.init.mode=always',
  'spring.jpa.open-in-view=false',
  // El sidecar Postgres puede tardar unos segundos en aceptar conexiones; Hikari reintenta.
  'spring.datasource.hikari.initialization-fail-timeout=60000',
  'spring.datasource.hikari.connection-timeout=20000',
  // SPRING_DATASOURCE_URL/USERNAME/PASSWORD llegan por env (del appEnv del perfil).
  '',
].join('\n');

const J = {}; // path -> content
J['pom.xml'] = POM;
J[`src/main/java/${PKG}/PedidosApplication.java`] = `package com.codealkimia.pedidos;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
@SpringBootApplication
public class PedidosApplication {
  public static void main(String[] args) { SpringApplication.run(PedidosApplication.class, args); }
}
`;
J[`src/main/java/${PKG}/model/Cliente.java`] = `package com.codealkimia.pedidos.model;
import jakarta.persistence.*;
@Entity @Table(name = "cliente")
public class Cliente {
  @Id private Long id;
  @Column(name = "nombre", nullable = false) private String nombre;
  @Column(name = "email", nullable = false) private String email;
  protected Cliente() {}
  public Long getId() { return id; }
  public String getNombre() { return nombre; }
  public String getEmail() { return email; }
}
`;
J[`src/main/java/${PKG}/model/EstadoPedido.java`] = `package com.codealkimia.pedidos.model;
public enum EstadoPedido { pendiente, confirmado }
`;
J[`src/main/java/${PKG}/model/Pedido.java`] = `package com.codealkimia.pedidos.model;
import jakarta.persistence.*;
import java.math.BigDecimal;
@Entity @Table(name = "pedido")
public class Pedido {
  @Id @GeneratedValue(strategy = GenerationType.IDENTITY) private Long id;
  @ManyToOne(optional = false) @JoinColumn(name = "cliente_id", nullable = false) private Cliente cliente;
  @Column(name = "monto", nullable = false, precision = 12, scale = 2) private BigDecimal monto;
  @Enumerated(EnumType.STRING) @Column(name = "estado", nullable = false) private EstadoPedido estado;
  @Column(name = "fecha_creacion") private String fechaCreacion;
  protected Pedido() {}
  public Pedido(Cliente cliente, BigDecimal monto, String fechaCreacion) {
    this.cliente = cliente; this.monto = monto; this.estado = EstadoPedido.pendiente; this.fechaCreacion = fechaCreacion;
  }
  public void confirmar() {
    if (estado != EstadoPedido.pendiente) throw new IllegalStateException("ya confirmado");
    estado = EstadoPedido.confirmado;
  }
  public Long getId() { return id; }
  public Cliente getCliente() { return cliente; }
  public BigDecimal getMonto() { return monto; }
  public EstadoPedido getEstado() { return estado; }
  public String getFechaCreacion() { return fechaCreacion; }
}
`;
J[`src/main/java/${PKG}/repo/ClienteRepository.java`] = `package com.codealkimia.pedidos.repo;
import com.codealkimia.pedidos.model.Cliente;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
public interface ClienteRepository extends JpaRepository<Cliente, Long> {
  List<Cliente> findAllByOrderByIdAsc();
}
`;
J[`src/main/java/${PKG}/repo/PedidoRepository.java`] = `package com.codealkimia.pedidos.repo;
import com.codealkimia.pedidos.model.Pedido;
import com.codealkimia.pedidos.model.EstadoPedido;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
public interface PedidoRepository extends JpaRepository<Pedido, Long> {
  List<Pedido> findAllByOrderByIdAsc();
  List<Pedido> findByEstadoOrderByIdAsc(EstadoPedido estado);
}
`;
J[`src/main/java/${PKG}/service/ValidacionException.java`] = `package com.codealkimia.pedidos.service;
public class ValidacionException extends RuntimeException {
  public ValidacionException(String m) { super(m); }
}
`;
J[`src/main/java/${PKG}/service/PedidoService.java`] = `package com.codealkimia.pedidos.service;
import com.codealkimia.pedidos.model.*;
import com.codealkimia.pedidos.repo.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
@Service
public class PedidoService {
  private static final DateTimeFormatter FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");
  private final ClienteRepository clientes; private final PedidoRepository pedidos;
  public PedidoService(ClienteRepository clientes, PedidoRepository pedidos) { this.clientes = clientes; this.pedidos = pedidos; }
  @Transactional
  public Pedido alta(Long clienteId, BigDecimal monto) {
    if (monto == null || monto.signum() <= 0) throw new ValidacionException("monto");
    Cliente c = clientes.findById(clienteId).orElseThrow(() -> new ValidacionException("cliente"));
    return pedidos.save(new Pedido(c, monto, LocalDateTime.now().format(FMT)));
  }
  @Transactional
  public Pedido confirmar(Long id) {
    Pedido p = pedidos.findById(id).orElseThrow(() -> new ValidacionException("no existe"));
    p.confirmar(); return pedidos.save(p);
  }
  @Transactional(readOnly = true)
  public List<Pedido> listar(EstadoPedido filtro) {
    return filtro == null ? pedidos.findAllByOrderByIdAsc() : pedidos.findByEstadoOrderByIdAsc(filtro);
  }
  @Transactional(readOnly = true)
  public List<Cliente> listarClientes() { return clientes.findAllByOrderByIdAsc(); }
}
`;
J[`src/main/java/${PKG}/web/PedidoController.java`] = `package com.codealkimia.pedidos.web;
import com.codealkimia.pedidos.model.*;
import com.codealkimia.pedidos.service.*;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import javax.sql.DataSource;
import java.math.BigDecimal;
import java.sql.Connection;
import java.util.*;
@RestController
public class PedidoController {
  private final PedidoService service; private final DataSource dataSource;
  public PedidoController(PedidoService service, DataSource dataSource) { this.service = service; this.dataSource = dataSource; }

  @GetMapping("/clientes")
  public List<Map<String,Object>> clientes() {
    List<Map<String,Object>> out = new ArrayList<>();
    for (Cliente c : service.listarClientes()) { Map<String,Object> m = new LinkedHashMap<>(); m.put("id", c.getId()); m.put("nombre", c.getNombre()); out.add(m); }
    return out;
  }
  @GetMapping("/pedidos")
  public List<Map<String,Object>> pedidos(@RequestParam(value = "estado", required = false) String estado) {
    EstadoPedido filtro = estado == null ? null : EstadoPedido.valueOf(estado);
    List<Map<String,Object>> out = new ArrayList<>();
    for (Pedido p : service.listar(filtro)) out.add(dto(p));
    return out;
  }
  @PostMapping("/alta")
  public ResponseEntity<?> alta(@RequestBody Map<String,Object> body) {
    try {
      Long clienteId = Long.valueOf(String.valueOf(body.get("clienteId")));
      BigDecimal monto = new BigDecimal(String.valueOf(body.get("monto")));
      return ResponseEntity.ok(dto(service.alta(clienteId, monto)));
    } catch (ValidacionException e) { return ResponseEntity.badRequest().body(Map.of("error", e.getMessage())); }
  }
  @PostMapping("/pedido/{id}/confirmar")
  public ResponseEntity<?> confirmar(@PathVariable Long id) {
    try { return ResponseEntity.ok(dto(service.confirmar(id))); }
    catch (Exception e) { return ResponseEntity.badRequest().body(Map.of("error", String.valueOf(e.getMessage()))); }
  }
  // Prueba de que la DB es Postgres de verdad (no un embebido/en memoria).
  @GetMapping("/db-info")
  public Map<String,Object> dbInfo() throws Exception {
    try (Connection c = dataSource.getConnection()) {
      Map<String,Object> m = new LinkedHashMap<>();
      m.put("product", c.getMetaData().getDatabaseProductName());
      m.put("url", c.getMetaData().getURL());
      return m;
    }
  }
  private Map<String,Object> dto(Pedido p) {
    Map<String,Object> m = new LinkedHashMap<>();
    m.put("id", p.getId());
    m.put("clienteNombre", p.getCliente() != null ? p.getCliente().getNombre() : "");
    m.put("monto", p.getMonto().toPlainString());
    m.put("estado", p.getEstado().name().toUpperCase());
    m.put("fecha", p.getFechaCreacion() != null ? p.getFechaCreacion() : "");
    return m;
  }
}
`;
J['src/main/resources/application.properties'] = APP_PROPS;
J['src/main/resources/data.sql'] = DATA_SQL + '\n';
J['src/main/resources/static/index.html'] = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Pedidos</title>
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
async function cargarClientes(){const r=await fetch('/clientes');const cs=await r.json();
 document.getElementById('cliente').innerHTML=cs.map(c=>'<option value="'+c.id+'">'+c.nombre+'</option>').join('');}
async function cargar(){const r=await fetch('/pedidos');const ps=await r.json();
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
</script></body></html>`;

// ---- 3) armar el deploy spec con el ENGINE (perfil → Dockerfile + env + sidecars). ----
const registry = new TargetProfileRegistry();
registry.register(SPRING_BOOT_JPA_PROFILE);
const containers = new ContainerGenerationService(registry);
const files = Object.entries(J).map(([path, content]) => ({ path, content }));
const appId = 'hom-pedidos-spring';
const spec = containers.appDeploySpec('spring-boot-jpa', { appId, files, hostPort: 14316 });
console.log('deploy spec (del engine): internalPort', spec.internalPort, '| deps', JSON.stringify(spec.dependencies), '| env.url', spec.env?.SPRING_DATASOURCE_URL);

// Modo diagnóstico: volcar el contexto de build (Dockerfile + files) a un dir y salir.
if (process.env.CAK_DUMP_CTX) {
  const { mkdirSync: mk, writeFileSync: wf } = await import('node:fs');
  const { dirname } = await import('node:path');
  const base = process.env.CAK_DUMP_CTX;
  wf(`${base}/Dockerfile`, spec.dockerfile);
  for (const f of files) { const p = `${base}/${f.path}`; mk(dirname(p), { recursive: true }); wf(p, f.content); }
  console.log('contexto volcado en', base, '(', files.length, 'files )');
  process.exit(0);
}

// ---- 4) desplegar (build Maven + sidecar Postgres + app) y esperar app+DB listos. ----
const deployer = new BrokerDeployer(process.env.CAK_EXEC_BROKER_URL);
const EV = '/tmp/evidence-spring'; mkdirSync(EV, { recursive: true });
console.log('desplegando (build Maven puede tardar varios minutos la primera vez)...');
const dep = await deployer.up(spec);
console.log('app Spring Boot corriendo en', dep.url);

let dbProduct = '', initialRows = -1;
for (let i = 0; i < 90; i++) {
  try {
    const r = await fetch(dep.url + '/pedidos');
    if (r.ok) { const ps = await r.json(); initialRows = ps.length;
      const di = await (await fetch(dep.url + '/db-info')).json(); dbProduct = di.product || '';
      if (initialRows > 0 && dbProduct) break;
    }
  } catch {}
  await sleep(2000);
}
console.log('DB product ->', dbProduct, '| pedidos sembrados ->', initialRows);

// ---- 5) V3: los 3 flujos contra la app real, con video + captions (#63). ----
const L = process.env.CAK_EVIDENCE_LOCALE || 'es';
const CAPTIONS = {
  es: {
    cargado: 'App Spring Boot + Postgres real: se cargan los 6 pedidos sembrados desde la base.',
    alta: 'Alta: se elige el cliente y el monto, y se crea el pedido en Postgres.',
    pendiente: 'El pedido nuevo quedó persistido en PENDIENTE.',
    confirmar: 'Se confirma el pedido desde el listado.',
    confirmado: 'El pedido pasó a CONFIRMADO en la base real.',
  },
  en: {
    cargado: 'Real Spring Boot + Postgres app: the 6 seeded orders load from the database.',
    alta: 'New order: pick the customer and amount; it is created in Postgres.',
    pendiente: 'The new order is persisted as PENDING.',
    confirmar: 'Confirm the order from the list.',
    confirmado: 'The order is now CONFIRMED in the real database.',
  },
};
const DICT = CAPTIONS[L] || CAPTIONS.es;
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
await context.tracing.start({ screenshots: true, snapshots: true, title: 'HOM-002 Spring Boot + Postgres — 3 flujos V3' });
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

  // Flujo LISTAR (filtro): el endpoint devuelve solo los pendientes (consulta JPA real).
  const pend = await (await fetch(dep.url + '/pedidos?estado=pendiente')).json();
  const conf = await (await fetch(dep.url + '/pedidos?estado=confirmado')).json();
  console.log('listar pendientes ->', pend.length, '| confirmados ->', conf.length);
  listarOk = pend.every((p) => p.estado === 'PENDIENTE') && conf.every((p) => p.estado === 'CONFIRMADO') && (pend.length + conf.length) === trasAlta;
} finally {
  await context.tracing.stop({ path: `${EV}/trace.zip` });
  await page.close(); await context.close(); await browser.close();
  await deployer.down(appId).catch(() => {});
}

try { writeFileSync(`${EV}/springboot-3-flujos.${L}.vtt`, vtt()); } catch {}
const vids = readdirSync(EV).filter((f) => f.endsWith('.webm'));
if (vids[0]) { try { copyFileSync(`${EV}/${vids[0]}`, `${EV}/springboot-3-flujos.webm`); } catch {} }
console.log('EVIDENCIA ->', vids[0] ? `${EV}/springboot-3-flujos.webm` : '(sin video)', '| captions:', `springboot-3-flujos.${L}.vtt`, '| trace:', `${EV}/trace.zip`);

const dbOk = dbProduct === 'PostgreSQL' && initialRows === SEED['pedido'].length;
const ok = dbOk && altaOk && confirmarOk && listarOk;
console.log('resultados -> DB:', dbOk, '| alta:', altaOk, '| confirmar:', confirmarOk, '| listar:', listarOk);
console.log(ok
  ? 'SPRING BOOT V3 OK: el «Pedidos» destino REAL (Spring Boot + Maven + JPA) corrió contra una Postgres de verdad (sidecar en la red por-deploy, sembrada desde seed.json), y los 3 flujos (listar los 6 sembrados, alta persistida en PENDIENTE, confirmar a CONFIRMADO) pasaron por V3 — con video + captions como evidencia. El entregable destino es el stack real, no andamiaje (it.5b-iii-b).'
  : 'SPRING BOOT V3 FALLO (ver resultados arriba).');
process.exit(ok ? 0 : 1);
