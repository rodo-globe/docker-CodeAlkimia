// Email V3: verificación de flujo del BORDE (el punto de integración #44) sobre
// el broker (#55) + mailpit. Cierra el flujo del email diferido de H0.4. La app
// migrada, en POST /alta, manda el email de confirmación por SMTP a mailpit; el
// FlowVerificationService maneja el flujo e incluye un PASO DE BORDE que le
// pregunta a mailpit si el email salió. Fiel (manda) -> passed; divergente (no
// manda) -> failed en el paso del borde.
//   docker exec -e CAK_EXEC_BROKER_URL=http://cak-exec-broker:8077 cak-node \
//     node /tmp/email-v3.mjs       (ver email-v3-smoke.sh)
import { FlowVerificationService } from '/workspace/core/dist/modules/equivalence/flow-verification.service.js';
import { BrokerDeployer } from '/workspace/core/dist/modules/runner/broker-deployer.js';

const deployer = new BrokerDeployer(process.env.CAK_EXEC_BROKER_URL);
const records = [];
const eq = { record: async (t, p, u, r) => { records.push({ u, level: r.level, verdict: r.verdict }); } };
const MAILPIT_HOST = process.env.CAK_MAILPIT_HOST ?? '172.23.0.166';
const MAILPIT = `http://${MAILPIT_HOST}:18025/api/v1/messages`;

// App destino mínima: en POST /alta manda el email por SMTP (raw, char 13/10 para
// el CRLF, sin backslashes). DIVERGE omite el envío (el bug del borde).
const APP = `import com.sun.net.httpserver.*;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.io.*;
import java.util.concurrent.atomic.*;
public class App {
  static final AtomicInteger seq = new AtomicInteger(0);
  static final boolean diverge = System.getenv("DIVERGE") != null;
  static final String SMTP_HOST = System.getenv().getOrDefault("SMTP_HOST","172.23.0.166");
  static final int SMTP_PORT = Integer.parseInt(System.getenv().getOrDefault("SMTP_PORT","11025"));
  static final String Q = Character.toString((char)34);
  static final String CRLF = "" + (char)13 + (char)10;
  public static void main(String[] a) throws Exception {
    HttpServer s = HttpServer.create(new InetSocketAddress(8080), 0);
    s.createContext("/alta", ex -> {
      try {
        if (!ex.getRequestMethod().equals("POST")) { send(ex,405,"{}"); return; }
        int id = seq.incrementAndGet();
        if (!diverge) { try { sendMail("confirmacion@pedidos.example", id); } catch (Exception e) { System.out.println("mail error " + e); } }
        send(ex, 200, "{"+Q+"id"+Q+":"+id+","+Q+"estado"+Q+":"+Q+"PENDIENTE"+Q+"}");
      } catch (Exception e) {}
    });
    s.start();
    System.out.println("email app listening diverge=" + diverge + " smtp=" + SMTP_HOST + ":" + SMTP_PORT);
  }
  static void sendMail(String to, int id) throws Exception {
    try (Socket sock = new Socket(SMTP_HOST, SMTP_PORT)) {
      sock.setSoTimeout(4000);
      BufferedReader in = new BufferedReader(new InputStreamReader(sock.getInputStream()));
      OutputStream out = sock.getOutputStream();
      in.readLine();
      w(out,in,"HELO cak");
      w(out,in,"MAIL FROM:<app@cak>");
      w(out,in,"RCPT TO:<"+to+">");
      w(out,in,"DATA");
      out.write(("Subject: Confirmacion de pedido "+id+CRLF+"To: "+to+CRLF+CRLF+"Su pedido fue registrado."+CRLF+"."+CRLF).getBytes());
      out.flush(); in.readLine();
      w(out,in,"QUIT");
    }
  }
  static void w(OutputStream out, BufferedReader in, String c) throws Exception { out.write((c+CRLF).getBytes()); out.flush(); in.readLine(); }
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

function spec(diverge) {
  const env = { SMTP_HOST: MAILPIT_HOST, SMTP_PORT: '11025' };
  if (diverge) env.DIVERGE = '1';
  return { appId: 'email-demo', dockerfile: DOCKERFILE, files: [{ path: 'App.java', content: APP }], internalPort: 8080, hostPort: 14300, env };
}

const scenario = { steps: [
  { method: 'DELETE', url: MAILPIT, expectStatus: 200 },
  { method: 'POST', path: '/alta', body: { clienteId: 7, monto: 100 }, expectStatus: 200 },
  { method: 'GET', url: MAILPIT, expectStatus: 200, expectBodyIncludes: 'confirmacion@pedidos.example' },
]};

const svc = new FlowVerificationService(deployer, eq);
const good = await svc.verify({ tenantId: 't', projectId: 'p', unitId: 'alta-email-flow', app: spec(false), scenario });
console.log('FIEL (manda email)    ->', good.verdict, '|', good.detail);
const bad = await svc.verify({ tenantId: 't', projectId: 'p', unitId: 'alta-email-flow', app: spec(true), scenario });
console.log('DIVERGENTE (no manda) ->', bad.verdict, '|', bad.detail, '| step', bad.failedStep);
const ok = good.verdict === 'passed' && bad.verdict === 'failed';
console.log(ok ? 'EMAIL V3 OK: el motor verifico que el email cruza el borde (mailpit); caza la app que no lo manda' : 'EMAIL V3 FALLO');
process.exit(ok ? 0 : 1);
