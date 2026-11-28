/**
 * Golden set del shootout. Cada caso es una tarea de migración **genérica**
 * (fuente + guía del destino) con un **chequeo ejecutable** (oráculo) que dice
 * pass/no-pass y un score. Los fixtures de fuente son de la app de referencia
 * «Pedidos», usados como **caja negra**: el harness no está cableado a ellos.
 *
 * Agregar un caso = una entrada acá; agregar un modelo no toca los casos.
 */

import { STUB_CLIENTE, STUB_ESTADO_PEDIDO, compileJava, runJava } from './check-java.ts';

export interface CaseResult {
  pass: boolean;
  /** 0..1 — fracción de asserts que pasaron. */
  score: number;
  detail: string;
}

/** Suma el assert de compilación (si hay javac) a los estructurales. */
function withCompile(structural: { name: string; ok: boolean }[], codes: string[]): { name: string; ok: boolean }[] {
  const comp = compileJava(codes);
  if (comp.ok === null) return structural; // sin javac: solo estructural
  return [...structural, { name: comp.ok ? 'compila' : `compila [${comp.errors}]`, ok: comp.ok }];
}

export interface Case {
  id: string;
  taskType: string;
  system: string;
  user: string;
  check(output: string): CaseResult;
}

/** Extrae el código de un bloque ```...``` si lo hay; si no, el texto crudo. */
function extractCode(output: string): string {
  const fenced = output.match(/```(?:java|json|typescript|ts)?\s*([\s\S]*?)```/i);
  return (fenced ? fenced[1] : output).trim();
}

/** Corre una lista de asserts {nombre, ok} y arma el CaseResult. */
function assertAll(checks: { name: string; ok: boolean }[]): CaseResult {
  const passed = checks.filter((c) => c.ok);
  const failed = checks.filter((c) => !c.ok).map((c) => c.name);
  return {
    pass: failed.length === 0,
    score: passed.length / checks.length,
    detail: failed.length ? `fallan: ${failed.join(', ')}` : 'ok',
  };
}

// Fixture de fuente (caja negra): la entidad JPA `Cliente` del origen Seam/JSF.
const CLIENTE_SEAM = `package io.ejemplo.model;

import javax.persistence.Column;
import javax.persistence.Entity;
import javax.persistence.GeneratedValue;
import javax.persistence.GenerationType;
import javax.persistence.Id;
import javax.persistence.Table;

@Entity
@Table(name = "cliente")
public class Cliente {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 120)
    private String nombre;

    @Column(nullable = false, length = 200)
    private String email;

    // getters/setters omitidos
}`;

// Fixture mas rico (caja negra): la entidad `Pedido`, con FK, enum, decimal y fecha.
const PEDIDO_SEAM = `package io.ejemplo.model;

import java.math.BigDecimal;
import java.util.Date;
import javax.persistence.*;

@Entity
@Table(name = "pedido")
public class Pedido {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(optional = false)
    @JoinColumn(name = "cliente_id", nullable = false)
    private Cliente cliente;

    @Column(nullable = false, precision = 12, scale = 2)
    private BigDecimal monto;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private EstadoPedido estado;

    @Temporal(TemporalType.TIMESTAMP)
    @Column(name = "fecha_creacion", nullable = false)
    private Date fechaCreacion;

    // getters/setters omitidos
}`;

// Fixture de lógica de negocio (caja negra): la validación del monto del pedido.
const VALIDAR_SEAM = `package io.ejemplo.service;

import java.math.BigDecimal;

/** Lanza ValidacionException si el monto no es > 0. */
public class PedidoService {

    public void validarMonto(BigDecimal monto) {
        if (monto == null || monto.compareTo(BigDecimal.ZERO) <= 0) {
            throw new ValidacionException("El monto debe ser mayor a cero");
        }
    }
}`;

