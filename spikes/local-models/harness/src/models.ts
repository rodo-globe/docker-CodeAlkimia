import { OpenAiCompatAdapter, type ModelAdapter } from './adapter.ts';

/**
 * Registro de "sabores" del shootout. Agregar un modelo = una entrada acá; los
 * casos del golden set no cambian. Endpoints de la Station AI (llama.cpp /
 * vLLM, OpenAI-compatible). La API key viene del entorno, nunca del código.
 */

const HOST = process.env.CAK_STATION_HOST ?? '172.23.0.214';
const KEY = process.env.CAK_STATION_LLM_KEY ?? '';

export interface ModelDef {
  id: string;
  kind: 'general' | 'code';
  port: number;
  /** Id del modelo tal como lo sirve el endpoint. 'TBD' = aún no servido. */
  model: string;
}

export const MODELS: ModelDef[] = [
  { id: 'qwen38', kind: 'general', port: 8092, model: 'unsloth/Qwen3.8-27B-GGUF:Q6_K' },
  { id: 'qwen3coder', kind: 'code', port: 8094, model: 'unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF:Q6_K' },
  { id: 'devstral', kind: 'code', port: 8096, model: 'TBD' }, // pendiente de servir
];

export function adapterFor(def: ModelDef): ModelAdapter {
  if (!KEY) throw new Error('falta CAK_STATION_LLM_KEY en el entorno');
  return new OpenAiCompatAdapter(def.id, def.kind, `http://${HOST}:${def.port}`, def.model, KEY);
}

/** ¿Está vivo el endpoint? Para saltar los modelos que aún no se sirven. */
export async function isUp(def: ModelDef): Promise<boolean> {
  if (def.model === 'TBD') return false;
  try {
    const res = await fetch(`http://${HOST}:${def.port}/health`, { signal: AbortSignal.timeout(4000) });
    return res.ok;
  } catch {
    return false;
  }
}
