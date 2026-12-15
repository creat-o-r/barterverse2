import type { PlatformAIPort, StructuredLLMRequest } from '../ports';
import { EMBEDDING_DIM, embedTextDeterministic, normalizeL2 } from './embeddings';

export interface PlatformAIEnv {
  GEMINI_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  GROQ_API_KEY?: string;
  OPENAI_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  CF_AI?: unknown;
}

interface WorkersAIBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

function isWorkersAI(cfAi: unknown): cfAi is WorkersAIBinding {
  return Boolean(cfAi && typeof cfAi === 'object' && typeof (cfAi as WorkersAIBinding).run === 'function');
}

function extractJsonObject<T>(rawText: string): T | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenceMatch?.[1]) {
      try {
        return JSON.parse(fenceMatch[1].trim()) as T;
      } catch {
        return null;
      }
    }
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)) as T;
      } catch {
        return null;
      }
    }
    const firstBracket = trimmed.indexOf('[');
    const lastBracket = trimmed.lastIndexOf(']');
    if (firstBracket >= 0 && lastBracket > firstBracket) {
      try {
        return JSON.parse(trimmed.slice(firstBracket, lastBracket + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function withTimeoutSignal(ms = 12_000): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  return undefined;
}

async function embedWithGemini(apiKey: string, texts: string[]): Promise<number[][] | null> {
  try {
    const results: number[][] = [];
    for (const text of texts) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: 'models/text-embedding-004',
            content: { parts: [{ text }] },
            outputDimensionality: EMBEDDING_DIM,
          }),
          signal: withTimeoutSignal(10_000),
        }
      );
      if (!res.ok) return null;
      const data = (await res.json()) as { embedding?: { values?: number[] } };
      const values = data.embedding?.values;
      if (!Array.isArray(values) || values.length !== EMBEDDING_DIM) return null;
      results.push(normalizeL2(values));
    }
    return results;
  } catch {
    return null;
  }
}

async function embedWithOpenAI(apiKey: string, texts: string[]): Promise<number[][] | null> {
  try {
    const res = await fetch('https://api.openai.com/v1/embeddings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'text-embedding-3-small',
        input: texts,
        dimensions: EMBEDDING_DIM,
      }),
      signal: withTimeoutSignal(10_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { data?: Array<{ embedding?: number[] }> };
    if (!Array.isArray(data.data) || data.data.length !== texts.length) return null;
    const vectors = data.data.map((row) => row.embedding);
    if (vectors.some((v) => !Array.isArray(v) || v.length !== EMBEDDING_DIM)) return null;
    return (vectors as number[][]).map((v) => normalizeL2(v));
  } catch {
    return null;
  }
}

async function embedWithCloudflareAI(cfAi: WorkersAIBinding, texts: string[]): Promise<number[][] | null> {
  try {
    const out = (await cfAi.run('@cf/baai/bge-small-en-v1.5', { text: texts })) as {
      data?: number[][];
    };
    if (!Array.isArray(out?.data) || out.data.length !== texts.length) return null;
    if (out.data.some((v) => !Array.isArray(v) || v.length !== EMBEDDING_DIM)) return null;
    return out.data.map((v) => normalizeL2(v));
  } catch {
    return null;
  }
}

async function callGeminiText(
  apiKey: string,
  system: string,
  prompt: string,
  opts: { jsonMode: boolean; tier: 'fast' | 'frontier'; maxOutputTokens?: number }
): Promise<string | null> {
  try {
    const model = opts.tier === 'frontier' ? 'gemini-2.5-pro' : 'gemini-2.5-flash-lite';
    const generationConfig: Record<string, unknown> = {
      temperature: 0.2,
      maxOutputTokens: opts.maxOutputTokens ?? 1024,
      thinkingConfig: { thinkingBudget: 1024 },
    };
    if (opts.jsonMode) {
      generationConfig.responseMimeType = 'application/json';
    }
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig,
        }),
        signal: withTimeoutSignal(15_000),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    return text.trim() || null;
  } catch {
    return null;
  }
}

