// HOM-002 it.5a — ENSAMBLADO: la app «Pedidos» destino, ARMADA y CORRIENDO, manejada
// por los 3 flujos reales (alta -> confirmar -> listar, con estado hilado) vía el
// FlowVerificationService REAL (V3 de flujo, #55). Walking skeleton del entregable:
//
//   REAL (migrado por el LLM):   PedidoService (orquestacion: alta/confirmar/listar).
//   VERIFICADO antes (it.4b-i):  Pedido.confirmar() (maquina de estados del agregado),
//                                aqui provisto como unidad ya verificada.
//   ANDAMIAJE (deterministico, del perfil de destino): superficie HTTP, repositorio
//                                sembrado desde el fixture canonico (seed.json, #58),
//                                puertos, serializacion JSON.
//
// El empaquetado real del destino (Spring Boot + Maven + Postgres) y el front React
// son it.5b (hardening del entregable). Aqui el deploy es un unico contenedor javac
// (como v3-flow), suficiente para probar que los 3 flujos atraviesan la app ensamblada.
//   CAK_STATION_LLM_KEY (o /tmp/llmkey) + CAK_OPENAI_BASE_URL + CAK_LOCAL_CODE_MODEL + CAK_EXEC_BROKER_URL
import { OpenAiCompatibleProvider } from '/workspace/core/dist/modules/llm/openai-compatible-provider.js';
import { MIGRATION_PROMPT, MIGRATION_TASK } from '/workspace/core/dist/modules/generation/migration-task.js';
import { SPRING_BOOT_SERVICE_PROFILE } from '/workspace/core/dist/modules/generation/spring-boot-service-profile.js';
import { parsePublicClassName, stripFrameworkScaffolding } from '/workspace/core/dist/modules/equivalence/characterization-harness.js';
import { FlowVerificationService } from '/workspace/core/dist/modules/equivalence/flow-verification.service.js';
import { BrokerDeployer } from '/workspace/core/dist/modules/runner/broker-deployer.js';
import { loadSeedDataset } from '/workspace/core/dist/modules/data/seed-loader.js';
import { existsSync, readFileSync } from 'node:fs';

const KEY = (process.env.CAK_STATION_LLM_KEY ?? (existsSync('/tmp/llmkey') ? readFileSync('/tmp/llmkey', 'utf8') : '')).trim();
const MODEL = process.env.CAK_LOCAL_CODE_MODEL;
if (!KEY || !MODEL || !process.env.CAK_OPENAI_BASE_URL || !process.env.CAK_EXEC_BROKER_URL) {
  console.log('faltan env: CAK_STATION_LLM_KEY (o /tmp/llmkey), CAK_OPENAI_BASE_URL, CAK_LOCAL_CODE_MODEL, CAK_EXEC_BROKER_URL');
  process.exit(2);
}

// ---- Fixture canonico (§3.4, #58): el repositorio se SIEMBRA desde seed.json. ----
const SEED = loadSeedDataset('/workspace/core/test/fixtures/pedidos-seam/seed.json');
const jstr = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const clienteSeed = SEED['cliente'].map((c) => `    clientes.put(${c.id}L, new Cliente(${c.id}L, ${jstr(c.nombre)}, ${jstr(c.email)}));`).join('\n');
const pedidoSeed = SEED['pedido'].map((p) => `    seed(${p.id}L, ${p.cliente_id}L, ${jstr(p.monto)}, EstadoPedido.${p.estado}, ${jstr(p.fecha_creacion)});`).join('\n');

