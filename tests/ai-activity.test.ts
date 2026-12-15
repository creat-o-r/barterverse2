import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearAiActivityHistory,
  clearAiLastError,
  finishAiActivity,
  formatDurationMs,
  formatPlatformProviderName,
  getAiActivitySnapshot,
  getPlatformAiProvider,
  MAX_RECENT_EVENTS,
  resetAiActivityStore,
  setPlatformAiProvider,
  startAiActivity,
  subscribeAiActivity,
  trackAiActivity,
} from '../src/client/lib/ai-activity';

describe('ai-activity store', () => {
  beforeEach(() => {
    resetAiActivityStore();
  });

  it('tracks start and successful finish with duration and clears lastError', () => {
    const listener = vi.fn();
    const unsub = subscribeAiActivity(listener);

    const snap0 = getAiActivitySnapshot();
    expect(getAiActivitySnapshot()).toBe(snap0);

    const errId = startAiActivity({
      kind: 'explain',
      label: 'Match Rationale',
      source: 'platform',
      provider: 'Gemini',
    });
    finishAiActivity(errId, { ok: false, error: 'Rate limited' });
    expect(getAiActivitySnapshot().lastError).toMatchObject({
      message: 'Rate limited',
      provider: 'Gemini',
    });

    const id = startAiActivity({
      kind: 'deep_rerank',
      label: 'Deep Match Audit',
      detail: 'Camera',
      source: 'byo',
      provider: 'OpenRouter',
      model: 'anthropic/claude-sonnet-5.5',
    });

    const activeSnap = getAiActivitySnapshot();
    expect(activeSnap.active).toHaveLength(1);
    expect(activeSnap.active[0]).toMatchObject({
      id,
      status: 'running',
      label: 'Deep Match Audit',
      detail: 'Camera',
      source: 'byo',
      provider: 'OpenRouter',
    });

    finishAiActivity(id, { ok: true, detail: 'Audited 5 candidates' });
    const doneSnap = getAiActivitySnapshot();
    expect(doneSnap.active).toHaveLength(0);
    expect(doneSnap.recent).toHaveLength(2);
    expect(doneSnap.recent[0]).toMatchObject({
      id,
      status: 'success',
      detail: 'Audited 5 candidates',
    });
    expect(typeof doneSnap.recent[0]?.durationMs).toBe('number');
    expect(doneSnap.lastCompletedAt).toBeTypeOf('number');
    expect(doneSnap.lastError).toBeNull();
    expect(listener).toHaveBeenCalled();

    unsub();
  });

  it('handles concurrent active tasks and ignores unknown finish IDs', () => {
    const id1 = startAiActivity({
      kind: 'quick_list',
      label: 'Quick-List Extract',
      source: 'platform',
      provider: 'Groq',
    });
    const id2 = startAiActivity({
      kind: 'negotiate',
      label: 'AI Negotiator',
      source: 'platform',
      provider: 'Groq',
    });

    expect(getAiActivitySnapshot().active).toHaveLength(2);
    finishAiActivity('non-existent-id', { ok: true });
    expect(getAiActivitySnapshot().active).toHaveLength(2);

    finishAiActivity(id1, { ok: true });
    expect(getAiActivitySnapshot().active.map((a) => a.id)).toEqual([id2]);

    finishAiActivity(id2, { ok: false, error: 'Timeout' });
    expect(getAiActivitySnapshot().active).toHaveLength(0);
    expect(getAiActivitySnapshot().lastError?.message).toBe('Timeout');
  });

  it('wraps async functions via trackAiActivity on resolve and reject', async () => {
    const value = await trackAiActivity(
      {
        kind: 'health_test',
        label: 'Connection Test',
        source: 'byo',
        provider: 'Gemini Key',
        model: 'gemini-4-hydrogen',
      },
      async () => {
        expect(getAiActivitySnapshot().active).toHaveLength(1);
        return { ok: true };
      }
    );
    expect(value).toEqual({ ok: true });
    expect(getAiActivitySnapshot().active).toHaveLength(0);
    expect(getAiActivitySnapshot().recent[0]?.status).toBe('success');

    await expect(
      trackAiActivity(
        {
          kind: 'judge_audit',
          label: 'Frontier Judge Audit',
          source: 'platform',
          provider: 'OpenAI',
        },
        async () => {
          throw new Error('Upstream 503');
        }
      )
    ).rejects.toThrow('Upstream 503');

    const snap = getAiActivitySnapshot();
    expect(snap.active).toHaveLength(0);
    expect(snap.recent[0]).toMatchObject({
      label: 'Frontier Judge Audit',
      status: 'error',
      error: 'Upstream 503',
    });
    expect(snap.lastError?.message).toBe('Upstream 503');
  });

  it('caps recent history at MAX_RECENT_EVENTS and supports clearing error and history', () => {
    for (let i = 0; i < MAX_RECENT_EVENTS + 5; i++) {
      const id = startAiActivity({
        kind: 'explain',
        label: `Task ${i}`,
        source: 'platform',
        provider: 'Gemini',
      });
      finishAiActivity(id, i === MAX_RECENT_EVENTS + 4 ? { ok: false, error: 'boom' } : { ok: true });
    }

    const snap = getAiActivitySnapshot();
    expect(snap.recent).toHaveLength(MAX_RECENT_EVENTS);
    expect(snap.recent[0]?.label).toBe(`Task ${MAX_RECENT_EVENTS + 4}`);
    expect(snap.lastError?.message).toBe('boom');

    clearAiLastError();
    expect(getAiActivitySnapshot().lastError).toBeNull();
    expect(getAiActivitySnapshot().recent).toHaveLength(MAX_RECENT_EVENTS);

    clearAiActivityHistory();
    expect(getAiActivitySnapshot().recent).toHaveLength(0);
  });

  it('formats platform provider names and durations cleanly', () => {
    expect(getPlatformAiProvider()).toBeNull();
    setPlatformAiProvider('gemini');
    expect(getPlatformAiProvider()).toBe('gemini');

    expect(formatPlatformProviderName('gemini')).toEqual({ label: 'Gemini', online: true });
    expect(formatPlatformProviderName('openrouter')).toEqual({ label: 'OpenRouter', online: true });
    expect(formatPlatformProviderName('groq')).toEqual({ label: 'Groq', online: true });
    expect(formatPlatformProviderName('openai')).toEqual({ label: 'OpenAI', online: true });
    expect(formatPlatformProviderName('anthropic')).toEqual({ label: 'Anthropic', online: true });
    expect(formatPlatformProviderName('cloudflare_ai')).toEqual({
      label: 'Workers AI',
      online: true,
    });
    expect(formatPlatformProviderName('deterministic_offline')).toEqual({
      label: 'Offline Rules',
      online: false,
    });
    expect(formatPlatformProviderName(null)).toEqual({
      label: 'Platform AI',
      online: false,
    });
    expect(formatPlatformProviderName('custom_llm')).toEqual({
      label: 'custom_llm',
      online: true,
    });

    expect(formatDurationMs(-5)).toBe('0 ms');
    expect(formatDurationMs(423)).toBe('423 ms');
    expect(formatDurationMs(1250)).toBe('1.3s');
  });
});
