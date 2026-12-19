import type { MultimodalImageInput } from '../ports';

export type PlatformProviderKey =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'openrouter'
  | 'groq'
  | 'cloudflare_ai';

export type ModelDiscoveryProvider =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'openrouter'
  | 'groq'
  | 'huggingface'
  | 'ollama'
  | 'puter';

export interface DiscoveredModelEntry {
  id: string;
  label?: string;
  created?: number;
  contextLength?: number;
}

export const LATEST_PLATFORM_MODELS: {
  gemini: { frontier: string[]; fast: string[]; embedding: string[]; image: string[] };
  openai: { frontier: string[]; fast: string[]; embedding: string[]; image: string[] };
  anthropic: { frontier: string[]; fast: string[] };
  openrouter: { frontier: string[]; fast: string[] };
  groq: { frontier: string[]; fast: string[]; vision: string[] };
  cloudflare_ai: {
    frontier: string[];
    fast: string[];
    vision: string[];
    embedding: string[];
    image: string[];
  };
} = {
  gemini: {
    frontier: ['gemini-4-carbon', 'gemini-4-neon', 'gemini-4-argon', 'gemini-3.8-flash'],
    fast: ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'],
    embedding: ['gemini-embedding-2', 'gemini-embedding-001'],
    image: ['gemini-nano-banana-2.1'],
  },
  openai: {
    frontier: ['gpt-6-astra', 'gpt-5.6-sol', 'gpt-5', 'gpt-5-mini'],
    fast: ['gpt-6-luna', 'gpt-5-mini', 'gpt-5'],
    embedding: ['text-embedding-3-small', 'text-embedding-3-large'],
    image: ['gpt-image-1', 'dall-e-3'],
  },
  anthropic: {
    frontier: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-fable-5-2'],
    fast: ['claude-haiku-5-5', 'claude-sonnet-5-5'],
  },
  openrouter: {
    frontier: [
      'anthropic/claude-sonnet-5.5',
      'google/gemini-4-neon',
      'openai/gpt-6-astra',
      'anthropic/claude-opus-5.5',
      'openrouter/auto',
    ],
    fast: [
      'google/gemini-4-hydrogen',
      'deepseek/deepseek-v4.1-flash',
      'openai/gpt-6-luna',
      'openrouter/auto',
    ],
  },
  groq: {
    frontier: ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'llama-3.3-70b-versatile'],
    fast: ['openai/gpt-oss-20b', 'qwen/qwen3.8-27b', 'llama-3.3-70b-versatile'],
    vision: ['meta-llama/llama-4-scout-17b-16e-instruct'],
  },
  cloudflare_ai: {
    frontier: [
      '@cf/meta/llama-4-scout-17b-16e-instruct',
      '@cf/qwen/qwen3-30b-a3b-fp8',
      '@cf/meta/llama-3.1-8b-instruct',
    ],
    fast: [
      '@cf/qwen/qwen3-30b-a3b-fp8',
      '@cf/meta/llama-4-scout-17b-16e-instruct',
      '@cf/meta/llama-3.1-8b-instruct',
    ],
    vision: [
      '@cf/meta/llama-4-scout-17b-16e-instruct',
      '@cf/qwen/qwen3.8-27b',
    ],
    embedding: ['@cf/baai/bge-small-en-v1.5'],
    image: [
      '@cf/black-forest-labs/flux-1-schnell',
      '@cf/bytedance/stable-diffusion-xl-lightning',
      '@cf/stabilityai/stable-diffusion-xl-base-1.0',
    ],
  },
};

const NON_TEXT_MODEL_RE =
  /(embed|embedding|whisper|tts|transcribe|\blive\b|audio|speech|image|banana|veo|genie|sora|dall-e|moderation|guard|rerank|realtime|omni-\d|robotics|computer-use-only|babbage|davinci|\baqa\b)/i;

const FAST_TIER_HINT_RE =
  /(?:^|[^a-z0-9])(hydrogen|haiku|luna|mini|flash-lite|flash|nano|lite|instant|20b|8b|7b|3b|fast|fastest)(?:$|[^a-z0-9])/i;

const FLAGSHIP_TIER_HINT_RE =
  /(?:^|[^a-z0-9])(carbon|opus|astra|pro|sol|fable|neon|argon|120b|235b|70b|72b|405b)(?:$|[^a-z0-9])/i;

const PREVIEW_OR_DATED_RE =
  /(-(preview|exp|experimental|beta)\b|-\d{4}-\d{2}-\d{2}\b|-\d{8}\b|-\d{4}\b)/i;