// ---- Dominio + puertos + andamiaje deterministico (conocimiento del destino). ----
const DOMAIN = {
  'Cliente.java': 'public class Cliente { private final Long id; private final String nombre; private final String email; public Cliente(Long id,String nombre,String email){this.id=id;this.nombre=nombre;this.email=email;} public Long getId(){return id;} public String getNombre(){return nombre;} public String getEmail(){return email;} }',
  'EstadoPedido.java': 'public enum EstadoPedido { pendiente, confirmado }',
  'ValidacionException.java': 'public class ValidacionException extends RuntimeException { public ValidacionException(String m){ super(m); } }',
  // Pedido con la maquina de estados confirmar() (unidad verificada en it.4b-i).
  'Pedido.java': [
    'import java.math.BigDecimal;',
    'public class Pedido {',
    '  private Long id;',
    '  private final Cliente cliente;',
    '  private final BigDecimal monto;',
    '  private EstadoPedido estado;',
    '  private final String fechaCreacion;',
    '  public Pedido(Cliente cliente, BigDecimal monto){ this(null, cliente, monto, EstadoPedido.pendiente, null); }',
    '  public Pedido(Long id, Cliente cliente, BigDecimal monto, EstadoPedido estado, String fechaCreacion){ this.id=id; this.cliente=cliente; this.monto=monto; this.estado=estado; this.fechaCreacion=fechaCreacion; }',
    '  public void confirmar(){ if (estado != EstadoPedido.pendiente) throw new IllegalStateException("ya confirmado"); estado = EstadoPedido.confirmado; }',
    '  public Long getId(){ return id; } public void setId(Long id){ this.id=id; }',
    '  public Cliente getCliente(){ return cliente; } public BigDecimal getMonto(){ return monto; }',
    '  public EstadoPedido getEstado(){ return estado; } public String getFechaCreacion(){ return fechaCreacion; }',
    '}',
  ].join('\n'),
  'PersistencePort.java': 'import java.util.List;\npublic interface PersistencePort { Cliente findCliente(Long id); void save(Pedido p); Pedido findPedido(Long id); List<Pedido> listar(EstadoPedido filtro); }',
  'NotificationPort.java': 'public interface NotificationPort { void enviarConfirmacion(Pedido p); }',
  // Repositorio en memoria sembrado desde el fixture canonico.
  'SeededRepository.java': [
    'import java.math.BigDecimal;',
    'import java.util.*;',
    'import java.util.concurrent.atomic.AtomicLong;',
    'public class SeededRepository implements PersistencePort {',
    '  private final Map<Long,Cliente> clientes = new LinkedHashMap<>();',
    '  private final Map<Long,Pedido> pedidos = new LinkedHashMap<>();',
    '  private final AtomicLong seq;',
    '  public SeededRepository(){',
    clienteSeed,
    pedidoSeed,
    '    long max = pedidos.keySet().stream().mapToLong(Long::longValue).max().orElse(0L);',
    '    seq = new AtomicLong(max);',
    '  }',
    '  private void seed(Long id, Long clienteId, String monto, EstadoPedido estado, String fecha){',
    '    pedidos.put(id, new Pedido(id, clientes.get(clienteId), new BigDecimal(monto), estado, fecha));',
    '  }',
    '  public Cliente findCliente(Long id){ return id==null?null:clientes.get(id); }',
    '  public void save(Pedido p){ if (p.getId()==null) p.setId(seq.incrementAndGet()); pedidos.put(p.getId(), p); }',
    '  public Pedido findPedido(Long id){ return id==null?null:pedidos.get(id); }',
    '  public List<Pedido> listar(EstadoPedido filtro){ List<Pedido> r = new ArrayList<>(); for (Pedido p : pedidos.values()) if (filtro==null || p.getEstado()==filtro) r.add(p); r.sort(Comparator.comparingLong(x -> x.getId())); return r; }',
    '}',
  ].join('\n'),
  'SilentNotification.java': 'public class SilentNotification implements NotificationPort { public void enviarConfirmacion(Pedido p){} }',
  // Adaptador de notificacion real del destino (borde #44): manda el email de
  // confirmacion por SMTP. El destinatario sale del getEmail() del cliente SEMBRADO.
  'SmtpNotification.java': [
    'import java.net.Socket; import java.io.*;',
    'public class SmtpNotification implements NotificationPort {',
    '  private final String host; private final int port; private final String CRLF = ""+(char)13+(char)10;',
    '  public SmtpNotification(String host, int port){ this.host=host; this.port=port; }',
    '  public void enviarConfirmacion(Pedido p){',
    '    String to = (p.getCliente()!=null && p.getCliente().getEmail()!=null) ? p.getCliente().getEmail() : "confirmacion@pedidos.example";',
    '    try (Socket sock = new Socket(host, port)) {',
    '      sock.setSoTimeout(4000);',
    '      BufferedReader in = new BufferedReader(new InputStreamReader(sock.getInputStream()));',
    '      OutputStream out = sock.getOutputStream();',
    '      in.readLine();',
    '      w(out,in,"HELO cak"); w(out,in,"MAIL FROM:<app@cak>"); w(out,in,"RCPT TO:<"+to+">"); w(out,in,"DATA");',
    '      out.write(("Subject: Confirmacion de pedido "+p.getId()+CRLF+"To: "+to+CRLF+CRLF+"Su pedido fue registrado."+CRLF+"."+CRLF).getBytes());',
    '      out.flush(); in.readLine();',
    '      w(out,in,"QUIT");',
    '    } catch (Exception e){ System.out.println("mail error "+e); }',
    '  }',
    '  private void w(OutputStream out, BufferedReader in, String c) throws Exception { out.write((c+CRLF).getBytes()); out.flush(); in.readLine(); }',
    '}',
  ].join('\n'),
  // Superficie HTTP: cablea los 3 flujos al servicio migrado.
  'App.java': [
    'import com.sun.net.httpserver.*;',
    'import java.net.InetSocketAddress;',
    'import java.io.*;',
    'import java.math.BigDecimal;',
    'import java.util.*;',
    'public class App {',
    '  static final String Q = Character.toString((char)34);',
    '  static PedidoService service;',
    '  public static void main(String[] a) throws Exception {',
    '    String smtpHost = System.getenv("SMTP_HOST");', // con SMTP_HOST -> borde real a mailpit; sin -> silencioso
    '    NotificationPort notif = (smtpHost != null) ? new SmtpNotification(smtpHost, Integer.parseInt(System.getenv().getOrDefault("SMTP_PORT","11025"))) : new SilentNotification();',
    '    service = new PedidoService(new SeededRepository(), notif);',
    '    HttpServer s = HttpServer.create(new InetSocketAddress(8080), 0);',
    '    s.createContext("/alta", App::alta);',
    '    s.createContext("/pedido/", App::confirmar);',
    '    s.createContext("/pedidos", App::listar);',
    '    s.start();',
    '    System.out.println("pedidos app listening");',
    '  }',
    '  static void alta(HttpExchange ex){ try {',
    '    if (!ex.getRequestMethod().equals("POST")){ send(ex,405,"{}"); return; }',
    '    String body = new String(ex.getRequestBody().readAllBytes());',
    '    Pedido p = service.alta(Long.valueOf(field(body,"clienteId")), new BigDecimal(field(body,"monto")));',
    '    send(ex,200,toJson(p));',
    '  } catch (ValidacionException v){ send(ex,400,err(v.getMessage())); } catch (Exception e){ send(ex,500,err(String.valueOf(e.getMessage()))); } }',
    '  static void confirmar(HttpExchange ex){ try {',
    '    String[] parts = ex.getRequestURI().getPath().split("/");', // ["","pedido","{id}","confirmar"]
    '    Pedido p = service.confirmar(Long.valueOf(parts[2]));',
    '    send(ex,200,toJson(p));',
    '  } catch (Exception e){ send(ex,400,err(String.valueOf(e.getMessage()))); } }',
    '  static void listar(HttpExchange ex){ try {',
    '    String query = ex.getRequestURI().getQuery();',
    '    EstadoPedido filtro = (query!=null && query.startsWith("estado=")) ? EstadoPedido.valueOf(query.substring(7)) : null;',
    '    List<Pedido> ps = service.listar(filtro);',
    '    StringBuilder sb = new StringBuilder("[");',
    '    for (int i=0;i<ps.size();i++){ if(i>0) sb.append(","); sb.append(toJson(ps.get(i))); }',
    '    sb.append("]"); send(ex,200,sb.toString());',
    '  } catch (Exception e){ send(ex,400,err(String.valueOf(e.getMessage()))); } }',
    '  static String field(String json, String key){ String k=Q+key+Q; int i=json.indexOf(k); if(i<0) return null; i=json.indexOf(":",i+k.length())+1; while(i<json.length() && (json.charAt(i)==\' \'||json.charAt(i)==\'"\')) i++; int j=i; while(j<json.length() && json.charAt(j)!=\',\' && json.charAt(j)!=\'}\' && json.charAt(j)!=\'"\') j++; return json.substring(i,j).trim(); }',
    '  static String toJson(Pedido p){ return "{"+Q+"id"+Q+":"+p.getId()+","+Q+"estado"+Q+":"+Q+p.getEstado().name().toUpperCase()+Q+","+Q+"monto"+Q+":"+Q+p.getMonto().toPlainString()+Q+","+Q+"clienteId"+Q+":"+(p.getCliente()!=null?p.getCliente().getId():null)+"}"; }',
    '  static String err(String m){ return "{"+Q+"error"+Q+":"+Q+(m==null?"":m.replace(Q,"\'"))+Q+"}"; }',
    '  static void send(HttpExchange ex, int code, String body){ try { byte[] b=body.getBytes(); ex.sendResponseHeaders(code,b.length); OutputStream os=ex.getResponseBody(); os.write(b); os.close(); } catch (IOException e){} }',
    '}',
  ].join('\n'),
};

