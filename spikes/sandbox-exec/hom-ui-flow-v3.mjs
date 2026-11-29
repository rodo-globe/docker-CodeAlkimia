// HOM-002 it.5b-i — EVIDENCIA (#61): captura de VIDEO + TRACE de un flujo de UI real
// sobre el full-stack ENSAMBLADO corriendo. El backend ensamblado (dominio + ports +
// repositorio sembrado desde el fixture canonico + servicio) sirve ademas una UI
// (listado de 6 columnas + alta + confirmar, §3.5) cableada a sus endpoints; se
// despliega por el broker y Playwright (horneado en cak-node) MANEJA el flujo real
// (crear un pedido, verlo pendiente, confirmarlo, verlo confirmado) grabando video y
// trace. Esa es la evidencia que el cliente ve en la herramienta (decision #61).
//
// Alcance honesto: la logica de negocio del backend ya quedo verificada en it.5a; la
// fidelidad React por-pantalla, en it.4a. Este slice prueba el STACK corriendo de
// punta a punta y el PIPELINE DE EVIDENCIA. La UI es la del contrato de presentacion
// (§3.5); el empaquetado Spring Boot+Postgres y la SPA React migrada son slices aparte.
//   CAK_EXEC_BROKER_URL  (+ opcional CAK_EVIDENCE_DIR para volcar la evidencia)
import { BrokerDeployer } from '/workspace/core/dist/modules/runner/broker-deployer.js';
import { loadSeedDataset } from '/workspace/core/dist/modules/data/seed-loader.js';
import { createRequire } from 'node:module';
import { mkdirSync, readdirSync, copyFileSync, writeFileSync } from 'node:fs';

const { chromium } = createRequire('/workspace/console/package.json')('playwright');
if (!process.env.CAK_EXEC_BROKER_URL) { console.log('falta env CAK_EXEC_BROKER_URL'); process.exit(2); }

// ---- Backend ensamblado (igual patron que it.5a) + una UI servida en "/". ----
const SEED = loadSeedDataset('/workspace/core/test/fixtures/pedidos-seam/seed.json');
const jstr = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const clienteSeed = SEED['cliente'].map((c) => `    clientes.put(${c.id}L, new Cliente(${c.id}L, ${jstr(c.nombre)}, ${jstr(c.email)}));`).join('\n');
const pedidoSeed = SEED['pedido'].map((p) => `    seed(${p.id}L, ${p.cliente_id}L, ${jstr(p.monto)}, EstadoPedido.${p.estado}, ${jstr(p.fecha_creacion)});`).join('\n');