async function callOpenAICompatible(
  endpoint: string,
  apiKey: string,
  model: string,
  system: string,
  prompt: string,
  opts: {
    jsonMode: boolean;
    tier: 'fast' | 'frontier';
    maxOutputTokens?: number;
    supportsReasoningEffort?: boolean;
    extraHeaders?: Record<string, string>;
  }
): Promise<string | null> {
  try {
    const body: Record<string, unknown> = {
      model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt },
      ],
      temperature: 0.2,
      max_tokens: opts.maxOutputTokens ?? 1024,
    };
    if (opts.jsonMode) {
      body.response_format = { type: 'json_object' };
    }
    if (opts.supportsReasoningEffort && opts.tier === 'frontier') {
      body.reasoning_effort = 'low';
    }
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        ...(opts.extraHeaders ?? {}),
      },
      body: JSON.stringify(body),
      signal: withTimeoutSignal(15_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content ?? '';
    return text.trim() || null;
  } catch {
    return null;
  }
}

async function callAnthropic(
  apiKey: string,
  system: string,
  prompt: string,
  opts: { tier: 'fast' | 'frontier'; maxOutputTokens?: number }
): Promise<string | null> {
  try {
    const model = opts.tier === 'frontier' ? 'claude-sonnet-4-20250514' : 'claude-3-5-haiku-latest';
    const payload: Record<string, unknown> = {
      model,
      max_tokens: Math.max(1280, opts.maxOutputTokens ?? 1024),
      system,
      messages: [{ role: 'user', content: prompt }],
    };
    if (opts.tier === 'frontier') {
      payload.thinking = { type: 'enabled', budget_tokens: 1024 };
    }
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(payload),
      signal: withTimeoutSignal(15_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    const text =
      data.content
        ?.filter((block) => block.type === 'text')
        .map((block) => block.text ?? '')
        .join('') ?? '';
    return text.trim() || null;
  } catch {
    return null;
  }
}

async function callCloudflareLLM(
  cfAi: WorkersAIBinding,
  system: string,
  prompt: string,
  maxOutputTokens?: number
): Promise<string | null> {
  try {
    const out = (await cfAi.run('@cf/meta/llama-3.1-8b-instruct', {
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt },
      ],
      max_tokens: maxOutputTokens ?? 1024,
    })) as { response?: string };
    return out?.response?.trim() || null;
  } catch {
    return null;
  }
}

function resolveProviderName(env: PlatformAIEnv): string {
  if (env.GEMINI_API_KEY) return 'gemini';
  if (env.OPENROUTER_API_KEY) return 'openrouter';
  if (env.GROQ_API_KEY) return 'groq';
  if (env.OPENAI_API_KEY) return 'openai';
  if (env.ANTHROPIC_API_KEY) return 'anthropic';
  if (isWorkersAI(env.CF_AI)) return 'cloudflare_ai';
  return 'deterministic_offline';
}

