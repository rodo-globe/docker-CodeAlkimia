/**
 * Verifies SQL Server as the database of the origin FROM THE PRODUCT, through
 * its API: a test project, the SQL Server of the profile `source-db` declared
 * as its origin database, the test of access and one ingestion of a minimal
 * source code written for this verification. It prints what the product
 * answers; it writes nothing straight into the product's database.
 *
 * It runs inside `cak-node` (see run.sh). The database is the one seed.sh
 * creates. It can be run again: every step looks before it writes.
 */
import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const BASE = process.env.CAK_API ?? 'http://localhost:3001';
const TENANT = process.env.CAK_TENANT ?? '00000000-0000-0000-0000-000000000001';
const EMAIL = process.env.CAK_EMAIL ?? 'admin@demo.io';
const PASSWORD = process.env.CAK_PASSWORD;
const ORIGIN = {
  host: process.env.CAK_ORIGIN_HOST ?? '172.23.0.166',
  port: Number(process.env.CAK_ORIGIN_PORT ?? 11433),
  database: 'cak_origen_prueba',
  schema: 'logística',
};
const ACCOUNT = process.env.CAK_ORIGIN_ACCOUNT ?? 'cak_lector';
const ACCOUNT_PASSWORD = process.env.CAK_ORIGIN_PASSWORD;
const PROJECT_NAME = process.env.CAK_PROJECT_NAME ?? 'Origen SQL Server · proyecto de prueba';
const ARCHIVE = 'origen-sqlserver-prueba.tar.gz';

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const out = (title, value) => console.log(`\n## ${title}\n${typeof value === 'string' ? value : JSON.stringify(value, null, 1)}`);

/** Minimal source code: a few JPA classes and a script of DDL that name the tables of the origin. */
const SOURCES = {
  'src/main/java/stock/model/Deposito.java': `package stock.model;

import javax.persistence.*;

@Entity
@Table(name = "Depósito", schema = "logística")
public class Deposito {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "Depósito ID")
    private Integer id;

    @Column(name = "Código", length = 6, nullable = false, unique = true)
    private String codigo;

    @Column(name = "Nombre", length = 120, nullable = false)
    private String nombre;

    @Column(name = "Activo", nullable = false)
    private boolean activo;

    @Version
    @Column(name = "Fila Versión")
    private byte[] version;
}
`,
  'src/main/java/stock/model/Articulo.java': `package stock.model;

import java.math.BigDecimal;
import java.util.UUID;
import javax.persistence.*;

@Entity
@Table(name = "Artículo", schema = "logística")
public class Articulo {
    @Id
    @Column(name = "GUID")
    private UUID guid;

    @Column(name = "SKU", length = 20, nullable = false)
    private String sku;

    @Column(name = "Precio Unitario", precision = 18, scale = 4, nullable = false)
    private BigDecimal precioUnitario;

    @Column(name = "Costo")
    private BigDecimal costo;

    @Column(name = "Existencia", nullable = false)
    private Long existencia;

    @Column(name = "Discontinuado", nullable = false)
    private boolean discontinuado;

    /** Declared by the code and absent from the database. */
    @Column(name = "Proveedor", length = 60)
    private String proveedor;
}
`,
  'src/main/java/stock/model/OrderId.java': `package stock.model;

import java.io.Serializable;

public class OrderId implements Serializable {
    private Short anio;
    private Integer number;
}
`,
  'src/main/java/stock/model/Order.java': `package stock.model;

import java.math.BigDecimal;
import java.util.Date;
import javax.persistence.*;

@Entity
@Table(name = "[Order]", schema = "logística")
@IdClass(OrderId.class)
public class Order {
    @Id
    @Column(name = "año")
    private Short anio;

    @Id
    @Column(name = "Number")
    private Integer number;

    @ManyToOne
    @JoinColumn(name = "Depósito ID", nullable = false)
    private Deposito deposito;

    @Column(name = "[Select]", length = 20, nullable = false)
    private String estado;

    @Temporal(TemporalType.TIMESTAMP)
    @Column(name = "Fecha", nullable = false)
    private Date fecha;

    @Column(name = "Total", precision = 12, scale = 2, nullable = false)
    private BigDecimal total;
}
`,
  'src/main/java/stock/model/OrderDetail.java': `package stock.model;

import java.math.BigDecimal;
import javax.persistence.*;

@Entity
@Table(name = "Order Details", schema = "logística")
public class OrderDetail {
    @Id
    @Column(name = "año")
    private Short anio;

    @Id
    @Column(name = "Number")
    private Integer number;

    @Id
    @Column(name = "Línea")
    private Short linea;

    @ManyToOne
    @JoinColumn(name = "Artículo", nullable = false)
    private Articulo articulo;

    @Column(name = "Cantidad", precision = 10, scale = 3, nullable = false)
    private BigDecimal cantidad;

    @Column(name = "Precio", nullable = false)
    private BigDecimal precio;
}
`,
  'src/main/java/stock/model/Remito.java': `package stock.model;

import javax.persistence.*;

/** A table the code declares and the database does not hold. */
@Entity
@Table(name = "Remito", schema = "logística")
public class Remito {
    @Id
    @Column(name = "Remito ID")
    private Long id;

    @Column(name = "Destino", length = 80)
    private String destino;
}
`,
  'db/schema.sql': `-- Structure the application ships with (T-SQL).
CREATE TABLE [logística].[Depósito] (
  [Depósito ID]  int IDENTITY(1,1) NOT NULL PRIMARY KEY,
  [Código]       nchar(6)      NOT NULL UNIQUE,
  [Nombre]       nvarchar(120) NOT NULL,
  [Activo]       bit           NOT NULL DEFAULT (1)
);
GO
CREATE TABLE [logística].[Movimiento] (
  [Movimiento ID]  bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
  [Depósito ID]    int           NOT NULL REFERENCES [logística].[Depósito] ([Depósito ID]),
  [Cantidad]       decimal(10,3) NOT NULL,
  [Registrado]     datetime2(0)  NOT NULL,
  [Detalle]        nvarchar(60)  NOT NULL
);
GO
`,
};