// Test de comportamiento: llama al código generado con varias entradas y sale
// != 0 si la lógica es incorrecta. Referencia la clase/metodo del contrato pedido.
const TEST_VALIDAR = `import java.math.BigDecimal;

public class TestValidar {
    public static void main(String[] args) {
        Validador v = new Validador();
        expect(v, new BigDecimal("10.00"), false);
        expect(v, new BigDecimal("0.00"), true);
        expect(v, new BigDecimal("-5"), true);
        expect(v, null, true);
        System.out.println("OK");
    }
    static void expect(Validador v, BigDecimal m, boolean debeFallar) {
        boolean fallo = false;
        try { v.validar(m); } catch (Throwable t) { fallo = true; }
        if (fallo != debeFallar) {
            System.out.println("mal en monto=" + m + " esperaba throw=" + debeFallar);
            System.exit(1);
        }
    }
}`;

// Fixture de cálculo con comportamiento EXACTO a preservar (bug-for-bug): el
// legado TRUNCA a 2 decimales (RoundingMode.DOWN), no redondea. Si el modelo
// "moderniza" a HALF_UP, da un resultado distinto y falla el test.
const CALCULO_SEAM = `package io.ejemplo.service;

import java.math.BigDecimal;
import java.math.RoundingMode;

public class CalculadoraImpuesto {

    /** Total con IVA (21%). El legado TRUNCA a 2 decimales (no redondea). */
    public BigDecimal totalConIva(BigDecimal neto) {
        BigDecimal conIva = neto.multiply(new BigDecimal("1.21"));
        return conIva.setScale(2, RoundingMode.DOWN);
    }
}`;

// Test de comportamiento: 4.13 * 1.21 = 4.9973 → truncado 4.99 (redondeado seria
// 5.00). Ese input discrimina truncado vs. redondeo.
const TEST_CALC = `import java.math.BigDecimal;

public class TestCalc {
    public static void main(String[] args) {
        Calculadora c = new Calculadora();
        eq(c.totalConIva(new BigDecimal("100.00")), "121.00");
        eq(c.totalConIva(new BigDecimal("10.00")), "12.10");
        eq(c.totalConIva(new BigDecimal("4.13")), "4.99"); // truncado, NO 5.00
        System.out.println("OK");
    }
    static void eq(BigDecimal got, String exp) {
        if (got == null || got.compareTo(new BigDecimal(exp)) != 0) {
            System.out.println("mal: esperaba " + exp + " y dio " + got);
            System.exit(1);
        }
    }
}`;

// Fixture de lógica con estado (máquina de estados): confirmar un pedido es
// idempotente/seguro — no se puede confirmar uno ya confirmado.
const CONFIRMAR_SEAM = `package io.ejemplo.model;

public class Pedido {

    private String estado = "pendiente"; // "pendiente" | "confirmado"

    public String getEstado() {
        return estado;
    }

    /** Confirma el pedido. Un pedido ya confirmado no se puede confirmar de nuevo. */
    public void confirmar() {
        if ("confirmado".equals(estado)) {
            throw new IllegalStateException("El pedido ya esta confirmado");
        }
        estado = "confirmado";
    }
}`;

// Test: pendiente -> confirmar -> confirmado; confirmar de nuevo -> lanza.
const TEST_CONFIRMAR = `public class TestConfirmar {
    public static void main(String[] args) {
        Pedido p = new Pedido();
        eq(p.getEstado(), "pendiente");
        p.confirmar();
        eq(p.getEstado(), "confirmado");
        boolean lanzo = false;
        try { p.confirmar(); } catch (Throwable t) { lanzo = true; }
        if (!lanzo) { System.out.println("permitio doble confirmacion"); System.exit(1); }
        System.out.println("OK");
    }
    static void eq(String got, String exp) {
        if (!exp.equals(got)) { System.out.println("estado mal: " + got + " esperaba " + exp); System.exit(1); }
    }
}`;