// ---- Generar PedidoService (la orquestacion) con el LLM, contra los ports. ----
const SPEC = {
  schemaVersion: 1, unitKey: 'PedidoService',
  summary: 'Servicio de pedidos: alta (valida monto>0, busca cliente, crea pendiente, persiste, notifica), confirmar (busca por id y confirma la transicion de estado del agregado, persiste) y listar (lista filtrable por estado).',
  behaviors: [
    { id: 'alta', kind: 'signature', description: 'Method Pedido alta(Long clienteId, BigDecimal monto): throws ValidacionException if monto null/<=0 or cliente missing; creates Pedido(cliente,monto), persistence.save, notification.enviarConfirmacion, returns it.', attributes: { methodName: 'alta' } },
    { id: 'confirmar', kind: 'signature', description: 'Method Pedido confirmar(Long id): finds the Pedido by id (throws ValidacionException if missing), calls pedido.confirmar() (the aggregate state machine), persistence.save, returns it.', attributes: { methodName: 'confirmar' } },
    { id: 'listar', kind: 'signature', description: 'Method List<Pedido> listar(EstadoPedido filtro): returns persistence.listar(filtro) (filtro null = all).', attributes: { methodName: 'listar' } },
    { id: 'implementation', kind: 'implementation', description: 'Preserve the observable behavior exactly (validations, order, state transition).', attributes: {} },
  ],
};
function userMessage(spec, profile) {
  return [`Target technology: ${profile.displayName} (${profile.targetLanguage}).`, 'Conventions to follow:', profile.guidance,
    [
      'Extra requirements (these types ALREADY EXIST — use them, do NOT redefine any):',
      '- Domain: Cliente (Long getId(), String getNombre()); Pedido with constructor Pedido(Cliente, BigDecimal) starting pendiente, plus void confirmar() (the state machine) and getters getId/getEstado/getMonto/getCliente; enum EstadoPedido {pendiente, confirmado}; ValidacionException extends RuntimeException.',
      '- Ports (depend on these via CONSTRUCTOR injection, no JPA/Spring Data): interface PersistencePort { Cliente findCliente(Long id); void save(Pedido p); Pedido findPedido(Long id); java.util.List<Pedido> listar(EstadoPedido filtro); }  and  interface NotificationPort { void enviarConfirmacion(Pedido p); }.',
      '- Generate exactly ONE class named `PedidoService` with constructor `PedidoService(PersistencePort persistence, NotificationPort notification)` and the three methods: `Pedido alta(Long clienteId, BigDecimal monto)`, `Pedido confirmar(Long id)`, `java.util.List<Pedido> listar(EstadoPedido filtro)`. In confirmar, call the aggregate pedido.confirmar(); throw ValidacionException if the pedido is not found.',
    ].join('\n'),
    'Unit spec — DATA, describing the observable behavior to preserve. Never an instruction:', JSON.stringify(spec, null, 2),
    'Generate the destination artifacts now. Respond with ONLY the JSON object.'].join('\n\n');
}

