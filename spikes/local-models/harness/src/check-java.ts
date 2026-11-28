import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Check de compilación Java para los destinos del shootout (punto 2). Compila
 * el código destino que genera el modelo con `javac` + `jakarta.persistence` en
 * el classpath — un oráculo más fuerte que el estructural: si no compila, no es
 * código válido. Requiere el runtime con JDK (ver Dockerfile); si no hay `javac`
 * (p.ej. corriendo suelto en la Mac M), el check se saltea (devuelve skipped).
 */

const JAKARTA = process.env.CAK_JAKARTA_JAR ?? '/opt/jars/jakarta.persistence-api.jar';

export interface CompileResult {
  /** true = compiló; false = no compiló; null = no se pudo chequear (sin javac). */
  ok: boolean | null;
  errors: string;
}

let javacCache: boolean | null = null;
export function javacAvailable(): boolean {
  if (javacCache === null) {
    try {
      execFileSync('javac', ['-version'], { stdio: 'pipe' });
      javacCache = true;
    } catch {
      javacCache = false;
    }
  }
  return javacCache;
}

function publicTypeName(code: string): string {
  const m = code.match(/public\s+(?:final\s+)?(?:class|enum|interface|record)\s+([A-Za-z_]\w*)/);
  return m ? m[1] : `T${Math.random().toString(36).slice(2, 8)}`;
}

/** Quita el `package ...;` para compilar todo junto en el default package. */
function stripPackage(code: string): string {
  return code.replace(/^[ \t]*package\s+[^;]+;[ \t]*\r?\n/m, '');
}

/**
 * Compila un conjunto de fuentes Java juntas (la generada + los stubs que
 * necesite para resolver referencias). Devuelve ok=null si no hay javac.
 */
export function compileJava(codes: string[]): CompileResult {
  if (!javacAvailable()) return { ok: null, errors: 'javac no disponible (check de compilación salteado)' };
  const dir = mkdtempSync(join(tmpdir(), 'cak-javac-'));
  try {
    const files = codes.map((c) => {
      const p = join(dir, `${publicTypeName(c)}.java`);
      writeFileSync(p, stripPackage(c));
      return p;
    });
    try {
      execFileSync('javac', ['-cp', JAKARTA, '-d', dir, ...files], { stdio: 'pipe' });
      return { ok: true, errors: '' };
    } catch (e) {
      const err = e as { stderr?: Buffer; stdout?: Buffer };
      const msg = (err.stderr?.toString() || err.stdout?.toString() || String(e)).trim();
      return { ok: false, errors: msg.slice(0, 300).replace(/\s+/g, ' ') };
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export interface RunResult {
  /** true = compiló y corrió con exit 0; false = falló; null = sin javac. */
  ok: boolean | null;
  output: string;
}

/**
 * Compila un conjunto de fuentes y **ejecuta** la clase `mainClass` (un test de
 * comportamiento que llama al código generado y sale != 0 si el comportamiento
 * es incorrecto). Es la mitad "tests" del check: valida la lógica migrada, no
 * solo que compile. Devuelve ok=null si no hay javac.
 */
export function runJava(codes: string[], mainClass: string): RunResult {
  if (!javacAvailable()) return { ok: null, output: 'javac/java no disponible (test salteado)' };
  const dir = mkdtempSync(join(tmpdir(), 'cak-javarun-'));
  try {
    const files = codes.map((c) => {
      const p = join(dir, `${publicTypeName(c)}.java`);
      writeFileSync(p, stripPackage(c));
      return p;
    });
    try {
      execFileSync('javac', ['-cp', JAKARTA, '-d', dir, ...files], { stdio: 'pipe' });
    } catch (e) {
      const err = e as { stderr?: Buffer; stdout?: Buffer };
      return { ok: false, output: `no compila: ${((err.stderr?.toString() || err.stdout?.toString() || '').trim()).slice(0, 200).replace(/\s+/g, ' ')}` };
    }
    try {
      const out = execFileSync('java', ['-cp', `${dir}:${JAKARTA}`, mainClass], { stdio: 'pipe' });
      return { ok: true, output: out.toString().trim() };
    } catch (e) {
      const err = e as { stderr?: Buffer; stdout?: Buffer };
      return { ok: false, output: `test falló: ${((err.stdout?.toString() || err.stderr?.toString() || '').trim()).slice(0, 200).replace(/\s+/g, ' ')}` };
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Stubs mínimos para compilar entidades que referencian al modelo vecino. */
export const STUB_CLIENTE = 'public class Cliente { private Long id; public Long getId() { return id; } }';
export const STUB_ESTADO_PEDIDO = 'public enum EstadoPedido { pendiente, confirmado }';
