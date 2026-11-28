/**
 * Adaptador de modelo ("sabor") para el shootout (doc 11 §5, spike local-models).
 * Habla el API OpenAI-compatible que exponen los llama-server / vLLM de la
 * Station AI. Standalone: NO importa nada del producto (ni DB, ni core).
 *
 * Normaliza dos cosas que varían entre modelos:
 *  - Razonadores (THINKING=on, p.ej. qwen38) ponen el pensamiento en
 *    `reasoning_content` y la respuesta final en `content`; hay que separar.
 *  - Métricas de performance: las toma de `usage` + `timings` cuando están.
 */

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface GenOptions {
  maxTokens?: number;
  temperature?: number;
}

export interface GenResult {
  /** Respuesta final del modelo (sin el bloque de razonamiento). */
  text: string;
  /** Bloque de razonamiento, si el modelo es razonador. */
  reasoning: string;
  finishReason: string;
  promptTokens: number;
  completionTokens: number;
  /** Tokens de salida por segundo (performance). */
  tokensPerSec: number;
  /** Tiempo de pared de la llamada, ms. */
  wallMs: number;
}

/** Contrato de un sabor del shootout. */
export interface ModelAdapter {
  /** Id corto estable del sabor (p.ej. "qwen38", "qwen3coder"). */
  readonly id: string;
  /** Si es código-específico o genérico (para el reporte). */
  readonly kind: 'general' | 'code';
  complete(messages: ChatMessage[], opts?: GenOptions): Promise<GenResult>;
}

/** Forma (parcial) de la respuesta de /v1/chat/completions. */
interface ChatCompletion {
  choices: {
    finish_reason: string;
    message: { content: string | null; reasoning_content?: string | null };
  }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  timings?: { predicted_per_second?: number };
}

/**
 * Adaptador contra un endpoint OpenAI-compatible (llama.cpp server / vLLM),
 * autenticado por Bearer token. Un adaptador = un modelo servido.
 */
export class OpenAiCompatAdapter implements ModelAdapter {
  readonly id: string;
  readonly kind: 'general' | 'code';
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly apiKey: string;

  constructor(id: string, kind: 'general' | 'code', baseUrl: string, model: string, apiKey: string) {
    this.id = id;
    this.kind = kind;
    this.baseUrl = baseUrl;
    this.model = model;
    this.apiKey = apiKey;
  }

  async complete(messages: ChatMessage[], opts: GenOptions = {}): Promise<GenResult> {
    const body = {
      model: this.model,
      messages,
      // Razonadores necesitan aire para pensar Y responder; default generoso.
      max_tokens: opts.maxTokens ?? 4096,
      temperature: opts.temperature ?? 0,
      stream: false,
    };
    // Reintenta ante errores de red (p.ej. UND_ERR_SOCKET "other side closed":
    // llama.cpp cierra la conexión keep-alive ociosa entre requests).
    const started = Date.now();
    let res: Response | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        res = await fetch(`${this.baseUrl}/v1/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}`, Connection: 'close' },
          body: JSON.stringify(body),
        });
        break;
      } catch (e) {
        const code = (e as { cause?: { code?: string } }).cause?.code;
        const retriable = code === 'UND_ERR_SOCKET' || code === 'ECONNRESET' || (e as Error).message === 'fetch failed';
        if (attempt < 2 && retriable) {
          await new Promise((r) => setTimeout(r, 400));
          continue;
        }
        throw e;
      }
    }
    const wallMs = Date.now() - started;
    if (!res || !res.ok) {
      const detail = res ? await res.text().catch(() => '') : '';
      throw new Error(`${this.id}: HTTP ${res?.status ?? '?'} ${res?.statusText ?? 'sin respuesta'} ${detail.slice(0, 200)}`);
    }
    const json = (await res.json()) as ChatCompletion;
    const choice = json.choices?.[0];
    const completionTokens = json.usage?.completion_tokens ?? 0;
    return {
      text: (choice?.message?.content ?? '').trim(),
      reasoning: (choice?.message?.reasoning_content ?? '').trim(),
      finishReason: choice?.finish_reason ?? 'unknown',
      promptTokens: json.usage?.prompt_tokens ?? 0,
      completionTokens,
      tokensPerSec: json.timings?.predicted_per_second ?? (completionTokens > 0 ? (completionTokens / wallMs) * 1000 : 0),
      wallMs,
    };
  }
}
