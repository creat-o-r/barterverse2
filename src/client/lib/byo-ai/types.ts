import type { MultimodalImageInput } from '../../../core/ports';
import type { AiActivityKind } from '../ai-activity';

export type ByoAiProvider =
  | 'openrouter_pkce'
  | 'chatgpt_oauth'
  | 'huggingface_oauth'
  | 'puter_js'
  | 'chrome_nano'
  | 'ollama_local'
  | 'openai_key'
  | 'anthropic_key'
  | 'gemini_key'
  | 'groq_key';

export interface ByoAiConnection {
  provider: ByoAiProvider;
  label: string;
  model: string;
  accessToken?: string;
  apiKey?: string;
  endpointUrl?: string;
  useProxy?: boolean;
  connectedAt: string;
}

export interface NanoAvailabilityResult {
  available: boolean;
  status: 'readily' | 'after-download' | 'no' | 'unsupported';
  reason: string;
}

export interface ByoCompletionOptions {
  system: string;
  prompt: string;
  jsonSchema?: Record<string, unknown>;
  temperature?: number;
  maxTokens?: number;
  images?: MultimodalImageInput[];
  activity?: {
    kind: AiActivityKind;
    label: string;
    detail?: string;
  };
}

export interface ByoRerankCandidateDecision {
  candidateItemId: string;
  p_fulfill: number;
  p_logistics: number;
  p_fairness: number;
  p_synergy: number;
  dealbreakers: string[];
  rationale: string;
  suggestedBundleAddItemId?: string | null;
  bundleNote?: string | null;
}

export const BYO_PROVIDER_META: Record<
  ByoAiProvider,
  {
    name: string;
    shortName: string;
    authKind: 'oauth' | 'popup' | 'device' | 'apikey';
    defaultModel: string;
    suggestedModels: string[];
    supportsLiveModelDiscovery: boolean;
    description: string;
  }
> = {
  openrouter_pkce: {
    name: 'OpenRouter (PKCE OAuth)',
    shortName: 'OpenRouter',
    authKind: 'oauth',
    defaultModel: 'anthropic/claude-sonnet-5.5',
    suggestedModels: [
      'anthropic/claude-sonnet-5.5',
      'anthropic/claude-opus-5.5',
      'google/gemini-4-neon',
      'google/gemini-4-carbon',
      'openai/gpt-6-astra',
      'deepseek/deepseek-v4.1-flash',
      'openrouter/auto',
    ],
    supportsLiveModelDiscovery: true,
    description:
      'Recommended 1-click OAuth access to 300+ frontier & :free models with live catalog discovery and zero server vault.',
  },
  chatgpt_oauth: {
    name: 'Sign in with ChatGPT (PKCE)',
    shortName: 'ChatGPT OAuth',
    authKind: 'oauth',
    defaultModel: 'gpt-6-luna',
    suggestedModels: ['gpt-6-luna', 'gpt-6-astra', 'gpt-5.6-sol', 'gpt-5-mini'],
    supportsLiveModelDiscovery: true,
    description:
      'Uses OpenAI chatgpt.tokens.use.direct PKCE token scope directly from your browser.',
  },
  huggingface_oauth: {
    name: 'Hugging Face (OAuth)',
    shortName: 'Hugging Face',
    authKind: 'oauth',
    defaultModel: 'Qwen/Qwen3-235B-A22B:fastest',
    suggestedModels: [
      'Qwen/Qwen3-235B-A22B:fastest',
      'deepseek-ai/DeepSeek-R1:fastest',
      'meta-llama/Llama-4-Scout-17B-16E-Instruct:fastest',
    ],
    supportsLiveModelDiscovery: true,
    description: 'Uses Hugging Face PRO inference-api OAuth credits directly from the SPA.',
  },
  puter_js: {
    name: 'Puter.js (User-Pays Popup)',
    shortName: 'Puter.js',
    authKind: 'popup',
    defaultModel: 'gpt-6-luna',
    suggestedModels: ['gpt-6-luna', 'gpt-6-astra', 'claude-sonnet-5-5', 'gemini-4-hydrogen'],
    supportsLiveModelDiscovery: true,
    description: 'Lazy-loads js.puter.com/v2 only when clicked; zero API key setup.',
  },
  chrome_nano: {
    name: 'Chrome Built-in Gemini Nano',
    shortName: 'Gemini Nano',
    authKind: 'device',
    defaultModel: 'gemini-nano',
    suggestedModels: ['gemini-nano'],
    supportsLiveModelDiscovery: false,
    description:
      'On-device browser LanguageModel API with JSON Schema responseConstraint (0 tokens, offline-ready).',
  },
  ollama_local: {
    name: 'Local Ollama (localhost:11434)',
    shortName: 'Ollama',
    authKind: 'device',
    defaultModel: 'gemma4:12b',
    suggestedModels: ['gemma4:12b', 'qwen3.8:27b', 'qwen3-coder:30b', 'llama3.1:8b'],
    supportsLiveModelDiscovery: true,
    description:
      'Connects directly to your local Ollama server (enable OLLAMA_ORIGINS=* for browser CORS).',
  },
  openai_key: {
    name: 'OpenAI API Key (Browser-Only)',
    shortName: 'OpenAI Key',
    authKind: 'apikey',
    defaultModel: 'gpt-6-luna',
    suggestedModels: ['gpt-6-luna', 'gpt-6-astra', 'gpt-5.6-sol', 'gpt-5-mini'],
    supportsLiveModelDiscovery: true,
    description: 'Stored strictly in browser localStorage; never persisted on BarterVerse servers.',
  },
  anthropic_key: {
    name: 'Anthropic Console Key (Browser-Only)',
    shortName: 'Anthropic Key',
    authKind: 'apikey',
    defaultModel: 'claude-sonnet-5-5',
    suggestedModels: [
      'claude-sonnet-5-5',
      'claude-opus-5-5',
      'claude-haiku-5-5',
      'claude-fable-5-2',
    ],
    supportsLiveModelDiscovery: true,
    description:
      'Direct browser access via anthropic-dangerous-direct-browser-access header or optional pass-through proxy.',
  },
  gemini_key: {
    name: 'Google AI Studio Key (Browser-Only)',
    shortName: 'Gemini Key',
    authKind: 'apikey',
    defaultModel: 'gemini-4-hydrogen',
    suggestedModels: [
      'gemini-4-hydrogen',
      'gemini-4-neon',
      'gemini-4-carbon',
      'gemini-4-argon',
      'gemini-3.8-flash',
    ],
    supportsLiveModelDiscovery: true,
    description: 'Uses your Google AI Studio Gemini API key directly from the browser.',
  },
  groq_key: {
    name: 'Groq API Key (Browser-Only)',
    shortName: 'Groq Key',
    authKind: 'apikey',
    defaultModel: 'openai/gpt-oss-120b',
    suggestedModels: [
      'openai/gpt-oss-120b',
      'qwen/qwen3.8-27b',
      'openai/gpt-oss-20b',
      'llama-3.3-70b-versatile',
    ],
    supportsLiveModelDiscovery: true,
    description: 'Ultra-fast open-weight inference via Groq OpenAI-compatible API.',
  },
};