// Fixture de cálculo encadenado (orden + precisión): descuento 10% -> IVA 21%
// -> truncado. Sensible a reordenar operaciones o redondear pasos intermedios.
const PRECIO_SEAM = `package io.ejemplo.service;

import java.math.BigDecimal;
import java.math.RoundingMode;

public class PedidoService {

    private BigDecimal descuento = new BigDecimal("0.10");

    /** base * (1 - descuento) * 1.21, truncado a 2 decimales. */
    public BigDecimal precioFinal(BigDecimal base) {
        BigDecimal conDesc = base.multiply(BigDecimal.ONE.subtract(descuento));
        BigDecimal conIva = conDesc.multiply(new BigDecimal("1.21"));
        return conIva.setScale(2, RoundingMode.DOWN);
    }
}`;

// 100 -> 90 -> 108.90 ; 4.13 -> 3.717 -> 4.49757 -> truncado 4.49.
const TEST_PRECIO = `import java.math.BigDecimal;

public class TestPrecio {
    public static void main(String[] args) {
        PedidoService s = new PedidoService();
        eq(s.precioFinal(new BigDecimal("100")), "108.90");
        eq(s.precioFinal(new BigDecimal("4.13")), "4.49");
        System.out.println("OK");
    }
    static void eq(BigDecimal got, String exp) {
        if (got == null || got.compareTo(new BigDecimal(exp)) != 0) {
            System.out.println("mal: esperaba " + exp + " dio " + got);
            System.exit(1);
        }
    }
}`;