const MAJOR_OPENROUTER_PREFIXES = ['anthropic/', 'google/', 'openai/', 'deepseek/'];

export function isTextGenerationModelId(id: string): boolean {
  const trimmed = id.trim();
  if (!trimmed) return false;
  if (trimmed.toLowerCase() === 'openrouter/auto') return true;
  return !NON_TEXT_MODEL_RE.test(trimmed);
}

function parseVersionNumber(rawMajor: string, rawMinor?: string): number {
  const major = Number(rawMajor);
  const minor = rawMinor ? Number(rawMinor) : 0;
  if (!Number.isFinite(major)) return 0;
  const safeMinor = Number.isFinite(minor) ? minor : 0;
  return major * 100 + safeMinor * 10;
}

export function extractModelGenerationScore(id: string): number {
  const lower = id.toLowerCase();
  let genScore = 0;

  const familyPatterns: RegExp[] = [
    /gemini-(\d+)(?:\.(\d+))?/,
    /claude-(?:opus|sonnet|haiku|fable)-(\d+)(?:[.-](\d+))?/,
    /claude-(\d+)(?:[.-](\d+))?-(?:opus|sonnet|haiku|fable)/,
    /gpt-(\d+)(?:\.(\d+))?/,
    /\bo(\d+)(?:\.(\d+))?(?:-|$)/,
    /qwen(\d+)(?:\.(\d+))?/,
    /llama[- ]?(\d+)(?:\.(\d+))?/,
    /gemma[- ]?(\d+)(?:\.(\d+))?/,
    /deepseek[- ]?(?:v|r)(\d+)(?:\.(\d+))?/,
    /mistral[- ]?(\d+)(?:\.(\d+))?/,
  ];

  for (const re of familyPatterns) {
    const m = lower.match(re);
    if (m?.[1]) {
      genScore = parseVersionNumber(m[1], m[2]);
      break;
    }
  }

  if (genScore === 0) {
    const stripped = lower
      .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
      .replace(/\b\d{6,8}\b/g, ' ')
      .replace(/\b\d+(?:\.\d+)?b\b/g, ' ');
    const fallback = stripped.match(/(?:^|[^0-9])(\d{1,2})(?:[.-](\d{1,2}))?(?:[^0-9]|$)/);
    if (fallback?.[1]) {
      genScore = parseVersionNumber(fallback[1], fallback[2]);
    }
  }

  // Normalize major-family scales slightly so generation advances dominate tier hints
  let score = genScore * 10;

  // Tier/capability adjustment within the same generation
  if (/\bcarbon\b|\bopus\b|\bastra\b/.test(lower)) score += 35;
  else if (/\bneon\b|\bsol\b|\bpro\b|\bfable\b/.test(lower)) score += 28;
  else if (/\bsonnet\b|\bargon\b/.test(lower)) score += 22;
  else if (/\bhydrogen\b|\bluna\b|\bhaiku\b|\bflash\b|\bmini\b/.test(lower)) score += 10;

  if (/\b235b\b|\b405b\b/.test(lower)) score += 20;
  else if (/\b120b\b|\b72b\b|\b70b\b/.test(lower)) score += 15;
  else if (/\b30b\b|\b27b\b|\b24b\b/.test(lower)) score += 10;
  else if (/\b20b\b|\b12b\b|\b8b\b|\b7b\b/.test(lower)) score += 4;

  // Slight preference for stable canonical aliases over previews/dated snapshots
  if (PREVIEW_OR_DATED_RE.test(lower)) {
    score -= 3;
  }

  return score;
}

export function rankDiscoveredModels(
  provider: ModelDiscoveryProvider,
  entries: DiscoveredModelEntry[]
): DiscoveredModelEntry[] {
  const seen = new Map<string, DiscoveredModelEntry>();
  for (const entry of entries) {
    const id = entry.id.trim();
    if (!id) continue;
    if (provider === 'ollama') {
      if (/(embed|embedding)/i.test(id)) continue;
    } else if (!isTextGenerationModelId(id)) {
      continue;
    }
    if (!seen.has(id)) {
      seen.set(id, { ...entry, id });
    }
  }

  return Array.from(seen.values()).sort((a, b) => {
    const diff = extractModelGenerationScore(b.id) - extractModelGenerationScore(a.id);
    if (diff !== 0) return diff;
    const createdDiff = (b.created ?? 0) - (a.created ?? 0);
    if (createdDiff !== 0) return createdDiff;
    return a.id.localeCompare(b.id);
  });
}

