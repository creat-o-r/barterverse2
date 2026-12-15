import {
  rankDiscoveredModels,
  type DiscoveredModelEntry,
  type ModelDiscoveryProvider,
} from '../../../core/ai/model-registry';
import { api } from '../api';
import { BYO_PROVIDER_META, type ByoAiProvider } from './types';

export interface DiscoverByoModelsOptions {
  provider: ByoAiProvider;
  apiKey?: string;
  accessToken?: string;
  endpointUrl?: string;
  useProxy?: boolean;
}

export interface DiscoverByoModelsResult {
  models: string[];
  source: 'live' | 'fallback';
  note?: string;
}

interface PuterModelsGlobal {
  puter?: {
    ai?: {
      listModels?: () => Promise<Array<string | { id?: string; name?: string }>>;
    };
  };
}

async function fetchCatalogJson(
  url: string,
  headers: Record<string, string>,
  useProxy?: boolean
): Promise<unknown> {
  if (useProxy) {
    const proxied = await api.byoProxy({
      url,
      method: 'GET',
      headers,
    });
    if (proxied.status >= 400) {
      throw new Error(`Proxy HTTP ${proxied.status}`);
    }
    return proxied.data;
  }

  const res = await fetch(url, {
    method: 'GET',
    headers,
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

function toDiscoveryProvider(provider: ByoAiProvider): ModelDiscoveryProvider | null {
  switch (provider) {
    case 'openrouter_pkce':
      return 'openrouter';
    case 'chatgpt_oauth':
    case 'openai_key':
      return 'openai';
    case 'huggingface_oauth':
      return 'huggingface';
    case 'puter_js':
      return 'puter';
    case 'ollama_local':
      return 'ollama';
    case 'anthropic_key':
      return 'anthropic';
    case 'gemini_key':
      return 'gemini';
    case 'groq_key':
      return 'groq';
    case 'chrome_nano':
      return null;
  }
}

export async function discoverByoModels(
  opts: DiscoverByoModelsOptions
): Promise<DiscoverByoModelsResult> {
  const meta = BYO_PROVIDER_META[opts.provider];
  const discoveryProvider = toDiscoveryProvider(opts.provider);
  if (!discoveryProvider || !meta.supportsLiveModelDiscovery) {
    return { models: meta.suggestedModels, source: 'fallback' };
  }

  const token = (opts.apiKey || opts.accessToken || '').trim();

  try {
    let entries: DiscoveredModelEntry[] = [];

    if (opts.provider === 'openrouter_pkce') {
      const data = (await fetchCatalogJson(
        'https://openrouter.ai/api/v1/models',
        token ? { Authorization: `Bearer ${token}` } : {},
        opts.useProxy
      )) as { data?: Array<{ id?: string; name?: string; created?: number; context_length?: number }> };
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
    } else if (opts.provider === 'ollama_local') {
      const base = (opts.endpointUrl || 'http://localhost:11434').trim().replace(/\/$/, '');
      const data = (await fetchCatalogJson(`${base}/api/tags`, {}, false)) as {
        models?: Array<{ name?: string; model?: string }>;
      };
      entries = (data.models ?? [])
        .map((m) => m.name || m.model || '')
        .filter(Boolean)
        .map((id) => ({ id }));
    } else if (opts.provider === 'puter_js') {
      const g = globalThis as unknown as PuterModelsGlobal;
      if (!g.puter?.ai?.listModels) {
        return {
          models: meta.suggestedModels,
          source: 'fallback',
          note: 'Connect Puter.js first to query its live 500+ model list.',
        };
      }
      const list = await g.puter.ai.listModels();
      entries = list
        .map((item) => (typeof item === 'string' ? item : item.id || item.name || ''))
        .filter(Boolean)
        .map((id) => ({ id }));
    } else if (opts.provider === 'gemini_key') {
      if (!token) {
        return {
          models: meta.suggestedModels,
          source: 'fallback',
          note: 'Enter your Gemini API key to fetch live models.',
        };
      }
      const data = (await fetchCatalogJson(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(token)}`,
        {},
        opts.useProxy
      )) as {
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
    } else if (opts.provider === 'anthropic_key') {
      if (!token) {
        return {
          models: meta.suggestedModels,
          source: 'fallback',
          note: 'Enter your Anthropic key to fetch live models.',
        };
      }
      const data = (await fetchCatalogJson(
        'https://api.anthropic.com/v1/models',
        {
          'x-api-key': token,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        opts.useProxy
      )) as {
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
    } else {
      const endpoint =
        opts.provider === 'huggingface_oauth'
          ? 'https://router.huggingface.co/v1/models'
          : opts.provider === 'groq_key'
            ? 'https://api.groq.com/openai/v1/models'
            : 'https://api.openai.com/v1/models';

      if (!token && opts.provider !== 'huggingface_oauth') {
        return {
          models: meta.suggestedModels,
          source: 'fallback',
          note: 'Provide a key or OAuth token to query live account models.',
        };
      }

      const data = (await fetchCatalogJson(
        endpoint,
        token ? { Authorization: `Bearer ${token}` } : {},
        opts.useProxy
      )) as { data?: Array<{ id?: string; created?: number; context_length?: number }> };
      entries = (data.data ?? [])
        .filter((m): m is { id: string; created?: number; context_length?: number } =>
          Boolean(m.id)
        )
        .map((m) => ({
          id: m.id,
          created: m.created,
          contextLength: m.context_length,
        }));
    }

    const ranked = rankDiscoveredModels(discoveryProvider, entries)
      .slice(0, 24)
      .map((m) => m.id);

    if (ranked.length === 0) {
      return {
        models: meta.suggestedModels,
        source: 'fallback',
        note: 'No matching text models returned; showing curated latest defaults.',
      };
    }

    return {
      models: ranked,
      source: 'live',
    };
  } catch (err) {
    return {
      models: meta.suggestedModels,
      source: 'fallback',
      note: err instanceof Error ? `Using curated defaults (${err.message})` : 'Using curated defaults.',
    };
  }
}
