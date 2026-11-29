// Prueba e2e del motor de nivel V3 (verificación de flujo) sobre el broker
// (US-023, habilitado por #55). El FlowVerificationService REAL del core levanta
// una app destino vía el broker, la MANEJA por un flujo de 2 pasos con estado
// (crear un pedido, capturar su id, consultarlo), compara el flujo observado
// contra el oráculo y registra V3; luego baja la app. Fiel -> passed; una app
// que deja el pedido en estado equivocado -> failed en el paso 1.
//   docker exec -e CAK_EXEC_BROKER_URL=http://cak-exec-broker:8077 cak-node \
//     node /tmp/v3-flow.mjs       (ver v3-flow-smoke.sh)
import { FlowVerificationService } from '/workspace/core/dist/modules/equivalence/flow-verification.service.js';
import { BrokerDeployer } from '/workspace/core/dist/modules/runner/broker-deployer.js';

const deployer = new BrokerDeployer(process.env.CAK_EXEC_BROKER_URL);
const records = [];
const eq = { record: async (t, p, u, r) => { records.push({ u, level: r.level, verdict: r.verdict }); } };

// App destino mínima con un flujo con estado. El JSON se arma con char 34 para
// evitar backslashes (capas de escaping). DIVERGE inyecta el bug de flujo.
const APP = `import com.sun.net.httpserver.*;
import java.net.InetSocketAddress;
import java.io.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
public class App {
  static final ConcurrentHashMap<Integer,String> pedidos = new ConcurrentHashMap<>();
  static final AtomicInteger seq = new AtomicInteger(0);
  static final boolean diverge = System.getenv("DIVERGE") != null;
  static final String Q = Character.toString((char)34);
  public static void main(String[] a) throws Exception {
    HttpServer s = HttpServer.create(new InetSocketAddress(8080), 0);
    s.createContext("/alta", ex -> {
      try {
        if (!ex.getRequestMethod().equals("POST")) { send(ex,405,"{}"); return; }
        int id = seq.incrementAndGet();
        pedidos.put(id, "PENDIENTE");
        send(ex, 200, obj(id, "PENDIENTE"));
      } catch (Exception e) {}
    });
    s.createContext("/pedido/", ex -> {
      try {
        String p = ex.getRequestURI().getPath();
        int id = Integer.parseInt(p.substring("/pedido/".length()));
        String estado = pedidos.get(id);
        if (estado == null) { send(ex,404,"{}"); return; }
        if (diverge) estado = "CONFIRMADO";
        send(ex, 200, obj(id, estado));
      } catch (Exception e) { try { send(ex,400,"{}"); } catch (Exception x) {} }
    });
    s.start();
    System.out.println("flow app listening diverge=" + diverge);
  }
  static String obj(int id, String estado){ return "{"+Q+"id"+Q+":"+id+","+Q+"estado"+Q+":"+Q+estado+Q+"}"; }
  static void send(HttpExchange ex, int code, String body) throws IOException {
    byte[] b = body.getBytes(); ex.sendResponseHeaders(code, b.length);
    OutputStream os = ex.getResponseBody(); os.write(b); os.close();
  }
}`;

const DOCKERFILE = `FROM eclipse-temurin:21-jdk
WORKDIR /app
COPY . /app
RUN javac App.java
EXPOSE 8080
CMD ["java","App"]`;

function spec(env) {
  const s = { appId: 'flow-demo', dockerfile: DOCKERFILE, files: [{ path: 'App.java', content: APP }], internalPort: 8080, hostPort: 14300 };
  if (env) s.env = env;
  return s;
}

const scenario = { steps: [
  { method: 'POST', path: '/alta', body: { clienteId: 1, monto: 100 }, expectStatus: 200, capture: { as: 'id', pattern: '"id":(\\d+)' } },
  { method: 'GET', path: '/pedido/{id}', expectStatus: 200, expectBodyIncludes: 'PENDIENTE' },
]};

const svc = new FlowVerificationService(deployer, eq);
const good = await svc.verify({ tenantId: 't', projectId: 'p', unitId: 'alta-flow', app: spec(null), scenario });
console.log('FIEL       ->', good.verdict, '|', good.detail);
const bad = await svc.verify({ tenantId: 't', projectId: 'p', unitId: 'alta-flow', app: spec({ DIVERGE: '1' }), scenario });
console.log('DIVERGENTE ->', bad.verdict, '|', bad.detail, '| step', bad.failedStep);
const ok = good.verdict === 'passed' && bad.verdict === 'failed' && bad.failedStep === 1;
console.log(ok ? 'V3 E2E OK: el motor manejo la app corriendo, paso el flujo fiel y cazo el divergente' : 'V3 E2E FALLO');
process.exit(ok ? 0 : 1);
