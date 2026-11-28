/**
 * Golden set del shootout. Cada caso es una tarea de migración **genérica**
 * (fuente + guía del destino) con un **chequeo ejecutable** (oráculo) que dice
 * pass/no-pass y un score. Los fixtures de fuente son de la app de referencia
 * «Pedidos», usados como **caja negra**: el harness no está cableado a ellos.
 *
 * Agregar un caso = una entrada acá; agregar un modelo no toca los casos.
 */

export interface CaseResult {
  pass: boolean;
  /** 0..1 — fracción de asserts que pasaron. */
  score: number;
  detail: string;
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
      return assertAll([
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
      ]);
    },
  },
];
