import type { MultimodalImageInput, PlatformAIPort, StructuredLLMRequest } from '../ports';
import { EMBEDDING_DIM, embedTextDeterministic, normalizeL2 } from './embeddings';
import {
  adaptFailedRequestBody,
  buildAnthropicMessagesBody,
  buildGeminiGenerateContentBody,
  buildOpenAICompatibleBody,
  extractGeminiResponseText,
  extractOpenAICompatibleText,
  LATEST_PLATFORM_MODELS,
  pickBestModelsForTiers,
  type DiscoveredModelEntry,
  type ModelDiscoveryProvider,
} from './model-registry';

export interface PlatformAIEnv {
  GEMINI_API_KEY?: string;
  GEMINI_MODEL_FRONTIER?: string;
  GEMINI_MODEL_FAST?: string;
  GEMINI_EMBEDDING_MODEL?: string;
  OPENROUTER_API_KEY?: string;
  OPENROUTER_MODEL_FRONTIER?: string;
  OPENROUTER_MODEL_FAST?: string;
  GROQ_API_KEY?: string;
  GROQ_MODEL_FRONTIER?: string;
  GROQ_MODEL_FAST?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL_FRONTIER?: string;
  OPENAI_MODEL_FAST?: string;
  OPENAI_EMBEDDING_MODEL?: string;
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_MODEL_FRONTIER?: string;
  ANTHROPIC_MODEL_FAST?: string;
  CF_AI?: unknown;
  CF_AI_MODEL_FRONTIER?: string;
  CF_AI_MODEL_FAST?: string;
  CF_AI_EMBEDDING_MODEL?: string;
  AI_AUTO_DISCOVER_MODELS?: string;
}

interface WorkersAIBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

const DISCOVERY_TTL_MS = 6 * 60 * 60 * 1000;
const discoveryCache = new Map<
  string,
  { expiresAt: number; frontier?: string; fast?: string }
>();

export function clearPlatformModelDiscoveryCache(): void {
  discoveryCache.clear();
}

function isWorkersAI(cfAi: unknown): cfAi is WorkersAIBinding {
  return Boolean(cfAi && typeof cfAi === 'object' && typeof (cfAi as WorkersAIBinding).run === 'function');
}

function isAutoDiscoveryEnabled(env: PlatformAIEnv): boolean {
  const flag = env.AI_AUTO_DISCOVER_MODELS?.trim().toLowerCase();
  return flag !== 'false' && flag !== '0' && flag !== 'off';
}

function uniqueModels(...groups: Array<string | undefined | string[]>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const g of groups) {
    if (!g) continue;
    const list = Array.isArray(g) ? g : [g];
    for (const item of list) {
      const trimmed = item?.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        out.push(trimmed);
      }
    }
  }
  return out;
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

async function postJsonWithSelfHealing(
  url: string,
  headers: Record<string, string>,
  initialBody: Record<string, unknown>,
  providerKind: 'openai' | 'anthropic' | 'gemini',
  timeoutMs = 15_000
): Promise<unknown | null> {
  const firstRes = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(initialBody),
    signal: withTimeoutSignal(timeoutMs),
  });
  if (firstRes.ok) {
    return firstRes.json();
  }
  if (firstRes.status === 400) {
    const errText = await firstRes.text().catch(() => '');
    const adapted = adaptFailedRequestBody(providerKind, initialBody, errText);
    if (adapted) {
      const retryRes = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(adapted),
        signal: withTimeoutSignal(timeoutMs),
      });
      if (retryRes.ok) {
        return retryRes.json();
      }
    }
  }
  return null;
}

