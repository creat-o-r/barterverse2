import {
  adaptFailedRequestBody,
  buildAnthropicMessagesBody,
  buildGeminiGenerateContentBody,
  buildOpenAICompatibleBody,
  extractGeminiResponseText,
  extractOpenAICompatibleText,
} from '../../../core/ai/model-registry';
import { api } from '../api';
import { trackAiActivity } from '../ai-activity';
import { runNanoStructuredPrompt } from './browser-nano';
import type { ByoAiConnection, ByoCompletionOptions } from './types';

export const BYO_AI_STORAGE_KEY = 'barterverse.byo_ai.v1';

interface PuterGlobal {
  puter?: {
    auth?: {
      signIn?: () => Promise<unknown>;
      isSignedIn?: () => boolean;
    };
    ai?: {
      chat: (
        prompt: string,
        opts?: { model?: string }
      ) => Promise<string | { message?: { content?: string }; text?: string }>;
    };
  };
}

let puterLoadPromise: Promise<void> | null = null;

export function getStoredByoConnection(): ByoAiConnection | null {
  try {
    const raw = localStorage.getItem(BYO_AI_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ByoAiConnection;
    if (!parsed || typeof parsed.provider !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveByoConnection(conn: ByoAiConnection | null): void {
  try {
    if (!conn) {
      localStorage.removeItem(BYO_AI_STORAGE_KEY);
    } else {
      localStorage.setItem(BYO_AI_STORAGE_KEY, JSON.stringify(conn));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export async function loadPuterScriptOnDemand(): Promise<void> {
  const g = globalThis as unknown as PuterGlobal;
  if (g.puter?.ai) return;
  if (puterLoadPromise) return puterLoadPromise;

  puterLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-puter-sdk="true"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Puter.js')), {
        once: true,
      });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://js.puter.com/v2/';
    script.async = true;
    script.dataset.puterSdk = 'true';
    script.onload = () => resolve();
    script.onerror = () => {
      puterLoadPromise = null;
      reject(new Error('Failed to load Puter.js from https://js.puter.com/v2/'));
    };
    document.head.appendChild(script);
  });

  return puterLoadPromise;
}

export async function connectPuterPopup(model: string): Promise<ByoAiConnection> {
  return trackAiActivity(
    {
      kind: 'connect',
      label: 'Connect Puter.js',
      source: 'byo',
      provider: 'Puter.js',
      model,
    },
    async () => {
      await loadPuterScriptOnDemand();
      const g = globalThis as unknown as PuterGlobal;
      if (g.puter?.auth?.signIn && !g.puter.auth.isSignedIn?.()) {
        await g.puter.auth.signIn();
      }
      return {
        provider: 'puter_js',
        label: 'Puter.js',
        model,
        connectedAt: new Date().toISOString(),
      };
    }
  );
}

interface RawPostOutcome {
  ok: boolean;
  status: number;
  data: unknown;
  errorText: string;
}

async function postJsonRawWithOptionalProxy(
  connection: ByoAiConnection,
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>
): Promise<RawPostOutcome> {
  if (connection.useProxy) {
    const proxied = await api.byoProxy({
      url,
      method: 'POST',
      headers,
      body,
    });
    if (proxied.status >= 400) {
      const errorText =
        typeof proxied.data === 'string' ? proxied.data : JSON.stringify(proxied.data ?? {});
      return { ok: false, status: proxied.status, data: proxied.data, errorText };
    }
    return { ok: true, status: proxied.status, data: proxied.data, errorText: '' };
  }

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    return { ok: false, status: res.status, data: null, errorText: text };
  }
  return { ok: true, status: res.status, data: await res.json(), errorText: '' };
}

async function fetchJsonWithSelfHealing(
  connection: ByoAiConnection,
  url: string,
  headers: Record<string, string>,
  initialBody: Record<string, unknown>,
  providerKind?: 'openai' | 'anthropic' | 'gemini'
): Promise<unknown> {
  const first = await postJsonRawWithOptionalProxy(connection, url, headers, initialBody);
  if (first.ok) {
    return first.data;
  }

  if (first.status === 400 && providerKind) {
    const adapted = adaptFailedRequestBody(providerKind, initialBody, first.errorText);
    if (adapted) {
      const second = await postJsonRawWithOptionalProxy(connection, url, headers, adapted);
      if (second.ok) {
        return second.data;
      }
      throw new Error(
        connection.useProxy
          ? `BYO-AI proxy error (${second.status}): ${second.errorText.slice(0, 300)}`
          : `Provider HTTP ${second.status}: ${second.errorText.slice(0, 300)}`
      );
    }
  }

  throw new Error(
    connection.useProxy
      ? `BYO-AI proxy error (${first.status}): ${first.errorText.slice(0, 300)}`
      : `Provider HTTP ${first.status}: ${first.errorText.slice(0, 300)}`
  );
}

function extractJsonText(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```$/i, '')
      .trim();
  }
  return trimmed;
}

async function completeByoTextInternal(
  connection: ByoAiConnection,
  opts: ByoCompletionOptions
): Promise<string> {
  const temp = opts.temperature ?? 0.2;
  const maxTokens = opts.maxTokens ?? 1400;

  if (connection.provider === 'chrome_nano') {
    const res = await runNanoStructuredPrompt<unknown>({
      system: opts.system,
      prompt: opts.prompt,
      jsonSchema: opts.jsonSchema,
    });
    if (!res.available) {
      throw new Error(res.reason);
    }
    return res.rawText;
  }

  if (connection.provider === 'puter_js') {
    await loadPuterScriptOnDemand();
    const g = globalThis as unknown as PuterGlobal;
    if (!g.puter?.ai?.chat) {
      throw new Error('Puter.js AI runtime unavailable.');
    }
    const combinedPrompt = `${opts.system}\n\n${opts.prompt}${
      opts.jsonSchema
        ? `\n\nRespond ONLY with valid JSON matching schema:\n${JSON.stringify(opts.jsonSchema)}`
        : ''
    }`;
    const reply = await g.puter.ai.chat(combinedPrompt, { model: connection.model });
    if (typeof reply === 'string') return reply;
    return reply.message?.content ?? reply.text ?? JSON.stringify(reply);
  }

  if (connection.provider === 'ollama_local') {
    const base = (connection.endpointUrl || 'http://localhost:11434').replace(/\/$/, '');
    const data = (await fetchJsonWithSelfHealing(
      connection,
      `${base}/api/chat`,
      { 'Content-Type': 'application/json' },
      {
        model: connection.model,
        stream: false,
        format: opts.jsonSchema ? 'json' : undefined,
        options: { temperature: temp },
        messages: [
          { role: 'system', content: opts.system },
          {
            role: 'user',
            content: opts.prompt,
            ...(opts.images?.length ? { images: opts.images.map((img) => img.base64) } : {}),
          },
        ],
      }
    )) as { message?: { content?: string } };
    return data.message?.content ?? '';
  }

  if (connection.provider === 'anthropic_key') {
    const key = connection.apiKey || '';
    if (!key) throw new Error('Anthropic API key missing.');
    const body = buildAnthropicMessagesBody({
      model: connection.model,
      system: opts.system,
      prompt: opts.jsonSchema
        ? `${opts.prompt}\n\nRespond ONLY with valid JSON matching:\n${JSON.stringify(opts.jsonSchema)}`
        : opts.prompt,
      maxTokens,
      temperature: temp,
      tier: 'frontier',
      images: opts.images,
    });
    const data = (await fetchJsonWithSelfHealing(
      connection,
      'https://api.anthropic.com/v1/messages',
      {
        'Content-Type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body,
      'anthropic'
    )) as { content?: Array<{ type: string; text?: string }> };
    return data.content?.find((c) => c.type === 'text')?.text ?? '';
  }

  if (connection.provider === 'gemini_key') {
    const key = connection.apiKey || '';
    if (!key) throw new Error('Gemini API key missing.');
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      connection.model
    )}:generateContent?key=${encodeURIComponent(key)}`;
    const body = buildGeminiGenerateContentBody({
      model: connection.model,
      system: opts.system,
      prompt: opts.prompt,
      jsonMode: Boolean(opts.jsonSchema),
      temperature: temp,
      maxOutputTokens: maxTokens,
      tier: 'frontier',
      images: opts.images,
    });
    const data = await fetchJsonWithSelfHealing(
      connection,
      url,
      { 'Content-Type': 'application/json' },
      body,
      'gemini'
    );
    return extractGeminiResponseText(data);
  }

  // OpenAI-compatible providers: OpenRouter, ChatGPT OAuth, Hugging Face, OpenAI key, Groq key
  let endpoint = 'https://api.openai.com/v1/chat/completions';
  const token = connection.apiKey || connection.accessToken || '';
  const extraHeaders: Record<string, string> = {};

  if (connection.provider === 'openrouter_pkce') {
    endpoint = 'https://openrouter.ai/api/v1/chat/completions';
    extraHeaders['HTTP-Referer'] = window.location.origin;
    extraHeaders['X-Title'] = 'BarterVerse v2';
  } else if (connection.provider === 'huggingface_oauth') {
    endpoint = 'https://router.huggingface.co/v1/chat/completions';
  } else if (connection.provider === 'groq_key') {
    endpoint = 'https://api.groq.com/openai/v1/chat/completions';
  }

  if (!token) {
    throw new Error(`Missing token/key for ${connection.label}.`);
  }

  const isNativeOpenAI =
    connection.provider === 'openai_key' || connection.provider === 'chatgpt_oauth';
  const body = buildOpenAICompatibleBody({
    model: connection.model,
    system: opts.system,
    prompt: opts.prompt,
    jsonMode: Boolean(opts.jsonSchema),
    temperature: temp,
    maxTokens,
    tier: 'frontier',
    isNativeOpenAI,
    supportsReasoningEffort: false,
    images: opts.images,
  });

  const data = await fetchJsonWithSelfHealing(
    connection,
    endpoint,
    {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...extraHeaders,
    },
    body,
    'openai'
  );

  return extractOpenAICompatibleText(data);
}

export async function completeByoText(
  connection: ByoAiConnection,
  opts: ByoCompletionOptions
): Promise<string> {
  return trackAiActivity(
    {
      kind: opts.activity?.kind ?? 'deep_rerank',
      label: opts.activity?.label ?? 'AI Request',
      detail: opts.activity?.detail,
      source: 'byo',
      provider: connection.label,
      model: connection.model,
    },
    () => completeByoTextInternal(connection, opts)
  );
}

export async function completeByoJson<T>(
  connection: ByoAiConnection,
  opts: ByoCompletionOptions
): Promise<T> {
  return trackAiActivity(
    {
      kind: opts.activity?.kind ?? 'deep_rerank',
      label: opts.activity?.label ?? 'AI Request',
      detail: opts.activity?.detail,
      source: 'byo',
      provider: connection.label,
      model: connection.model,
    },
    async () => {
      if (connection.provider === 'chrome_nano') {
        const res = await runNanoStructuredPrompt<T>({
          system: opts.system,
          prompt: opts.prompt,
          jsonSchema: opts.jsonSchema,
        });
        if (!res.available) {
          throw new Error(res.reason);
        }
        return res.data;
      }

      const raw = await completeByoTextInternal(connection, opts);
      const cleaned = extractJsonText(raw);
      return JSON.parse(cleaned) as T;
    }
  );
}

export async function testByoConnection(connection: ByoAiConnection): Promise<{
  ok: boolean;
  message: string;
}> {
  try {
    const out = await completeByoJson<{ ok: boolean; note?: string }>(connection, {
      system: 'Reply strictly with JSON: {"ok": true, "note": "ready"}',
      prompt: 'Health check ping.',
      jsonSchema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          note: { type: 'string' },
        },
        required: ['ok'],
      },
      maxTokens: 80,
      activity: {
        kind: 'health_test',
        label: 'Connection Test',
      },
    });
    return {
      ok: Boolean(out?.ok),
      message: out?.note ? `Connected (${out.note})` : 'Connection verified!',
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Connection test failed.',
    };
  }
}
