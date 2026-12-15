import type { NanoAvailabilityResult } from './types';

interface LanguageModelSession {
  prompt(input: string, options?: { responseConstraint?: Record<string, unknown> }): Promise<string>;
  destroy?: () => void;
}

interface LanguageModelFactory {
  availability?: (opts?: Record<string, unknown>) => Promise<'readily' | 'after-download' | 'no' | 'available' | 'downloadable' | 'unavailable'>;
  capabilities?: () => Promise<{ available?: 'readily' | 'after-download' | 'no' }>;
  create(opts?: {
    systemPrompt?: string;
    initialPrompts?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
    temperature?: number;
  }): Promise<LanguageModelSession>;
}

interface GlobalWithNano {
  LanguageModel?: LanguageModelFactory;
  ai?: {
    languageModel?: LanguageModelFactory;
  };
}

function getLanguageModelFactory(): LanguageModelFactory | null {
  const g = globalThis as unknown as GlobalWithNano;
  if ('LanguageModel' in globalThis && g.LanguageModel) {
    return g.LanguageModel;
  }
  if (g.ai && typeof g.ai === 'object' && g.ai.languageModel) {
    return g.ai.languageModel;
  }
  return null;
}

export async function checkNanoAvailability(): Promise<NanoAvailabilityResult> {
  const factory = getLanguageModelFactory();
  if (!factory) {
    return {
      available: false,
      status: 'unsupported',
      reason: 'Chrome Built-in AI (LanguageModel) is not available in this browser.',
    };
  }

  try {
    if (typeof factory.availability === 'function') {
      const raw = await factory.availability();
      if (raw === 'readily' || raw === 'available') {
        return { available: true, status: 'readily', reason: 'On-device Gemini Nano is ready.' };
      }
      if (raw === 'after-download' || raw === 'downloadable') {
        return {
          available: true,
          status: 'after-download',
          reason: 'Gemini Nano is supported and will download on first session creation.',
        };
      }
      return {
        available: false,
        status: 'no',
        reason: `LanguageModel reported status: ${raw}.`,
      };
    }

    if (typeof factory.capabilities === 'function') {
      const caps = await factory.capabilities();
      const status = caps?.available ?? 'no';
      if (status === 'readily' || status === 'after-download') {
        return {
          available: true,
          status,
          reason:
            status === 'readily'
              ? 'On-device Gemini Nano is ready.'
              : 'Gemini Nano will download on first use.',
        };
      }
      return { available: false, status: 'no', reason: 'On-device model unavailable on this device.' };
    }

    return { available: true, status: 'readily', reason: 'LanguageModel interface detected.' };
  } catch (err) {
    return {
      available: false,
      status: 'no',
      reason: err instanceof Error ? err.message : 'Failed to inspect Chrome LanguageModel.',
    };
  }
}

export async function runNanoStructuredPrompt<T>(opts: {
  system: string;
  prompt: string;
  jsonSchema?: Record<string, unknown>;
}): Promise<{ available: true; data: T; rawText: string } | { available: false; reason: string }> {
  const availability = await checkNanoAvailability();
  if (!availability.available) {
    return { available: false, reason: availability.reason };
  }

  const factory = getLanguageModelFactory();
  if (!factory) {
    return { available: false, reason: 'LanguageModel API unavailable.' };
  }

  let session: LanguageModelSession | null = null;
  try {
    session = await factory.create({
      systemPrompt: opts.system,
      initialPrompts: [{ role: 'system', content: opts.system }],
    });
    const rawText = await session.prompt(
      opts.prompt,
      opts.jsonSchema ? { responseConstraint: opts.jsonSchema } : undefined
    );
    const cleaned = rawText
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned) as T;
    return { available: true, data: parsed, rawText };
  } catch (err) {
    return {
      available: false,
      reason: err instanceof Error ? err.message : 'Chrome Gemini Nano inference failed.',
    };
  } finally {
    session?.destroy?.();
  }
}