export function pickBestModelsForTiers(
  provider: ModelDiscoveryProvider,
  entries: DiscoveredModelEntry[]
): { frontier?: string; fast?: string } {
  const ranked = rankDiscoveredModels(provider, entries);
  if (ranked.length === 0) return {};

  const pool =
    provider === 'openrouter'
      ? (() => {
          const major = ranked.filter((m) =>
            MAJOR_OPENROUTER_PREFIXES.some((prefix) => m.id.toLowerCase().startsWith(prefix))
          );
          return major.length > 0 ? major : ranked;
        })()
      : ranked;

  const flagshipCandidates = pool.filter((m) => !FAST_TIER_HINT_RE.test(m.id));
  const frontier =
    flagshipCandidates.find((m) => FLAGSHIP_TIER_HINT_RE.test(m.id))?.id ??
    flagshipCandidates[0]?.id ??
    pool[0]?.id;

  const fastCandidates = pool.filter((m) => FAST_TIER_HINT_RE.test(m.id));
  const fast = fastCandidates[0]?.id ?? pool[0]?.id;

  return { frontier, fast };
}

export function isModernGeminiModel(model: string): boolean {
  return /(?:^|\/)gemini-(?:[3-9]|\d{2,})(?:[.-]|$)/i.test(model.trim());
}

export function isModernClaudeModel(model: string): boolean {
  const m = model.trim().toLowerCase();
  if (/claude-(?:opus|sonnet|haiku|fable)-(?:4[.-][6-9]|[5-9]|\d{2,})/.test(m)) return true;
  if (/claude-(?:[5-9]|\d{2,})(?:[.-]|$)/.test(m)) return true;
  if (/claude-[a-z-]+-(?:[5-9]|\d{2,})(?:[.-]|$)/.test(m)) return true;
  return false;
}

export function isNextGenOpenAIModel(model: string): boolean {
  return /^(?:openai\/)?(?:o\d+|gpt-(?:[5-9]|\d{2,}))(?:[.-]|$)/i.test(model.trim());
}

export function buildGeminiGenerateContentBody(opts: {
  model: string;
  system: string;
  prompt: string;
  jsonMode?: boolean;
  temperature?: number;
  maxOutputTokens?: number;
  tier?: 'fast' | 'frontier';
  images?: MultimodalImageInput[];
}): Record<string, unknown> {
  const modern = isModernGeminiModel(opts.model);
  const baseTokens = opts.maxOutputTokens ?? 1400;
  const generationConfig: Record<string, unknown> = {
    temperature: opts.temperature ?? 0.2,
    maxOutputTokens: modern ? Math.max(baseTokens, 2048) : baseTokens,
  };

  if (modern) {
    generationConfig.thinkingConfig = {
      thinkingLevel: opts.tier === 'frontier' ? 'medium' : 'low',
    };
  }
  if (opts.jsonMode) {
    generationConfig.responseMimeType = 'application/json';
  }

  const parts: Array<Record<string, unknown>> = opts.images?.length
    ? [
        ...opts.images.map((img) => ({
          inlineData: { mimeType: img.mimeType, data: img.base64 },
        })),
        { text: opts.prompt },
      ]
    : [{ text: opts.prompt }];

  return {
    systemInstruction: { parts: [{ text: opts.system }] },
    contents: [{ role: 'user', parts }],
    generationConfig,
  };
}

export function extractGeminiResponseText(data: unknown): string {
  const obj = data as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string; thought?: boolean }> };
    }>;
  };
  const parts = obj?.candidates?.[0]?.content?.parts ?? [];
  return parts
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text ?? '')
    .join('')
    .trim();
}

export function buildAnthropicMessagesBody(opts: {
  model: string;
  system: string;
  prompt: string;
  maxTokens?: number;
  temperature?: number;
  tier?: 'fast' | 'frontier';
  images?: MultimodalImageInput[];
}): Record<string, unknown> {
  const modern = isModernClaudeModel(opts.model);
  const enableAdaptive = modern && opts.tier === 'frontier';
  const baseTokens = opts.maxTokens ?? 1400;

  const userContent = opts.images?.length
    ? [
        ...opts.images.map((img) => ({
          type: 'image',
          source: {
            type: 'base64',
            media_type: img.mimeType,
            data: img.base64,
          },
        })),
        { type: 'text', text: opts.prompt },
      ]
    : opts.prompt;

  const body: Record<string, unknown> = {
    model: opts.model,
    max_tokens: enableAdaptive ? Math.max(2048, baseTokens) : baseTokens,
    system: opts.system,
    messages: [{ role: 'user', content: userContent }],
  };

  if (enableAdaptive) {
    body.thinking = { type: 'adaptive' };
  } else if (!modern && typeof opts.temperature === 'number') {
    body.temperature = opts.temperature;
  }

  return body;
}

