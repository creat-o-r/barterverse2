import { useEffect, useId, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  Brain,
  CheckCircle2,
  Loader2,
  PlugZap,
  RefreshCw,
  Server,
  Trash2,
  X,
} from 'lucide-react';
import {
  clearAiActivityHistory,
  formatDurationMs,
  formatPlatformProviderName,
  useAiActivity,
  type AiActivityKind,
} from '../lib/ai-activity';
import { testByoConnection } from '../lib/byo-ai/runtime';
import type { ByoAiConnection } from '../lib/byo-ai/types';

export interface AiStatusBadgeProps {
  byoConnection: ByoAiConnection | null;
  platformAiProvider: string | null;
  healthStatus: 'loading' | 'ok' | 'error';
  isCheckingHealth: boolean;
  hideWhenIdleOnMobile?: boolean;
  onRefreshHealth: () => void;
  onOpenConnectAi: () => void;
  onOpenActivityTarget?: (kind: AiActivityKind) => void;
}

function getActivityActionLabel(kind: AiActivityKind): string | null {
  switch (kind) {
    case 'quick_list':
      return 'Open Quick-List';
    case 'deep_rerank':
    case 'explain':
      return 'Open Matches';
    case 'negotiate':
      return 'Open Trades';
    default:
      return null;
  }
}

type BadgeTone = 'working' | 'error' | 'byo' | 'platform' | 'offline';

