// HOM-002 it.5b-iii-a — DEPLOY MULTI-CONTENEDOR (decisión #62): el broker levanta la
// app destino JUNTO a un sidecar de dependencia (del allowlist) en una red PROPIA del
// deploy, y la app lo alcanza por su alias. Dos propiedades:
//   1) conectividad app<->sidecar en la red por-deploy (el sidecar sube, el app lo ve);
//   2) el ALLOWLIST se aplica: una imagen no-allowlisted (derivada del cliente) se rechaza.
//   CAK_EXEC_BROKER_URL
import { BrokerDeployer } from '/workspace/core/dist/modules/runner/broker-deployer.js';

if (!process.env.CAK_EXEC_BROKER_URL) { console.log('falta env CAK_EXEC_BROKER_URL'); process.exit(2); }
const deployer = new BrokerDeployer(process.env.CAK_EXEC_BROKER_URL);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// App mínima: /dep-check abre un socket al sidecar "mailpit" (alias en la red del deploy)
// y reporta si lo alcanza. Q = char 34 para evitar backslashes en el JSON.
const APP = `import com.sun.net.httpserver.*;
import java.net.*;
import java.io.*;
public class App {
  static final String Q = Character.toString((char)34);
  public static void main(String[] a) throws Exception {
    HttpServer s = HttpServer.create(new InetSocketAddress(8080), 0);
    s.createContext("/dep-check", ex -> {
      boolean ok = false;
      try (Socket so = new Socket()) { so.connect(new InetSocketAddress("mailpit", 8025), 1500); ok = true; } catch (Exception e) {}
      byte[] b = ("{"+Q+"dep"+Q+":"+Q+(ok ? "ok" : "fail")+Q+"}").getBytes();
      try { ex.sendResponseHeaders(200, b.length); OutputStream os = ex.getResponseBody(); os.write(b); os.close(); } catch (IOException e) {}
    });
    s.createContext("/", ex -> { try { byte[] b = "ok".getBytes(); ex.sendResponseHeaders(200, b.length); OutputStream os = ex.getResponseBody(); os.write(b); os.close(); } catch (IOException e) {} });
    s.start();
    System.out.println("sidecar-check app listening");
  }
}`;
const DOCKERFILE = 'FROM eclipse-temurin:21-jdk\nWORKDIR /app\nCOPY . /app\nRUN javac App.java\nEXPOSE 8080\nCMD ["java","App"]';
const base = { dockerfile: DOCKERFILE, files: [{ path: 'App.java', content: APP }], internalPort: 8080 };

// 1) App + sidecar mailpit (allowlisted) en la red por-deploy.
const spec = { ...base, appId: 'hom-sidecar', hostPort: 14320, dependencies: [{ name: 'mailpit', image: 'axllent/mailpit:v1.21' }] };
let depOk = false;
try {
  const dep = await deployer.up(spec);
  console.log('deploy app+sidecar ->', dep.url);
  for (let i = 0; i < 30; i++) {
    try { const r = await fetch(dep.url + '/dep-check'); const j = await r.json(); if (j.dep === 'ok') { depOk = true; break; } } catch {}
    await sleep(1000);
  }
} finally { await deployer.down(spec.appId).catch(() => {}); }
console.log('conectividad app -> sidecar (por alias en la red del deploy):', depOk ? 'OK' : 'FALLO');

// 2) ALLOWLIST: una imagen no-allowlisted (p.ej. derivada del cliente) se rechaza.
let rejected = false;
try {
  await deployer.up({ ...base, appId: 'hom-sidecar-bad', hostPort: 14321, dependencies: [{ name: 'cache', image: 'redis:alpine' }] });
  await deployer.down('hom-sidecar-bad').catch(() => {});
} catch (e) { rejected = /allowlist/i.test(String(e && e.message)); }
console.log('allowlist aplicado (imagen no-allowlisted rechazada):', rejected ? 'OK' : 'FALLO');

const ok = depOk && rejected;
console.log(ok
  ? 'SIDECAR V3 OK: el broker levanto la app JUNTO a un sidecar (allowlisted) en su red por-deploy y la app lo alcanzo por alias; una imagen no-allowlisted fue rechazada. Deploy multi-contenedor (#62) andando.'
  : 'SIDECAR V3 FALLO');
process.exit(ok ? 0 : 1);