// SPA minima (contrato de presentacion §3.5), servida por el backend (mismo origen,
// sin CORS). Vanilla JS: el valor del slice es el flujo corriendo + la evidencia.
const INDEX_HTML = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Pedidos</title>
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
cargarClientes();cargar();
</script></body></html>`;

const KNOWN_GOOD_SERVICE = [
  'import java.math.BigDecimal; import java.util.List;',
  'public class PedidoService {',
  '  private final PersistencePort persistence; private final NotificationPort notification;',
  '  public PedidoService(PersistencePort p, NotificationPort n){ this.persistence=p; this.notification=n; }',
  '  public Pedido alta(Long clienteId, BigDecimal monto){ if (monto==null||monto.signum()<=0) throw new ValidacionException("monto"); Cliente c=persistence.findCliente(clienteId); if(c==null) throw new ValidacionException("cliente"); Pedido p=new Pedido(c,monto); persistence.save(p); notification.enviarConfirmacion(p); return p; }',
  '  public Pedido confirmar(Long id){ Pedido p=persistence.findPedido(id); if(p==null) throw new ValidacionException("no existe"); p.confirmar(); persistence.save(p); return p; }',
  '  public List<Pedido> listar(EstadoPedido filtro){ return persistence.listar(filtro); }',
  '  public List<Cliente> clientes(){ return persistence.clientes(); }',
].join('\n') + '\n}';

const FILES = {
  'Cliente.java': 'public class Cliente { private final Long id; private final String nombre; private final String email; public Cliente(Long id,String nombre,String email){this.id=id;this.nombre=nombre;this.email=email;} public Long getId(){return id;} public String getNombre(){return nombre;} public String getEmail(){return email;} }',
  'EstadoPedido.java': 'public enum EstadoPedido { pendiente, confirmado }',
  'ValidacionException.java': 'public class ValidacionException extends RuntimeException { public ValidacionException(String m){ super(m); } }',
  'Pedido.java': [
    'import java.math.BigDecimal;',
    'public class Pedido {',
    '  private Long id; private final Cliente cliente; private final BigDecimal monto; private EstadoPedido estado; private final String fechaCreacion;',
    '  public Pedido(Cliente cliente, BigDecimal monto){ this(null, cliente, monto, EstadoPedido.pendiente, null); }',
    '  public Pedido(Long id, Cliente cliente, BigDecimal monto, EstadoPedido estado, String fechaCreacion){ this.id=id; this.cliente=cliente; this.monto=monto; this.estado=estado; this.fechaCreacion=fechaCreacion; }',
    '  public void confirmar(){ if (estado != EstadoPedido.pendiente) throw new IllegalStateException("ya confirmado"); estado = EstadoPedido.confirmado; }',
    '  public Long getId(){ return id; } public void setId(Long id){ this.id=id; } public Cliente getCliente(){ return cliente; }',
    '  public BigDecimal getMonto(){ return monto; } public EstadoPedido getEstado(){ return estado; } public String getFechaCreacion(){ return fechaCreacion; }',
    '}',
  ].join('\n'),
  'PersistencePort.java': 'import java.util.List;\npublic interface PersistencePort { Cliente findCliente(Long id); void save(Pedido p); Pedido findPedido(Long id); List<Pedido> listar(EstadoPedido filtro); List<Cliente> clientes(); }',
  'NotificationPort.java': 'public interface NotificationPort { void enviarConfirmacion(Pedido p); }',
  'SilentNotification.java': 'public class SilentNotification implements NotificationPort { public void enviarConfirmacion(Pedido p){} }',
  'SeededRepository.java': [
    'import java.math.BigDecimal; import java.util.*; import java.util.concurrent.atomic.AtomicLong;',
    'public class SeededRepository implements PersistencePort {',
    '  private final Map<Long,Cliente> clientes = new LinkedHashMap<>();',
    '  private final Map<Long,Pedido> pedidos = new LinkedHashMap<>();',
    '  private final AtomicLong seq;',
    '  public SeededRepository(){',
    clienteSeed,
    pedidoSeed,
    '    long max = pedidos.keySet().stream().mapToLong(Long::longValue).max().orElse(0L); seq = new AtomicLong(max);',
    '  }',
    '  private void seed(Long id, Long clienteId, String monto, EstadoPedido estado, String fecha){ pedidos.put(id, new Pedido(id, clientes.get(clienteId), new BigDecimal(monto), estado, fecha)); }',
    '  public Cliente findCliente(Long id){ return id==null?null:clientes.get(id); }',
    '  public void save(Pedido p){ if (p.getId()==null) p.setId(seq.incrementAndGet()); pedidos.put(p.getId(), p); }',
    '  public Pedido findPedido(Long id){ return id==null?null:pedidos.get(id); }',
    '  public List<Pedido> listar(EstadoPedido filtro){ List<Pedido> r=new ArrayList<>(); for (Pedido p : pedidos.values()) if (filtro==null||p.getEstado()==filtro) r.add(p); r.sort(Comparator.comparingLong(x -> x.getId())); return r; }',
    '  public List<Cliente> clientes(){ return new ArrayList<>(clientes.values()); }',
    '}',
  ].join('\n'),
  'PedidoService.java': KNOWN_GOOD_SERVICE,
  'App.java': [
    'import com.sun.net.httpserver.*; import java.net.InetSocketAddress; import java.io.*; import java.math.BigDecimal; import java.nio.file.*; import java.util.*;',
    'public class App {',
    '  static final String Q = Character.toString((char)34);',
    '  static PedidoService service;',
    '  public static void main(String[] a) throws Exception {',
    '    service = new PedidoService(new SeededRepository(), new SilentNotification());',
    '    HttpServer s = HttpServer.create(new InetSocketAddress(8080), 0);',
    '    s.createContext("/pedidos", App::listar);',
    '    s.createContext("/pedido/", App::confirmar);',
    '    s.createContext("/clientes", App::clientes);',
    '    s.createContext("/alta", App::alta);',
    '    s.createContext("/", App::index);',
    '    s.start(); System.out.println("pedidos ui app listening");',
    '  }',
    '  static void index(HttpExchange ex){ try { byte[] b = Files.readAllBytes(Paths.get("/app/index.html")); ex.getResponseHeaders().add("Content-Type","text/html; charset=utf-8"); ex.sendResponseHeaders(200,b.length); OutputStream os=ex.getResponseBody(); os.write(b); os.close(); } catch (Exception e){ send(ex,500,"{}"); } }',
    '  static void clientes(HttpExchange ex){ try { StringBuilder sb=new StringBuilder("["); List<Cliente> cs=service.clientes(); for(int i=0;i<cs.size();i++){ if(i>0) sb.append(","); Cliente c=cs.get(i); sb.append("{"+Q+"id"+Q+":"+c.getId()+","+Q+"nombre"+Q+":"+Q+esc(c.getNombre())+Q+"}"); } sb.append("]"); sendJson(ex,200,sb.toString()); } catch (Exception e){ send(ex,500,"{}"); } }',
    '  static void alta(HttpExchange ex){ try { if(!ex.getRequestMethod().equals("POST")){ send(ex,405,"{}"); return; } String body=new String(ex.getRequestBody().readAllBytes()); Pedido p=service.alta(Long.valueOf(field(body,"clienteId")), new BigDecimal(field(body,"monto"))); sendJson(ex,200,toJson(p)); } catch (ValidacionException v){ sendJson(ex,400,err(v.getMessage())); } catch (Exception e){ sendJson(ex,500,err(String.valueOf(e.getMessage()))); } }',
    '  static void confirmar(HttpExchange ex){ try { String[] parts=ex.getRequestURI().getPath().split("/"); Pedido p=service.confirmar(Long.valueOf(parts[2])); sendJson(ex,200,toJson(p)); } catch (Exception e){ sendJson(ex,400,err(String.valueOf(e.getMessage()))); } }',
    '  static void listar(HttpExchange ex){ try { String query=ex.getRequestURI().getQuery(); EstadoPedido filtro=(query!=null&&query.startsWith("estado="))?EstadoPedido.valueOf(query.substring(7)):null; List<Pedido> ps=service.listar(filtro); StringBuilder sb=new StringBuilder("["); for(int i=0;i<ps.size();i++){ if(i>0) sb.append(","); sb.append(toJson(ps.get(i))); } sb.append("]"); sendJson(ex,200,sb.toString()); } catch (Exception e){ sendJson(ex,400,err(String.valueOf(e.getMessage()))); } }',
    '  static String field(String json,String key){ String k=Q+key+Q; int i=json.indexOf(k); if(i<0) return null; i=json.indexOf(":",i+k.length())+1; while(i<json.length()&&(json.charAt(i)==\' \'||json.charAt(i)==\'"\')) i++; int j=i; while(j<json.length()&&json.charAt(j)!=\',\'&&json.charAt(j)!=\'}\'&&json.charAt(j)!=\'"\') j++; return json.substring(i,j).trim(); }',
    '  static String toJson(Pedido p){ String cn=p.getCliente()!=null?p.getCliente().getNombre():""; String f=p.getFechaCreacion()!=null?p.getFechaCreacion():""; return "{"+Q+"id"+Q+":"+p.getId()+","+Q+"estado"+Q+":"+Q+p.getEstado().name().toUpperCase()+Q+","+Q+"monto"+Q+":"+Q+p.getMonto().toPlainString()+Q+","+Q+"clienteNombre"+Q+":"+Q+esc(cn)+Q+","+Q+"fecha"+Q+":"+Q+esc(f)+Q+"}"; }',
    '  static String esc(String s){ return s==null?"":s.replace("\\\\","").replace(Q,"\'"); }',
    '  static String err(String m){ return "{"+Q+"error"+Q+":"+Q+esc(m)+Q+"}"; }',
    '  static void sendJson(HttpExchange ex,int code,String body){ ex.getResponseHeaders().add("Content-Type","application/json"); send(ex,code,body); }',
    '  static void send(HttpExchange ex,int code,String body){ try { byte[] b=body.getBytes(); ex.sendResponseHeaders(code,b.length); OutputStream os=ex.getResponseBody(); os.write(b); os.close(); } catch (IOException e){} }',
    '}',
  ].join('\n'),
  'index.html': INDEX_HTML,
};

const DOCKERFILE = 'FROM eclipse-temurin:21-jdk\nWORKDIR /app\nCOPY . /app\nRUN javac *.java\nEXPOSE 8080\nCMD ["java","App"]';
const appSpec = { appId: 'hom-pedidos-ui', dockerfile: DOCKERFILE, files: Object.entries(FILES).map(([path, content]) => ({ path, content })), internalPort: 8080, hostPort: 14311 };

// ---- Desplegar, manejar el flujo con Playwright grabando VIDEO + TRACE. ----
const deployer = new BrokerDeployer(process.env.CAK_EXEC_BROKER_URL);
const EV = '/tmp/evidence';
mkdirSync(EV, { recursive: true });

// ---- Subtítulos de evidencia (#61): cada paso lleva una descripción semantica
//      traducida al IDIOMA DEL PROYECTO; se quema en el video (banner) y se emite
//      un WebVTT sidecar para subtitulos conmutables en el reproductor. ----
const L = process.env.CAK_EVIDENCE_LOCALE || 'es';
const CAPTIONS = {
  es: {
    cargado: 'Listado de pedidos: se cargan los 6 pedidos de la base.',
    alta: 'Alta de pedido: se elige el cliente y el monto, y se crea.',
    pendiente: 'El pedido nuevo aparece en estado PENDIENTE.',
    confirmar: 'Se confirma el pedido desde el listado.',
    confirmado: 'El pedido pasó a CONFIRMADO.',
  },
  en: {
    cargado: 'Orders list: the 6 seeded orders are loaded.',
    alta: 'New order: pick the customer and amount, then create.',
    pendiente: 'The new order shows as PENDING.',
    confirmar: 'Confirm the order from the list.',
    confirmado: 'The order is now CONFIRMED.',
  },
};
const DICT = CAPTIONS[L] || CAPTIONS.es;
const cues = [];
let recStart = 0;
const cap = async (page, key) => {
  const text = DICT[key] || key;
  cues.push({ t: Math.max(0, Date.now() - recStart), text });
  await page.evaluate((t) => {
    let el = document.getElementById('cak-cap');
    if (!el) { el = document.createElement('div'); el.id = 'cak-cap';
      el.setAttribute('style', 'position:fixed;left:0;right:0;bottom:26px;text-align:center;z-index:99999;pointer-events:none;font-family:system-ui,sans-serif'); document.body.appendChild(el); }
    el.innerHTML = '<span style="background:rgba(16,16,30,.9);color:#fff;padding:.55rem 1.1rem;border-radius:.45rem;font-size:21px;line-height:1.5;box-shadow:0 2px 14px rgba(0,0,0,.45)">' + t + '</span>';
  }, text);
  await page.waitForTimeout(1500); // legible en el video
};
const vtt = () => {
  const fmt = (ms) => new Date(ms).toISOString().substr(11, 12);
  let out = 'WEBVTT\n\n';
  cues.forEach((c, i) => { const end = i + 1 < cues.length ? cues[i + 1].t : c.t + 2500; out += `${fmt(c.t)} --> ${fmt(end)}\n${c.text}\n\n`; });
  return out;
};

const dep = await deployer.up(appSpec);
console.log('app ensamblada corriendo en', dep.url);
let ok = false;
let videoPath = '';
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ recordVideo: { dir: EV, size: { width: 1100, height: 720 } } });
await context.tracing.start({ screenshots: true, snapshots: true, title: 'HOM-002 flujo alta+confirmar' });
const page = await context.newPage();
recStart = Date.now();
try {
  await page.goto(dep.url, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForSelector('#filas tr', { timeout: 15000 });
  const sembrados = await page.locator('#filas tr').count();
  console.log('listado inicial (sembrado) ->', sembrados, 'pedidos');
  await cap(page, 'cargado');

  // Alta: crear un pedido nuevo.
  await cap(page, 'alta');
  await page.selectOption('#cliente', '1'); // Ada
  await page.fill('#monto', '777.00');
  await page.click('#crear');
  await page.waitForFunction((n) => document.querySelectorAll('#filas tr').length === n + 1, sembrados, { timeout: 10000 });
  const nuevoId = String(sembrados + 1);
  const estadoNuevo = await page.locator(`#filas tr[data-id="${nuevoId}"] td:nth-child(4)`).textContent();
  console.log('tras alta -> pedido', nuevoId, 'estado', estadoNuevo);
  await cap(page, 'pendiente');

  // Confirmar: el flujo de UI cambia el estado en pantalla.
  await cap(page, 'confirmar');
  await page.click(`#filas tr[data-id="${nuevoId}"] .confirmar`);
  await page.waitForFunction((id) => { const c = document.querySelector(`#filas tr[data-id="${id}"] td:nth-child(4)`); return c && c.textContent.trim() === 'CONFIRMADO'; }, nuevoId, { timeout: 10000 });
  const estadoFinal = await page.locator(`#filas tr[data-id="${nuevoId}"] td:nth-child(4)`).textContent();
  console.log('tras confirmar -> estado', estadoFinal);
  await cap(page, 'confirmado');

  ok = sembrados === SEED['pedido'].length && (estadoNuevo || '').trim() === 'PENDIENTE' && (estadoFinal || '').trim() === 'CONFIRMADO';
} finally {
  await context.tracing.stop({ path: `${EV}/trace.zip` });
  const video = page.video();
  await page.close();
  await context.close(); // vuelca el video
  await browser.close();
  if (video) { try { videoPath = await video.path(); } catch {} }
  await deployer.down(appSpec.appId);
}

// Renombrar el video a algo estable y volcar la evidencia al dir pedido.
const vids = readdirSync(EV).filter((f) => f.endsWith('.webm'));
const stableVideo = `${EV}/flujo-alta-confirmar.webm`;
if (vids[0]) { try { copyFileSync(`${EV}/${vids[0]}`, stableVideo); } catch {} }
// WebVTT sidecar (subtitulos conmutables por idioma en el reproductor de la consola).
const vttPath = `${EV}/flujo-alta-confirmar.${L}.vtt`;
try { writeFileSync(vttPath, vtt()); } catch {}
console.log('EVIDENCIA ->', 'video:', vids[0] ? stableVideo : '(no capturado)', `| subtitulos quemados (${L}) + sidecar:`, vttPath, '| trace:', `${EV}/trace.zip`);

console.log(ok
  ? 'UI FLOW V3 OK: el full-stack ensamblado corrio; Playwright manejo el flujo real (alta -> pendiente -> confirmar -> confirmado) sobre la UI, y quedo grabado VIDEO + TRACE como evidencia (#61).'
  : 'UI FLOW V3 FALLO (ver el flujo/estados arriba).');
process.exit(ok ? 0 : 1);