function formatRelativeAge(timestampMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  if (diffSec < 10) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}h ago`;
}

function getToneStyles(tone: BadgeTone): {
  dotColor: string;
  pillBg: string;
  pillFg: string;
  pillLabel: string;
} {
  switch (tone) {
    case 'working':
      return {
        dotColor: 'var(--brand-primary)',
        pillBg: 'var(--brand-soft)',
        pillFg: 'var(--brand-soft-fg)',
        pillLabel: 'Working',
      };
    case 'error':
      return {
        dotColor: 'var(--accent-rose)',
        pillBg: 'var(--accent-rose-soft)',
        pillFg: 'var(--accent-rose)',
        pillLabel: 'Attention',
      };
    case 'byo':
      return {
        dotColor: 'var(--accent-emerald)',
        pillBg: 'var(--accent-emerald-soft)',
        pillFg: 'var(--accent-emerald)',
        pillLabel: 'Ready',
      };
    case 'platform':
      return {
        dotColor: 'var(--accent-indigo)',
        pillBg: 'var(--accent-indigo-soft)',
        pillFg: 'var(--accent-indigo)',
        pillLabel: 'Ready',
      };
    case 'offline':
      return {
        dotColor: 'var(--text-muted)',
        pillBg: 'var(--bg-subtle)',
        pillFg: 'var(--text-secondary)',
        pillLabel: 'Offline Fallback',
      };
  }
}

export function AiStatusBadge({
  byoConnection,
  platformAiProvider,
  healthStatus,
  isCheckingHealth,
  hideWhenIdleOnMobile = false,
  onRefreshHealth,
  onOpenConnectAi,
  onOpenActivityTarget,
}: AiStatusBadgeProps) {
  const popoverId = useId();
  const popoverRef = useRef<HTMLDivElement>(null);
  const activity = useAiActivity();

  const [popoverOpen, setPopoverOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [testingByo, setTestingByo] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  // Track native popover open/closed state
  useEffect(() => {
    const el = popoverRef.current;
    if (!el) return;

    const handleToggle = (event: Event) => {
      const toggleEvent = event as Event & { newState?: string };
      if (typeof toggleEvent.newState === 'string') {
        setPopoverOpen(toggleEvent.newState === 'open');
      } else {
        setPopoverOpen(el.matches(':popover-open'));
      }
      setNow(Date.now());
    };

    el.addEventListener('toggle', handleToggle);
    return () => {
      el.removeEventListener('toggle', handleToggle);
    };
  }, []);

  // Tick at 150ms only while an AI request is in flight
  useEffect(() => {
    if (activity.active.length === 0) return;
    setNow(Date.now());
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 150);
    return () => window.clearInterval(timer);
  }, [activity.active.length]);

  // Refresh relative timestamps slowly only while the popover is open
  useEffect(() => {
    if (!popoverOpen || activity.recent.length === 0 || activity.active.length > 0) return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [popoverOpen, activity.recent.length, activity.active.length]);

  useEffect(() => {
    setTestFeedback(null);
  }, [byoConnection?.provider, byoConnection?.model]);

  const isWorking = activity.active.length > 0;
  const hasError =
    !isWorking && (activity.lastError !== null || (!byoConnection && healthStatus === 'error'));
  const platformInfo = formatPlatformProviderName(platformAiProvider);

  const tone: BadgeTone = isWorking
    ? 'working'
    : hasError
      ? 'error'
      : byoConnection
        ? 'byo'
        : platformInfo.online
          ? 'platform'
          : 'offline';

  const toneStyles = getToneStyles(tone);
  const primaryActive = activity.active[0];
  const recentItems = activity.recent.slice(0, 8);

  function closePopover() {
    const el = popoverRef.current as (HTMLDivElement & { hidePopover?: () => void }) | null;
    try {
      el?.hidePopover?.();
    } catch {
      // Ignore if already closed
    }
  }

  function handleOpenConfigure() {
    closePopover();
    onOpenConnectAi();
  }

  function handleOpenActivity(kind: AiActivityKind) {
    closePopover();
    onOpenActivityTarget?.(kind);
  }

  async function handleTestByo() {
    if (!byoConnection || testingByo) return;
    setTestingByo(true);
    setTestFeedback(null);
    try {
      const res = await testByoConnection(byoConnection);
      setTestFeedback(res);
    } finally {
      setTestingByo(false);
    }
  }

  const idleTitle = hasError
    ? activity.lastError?.message || 'AI needs attention — click to inspect'
    : byoConnection
      ? `AI: ${byoConnection.label}`
      : platformInfo.online
        ? `AI ready (${platformInfo.label})`
        : 'Connect AI';

  const shouldHideOnMobile = Boolean(hideWhenIdleOnMobile && !isWorking && !hasError);

  return (
    <div
      className={
        shouldHideOnMobile
          ? 'relative hidden sm:inline-flex items-center'
          : 'relative inline-flex items-center'
      }
    >
      <button
        type="button"
        popoverTarget={popoverId}
        data-testid="ai-status-badge"
        title={isWorking ? 'AI task running — click to view' : idleTitle}
        className={
          isWorking
            ? 'bv-btn bv-ai-badge-trigger text-xs px-2.5 py-1.5 whitespace-nowrap shrink-0 bg-[var(--brand-soft)]/70 text-[var(--brand-soft-fg)]'
            : 'bv-btn bv-btn-ghost bv-ai-badge-trigger relative p-2 whitespace-nowrap shrink-0'
        }
      >
        {isWorking && primaryActive ? (
          <>
            <Loader2
              className="w-3.5 h-3.5 bv-ai-spin shrink-0"
              style={{ color: 'var(--brand-primary)' }}
              aria-hidden="true"
            />
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="max-w-[6rem] sm:max-w-[9rem] truncate font-semibold">
                {activity.active.length === 1
                  ? primaryActive.label
                  : `${activity.active.length} AI tasks`}
              </span>
              <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                {formatDurationMs(now - primaryActive.startedAt)}
              </span>
            </span>
          </>
        ) : (
          <>
            {hasError ? (
              <AlertCircle
                className="w-4 h-4 shrink-0"
                style={{ color: 'var(--accent-rose)' }}
                aria-hidden="true"
              />
            ) : (
              <Brain className="w-4 h-4 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
            )}
            <span
              className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: toneStyles.dotColor }}
              aria-hidden="true"
            />
          </>
        )}

        <span className="visually-hidden">AI status — open status and activity</span>
      </button>

      <div
        id={popoverId}
        ref={popoverRef}
        popover="auto"
        data-testid="ai-status-popover"
        className="bv-ai-popover bv-card w-[min(92vw,24rem)] p-4 text-[var(--text-primary)] shadow-xl"
      >
        <div className="space-y-3.5">
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border-default)] pb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <Activity className="w-4 h-4 text-[var(--brand-primary)] shrink-0" aria-hidden="true" />
              <h2 className="text-sm font-bold text-[var(--text-primary)] truncate">
                AI Status &amp; Activity
              </h2>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold"
                style={{
                  backgroundColor: toneStyles.pillBg,
                  color: toneStyles.pillFg,
                }}
              >
                <span
                  className={`inline-block w-1.5 h-1.5 rounded-full ${
                    isWorking ? 'bv-ai-dot-pulse' : ''
                  }`}
                  style={{ backgroundColor: toneStyles.dotColor }}
                  aria-hidden="true"
                />
                {toneStyles.pillLabel}
              </span>
              <button
                type="button"
                onClick={closePopover}
                className="bv-btn bv-btn-ghost p-1"
                aria-label="Close AI status panel"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Connected Engines */}
          <div className="space-y-2">
            {/* Client BYO-AI */}
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/70 p-2.5 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Brain
                      className="w-3.5 h-3.5 shrink-0"
                      style={{
                        color: byoConnection ? 'var(--accent-emerald)' : 'var(--text-muted)',
                      }}
                      aria-hidden="true"
                    />
                    <span className="text-xs font-bold text-[var(--text-primary)]">
                      Client BYO-AI
                    </span>
                  </div>
                  {byoConnection ? (
                    <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 truncate">
                      {byoConnection.label} ·{' '}
                      <code className="font-mono text-[10px]">{byoConnection.model}</code>
                    </p>
                  ) : (
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      Not connected · Browser-only Zero-Vault
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {byoConnection ? (
                    <button
                      type="button"
                      disabled={testingByo}
                      onClick={() => void handleTestByo()}
                      className="bv-btn bv-btn-secondary text-[11px] px-2 py-1"
                    >
                      <PlugZap className="w-3 h-3" aria-hidden="true" />
                      <span>{testingByo ? 'Testing…' : 'Test'}</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={handleOpenConfigure}
                    className="bv-btn bv-btn-primary text-[11px] px-2.5 py-1"
                  >
                    {byoConnection ? 'Configure' : 'Connect AI'}
                  </button>
                </div>
              </div>
              {testFeedback ? (
                <p
                  className="rounded-lg px-2 py-1 text-[11px] font-medium"
                  style={{
                    backgroundColor: testFeedback.ok
                      ? 'var(--accent-emerald-soft)'
                      : 'var(--accent-rose-soft)',
                    color: testFeedback.ok ? 'var(--accent-emerald)' : 'var(--accent-rose)',
                  }}
                >
                  {testFeedback.message}
                </p>
              ) : null}
            </div>

            {/* Platform AI */}
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/70 p-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <Server
                    className="w-3.5 h-3.5 shrink-0"
                    style={{
                      color:
                        healthStatus === 'error'
                          ? 'var(--accent-rose)'
                          : platformInfo.online
                            ? 'var(--accent-indigo)'
                            : 'var(--text-muted)',
                    }}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-bold text-[var(--text-primary)]">
                    Platform AI
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 flex items-center gap-1.5">
                  <span
                    className="inline-block w-1.5 h-1.5 rounded-full shrink-0"
                    style={{
                      backgroundColor:
                        healthStatus === 'error'
                          ? 'var(--accent-rose)'
                          : platformInfo.online
                            ? 'var(--accent-emerald)'
                            : 'var(--text-muted)',
                    }}
                    aria-hidden="true"
                  />
                  <span>
                    {healthStatus === 'error'
                      ? 'Health check unreachable'
                      : healthStatus === 'loading' && !platformAiProvider
                        ? 'Checking server status…'
                        : platformInfo.label}
                  </span>
                </p>
              </div>
              <button
                type="button"
                disabled={isCheckingHealth}
                onClick={onRefreshHealth}
                className="bv-btn bv-btn-ghost p-1.5"
                aria-label="Refresh platform AI health"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isCheckingHealth ? 'bv-ai-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>

          {/* In-Flight Activity */}
          {activity.active.length > 0 ? (
            <div className="space-y-2 border-t border-[var(--border-default)] pt-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--brand-primary)]">
                  In Flight ({activity.active.length})
                </span>
              </div>
              <progress aria-label="AI task in progress" className="bv-ai-progress" />
              <ul className="space-y-1.5">
                {activity.active.map((ev) => {
                  const actionLabel = onOpenActivityTarget
                    ? getActivityActionLabel(ev.kind)
                    : null;
                  return (
                    <li
                      key={ev.id}
                      className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-semibold text-[var(--text-primary)] truncate">
                          {ev.label}
                        </div>
                        {ev.detail ? (
                          <div className="text-[11px] text-[var(--text-muted)] truncate">
                            {ev.detail}
                          </div>
                        ) : null}
                        <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                          <span className="rounded px-1.5 py-0.5 bg-[var(--bg-subtle)] font-semibold uppercase">
                            {ev.source === 'byo' ? 'BYO' : 'Server'}
                          </span>
                          <span className="truncate">
                            {ev.provider}
                            {ev.model ? ` · ${ev.model}` : ''}
                          </span>
                        </div>
                        {actionLabel ? (
                          <button
                            type="button"
                            data-testid={`ai-activity-open-${ev.kind}`}
                            onClick={() => handleOpenActivity(ev.kind)}
                            className="text-[11px] font-semibold text-[var(--brand-primary)] hover:underline inline-flex items-center gap-0.5 cursor-pointer bg-transparent border-0 p-0 mt-1"
                          >
                            <span>{actionLabel}</span>
                            <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                      <span className="font-mono text-[11px] tabular-nums font-semibold text-[var(--brand-primary)] shrink-0">
                        {formatDurationMs(now - ev.startedAt)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          {/* Recent Activity */}
          <div className="space-y-2 border-t border-[var(--border-default)] pt-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Recent Activity ({activity.recent.length})
              </span>
              {activity.recent.length > 0 ? (
                <button
                  type="button"
                  onClick={() => clearAiActivityHistory()}
                  className="bv-btn bv-btn-ghost text-[11px] px-1.5 py-0.5"
                >
                  <Trash2 className="w-3 h-3" aria-hidden="true" />
                  <span>Clear</span>
                </button>
              ) : null}
            </div>

            {recentItems.length === 0 ? (
              <p className="text-[11px] text-[var(--text-muted)] leading-relaxed py-1">
                Live AI calls from Quick-List, Deep Match, Rationale, and Trade Negotiator will
                appear here.
              </p>
            ) : (
              <ul className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
                {recentItems.map((ev) => {
                  const actionLabel = onOpenActivityTarget
                    ? getActivityActionLabel(ev.kind)
                    : null;
                  return (
                    <li
                      key={ev.id}
                      className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs flex items-start justify-between gap-2"
                    >
                      <div className="flex items-start gap-2 min-w-0">
                        {ev.status === 'success' ? (
                          <CheckCircle2
                            className="w-3.5 h-3.5 shrink-0 mt-0.5"
                            style={{ color: 'var(--accent-emerald)' }}
                            aria-hidden="true"
                          />
                        ) : (
                          <AlertCircle
                            className="w-3.5 h-3.5 shrink-0 mt-0.5"
                            style={{ color: 'var(--accent-rose)' }}
                            aria-hidden="true"
                          />
                        )}
                        <div className="min-w-0 space-y-0.5">
                          <div className="font-semibold text-[var(--text-primary)] truncate">
                            {ev.label}
                          </div>
                          {ev.error ? (
                            <div
                              className="text-[11px] line-clamp-2"
                              style={{ color: 'var(--accent-rose)' }}
                            >
                              {ev.error}
                            </div>
                          ) : ev.detail ? (
                            <div className="text-[11px] text-[var(--text-muted)] truncate">
                              {ev.detail}
                            </div>
                          ) : null}
                          <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                            <span className="rounded px-1.5 py-0.5 bg-[var(--bg-subtle)] font-semibold uppercase">
                              {ev.source === 'byo' ? 'BYO' : 'Server'}
                            </span>
                            <span className="truncate">
                              {ev.provider}
                              {ev.model ? ` · ${ev.model}` : ''}
                            </span>
                          </div>
                          {actionLabel ? (
                            <button
                              type="button"
                              data-testid={`ai-activity-open-${ev.kind}`}
                              onClick={() => handleOpenActivity(ev.kind)}
                              className="text-[11px] font-semibold text-[var(--brand-primary)] hover:underline inline-flex items-center gap-0.5 cursor-pointer bg-transparent border-0 p-0 mt-1"
                            >
                              <span>{actionLabel}</span>
                              <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                            </button>
                          ) : null}
                        </div>
                      </div>
                      <div className="text-right shrink-0 space-y-0.5">
                        {typeof ev.durationMs === 'number' ? (
                          <div className="font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                            {formatDurationMs(ev.durationMs)}
                          </div>
                        ) : null}
                        {ev.finishedAt ? (
                          <div className="text-[10px] text-[var(--text-muted)]">
                            {formatRelativeAge(ev.finishedAt, now)}
                          </div>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