async function discoverProviderModels(
  provider: Exclude<ModelDiscoveryProvider, 'huggingface' | 'ollama' | 'puter'>,
  credential: string,
  enabled: boolean
): Promise<{ frontier?: string; fast?: string }> {
  if (!enabled) return {};

  const cacheKey = `${provider}:${credential.slice(-8)}`;
  const now = Date.now();
  const cached = discoveryCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return { frontier: cached.frontier, fast: cached.fast };
  }

  try {
    let entries: DiscoveredModelEntry[] = [];

    if (provider === 'gemini') {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(credential)}`,
        { signal: withTimeoutSignal(3500) }
      );
      if (res.ok) {
        const data = (await res.json()) as {
          models?: Array<{
            name?: string;
            displayName?: string;
            supportedGenerationMethods?: string[];
          }>;
        };
        entries = (data.models ?? [])
          .filter(
            (m) =>
              typeof m.name === 'string' &&
              (!m.supportedGenerationMethods ||
                m.supportedGenerationMethods.includes('generateContent'))
          )
          .map((m) => ({
            id: m.name!.replace(/^models\//, ''),
            label: m.displayName,
          }));
      }
    } else if (provider === 'anthropic') {
      const res = await fetch('https://api.anthropic.com/v1/models', {
        headers: {
          'x-api-key': credential,
          'anthropic-version': '2023-06-01',
        },
        signal: withTimeoutSignal(3500),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          data?: Array<{ id?: string; display_name?: string; created_at?: string }>;
        };
        entries = (data.data ?? [])
          .filter((m): m is { id: string; display_name?: string; created_at?: string } =>
            Boolean(m.id)
          )
          .map((m) => ({
            id: m.id,
            label: m.display_name,
            created: m.created_at ? Date.parse(m.created_at) : undefined,
          }));
      }
    } else {
      const endpoint =
        provider === 'openrouter'
          ? 'https://openrouter.ai/api/v1/models'
          : provider === 'groq'
            ? 'https://api.groq.com/openai/v1/models'
            : 'https://api.openai.com/v1/models';
      const res = await fetch(endpoint, {
        headers: credential ? { Authorization: `Bearer ${credential}` } : {},
        signal: withTimeoutSignal(3500),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          data?: Array<{ id?: string; name?: string; created?: number; context_length?: number }>;
        };
        entries = (data.data ?? [])
          .filter((m): m is { id: string; name?: string; created?: number; context_length?: number } =>
            Boolean(m.id)
          )
          .map((m) => ({
            id: m.id,
            label: m.name,
            created: m.created,
            contextLength: m.context_length,
          }));
      }
    }

    const picked = pickBestModelsForTiers(provider, entries);
    discoveryCache.set(cacheKey, {
      expiresAt: now + DISCOVERY_TTL_MS,
      ...picked,
    });
    return picked;
  } catch {
    discoveryCache.set(cacheKey, { expiresAt: now + 5 * 60 * 1000 });
    return {};
  }
}

function fitEmbeddingDimension(values: number[]): number[] | null {
  if (!Array.isArray(values) || values.length < EMBEDDING_DIM) return null;
  const sliced = values.length === EMBEDDING_DIM ? values : values.slice(0, EMBEDDING_DIM);
  return normalizeL2(sliced);
}

async function embedWithGemini(
  apiKey: string,
  texts: string[],
  overrideModel?: string
): Promise<number[][] | null> {
  const models = uniqueModels(overrideModel, LATEST_PLATFORM_MODELS.gemini.embedding);

  for (const model of models) {
    try {
      const results: number[][] = [];
      let ok = true;
      for (const text of texts) {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:embedContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: `models/${model}`,
              content: { parts: [{ text }] },
              outputDimensionality: EMBEDDING_DIM,
            }),
            signal: withTimeoutSignal(10_000),
          }
        );
        if (!res.ok) {
          ok = false;
          break;
        }
        const data = (await res.json()) as { embedding?: { values?: number[] } };
        const fitted = data.embedding?.values ? fitEmbeddingDimension(data.embedding.values) : null;
        if (!fitted) {
          ok = false;
          break;
        }
        results.push(fitted);
      }
      if (ok && results.length === texts.length) {
        return results;
      }
    } catch {
      // Try next embedding model
    }
  }
  return null;
}

async function embedWithOpenAI(
  apiKey: string,
  texts: string[],
  overrideModel?: string
): Promise<number[][] | null> {
  const models = uniqueModels(overrideModel, LATEST_PLATFORM_MODELS.openai.embedding);
  for (const model of models) {
    try {
      const res = await fetch('https://api.openai.com/v1/embeddings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          input: texts,
          dimensions: EMBEDDING_DIM,
        }),
        signal: withTimeoutSignal(10_000),
      });
      if (!res.ok) continue;
      const data = (await res.json()) as { data?: Array<{ embedding?: number[] }> };
      if (!Array.isArray(data.data) || data.data.length !== texts.length) continue;
      const fitted = data.data.map((row) =>
        row.embedding ? fitEmbeddingDimension(row.embedding) : null
      );
      if (fitted.some((v) => v === null)) continue;
      return fitted as number[][];
    } catch {
      // Try next embedding model
    }
  }
  return null;
}

async function embedWithCloudflareAI(
  cfAi: WorkersAIBinding,
  texts: string[],
  overrideModel?: string
): Promise<number[][] | null> {
  const models = uniqueModels(overrideModel, LATEST_PLATFORM_MODELS.cloudflare_ai.embedding);
  for (const model of models) {
    try {
      const out = (await cfAi.run(model, { text: texts })) as {
        data?: number[][];
      };
      if (!Array.isArray(out?.data) || out.data.length !== texts.length) continue;
      const fitted = out.data.map((v) => fitEmbeddingDimension(v));
      if (fitted.some((v) => v === null)) continue;
      return fitted as number[][];
    } catch {
      // Try next Workers AI embedding model
    }
  }
  return null;
}

async function callGeminiText(
  apiKey: string,
  system: string,
  prompt: string,
  opts: {
    jsonMode: boolean;
    tier: 'fast' | 'frontier';
    maxOutputTokens?: number;
    overrideModel?: string;
    autoDiscover: boolean;
    images?: MultimodalImageInput[];
  }
): Promise<string | null> {
  const discovered = opts.overrideModel
    ? {}
    : await discoverProviderModels('gemini', apiKey, opts.autoDiscover);
  const models = uniqueModels(
    opts.overrideModel,
    opts.tier === 'frontier' ? discovered.frontier : discovered.fast,
    LATEST_PLATFORM_MODELS.gemini[opts.tier]
  );

  for (const model of models) {
    try {
      const body = buildGeminiGenerateContentBody({
        model,
        system,
        prompt,
        jsonMode: opts.jsonMode,
        temperature: 0.2,
        maxOutputTokens: opts.maxOutputTokens ?? 1024,
        tier: opts.tier,
        images: opts.images,
      });
      const data = await postJsonWithSelfHealing(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        { 'Content-Type': 'application/json' },
        body,
        'gemini',
        15_000
      );
      if (!data) continue;
      const text = extractGeminiResponseText(data);
      if (text) return text;
    } catch {
      // Try next fallback model
    }
  }
  return null;
}

async function callOpenAICompatible(
  provider: 'openai' | 'openrouter' | 'groq',
  endpoint: string,
  apiKey: string,
  system: string,
  prompt: string,
  opts: {
    jsonMode: boolean;
    tier: 'fast' | 'frontier';
    maxOutputTokens?: number;
    supportsReasoningEffort?: boolean;
    extraHeaders?: Record<string, string>;
    overrideModel?: string;
    autoDiscover: boolean;
    images?: MultimodalImageInput[];
  }
): Promise<string | null> {
  const discovered = opts.overrideModel
    ? {}
    : await discoverProviderModels(provider, apiKey, opts.autoDiscover);
  const models = uniqueModels(
    provider === 'groq' && opts.images?.length ? LATEST_PLATFORM_MODELS.groq.vision : undefined,
    opts.overrideModel,
    opts.tier === 'frontier' ? discovered.frontier : discovered.fast,
    LATEST_PLATFORM_MODELS[provider][opts.tier]
  );

  for (const model of models) {
    try {
      const body = buildOpenAICompatibleBody({
        model,
        system,
        prompt,
        jsonMode: opts.jsonMode,
        temperature: 0.2,
        maxTokens: opts.maxOutputTokens ?? 1024,
        tier: opts.tier,
        isNativeOpenAI: provider === 'openai',
        supportsReasoningEffort: opts.supportsReasoningEffort,
        images: opts.images,
      });
      const data = await postJsonWithSelfHealing(
        endpoint,
        {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          ...(opts.extraHeaders ?? {}),
        },
        body,
        'openai',
        15_000
      );
      if (!data) continue;
      const text = extractOpenAICompatibleText(data);
      if (text) return text;
    } catch {
      // Try next fallback model
    }
  }
  return null;
}

async function callAnthropic(
  apiKey: string,
  system: string,
  prompt: string,
  opts: {
    tier: 'fast' | 'frontier';
    maxOutputTokens?: number;
    overrideModel?: string;
    autoDiscover: boolean;
    images?: MultimodalImageInput[];
  }
): Promise<string | null> {
  const discovered = opts.overrideModel
    ? {}
    : await discoverProviderModels('anthropic', apiKey, opts.autoDiscover);
  const models = uniqueModels(
    opts.overrideModel,
    opts.tier === 'frontier' ? discovered.frontier : discovered.fast,
    LATEST_PLATFORM_MODELS.anthropic[opts.tier]
  );

  for (const model of models) {
    try {
      const payload = buildAnthropicMessagesBody({
        model,
        system,
        prompt,
        maxTokens: opts.maxOutputTokens ?? 1280,
        temperature: 0.2,
        tier: opts.tier,
        images: opts.images,
      });
      const data = (await postJsonWithSelfHealing(
        'https://api.anthropic.com/v1/messages',
        {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        payload,
        'anthropic',
        15_000
      )) as { content?: Array<{ type?: string; text?: string }> } | null;
      if (!data) continue;
      const text =
        data.content
          ?.filter((block) => block.type === 'text')
          .map((block) => block.text ?? '')
          .join('')
          .trim() ?? '';
      if (text) return text;
    } catch {
      // Try next fallback model
    }
  }
  return null;
}

async function callCloudflareLLM(
  cfAi: WorkersAIBinding,
  system: string,
  prompt: string,
  opts: {
    jsonMode?: boolean;
    tier: 'fast' | 'frontier';
    maxOutputTokens?: number;
    overrideModel?: string;
    images?: MultimodalImageInput[];
  }
): Promise<string | null> {
  const models = opts.images?.length
    ? opts.tier === 'frontier'
      ? uniqueModels(opts.overrideModel, [...LATEST_PLATFORM_MODELS.cloudflare_ai.vision].reverse())
      : uniqueModels(LATEST_PLATFORM_MODELS.cloudflare_ai.vision, opts.overrideModel)
    : uniqueModels(opts.overrideModel, LATEST_PLATFORM_MODELS.cloudflare_ai[opts.tier]);

  const userContent = opts.images?.length
    ? [
        ...opts.images.map((img) => ({
          type: 'image_url',
          image_url: { url: `data:${img.mimeType};base64,${img.base64}` },
        })),
        { type: 'text', text: prompt },
      ]
    : prompt;

  const basePayload: Record<string, unknown> = {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: userContent },
    ],
    max_tokens: opts.maxOutputTokens ?? 1024,
  };

  for (const model of models) {
    const payloads = opts.jsonMode
      ? [{ ...basePayload, response_format: { type: 'json_object' } }, basePayload]
      : [basePayload];
    for (const payload of payloads) {
      try {
        const out = (await cfAi.run(model, payload)) as {
          response?: string | Record<string, unknown>;
          choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
        };
        if (typeof out?.response === 'string') {
          const direct = out.response.trim();
          if (direct) return direct;
        } else if (out?.response && typeof out.response === 'object') {
          return JSON.stringify(out.response);
        }
        const chatText = extractOpenAICompatibleText(out);
        if (chatText) return chatText;
      } catch {
        // Retry without response_format if unsupported, then fall through to next Workers AI model
      }
    }
  }
  return null;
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
  const autoDiscover = isAutoDiscoveryEnabled(env);

  async function dispatchText(
    system: string,
    prompt: string,
    opts: {
      jsonMode: boolean;
      tier: 'fast' | 'frontier';
      maxOutputTokens?: number;
      images?: MultimodalImageInput[];
    }
  ): Promise<string | null> {
    if (!hasExternal) return null;

    const fastOrder: Array<() => Promise<string | null>> = [];
    const frontierOrder: Array<() => Promise<string | null>> = [];

    if (env.GROQ_API_KEY) {
      const fn = () =>
        callOpenAICompatible(
          'groq',
          'https://api.groq.com/openai/v1/chat/completions',
          env.GROQ_API_KEY!,
          system,
          prompt,
          {
            ...opts,
            overrideModel:
              opts.tier === 'frontier' ? env.GROQ_MODEL_FRONTIER : env.GROQ_MODEL_FAST,
            autoDiscover,
          }
        );
      fastOrder.push(fn);
      frontierOrder.push(fn);
    }

    if (env.GEMINI_API_KEY) {
      const fn = () =>
        callGeminiText(env.GEMINI_API_KEY!, system, prompt, {
          ...opts,
          overrideModel:
            opts.tier === 'frontier' ? env.GEMINI_MODEL_FRONTIER : env.GEMINI_MODEL_FAST,
          autoDiscover,
        });
      fastOrder.push(fn);
      frontierOrder.unshift(fn);
    }

    if (env.OPENROUTER_API_KEY) {
      const fn = () =>
        callOpenAICompatible(
          'openrouter',
          'https://openrouter.ai/api/v1/chat/completions',
          env.OPENROUTER_API_KEY!,
          system,
          prompt,
          {
            ...opts,
            supportsReasoningEffort: true,
            extraHeaders: { 'X-Title': 'BarterVerse v2' },
            overrideModel:
              opts.tier === 'frontier'
                ? env.OPENROUTER_MODEL_FRONTIER
                : env.OPENROUTER_MODEL_FAST,
            autoDiscover,
          }
        );
      frontierOrder.unshift(fn);
      fastOrder.push(fn);
    }

    if (env.OPENAI_API_KEY) {
      const fn = () =>
        callOpenAICompatible(
          'openai',
          'https://api.openai.com/v1/chat/completions',
          env.OPENAI_API_KEY!,
          system,
          prompt,
          {
            ...opts,
            supportsReasoningEffort: true,
            overrideModel:
              opts.tier === 'frontier' ? env.OPENAI_MODEL_FRONTIER : env.OPENAI_MODEL_FAST,
            autoDiscover,
          }
        );
      frontierOrder.push(fn);
      fastOrder.push(fn);
    }

    if (env.ANTHROPIC_API_KEY) {
      const fn = () =>
        callAnthropic(env.ANTHROPIC_API_KEY!, system, prompt, {
          ...opts,
          overrideModel:
            opts.tier === 'frontier' ? env.ANTHROPIC_MODEL_FRONTIER : env.ANTHROPIC_MODEL_FAST,
          autoDiscover,
        });
      frontierOrder.push(fn);
      fastOrder.push(fn);
    }

    if (isWorkersAI(env.CF_AI)) {
      const cf = env.CF_AI;
      const fn = () =>
        callCloudflareLLM(cf, system, prompt, {
          jsonMode: opts.jsonMode,
          tier: opts.tier,
          maxOutputTokens: opts.maxOutputTokens,
          overrideModel:
            opts.tier === 'frontier' ? env.CF_AI_MODEL_FRONTIER : env.CF_AI_MODEL_FAST,
          images: opts.images,
        });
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
        const vecs = await embedWithGemini(
          env.GEMINI_API_KEY,
          texts,
          env.GEMINI_EMBEDDING_MODEL
        );
        if (vecs) return vecs;
      }
      if (env.OPENAI_API_KEY) {
        const vecs = await embedWithOpenAI(
          env.OPENAI_API_KEY,
          texts,
          env.OPENAI_EMBEDDING_MODEL
        );
        if (vecs) return vecs;
      }
      if (isWorkersAI(env.CF_AI)) {
        const vecs = await embedWithCloudflareAI(
          env.CF_AI,
          texts,
          env.CF_AI_EMBEDDING_MODEL
        );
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
        images: opts.images,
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