async function session() {
  const login = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tenantId: TENANT, email: EMAIL, password: PASSWORD }),
  });
  if (!login.ok) {
    throw new Error(`sign-in failed (${login.status})`);
  }
  const { token } = await login.json();
  const api = async (method, path, body) => {
    const response = await fetch(`${BASE}/api${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  api.upload = async (path, name, bytes) => {
    const form = new FormData();
    form.append('file', new Blob([bytes], { type: 'application/gzip' }), name);
    const response = await fetch(`${BASE}/api${path}`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: form });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  return api;
}

const must = (response, what) => {
  if (response.status >= 300) {
    throw new Error(`${what} (${response.status} ${JSON.stringify(response.body)})`);
  }
  return response.body;
};

function archive() {
  const dir = mkdtempSync(join(tmpdir(), 'cak-sqlserver-origin-'));
  const root = join(dir, 'src');
  for (const [path, content] of Object.entries(SOURCES)) {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  const file = join(dir, ARCHIVE);
  execSync(`tar -czf ${file} -C ${root} .`);
  return readFileSync(file);
}

async function project(api) {
  const found = must(await api('GET', `/projects?state=all&pageSize=100&q=${encodeURIComponent(PROJECT_NAME)}`), 'list projects').items.find(
    (p) => p.name === PROJECT_NAME,
  );
  if (found) {
    return found;
  }
  const clients = must(await api('GET', '/clients?status=active&pageSize=100'), 'list clients').items;
  const client = clients.find((c) => c.is_self) ?? clients[0];
  const created = must(
    await api('POST', '/projects', { clientId: client.id, name: PROJECT_NAME, kind: 'migration', sourceProfile: 'java-seam-jsf', targetProfile: 'angular-node' }),
    'create the project',
  );
  must(
    await api('PUT', `/projects/${created.id}/config/technologies`, {
      values: { kind: 'migration', sourceProfile: 'java-seam-jsf', sourceDbms: 'sqlserver', targetProfile: 'angular-node', targetDbms: 'postgresql' },
    }),
    'save the technologies',
  );
  return created;
}

async function tested(api, projectId, section) {
  const launched = must(await api('POST', `/projects/${projectId}/config/${section}/test`), `launch the test of ${section}`);
  for (let i = 0; i < 90; i += 1) {
    const view = must(await api('GET', `/projects/${projectId}/config`), 'read the configuration').sections[section];
    if (view.test && view.test.status !== 'running') {
      return { job: launched.job, test: view.test };
    }
    await wait(1000);
  }
  throw new Error(`the test of ${section} did not finish in time`);
}

async function main() {
  if (!PASSWORD || !ACCOUNT_PASSWORD) {
    throw new Error('CAK_PASSWORD and CAK_ORIGIN_PASSWORD are required');
  }
  const api = await session();
  const created = await project(api);
  const id = created.id;
  out('project', { id, code: created.code, name: created.name });

  // The network policy: by service name the server is one of the platform's own networks.
  if (process.env.CAK_TRY_SERVICE_NAME === '1') {
    const denied = await api('PUT', `/projects/${id}/config/origin-database`, {
      values: { ...ORIGIN, host: 'sqlserver', port: 1433 },
      confirm: true,
    });
    out('origin database by service name (expected: refused or failing its test)', denied);
    if (denied.status < 300) {
      must(await api('POST', `/projects/${id}/secrets`, { purpose: 'origin-database', kind: 'password', username: ACCOUNT, password: ACCOUNT_PASSWORD }), 'load the credential');
      out('test by service name', await tested(api, id, 'origin-database'));
    }
  }

  must(await api('POST', `/projects/${id}/secrets`, { purpose: 'origin-database', kind: 'password', username: ACCOUNT, password: ACCOUNT_PASSWORD }), 'load the credential');
  out('origin database saved', must(await api('PUT', `/projects/${id}/config/origin-database`, { values: ORIGIN, confirm: true }), 'save the origin database'));
  out('test of access', await tested(api, id, 'origin-database'));

  if (process.env.CAK_ONLY_ACCESS === '1') {
    return;
  }

  const sections = must(await api('GET', `/projects/${id}/config`), 'read the configuration').sections;
  if (sections.source.archive?.name !== ARCHIVE || process.env.CAK_UPLOAD === '1') {
    await api('PUT', `/quota/projects/${id}`, { quota: 50 });
    must(await api('PUT', `/projects/${id}/config/source`, { values: { type: 'archive' }, confirm: true }), 'save the source');
    must(await api.upload(`/projects/${id}/source/archive`, ARCHIVE, archive()), 'upload the archive');
    out('test of the source', await tested(api, id, 'source'));
  }

  const launched = must(await api('POST', `/projects/${id}/ingests`, {}), 'launch the ingestion');
  let ingest = launched.ingest;
  for (let i = 0; i < 400 && ['queued', 'running'].includes(ingest.state); i += 1) {
    await wait(1500);
    ingest = must(await api('GET', `/projects/${id}/ingests/${launched.ingest.id}`), 'read the ingestion');
  }
  out('ingestion', {
    id: ingest.id,
    state: ingest.state,
    job: launched.job.id,
    stages: (ingest.stages ?? []).map((s) => ({ stage: s.id ?? s.code ?? s.stage, state: s.state, detail: s.detail ?? s.summary ?? s.failure ?? undefined })),
  });

  out('data model: summary', (await api('GET', `/projects/${id}/data-model/summary`)).body);
  const tables = (await api('GET', `/projects/${id}/data-model/tables?pageSize=100`)).body;
  out('data model: tables', tables);
  for (const table of tables?.items ?? []) {
    out(`data model: table ${table.schema ?? ''}.${table.name}`, (await api('GET', `/projects/${id}/data-model/tables/${table.id}`)).body);
  }
  out('data model: diagram', (await api('GET', `/projects/${id}/data-model/diagram`)).body);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
