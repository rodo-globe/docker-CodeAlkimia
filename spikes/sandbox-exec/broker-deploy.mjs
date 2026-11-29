// Deploy de la app destino vía el broker (decisión #53/#55), usando el
// BrokerDeployer REAL del core. `up` construye+corre una app Java mínima que
// sirve HTTP; `down` la baja. El cliente la ve corriendo en el puerto publicado.
//   node broker-deploy.mjs up    (ver broker-app-smoke.sh)
//   node broker-deploy.mjs down
import { BrokerDeployer } from '/workspace/core/dist/modules/runner/broker-deployer.js';

const d = new BrokerDeployer(process.env.CAK_EXEC_BROKER_URL);
const mode = process.argv[2] ?? 'up';
const APP_ID = 'hello-demo';

if (mode === 'down') {
  console.log('DOWN ->', JSON.stringify(await d.down(APP_ID)));
} else {
  const APP = `import com.sun.net.httpserver.*;
import java.net.InetSocketAddress;
import java.io.OutputStream;
public class App {
  public static void main(String[] a) throws Exception {
    HttpServer s = HttpServer.create(new InetSocketAddress(8080), 0);
    s.createContext("/", ex -> {
      try {
        byte[] b = "Pedidos (migrado) corriendo via el broker de ejecucion\\n".getBytes();
        ex.sendResponseHeaders(200, b.length);
        OutputStream os = ex.getResponseBody(); os.write(b); os.close();
      } catch (Exception e) {}
    });
    s.start();
    System.out.println("app listening on 8080");
  }
}`;
  const DOCKERFILE = `FROM eclipse-temurin:21-jdk
WORKDIR /app
COPY . /app
RUN javac App.java
EXPOSE 8080
CMD ["java","App"]`;
  const spec = { appId: APP_ID, dockerfile: DOCKERFILE, files: [{ path: 'App.java', content: APP }], internalPort: 8080, hostPort: 14300 };
  console.log('UP ->', JSON.stringify(await d.up(spec)));
}