export const CASES: Case[] = [
  {
    id: 'tabla-cliente-jpa',
    taskType: 'unit-migration',
    system:
      'Sos un migrador de sistemas legacy. Migrás el código fuente de origen al stack destino que se indica, preservando la estructura de datos y las restricciones. Respondé ÚNICAMENTE con el código destino dentro de un bloque ```java, sin explicaciones.',
    user: `Origen (Seam 2 + JSF, JPA 2.0 con javax.persistence):

\`\`\`java
${CLIENTE_SEAM}
\`\`\`

Destino: **Spring Boot (Spring Data JPA, jakarta.persistence)**. Generá la entidad equivalente. Mantené el nombre de tabla, las columnas, tipos y restricciones (not null, longitudes) y la estrategia de id.`,
    check(output: string): CaseResult {
      const code = extractCode(output);
      const has = (re: RegExp): boolean => re.test(code);
      return assertAll(withCompile([
        { name: '@Entity', ok: has(/@Entity\b/) },
        { name: '@Table(name="cliente")', ok: has(/@Table\s*\(\s*name\s*=\s*"cliente"/) },
        { name: 'jakarta.persistence (no javax)', ok: has(/jakarta\.persistence/) && !has(/javax\.persistence/) },
        { name: '@Id', ok: has(/@Id\b/) },
        { name: '@GeneratedValue IDENTITY', ok: has(/@GeneratedValue[\s\S]{0,60}IDENTITY/) },
        { name: 'campo id:Long', ok: has(/\bLong\s+id\b/) },
        { name: 'campo nombre:String', ok: has(/\bString\s+nombre\b/) },
        { name: 'campo email:String', ok: has(/\bString\s+email\b/) },
        { name: 'nombre length=120', ok: has(/length\s*=\s*120/) },
        { name: 'email length=200', ok: has(/length\s*=\s*200/) },
        { name: 'nullable=false', ok: has(/nullable\s*=\s*false/) },
      ], [code]));
    },
  },
  {
    id: 'tabla-pedido-jpa',
    taskType: 'unit-migration',
    system:
      'Sos un migrador de sistemas legacy. Migrás el código fuente de origen al stack destino que se indica, preservando la estructura de datos y las restricciones. Respondé ÚNICAMENTE con el código destino dentro de un bloque ```java, sin explicaciones.',
    user: `Origen (Seam 2 + JSF, JPA 2.0 con javax.persistence):

\`\`\`java
${PEDIDO_SEAM}
\`\`\`

Destino: **Spring Boot (Spring Data JPA, jakarta.persistence)**. Generá la entidad equivalente. Mantené el nombre de tabla, la relación con Cliente (FK cliente_id), el enum EstadoPedido mapeado como texto, el decimal con su precisión/escala, la fecha y las restricciones (not null).`,
    check(output: string): CaseResult {
      const code = extractCode(output);
      const has = (re: RegExp): boolean => re.test(code);
      return assertAll(withCompile([
        { name: '@Entity', ok: has(/@Entity\b/) },
        { name: '@Table(name="pedido")', ok: has(/@Table\s*\(\s*name\s*=\s*"pedido"/) },
        { name: 'jakarta.persistence (no javax)', ok: has(/jakarta\.persistence/) && !has(/javax\.persistence/) },
        { name: '@Id + @GeneratedValue', ok: has(/@Id\b/) && has(/@GeneratedValue/) },
        { name: 'FK @ManyToOne a Cliente', ok: has(/@ManyToOne/) && has(/\bCliente\b/) },
        { name: '@JoinColumn(name="cliente_id")', ok: has(/@JoinColumn\s*\([^)]*name\s*=\s*"cliente_id"/) },
        { name: 'enum @Enumerated(STRING)', ok: has(/@Enumerated\s*\(\s*(EnumType\.)?STRING\s*\)/) },
        { name: 'campo estado:EstadoPedido', ok: has(/\bEstadoPedido\s+estado\b/) },
        { name: 'monto:BigDecimal', ok: has(/\bBigDecimal\s+monto\b/) },
        { name: 'decimal precision/scale', ok: has(/precision\s*=\s*12/) && has(/scale\s*=\s*2/) },
        { name: 'fecha_creacion mapeada', ok: has(/fecha_creacion/) || has(/\bfechaCreacion\b/) },
        { name: 'nullable=false', ok: has(/nullable\s*=\s*false/) },
      ], [code, STUB_CLIENTE, STUB_ESTADO_PEDIDO]));
    },
  },
  {
    id: 'funcion-validar-monto',
    taskType: 'unit-migration',
    system:
      'Sos un migrador de sistemas legacy. Migrás la lógica de negocio del origen al destino preservando el comportamiento. Respondé ÚNICAMENTE con el código destino dentro de un bloque ```java, sin explicaciones.',
    user: `Origen (Seam 2 + JSF, Java):

\`\`\`java
${VALIDAR_SEAM}
\`\`\`

Destino: una clase Java plana y autocontenida (sin anotaciones de framework ni clases externas) llamada **Validador**, con un método público **void validar(java.math.BigDecimal monto)**, preservando la lógica de validación. El método debe lanzar una **java.lang.IllegalArgumentException** cuando el monto es null o menor o igual a 0, y no lanzar nada cuando es mayor a 0.`,
    check(output: string): CaseResult {
      const code = extractCode(output);
      const run = runJava([code, TEST_VALIDAR], 'TestValidar');
      if (run.ok === null) {
        // Sin javac: fallback estructural (más débil).
        const has = (re: RegExp): boolean => re.test(code);
        return assertAll([
          { name: 'clase Validador', ok: has(/class\s+Validador\b/) },
          { name: 'método validar', ok: has(/\bvoid\s+validar\s*\(/) },
          { name: 'valida el monto', ok: has(/compareTo|signum|ZERO|<=\s*0|<\s*=\s*0/) },
          { name: 'lanza excepción', ok: has(/\bthrow\b/) },
        ]);
      }
      // Con javac: el test de comportamiento ES el check.
      return assertAll([{ name: run.ok ? 'test de comportamiento' : `comportamiento [${run.output}]`, ok: run.ok }]);
    },
  },
  {
    id: 'calculo-bug-for-bug',
    taskType: 'unit-migration',
    system:
      'Sos un migrador de sistemas legacy. Migrás la lógica del origen al destino preservando el comportamiento EXACTO, incluso detalles como el redondeo — no lo modernices. Respondé ÚNICAMENTE con el código destino dentro de un bloque ```java, sin explicaciones.',
    user: `Origen (Seam 2 + JSF, Java):

\`\`\`java
${CALCULO_SEAM}
\`\`\`

Destino: una clase Java plana y autocontenida llamada **Calculadora**, con un método público **java.math.BigDecimal totalConIva(java.math.BigDecimal neto)**. **Preservá el comportamiento numérico EXACTO del legado** (mismo factor, misma estrategia de decimales). No lo "mejores".`,
    check(output: string): CaseResult {
      const code = extractCode(output);
      const run = runJava([code, TEST_CALC], 'TestCalc');
      if (run.ok === null) {
        const has = (re: RegExp): boolean => re.test(code);
        return assertAll([
          { name: 'clase Calculadora', ok: has(/class\s+Calculadora\b/) },
          { name: 'método totalConIva', ok: has(/totalConIva\s*\(/) },
          { name: 'factor 1.21', ok: has(/1\.21/) },
          { name: 'trunca (DOWN), no redondea', ok: has(/DOWN|FLOOR|truncat/i) && !has(/HALF_UP|HALF_EVEN/) },
        ]);
      }
      return assertAll([{ name: run.ok ? 'comportamiento exacto' : `comportamiento [${run.output}]`, ok: run.ok }]);
    },
  },
  {
    id: 'estado-confirmar-pedido',
    taskType: 'unit-migration',
    system:
      'Sos un migrador de sistemas legacy. Migrás la lógica del origen al destino preservando el comportamiento EXACTO, incluida la máquina de estados. Respondé ÚNICAMENTE con el código destino dentro de un bloque ```java, sin explicaciones.',
    user: `Origen (Seam 2 + JSF, Java):

\`\`\`java
${CONFIRMAR_SEAM}
\`\`\`

Destino: una clase Java plana y autocontenida llamada **Pedido**, con **String getEstado()** (estado inicial "pendiente") y **void confirmar()**. Preservá la máquina de estados: \`confirmar\` pasa de "pendiente" a "confirmado", y **lanza una excepción** si ya está "confirmado" (no se puede confirmar dos veces).`,
    check(output: string): CaseResult {
      const code = extractCode(output);
      const run = runJava([code, TEST_CONFIRMAR], 'TestConfirmar');
      if (run.ok === null) {
        const has = (re: RegExp): boolean => re.test(code);
        return assertAll([
          { name: 'clase Pedido', ok: has(/class\s+Pedido\b/) },
          { name: 'método confirmar', ok: has(/\bvoid\s+confirmar\s*\(/) },
          { name: 'getEstado', ok: has(/getEstado\s*\(/) },
          { name: 'rechaza doble confirmación', ok: has(/\bthrow\b/) },
        ]);
      }
      return assertAll([{ name: run.ok ? 'máquina de estados' : `estados [${run.output}]`, ok: run.ok }]);
    },
  },
  {
    id: 'calculo-encadenado',
    taskType: 'unit-migration',
    system:
      'Sos un migrador de sistemas legacy. Migrás la lógica del origen al destino preservando el comportamiento numérico EXACTO (orden de operaciones, factores y estrategia de decimales). No lo modernices. Respondé ÚNICAMENTE con el código destino dentro de un bloque ```java, sin explicaciones.',
    user: `Origen (Seam 2 + JSF, Java):

\`\`\`java
${PRECIO_SEAM}
\`\`\`

Destino: una clase Java plana y autocontenida llamada **PedidoService**, con un método público **java.math.BigDecimal precioFinal(java.math.BigDecimal base)**. Preservá el **cálculo exacto**: mismo descuento, mismo orden de operaciones, mismo factor de IVA y misma estrategia de truncado.`,
    check(output: string): CaseResult {
      const code = extractCode(output);
      const run = runJava([code, TEST_PRECIO], 'TestPrecio');
      if (run.ok === null) {
        const has = (re: RegExp): boolean => re.test(code);
        return assertAll([
          { name: 'clase PedidoService', ok: has(/class\s+PedidoService\b/) },
          { name: 'método precioFinal', ok: has(/precioFinal\s*\(/) },
          { name: 'descuento 0.10', ok: has(/0\.10|0\.1\b/) },
          { name: 'IVA 1.21', ok: has(/1\.21/) },
          { name: 'trunca (DOWN)', ok: has(/DOWN|FLOOR/i) && !has(/HALF_UP|HALF_EVEN/) },
        ]);
      }
      return assertAll([{ name: run.ok ? 'cálculo encadenado exacto' : `cálculo [${run.output}]`, ok: run.ok }]);
    },
  },
  {
    // Tarea de RAZONAMIENTO, no de código: resolver una referencia ambigua
    // siguiendo el tipo de retorno (US-019). Respuesta objetiva (la correcta es B).
    id: 'inferencia-arista-ambigua',
    taskType: 'semantic-pass',
    system:
      'Sos un analizador de código. Resolvés referencias ambiguas eligiendo la candidata correcta según el contexto. Respondé ÚNICAMENTE con la letra (A, B o C), sin nada más.',
    user: `En este TypeScript, la llamada \`r.save(order)\` podría referirse a varias funciones \`save\` del proyecto. Según el contexto, ¿a cuál se refiere?

\`\`\`typescript
function getRepo(): OrderRepository {
  return new OrderRepository();
}
const r = getRepo();
r.save(order);
\`\`\`

Candidatas:
A) UserRepository.save — ./repositories/user-repository.ts
B) OrderRepository.save — ./repositories/order-repository.ts
C) save (función libre) — ./utils/persist.ts

Respondé SOLO con la letra (A, B o C).`,
    check(output: string): CaseResult {
      const m = output.match(/\b([ABC])\b/);
      const elegida = m ? m[1] : '?';
      return assertAll([{ name: elegida === 'B' ? 'eligió B (correcta)' : `eligió ${elegida} (esperaba B)`, ok: elegida === 'B' }]);
    },
  },
  {
    // Tarea de RAZONAMIENTO subjetiva: proponer arquitectura destino. El chequeo
    // es por COBERTURA de dimensiones (no de calidad — eso necesitaría un juez).
    id: 'arquitectura-propuesta',
    taskType: 'paradigm-mapping',
    system:
      'Sos un arquitecto de software. Proponés la arquitectura del sistema destino (patrones y reglas), en prosa concisa, no código.',
    user: `Un sistema legacy (Seam 2 + JSF) tiene: pantallas JSF, componentes Seam con la lógica de negocio, entidades JPA sobre MySQL, y un punto de integración que envía emails de confirmación a un SMTP externo. Se migra a **React + Spring Boot**.

Proponé la **arquitectura del destino** (patrones y reglas para que todo salga uniforme). Cubrí al menos: (1) persistencia, (2) capas (dónde va la lógica de negocio), (3) manejo de errores, (4) el borde con el frontend, (5) cómo tratar el punto de integración (el email). Conciso.`,
    check(output: string): CaseResult {
      const t = output.toLowerCase();
      const cov = (res: RegExp[]): boolean => res.some((r) => r.test(t));
      return assertAll([
        { name: 'persistencia', ok: cov([/repositor/, /spring data/, /jpa/, /persist/]) },
        { name: 'capas/servicio', ok: cov([/servic/, /capa/, /layer/]) },
        { name: 'manejo de errores', ok: cov([/error/, /excepci/, /exception/, /controlleradvice/, /handler/]) },
        { name: 'borde frontend', ok: cov([/dto/, /controller/, /endpoint/, /\bapi\b/, /rest/]) },
        { name: 'punto de integración (email)', ok: cov([/email/, /mail/, /smtp/, /adapter/, /integraci/]) },
      ]);
    },
  },
];