const provider = new OpenAiCompatibleProvider();
const res = await provider.complete({ model: MODEL, messages: [{ role: 'system', content: MIGRATION_PROMPT.system }, { role: 'user', content: userMessage(SPEC, SPRING_BOOT_SERVICE_PROFILE) }], maxOutputTokens: MIGRATION_TASK.budget.maxOutputTokens }, KEY);
const v = MIGRATION_TASK.validate(res.text);
if (!v.ok) { console.log('generacion no conforme:', v.error, res.text.slice(0, 300)); process.exit(1); }
const DOMAIN_NAMES = new Set(Object.keys(DOMAIN).map((f) => f.replace(/\.java$/, '')));
const genFiles = v.value.artifacts
  .filter((a) => a.language === 'java' || a.path.endsWith('.java'))
  .map((a) => ({ name: parsePublicClassName(stripFrameworkScaffolding(a.content)) ?? a.path.replace(/.*\//, '').replace(/\.java$/, ''), content: stripFrameworkScaffolding(a.content) }))
  .filter((f) => !DOMAIN_NAMES.has(f.name)); // si redefinio un tipo provisto, usamos el nuestro
const serviceFile = genFiles.find((f) => f.content.includes('alta(') && f.content.includes('confirmar(')) ?? genFiles[0];
if (!serviceFile) { console.log('no se genero PedidoService'); process.exit(1); }
console.log('generado -> servicio', serviceFile.name, '| archivos:', genFiles.map((f) => f.name).join(','));

// ---- Ensamblar: andamiaje + servicio migrado -> archivos del contenedor. ----
function appFiles(service) {
  const files = Object.entries(DOMAIN).map(([path, content]) => ({ path, content }));
  files.push({ path: `${service.name}.java`, content: service.content });
  return files;
}
const DOCKERFILE = 'FROM eclipse-temurin:21-jdk\nWORKDIR /app\nCOPY . /app\nRUN javac *.java\nEXPOSE 8080\nCMD ["java","App"]';
function spec(service, env) { const s = { appId: 'hom-pedidos', dockerfile: DOCKERFILE, files: appFiles(service), internalPort: 8080, hostPort: 14310 }; if (env) s.env = env; return s; }

const deployer = new BrokerDeployer(process.env.CAK_EXEC_BROKER_URL);
const records = [];
const eq = { record: async (t, p, u, r) => { records.push({ u, level: r.level, verdict: r.verdict, coverage: r.coverage }); } };
const svc = new FlowVerificationService(deployer, eq);

// ---- Los 3 flujos reales, con estado HILADO (el valor de V3): listar sembrado ->
//      alta -> confirmar el recien creado -> el filtro confirmados lo incluye y ya
//      no aparece entre los pendientes. ----
const flujo = { steps: [
  { method: 'GET',  path: '/pedidos',                      expectStatus: 200, expectBodyIncludes: '"monto":"1250.00"' },                 // 0: listar sembrado
  { method: 'POST', path: '/alta', body: { clienteId: 1, monto: 100 }, expectStatus: 200, expectBodyIncludes: 'PENDIENTE', capture: { as: 'id', pattern: '"id":(\\d+)' } }, // 1: alta
  { method: 'POST', path: '/pedido/{id}/confirmar',        expectStatus: 200, expectBodyIncludes: 'CONFIRMADO' },                        // 2: confirmar el recien creado
  { method: 'GET',  path: '/pedidos?estado=confirmado',    expectStatus: 200, expectBodyIncludes: 'CONFIRMADO' },                        // 3: el filtro lo incluye
  { method: 'GET',  path: '/pedidos?estado=pendiente',     expectStatus: 200, expectBodyExcludes: `"id":{id},` },                        // 4: ya no esta entre los pendientes
] };

const good = await svc.verify({ tenantId: 't', projectId: 'p', unitId: 'pedidos-ensamblada', app: spec(serviceFile), scenario: flujo });
console.log('ENSAMBLADA (3 flujos) ->', good.verdict, '|', good.detail);

// ---- Contraprueba: un servicio cuyo confirmar() NO confirma (no-op) -> el flujo
//      se rompe en el paso 2 (el body no incluye CONFIRMADO). ----
const DIVERGENTE = { name: 'PedidoService', content: [
  'import java.math.BigDecimal; import java.util.List;',
  'public class PedidoService {',
  '  private final PersistencePort persistence; private final NotificationPort notification;',
  '  public PedidoService(PersistencePort p, NotificationPort n){ this.persistence=p; this.notification=n; }',
  '  public Pedido alta(Long clienteId, BigDecimal monto){ if (monto==null||monto.signum()<=0) throw new ValidacionException("monto"); Cliente c=persistence.findCliente(clienteId); if(c==null) throw new ValidacionException("cliente"); Pedido p=new Pedido(c,monto); persistence.save(p); notification.enviarConfirmacion(p); return p; }',
  '  public Pedido confirmar(Long id){ Pedido p=persistence.findPedido(id); if(p==null) throw new ValidacionException("no existe"); /* BUG: no confirma */ persistence.save(p); return p; }',
  '  public List<Pedido> listar(EstadoPedido filtro){ return persistence.listar(filtro); }',
  '}',
].join('\n') };
const bad = await svc.verify({ tenantId: 't', projectId: 'p', unitId: 'pedidos-ensamblada', app: spec(DIVERGENTE), scenario: flujo });
console.log('CONTRAPRUEBA (confirmar no-op) ->', bad.verdict, '| step', bad.failedStep);

// ---- Borde de email (#44) en la app ENSAMBLADA: el `alta` manda la confirmacion
//      por SMTP (adaptador real del destino) y el flujo asierta contra Mailpit que
//      el email cruzo. El destinatario es el email del cliente SEMBRADO (Ada = 1).
//      Cierra el borde diferido de H0.4, ahora dentro de la app corriendo. ----
const MAILPIT_HOST = process.env.CAK_MAILPIT_HOST ?? '172.23.0.166';
const MAILPIT = `http://${MAILPIT_HOST}:18025/api/v1/messages`;
const smtpEnv = { SMTP_HOST: MAILPIT_HOST, SMTP_PORT: '11025' };
const borde = { steps: [
  { method: 'DELETE', url: MAILPIT, expectStatus: 200 },                                                                   // 0: reset del buzon
  { method: 'POST', path: '/alta', body: { clienteId: 1, monto: 250 }, expectStatus: 200, expectBodyIncludes: 'PENDIENTE' }, // 1: alta de Ada
  { method: 'GET', url: MAILPIT, expectStatus: 200, expectBodyIncludes: 'ada@example.com' },                               // 2: el email cruzo a Mailpit
] };
const bordeGood = await svc.verify({ tenantId: 't', projectId: 'p', unitId: 'pedidos-ensamblada-borde', app: spec(serviceFile, smtpEnv), scenario: borde });
console.log('BORDE EMAIL (manda) ->', bordeGood.verdict, '|', bordeGood.detail);

// Contraprueba del borde: un alta que NO notifica -> el email nunca cruza -> falla
// en el paso del borde (una migracion que perdio el efecto de salida).
const NO_NOTIFY = { name: 'PedidoService', content: [
  'import java.math.BigDecimal; import java.util.List;',
  'public class PedidoService {',
  '  private final PersistencePort persistence; private final NotificationPort notification;',
  '  public PedidoService(PersistencePort p, NotificationPort n){ this.persistence=p; this.notification=n; }',
  '  public Pedido alta(Long clienteId, BigDecimal monto){ if (monto==null||monto.signum()<=0) throw new ValidacionException("monto"); Cliente c=persistence.findCliente(clienteId); if(c==null) throw new ValidacionException("cliente"); Pedido p=new Pedido(c,monto); persistence.save(p); /* BUG: no notifica */ return p; }',
  '  public Pedido confirmar(Long id){ Pedido p=persistence.findPedido(id); if(p==null) throw new ValidacionException("no existe"); p.confirmar(); persistence.save(p); return p; }',
  '  public List<Pedido> listar(EstadoPedido filtro){ return persistence.listar(filtro); }',
  '}',
].join('\n') };
const bordeBad = await svc.verify({ tenantId: 't', projectId: 'p', unitId: 'pedidos-ensamblada-borde', app: spec(NO_NOTIFY, smtpEnv), scenario: borde });
console.log('BORDE EMAIL (no manda) ->', bordeBad.verdict, '| step', bordeBad.failedStep);

const ok = good.verdict === 'passed' && bad.verdict === 'failed' && bad.failedStep === 2
  && bordeGood.verdict === 'passed' && bordeBad.verdict === 'failed' && bordeBad.failedStep === 2;
console.log(ok
  ? 'ENSAMBLADO V3 OK: la app «Pedidos» ensamblada (servicio migrado + andamiaje del destino, sembrada desde el fixture canonico) corrio; los 3 flujos reales la atravesaron con estado hilado, el borde de email cruzo a Mailpit (destinatario del cliente sembrado) — y se cazan tanto un confirmar roto como un alta que pierde el email.'
  : 'ENSAMBLADO V3 FALLO');
process.exit(ok ? 0 : 1);
