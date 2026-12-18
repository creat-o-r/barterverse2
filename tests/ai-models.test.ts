import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  adaptFailedRequestBody,
  buildAnthropicMessagesBody,
  buildGeminiGenerateContentBody,
  buildOpenAICompatibleBody,
  extractGeminiResponseText,
  extractModelGenerationScore,
  extractOpenAICompatibleText,
  isTextGenerationModelId,
  LATEST_PLATFORM_MODELS,
  pickBestModelsForTiers,
  rankDiscoveredModels,
} from '../src/core/ai/model-registry';
import { clearPlatformModelDiscoveryCache, createPlatformAI } from '../src/core/ai/providers';
import { BYO_PROVIDER_META } from '../src/client/lib/byo-ai/types';

describe('AI model registry & future-proof adapters', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearPlatformModelDiscoveryCache();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('contains no deprecated or stale model IDs in server or client defaults', () => {
    const deprecatedIds = [
      'gemini-2.5-pro',
      'gemini-2.5-flash',
      'gemini-2.0-flash',
      'text-embedding-004',
      'claude-3-5-haiku',
      'claude-3-5-sonnet',
      'claude-sonnet-4',
      'gpt-4o-mini',
    ];

    const allServerModels = JSON.stringify(LATEST_PLATFORM_MODELS);
    const allClientModels = JSON.stringify(BYO_PROVIDER_META);

    for (const stale of deprecatedIds) {
      expect(allServerModels).not.toContain(stale);
      expect(allClientModels).not.toContain(stale);
    }
  });

  it('filters non-text models and ranks future generations above current ones', () => {
    expect(isTextGenerationModelId('gemini-5-carbon')).toBe(true);
    expect(isTextGenerationModelId('openrouter/auto')).toBe(true);
    expect(isTextGenerationModelId('gemini-embedding-2')).toBe(false);
    expect(isTextGenerationModelId('gemini-3.8-flash-tts')).toBe(false);
    expect(isTextGenerationModelId('gemini-3.8-live')).toBe(false);
    expect(isTextGenerationModelId('gemini-nano-banana-2.1')).toBe(false);
    expect(isTextGenerationModelId('whisper-large-v3')).toBe(false);

    expect(extractModelGenerationScore('gemini-5-carbon')).toBeGreaterThan(
      extractModelGenerationScore('gemini-4-carbon')
    );
    expect(extractModelGenerationScore('claude-opus-6-0')).toBeGreaterThan(
      extractModelGenerationScore('claude-opus-5-5')
    );
    expect(extractModelGenerationScore('gpt-7-astra')).toBeGreaterThan(
      extractModelGenerationScore('gpt-6-astra')
    );
    expect(extractModelGenerationScore('qwen5-72b')).toBeGreaterThan(
      extractModelGenerationScore('qwen3.8:27b')
    );
    expect(extractModelGenerationScore('deepseek/deepseek-v5')).toBeGreaterThan(
      extractModelGenerationScore('deepseek/deepseek-v4.1-flash')
    );

    const geminiRanked = rankDiscoveredModels('gemini', [
      { id: 'gemini-embedding-2' },
      { id: 'gemini-3.8-flash' },
      { id: 'gemini-4-hydrogen' },
      { id: 'gemini-5-hydrogen' },
      { id: 'gemini-5-carbon' },
      { id: 'gemini-4-carbon' },
      { id: 'gemini-3.8-flash-tts' },
    ]);
    expect(geminiRanked.map((m) => m.id)).toEqual([
      'gemini-5-carbon',
      'gemini-5-hydrogen',
      'gemini-4-carbon',
      'gemini-4-hydrogen',
      'gemini-3.8-flash',
    ]);

    expect(
      pickBestModelsForTiers('gemini', [
        { id: 'gemini-4-carbon' },
        { id: 'gemini-5-carbon' },
        { id: 'gemini-5-hydrogen' },
      ])
    ).toEqual({
      frontier: 'gemini-5-carbon',
      fast: 'gemini-5-hydrogen',
    });

    expect(
      pickBestModelsForTiers('anthropic', [
        { id: 'claude-sonnet-5-5' },
        { id: 'claude-opus-6-0' },
        { id: 'claude-haiku-6-0' },
      ])
    ).toEqual({
      frontier: 'claude-opus-6-0',
      fast: 'claude-haiku-6-0',
    });

    expect(
      pickBestModelsForTiers('openai', [
        { id: 'gpt-6-astra' },
        { id: 'gpt-7-astra' },
        { id: 'gpt-7-luna' },
      ])
    ).toEqual({
      frontier: 'gpt-7-astra',
      fast: 'gpt-7-luna',
    });
  });

  it('builds modern request bodies and parses response parts cleanly', () => {
    const gemBody = buildGeminiGenerateContentBody({
      model: 'gemini-4-carbon',
      system: 'sys',
      prompt: 'hi',
      jsonMode: true,
      tier: 'frontier',
    });
    expect(gemBody.generationConfig).toMatchObject({
      thinkingConfig: { thinkingLevel: 'medium' },
      responseMimeType: 'application/json',
    });
    expect((gemBody.generationConfig as Record<string, unknown>).thinkingBudget).toBeUndefined();

    const gemText = extractGeminiResponseText({
      candidates: [
        {
          content: {
            parts: [
              { text: 'internal reasoning', thought: true },
              { text: '{"ok":true}' },
            ],
          },
        },
      ],
    });
    expect(gemText).toBe('{"ok":true}');

    const claudeFrontier = buildAnthropicMessagesBody({
      model: 'claude-opus-5-5',
      system: 'sys',
      prompt: 'hi',
      tier: 'frontier',
      temperature: 0.2,
    });
    expect(claudeFrontier.thinking).toEqual({ type: 'adaptive' });
    expect(claudeFrontier.temperature).toBeUndefined();

    const openaiNext = buildOpenAICompatibleBody({
      model: 'gpt-6-astra',
      system: 'sys',
      prompt: 'hi',
      jsonMode: true,
      tier: 'frontier',
      isNativeOpenAI: true,
      supportsReasoningEffort: true,
    });
    expect(openaiNext.max_completion_tokens).toBeGreaterThanOrEqual(2048);
    expect(openaiNext.max_tokens).toBeUndefined();
    expect(openaiNext.reasoning_effort).toBe('low');
    expect(openaiNext.temperature).toBeUndefined();

    expect(
      extractOpenAICompatibleText({
        choices: [{ message: { content: [{ type: 'text', text: '{"ok":1}' }] } }],
      })
    ).toBe('{"ok":1}');
  });

  it('adapts rejected HTTP 400 parameters for OpenAI, Anthropic, and Gemini', () => {
    const openaiAdapted = adaptFailedRequestBody(
      'openai',
      { model: 'gpt-x', max_tokens: 1024, temperature: 0.2, reasoning_effort: 'low' },
      "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead. Unsupported value: 'temperature'."
    );
    expect(openaiAdapted).toMatchObject({
      model: 'gpt-x',
      max_completion_tokens: 2048,
      reasoning_effort: 'low',
    });
    expect(openaiAdapted?.temperature).toBeUndefined();
    expect(openaiAdapted?.max_tokens).toBeUndefined();

    const anthropicAdapted = adaptFailedRequestBody(
      'anthropic',
      { model: 'claude-x', max_tokens: 2048, thinking: { type: 'adaptive' }, temperature: 0.2 },
      'temperature and thinking may not be set on this model'
    );
    expect(anthropicAdapted?.thinking).toBeUndefined();
    expect(anthropicAdapted?.temperature).toBeUndefined();

    const geminiAdapted = adaptFailedRequestBody(
      'gemini',
      {
        generationConfig: {
          thinkingConfig: { thinkingLevel: 'low' },
          responseMimeType: 'application/json',
        },
      },
      'thinkingConfig is not supported for this model'
    );
    expect(
      (geminiAdapted?.generationConfig as Record<string, unknown>)?.thinkingConfig
    ).toBeUndefined();
    expect(
      (geminiAdapted?.generationConfig as Record<string, unknown>)?.responseMimeType
    ).toBe('application/json');
  });

  it('auto-discovers mocked future models, respects env overrides, falls back, and self-heals 400s', async () => {
    const calledUrls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes('/v1beta/models?')) {
        return new Response(
          JSON.stringify({
            models: [
              { name: 'models/gemini-4-carbon', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-5-carbon', supportedGenerationMethods: ['generateContent'] },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('gemini-5-carbon:generateContent')) {
        return new Response('not found', { status: 404 });
      }
      if (url.includes('gemini-4-carbon:generateContent')) {
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'discovered-fallback-ok' }] } }],
          }),
          { status: 200 }
        );
      }
      return new Response('unexpected', { status: 500 });
    }) as typeof fetch;

    const ai = createPlatformAI({ GEMINI_API_KEY: 'test-key' });
    const out = await ai.completeText?.('sys', 'hello', 'frontier');
    expect(out).toBe('discovered-fallback-ok');
    expect(calledUrls.some((u) => u.includes('gemini-5-carbon:generateContent'))).toBe(true);
    expect(calledUrls.some((u) => u.includes('gemini-4-carbon:generateContent'))).toBe(true);

    // Env override takes precedence over auto-discovery
    clearPlatformModelDiscoveryCache();
    const overrideUrls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      overrideUrls.push(url);
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'override-ok' }] } }],
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    const overrideAi = createPlatformAI({
      GEMINI_API_KEY: 'test-key',
      GEMINI_MODEL_FRONTIER: 'gemini-9-custom',
    });
    expect(await overrideAi.completeText?.('sys', 'hello', 'frontier')).toBe('override-ok');
    expect(overrideUrls[0]).toContain('gemini-9-custom:generateContent');

    // OpenAI self-healing 400 retry
    clearPlatformModelDiscoveryCache();
    let openaiAttempts = 0;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/v1/models')) {
        return new Response(JSON.stringify({ data: [] }), { status: 200 });
      }
      openaiAttempts += 1;
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      if (openaiAttempts === 1) {
        return new Response('reasoning_effort is not supported on this checkpoint', { status: 400 });
      }
      expect(body.reasoning_effort).toBeUndefined();
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'healed-ok' } }] }),
        { status: 200 }
      );
    }) as typeof fetch;

    const openaiAi = createPlatformAI({ OPENAI_API_KEY: 'sk-test' });
    expect(await openaiAi.completeText?.('sys', 'hello', 'frontier')).toBe('healed-ok');
    expect(openaiAttempts).toBe(2);
  });

  it('supports Cloudflare Workers AI response and choices formats', async () => {
    const run = vi
      .fn()
      .mockResolvedValueOnce({ choices: [{ message: { content: 'cf-choices-ok' } }] });
    const cfAi = createPlatformAI({ CF_AI: { run } });
    const res = await cfAi.completeText?.('sys', 'hello', 'frontier');
    expect(res).toBe('cf-choices-ok');
    expect(run).toHaveBeenCalledWith(
      '@cf/meta/llama-4-scout-17b-16e-instruct',
      expect.any(Object)
    );
  });

  it('builds multimodal image payloads for Gemini, OpenAI-compatible, Anthropic, and Workers AI', async () => {
    const sampleImg = [{ mimeType: 'image/png', base64: 'QUJDRA==' }];

    const gemBody = buildGeminiGenerateContentBody({
      model: 'gemini-4-hydrogen',
      system: 'sys',
      prompt: 'describe item',
      images: sampleImg,
    }) as { contents: Array<{ parts: Array<Record<string, unknown>> }> };
    expect(gemBody.contents[0].parts).toEqual([
      { inlineData: { mimeType: 'image/png', data: 'QUJDRA==' } },
      { text: 'describe item' },
    ]);

    const openaiBody = buildOpenAICompatibleBody({
      model: 'gpt-6-luna',
      system: 'sys',
      prompt: 'describe item',
      images: sampleImg,
    }) as { messages: Array<{ content: unknown }> };
    expect(openaiBody.messages[1].content).toEqual([
      { type: 'text', text: 'describe item' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,QUJDRA==' } },
    ]);

    const claudeBody = buildAnthropicMessagesBody({
      model: 'claude-sonnet-5-5',
      system: 'sys',
      prompt: 'describe item',
      images: sampleImg,
    }) as { messages: Array<{ content: unknown }> };
    expect(claudeBody.messages[0].content).toEqual([
      {
        type: 'image',
        source: { type: 'base64', media_type: 'image/png', data: 'QUJDRA==' },
      },
      { type: 'text', text: 'describe item' },
    ]);

    const visionRun = vi.fn().mockResolvedValueOnce({ response: { name: 'Sony Camera' } });
    const cfVision = createPlatformAI({
      CF_AI: { run: visionRun },
      CF_AI_MODEL_FAST: '@cf/qwen/qwen3-30b-a3b-fp8',
    });
    const parsed = await cfVision.completeJSON<{ name: string }>({
      tier: 'fast',
      system: 'sys',
      prompt: 'identify',
      jsonSchema: { type: 'object', properties: { name: { type: 'string' } } },
      images: sampleImg,
    });
    expect(parsed).toEqual({ name: 'Sony Camera' });
    expect(visionRun).toHaveBeenCalledWith(
      '@cf/meta/llama-4-scout-17b-16e-instruct',
      expect.objectContaining({
        response_format: { type: 'json_object' },
        messages: expect.arrayContaining([
          expect.objectContaining({
            role: 'user',
            content: expect.arrayContaining([
              expect.objectContaining({
                type: 'image_url',
                image_url: { url: 'data:image/png;base64,QUJDRA==' },
              }),
            ]),
          }),
        ]),
      })
    );
  });

  it('uses Qwen 3.8 27B fallback (no gated llama-3.2-11b), retries without response_format, and prefers Qwen on frontier vision', async () => {
    expect(LATEST_PLATFORM_MODELS.cloudflare_ai.vision).toEqual([
      '@cf/meta/llama-4-scout-17b-16e-instruct',
      '@cf/qwen/qwen3.8-27b',
    ]);
    expect(LATEST_PLATFORM_MODELS.cloudflare_ai.vision).not.toContain(
      '@cf/meta/llama-3.2-11b-vision-instruct'
    );

    const sampleImg = [{ mimeType: 'image/jpeg', base64: 'QUJDRA==' }];
    const run = vi
      .fn()
      // fast tier, first payload with response_format throws -> retries same model without response_format
      .mockRejectedValueOnce(new Error('response_format unsupported'))
      .mockResolvedValueOnce({ response: { ok: true, tier: 'fast-retried' } });

    const cfAi = createPlatformAI({ CF_AI: { run } });
    const fastRes = await cfAi.completeJSON<{ ok: boolean; tier: string }>({
      tier: 'fast',
      system: 'sys',
      prompt: 'identify',
      jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } } },
      images: sampleImg,
    });
    expect(fastRes).toEqual({ ok: true, tier: 'fast-retried' });
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[0][0]).toBe('@cf/meta/llama-4-scout-17b-16e-instruct');
    expect((run.mock.calls[0][1] as Record<string, unknown>).response_format).toEqual({
      type: 'json_object',
    });
    expect(run.mock.calls[1][0]).toBe('@cf/meta/llama-4-scout-17b-16e-instruct');
    expect((run.mock.calls[1][1] as Record<string, unknown>).response_format).toBeUndefined();

    const frontierRun = vi
      .fn()
      .mockResolvedValueOnce({ response: { ok: true, model: 'qwen' } });
    const cfFrontier = createPlatformAI({ CF_AI: { run: frontierRun } });
    const frontierRes = await cfFrontier.completeJSON<{ ok: boolean; model: string }>({
      tier: 'frontier',
      system: 'sys',
      prompt: 'identify',
      jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } } },
      images: sampleImg,
    });
    expect(frontierRes).toEqual({ ok: true, model: 'qwen' });
    expect(frontierRun).toHaveBeenCalledWith(
      '@cf/qwen/qwen3.8-27b',
      expect.objectContaining({
        response_format: { type: 'json_object' },
      })
    );
  });
});