export function createPlatformAI(env: PlatformAIEnv = {}): PlatformAIPort {
  const hasExternal = Boolean(
    env.GEMINI_API_KEY ||
      env.OPENROUTER_API_KEY ||
      env.GROQ_API_KEY ||
      env.OPENAI_API_KEY ||
      env.ANTHROPIC_API_KEY ||
      isWorkersAI(env.CF_AI)
  );

  async function dispatchText(
    system: string,
    prompt: string,
    opts: { jsonMode: boolean; tier: 'fast' | 'frontier'; maxOutputTokens?: number }
  ): Promise<string | null> {
    if (!hasExternal) return null;

    const fastOrder: Array<() => Promise<string | null>> = [];
    const frontierOrder: Array<() => Promise<string | null>> = [];

    if (env.GROQ_API_KEY) {
      const fn = () =>
        callOpenAICompatible(
          'https://api.groq.com/openai/v1/chat/completions',
          env.GROQ_API_KEY!,
          'llama-3.1-8b-instant',
          system,
          prompt,
          opts
        );
      fastOrder.push(fn);
      frontierOrder.push(fn);
    }

    if (env.GEMINI_API_KEY) {
      const fn = () => callGeminiText(env.GEMINI_API_KEY!, system, prompt, opts);
      fastOrder.push(fn);
      frontierOrder.unshift(fn);
    }

    if (env.OPENROUTER_API_KEY) {
      const model = opts.tier === 'frontier' ? 'openai/gpt-5-mini' : 'google/gemini-2.5-flash-lite';
      const fn = () =>
        callOpenAICompatible(
          'https://openrouter.ai/api/v1/chat/completions',
          env.OPENROUTER_API_KEY!,
          model,
          system,
          prompt,
          {
            ...opts,
            supportsReasoningEffort: true,
            extraHeaders: { 'X-Title': 'BarterVerse v2' },
          }
        );
      frontierOrder.unshift(fn);
      fastOrder.push(fn);
    }

    if (env.OPENAI_API_KEY) {
      const model = opts.tier === 'frontier' ? 'gpt-5-mini' : 'gpt-4o-mini';
      const fn = () =>
        callOpenAICompatible(
          'https://api.openai.com/v1/chat/completions',
          env.OPENAI_API_KEY!,
          model,
          system,
          prompt,
          { ...opts, supportsReasoningEffort: true }
        );
      frontierOrder.push(fn);
      fastOrder.push(fn);
    }

    if (env.ANTHROPIC_API_KEY) {
      const fn = () => callAnthropic(env.ANTHROPIC_API_KEY!, system, prompt, opts);
      frontierOrder.push(fn);
      fastOrder.push(fn);
    }

    if (isWorkersAI(env.CF_AI)) {
      const cf = env.CF_AI;
      const fn = () => callCloudflareLLM(cf, system, prompt, opts.maxOutputTokens);
      fastOrder.push(fn);
      frontierOrder.push(fn);
    }

    const candidates = opts.tier === 'frontier' ? frontierOrder : fastOrder;
    for (const runProvider of candidates) {
      const result = await runProvider();
      if (result) return result;
    }
    return null;
  }

  return {
    providerName: resolveProviderName(env),

    isAvailable(): boolean {
      return hasExternal;
    },

    async embed(texts: string[]): Promise<number[][]> {
      if (texts.length === 0) return [];
      if (env.GEMINI_API_KEY) {
        const vecs = await embedWithGemini(env.GEMINI_API_KEY, texts);
        if (vecs) return vecs;
      }
      if (env.OPENAI_API_KEY) {
        const vecs = await embedWithOpenAI(env.OPENAI_API_KEY, texts);
        if (vecs) return vecs;
      }
      if (isWorkersAI(env.CF_AI)) {
        const vecs = await embedWithCloudflareAI(env.CF_AI, texts);
        if (vecs) return vecs;
      }
      return texts.map((t) => embedTextDeterministic(t));
    },

    async completeJSON<T>(opts: StructuredLLMRequest): Promise<T | null> {
      if (!hasExternal) return null;
      const schemaHint = `\nRespond ONLY with valid JSON matching this schema:\n${JSON.stringify(opts.jsonSchema)}`;
      const raw = await dispatchText(`${opts.system}${schemaHint}`, opts.prompt, {
        jsonMode: true,
        tier: opts.tier ?? 'fast',
        maxOutputTokens: opts.maxOutputTokens ?? 1024,
      });
      if (!raw) return null;
      return extractJsonObject<T>(raw);
    },

    async completeText(
      system: string,
      prompt: string,
      tier: 'fast' | 'frontier' = 'fast'
    ): Promise<string | null> {
      return dispatchText(system, prompt, {
        jsonMode: false,
        tier,
        maxOutputTokens: 1024,
      });
    },
  };
}
