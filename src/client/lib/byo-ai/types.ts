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
    description: string;
  }
> = {
  openrouter_pkce: {
    name: 'OpenRouter (PKCE OAuth)',
    shortName: 'OpenRouter',
    authKind: 'oauth',
    defaultModel: 'anthropic/claude-sonnet-4',
    suggestedModels: [
      'anthropic/claude-sonnet-4',
      'openai/gpt-4.1',
      'google/gemini-2.5-pro',
      'deepseek/deepseek-chat-v3-0324:free',
    ],
    description: 'Recommended 1-click OAuth access to 300+ frontier & :free models with zero server vault.',
  },
  chatgpt_oauth: {
    name: 'Sign in with ChatGPT (PKCE)',
    shortName: 'ChatGPT OAuth',
    authKind: 'oauth',
    defaultModel: 'gpt-4.1-mini',
    suggestedModels: ['gpt-4.1-mini', 'gpt-4.1', 'o4-mini'],
    description: 'Uses OpenAI chatgpt.tokens.use.direct PKCE token scope directly from your browser.',
  },
  huggingface_oauth: {
    name: 'Hugging Face (OAuth)',
    shortName: 'Hugging Face',
    authKind: 'oauth',
    defaultModel: 'Qwen/Qwen2.5-72B-Instruct',
    suggestedModels: [
      'Qwen/Qwen2.5-72B-Instruct',
      'meta-llama/Llama-3.3-70B-Instruct',
      'mistralai/Mistral-Small-24B-Instruct-2501',
    ],
    description: 'Uses Hugging Face PRO inference-api OAuth credits directly from the SPA.',
  },
  puter_js: {
    name: 'Puter.js (User-Pays Popup)',
    shortName: 'Puter.js',
    authKind: 'popup',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'claude-3-5-sonnet', 'gemini-2.0-flash'],
    description: 'Lazy-loads js.puter.com/v2 only when clicked; zero API key setup.',
  },
  chrome_nano: {
    name: 'Chrome Built-in Gemini Nano',
    shortName: 'Gemini Nano',
    authKind: 'device',
    defaultModel: 'gemini-nano',
    suggestedModels: ['gemini-nano'],
    description: 'On-device browser LanguageModel API with JSON Schema responseConstraint (0 tokens, offline-ready).',
  },
  ollama_local: {
    name: 'Local Ollama (localhost:11434)',
    shortName: 'Ollama',
    authKind: 'device',
    defaultModel: 'qwen2.5:7b',
    suggestedModels: ['qwen2.5:7b', 'llama3.2:latest', 'gemma3:12b'],
    description: 'Connects directly to your local Ollama server (enable OLLAMA_ORIGINS=* for browser CORS).',
  },
  openai_key: {
    name: 'OpenAI API Key (Browser-Only)',
    shortName: 'OpenAI Key',
    authKind: 'apikey',
    defaultModel: 'gpt-4.1-mini',
    suggestedModels: ['gpt-4.1-mini', 'gpt-4.1', 'o4-mini'],
    description: 'Stored strictly in browser localStorage; never persisted on BarterVerse servers.',
  },
  anthropic_key: {
    name: 'Anthropic Console Key (Browser-Only)',
    shortName: 'Anthropic Key',
    authKind: 'apikey',
    defaultModel: 'claude-sonnet-4-20250514',
    suggestedModels: ['claude-sonnet-4-20250514', 'claude-3-5-haiku-20241022'],
    description: 'Direct browser access via anthropic-dangerous-direct-browser-access header or optional pass-through proxy.',
  },
  gemini_key: {
    name: 'Google AI Studio Key (Browser-Only)',
    shortName: 'Gemini Key',
    authKind: 'apikey',
    defaultModel: 'gemini-2.5-flash',
    suggestedModels: ['gemini-2.5-flash', 'gemini-2.5-pro'],
    description: 'Uses your Google AI Studio Gemini API key directly from the browser.',
  },
  groq_key: {
    name: 'Groq API Key (Browser-Only)',
    shortName: 'Groq Key',
    authKind: 'apikey',
    defaultModel: 'llama-3.3-70b-versatile',
    suggestedModels: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
    description: 'Ultra-fast open-weight inference via Groq OpenAI-compatible API.',
  },
};