export function buildOpenAICompatibleBody(opts: {
  model: string;
  system: string;
  prompt: string;
  jsonMode?: boolean;
  temperature?: number;
  maxTokens?: number;
  tier?: 'fast' | 'frontier';
  isNativeOpenAI?: boolean;
  supportsReasoningEffort?: boolean;
  images?: MultimodalImageInput[];
}): Record<string, unknown> {
  const nextGen = Boolean(opts.isNativeOpenAI && isNextGenOpenAIModel(opts.model));
  const strictReasoning = /^(?:openai\/)?o\d+/i.test(opts.model.trim());
  const baseTokens = opts.maxTokens ?? 1400;

  const userContent = opts.images?.length
    ? [
        { type: 'text', text: opts.prompt },
        ...opts.images.map((img) => ({
          type: 'image_url',
          image_url: { url: `data:${img.mimeType};base64,${img.base64}` },
        })),
      ]
    : opts.prompt;

  const body: Record<string, unknown> = {
    model: opts.model,
    messages: [
      { role: 'system', content: opts.system },
      { role: 'user', content: userContent },
    ],
  };

  if (nextGen) {
    body.max_completion_tokens = Math.max(baseTokens, 2048);
  } else {
    body.max_tokens = baseTokens;
  }

  if (opts.supportsReasoningEffort && opts.tier === 'frontier') {
    body.reasoning_effort = 'low';
  }

  if (!strictReasoning && !(nextGen && body.reasoning_effort !== undefined)) {
    body.temperature = opts.temperature ?? 0.2;
  }

  if (opts.jsonMode) {
    body.response_format = { type: 'json_object' };
  }

  return body;
}

export function extractOpenAICompatibleText(data: unknown): string {
  const obj = data as {
    choices?: Array<{
      message?: {
        content?: string | Array<{ type?: string; text?: string }>;
      };
    }>;
  };
  const content = obj?.choices?.[0]?.message?.content;
  if (typeof content === 'string') {
    return content.trim();
  }
  if (Array.isArray(content)) {
    return content
      .filter((part) => typeof part?.text === 'string')
      .map((part) => part.text ?? '')
      .join('')
      .trim();
  }
  return '';
}

export function adaptFailedRequestBody(
  provider: 'openai' | 'anthropic' | 'gemini',
  body: Record<string, unknown>,
  errorText: string
): Record<string, unknown> | null {
  const lower = errorText.toLowerCase();
  const next: Record<string, unknown> = JSON.parse(JSON.stringify(body)) as Record<string, unknown>;
  let changed = false;

  if (provider === 'openai') {
    if (lower.includes('max_tokens') || lower.includes('max_completion_tokens')) {
      if ('max_tokens' in next) {
        const val = next.max_tokens;
        delete next.max_tokens;
        next.max_completion_tokens = typeof val === 'number' ? Math.max(val, 2048) : 2048;
        changed = true;
      } else if ('max_completion_tokens' in next) {
        const val = next.max_completion_tokens;
        delete next.max_completion_tokens;
        next.max_tokens = val;
        changed = true;
      }
    }
    if (lower.includes('temperature') && 'temperature' in next) {
      delete next.temperature;
      changed = true;
    }
    if (lower.includes('reasoning_effort') && 'reasoning_effort' in next) {
      delete next.reasoning_effort;
      changed = true;
    }
    if ((lower.includes('response_format') || lower.includes('json_object')) && 'response_format' in next) {
      delete next.response_format;
      changed = true;
    }
  } else if (provider === 'anthropic') {
    if ((lower.includes('thinking') || lower.includes('budget_tokens')) && 'thinking' in next) {
      delete next.thinking;
      changed = true;
    }
    if (lower.includes('temperature') && 'temperature' in next) {
      delete next.temperature;
      changed = true;
    }
  } else if (provider === 'gemini') {
    const genCfg = next.generationConfig as Record<string, unknown> | undefined;
    if (genCfg && typeof genCfg === 'object') {
      if (lower.includes('thinking') && 'thinkingConfig' in genCfg) {
        delete genCfg.thinkingConfig;
        changed = true;
      }
      if ((lower.includes('responsemimetype') || lower.includes('json')) && 'responseMimeType' in genCfg) {
        delete genCfg.responseMimeType;
        changed = true;
      }
    }
  }

  return changed ? next : null;
}
