import { useSyncExternalStore } from 'react';

export type AiActivitySource = 'byo' | 'platform';

export type AiActivityKind =
  | 'deep_rerank'
  | 'quick_list'
  | 'image_gen'
  | 'explain'
  | 'negotiate'
  | 'judge_audit'
  | 'health_test'
  | 'connect';

export type AiActivityStatus = 'running' | 'success' | 'error';

export interface AiActivityEvent {
  id: string;
  kind: AiActivityKind;
  label: string;
  detail?: string;
  source: AiActivitySource;
  provider: string;
  model?: string;
  status: AiActivityStatus;
  startedAt: number;
  finishedAt?: number;
  durationMs?: number;
  error?: string;
}

export interface AiActivitySnapshot {
  active: readonly AiActivityEvent[];
  recent: readonly AiActivityEvent[];
  lastCompletedAt: number | null;
  lastError: { message: string; at: number; provider: string } | null;
}

export const MAX_RECENT_EVENTS = 15;

const listeners = new Set<() => void>();

let activeEvents: AiActivityEvent[] = [];
let recentEvents: AiActivityEvent[] = [];
let lastCompletedAt: number | null = null;
let lastError: { message: string; at: number; provider: string } | null = null;
let platformProvider: string | null = null;
let fallbackIdCounter = 0;

let snapshot: AiActivitySnapshot = {
  active: activeEvents,
  recent: recentEvents,
  lastCompletedAt,
  lastError,
};

function rebuildSnapshot(): void {
  snapshot = {
    active: activeEvents.slice(),
    recent: recentEvents.slice(),
    lastCompletedAt,
    lastError,
  };
  for (const listener of listeners) {
    listener();
  }
}

function createEventId(): string {
  const randomUuid = globalThis.crypto?.randomUUID?.();
  if (randomUuid) return randomUuid;
  fallbackIdCounter += 1;
  return `ai-act-${Date.now()}-${fallbackIdCounter}`;
}

export function setPlatformAiProvider(provider: string | null): void {
  platformProvider = provider;
}

export function getPlatformAiProvider(): string | null {
  return platformProvider;
}

export function formatPlatformProviderName(provider?: string | null): {
  label: string;
  online: boolean;
} {
  if (!provider) {
    return { label: 'Platform AI', online: false };
  }
  switch (provider) {
    case 'gemini':
      return { label: 'Gemini', online: true };
    case 'openrouter':
      return { label: 'OpenRouter', online: true };
    case 'groq':
      return { label: 'Groq', online: true };
    case 'openai':
      return { label: 'OpenAI', online: true };
    case 'anthropic':
      return { label: 'Anthropic', online: true };
    case 'cloudflare_ai':
      return { label: 'Workers AI', online: true };
    case 'deterministic_offline':
      return { label: 'Offline Rules', online: false };
    default:
      return { label: provider, online: true };
  }
}

export function formatDurationMs(ms: number): string {
  const safeMs = Math.max(0, Number.isFinite(ms) ? ms : 0);
  if (safeMs < 1000) {
    return `${Math.round(safeMs)} ms`;
  }
  return `${(safeMs / 1000).toFixed(1)}s`;
}

export function startAiActivity(
  input: Omit<AiActivityEvent, 'id' | 'status' | 'startedAt'>
): string {
  const id = createEventId();
  const ev: AiActivityEvent = {
    ...input,
    id,
    status: 'running',
    startedAt: Date.now(),
  };
  activeEvents = [ev, ...activeEvents];
  rebuildSnapshot();
  return id;
}

export function finishAiActivity(
  id: string,
  outcome: { ok: true; detail?: string } | { ok: false; error: string }
): void {
  const index = activeEvents.findIndex((ev) => ev.id === id);
  if (index === -1) return;

  const existing = activeEvents[index]!;
  const finishedAt = Date.now();
  const durationMs = Math.max(0, finishedAt - existing.startedAt);

  const completed: AiActivityEvent = outcome.ok
    ? {
        ...existing,
        ...(outcome.detail !== undefined ? { detail: outcome.detail } : {}),
        status: 'success',
        finishedAt,
        durationMs,
      }
    : {
        ...existing,
        status: 'error',
        finishedAt,
        durationMs,
        error: outcome.error,
      };

  activeEvents = [...activeEvents.slice(0, index), ...activeEvents.slice(index + 1)];
  recentEvents = [completed, ...recentEvents].slice(0, MAX_RECENT_EVENTS);

  if (outcome.ok) {
    lastCompletedAt = finishedAt;
    lastError = null;
  } else {
    lastError = {
      message: outcome.error,
      at: finishedAt,
      provider: existing.provider,
    };
  }

  rebuildSnapshot();
}

export async function trackAiActivity<T>(
  input: Omit<AiActivityEvent, 'id' | 'status' | 'startedAt'>,
  fn: () => Promise<T>
): Promise<T> {
  const id = startAiActivity(input);
  try {
    const result = await fn();
    finishAiActivity(id, { ok: true });
    return result;
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    finishAiActivity(id, { ok: false, error: errorMessage });
    throw err;
  }
}

export function clearAiLastError(): void {
  if (lastError === null) return;
  lastError = null;
  rebuildSnapshot();
}

export function clearAiActivityHistory(): void {
  if (recentEvents.length === 0 && lastError === null) return;
  recentEvents = [];
  lastError = null;
  rebuildSnapshot();
}

export function resetAiActivityStore(): void {
  activeEvents = [];
  recentEvents = [];
  lastCompletedAt = null;
  lastError = null;
  platformProvider = null;
  rebuildSnapshot();
}

export function subscribeAiActivity(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getAiActivitySnapshot(): AiActivitySnapshot {
  return snapshot;
}

export function useAiActivity(): AiActivitySnapshot {
  return useSyncExternalStore(
    subscribeAiActivity,
    getAiActivitySnapshot,
    getAiActivitySnapshot
  );
}
