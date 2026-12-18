import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Lock,
  MapPin,
  Send,
  Star,
  Unlock,
  XCircle,
  Zap,
} from 'lucide-react';
import type { CommsCardType } from '../../core/comms/types';
import {
  DELIVERY_METHODS,
  type ChatMessageDTO,
  type DeliveryMethod,
  type RealtimeEvent,
} from '../../core/domain/types';
import { CommsActionCard } from '../components/CommsActionCard';
import { api, type TradeOfferDTO, type TraderFilterRef, type UserProfileDTO } from '../lib/api';

interface TradesViewProps {
  user: UserProfileDTO | null;
  experimentsMode?: boolean;
  initialTradeId?: string | null;
  onConsumeInitialTradeId?: () => void;
  onOpenItem?: (itemId: string) => void;
  onOpenTrade?: (tradeOfferId: string) => void;
  onSelectTrader?: (trader: TraderFilterRef) => void;
  onRequireAuth: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

type TradeFilter = 'active' | 'past' | 'all';

const QUICK_REPLIES = [
  'When works to meet?',
  'Public meetup okay?',
  'Ready to swap!',
];

function formatTimeRemaining(iso: string): string {
  const diffMs = new Date(iso).getTime() - Date.now();
  if (diffMs <= 0) return 'Expired';
  const hrs = Math.floor(diffMs / 3_600_000);
  const mins = Math.floor((diffMs % 3_600_000) / 60_000);
  return hrs > 0 ? `${hrs}h ${mins}m left` : `${mins}m left`;
}

function isActiveStatus(status: string): boolean {
  return status === 'pending' || status === 'accepted';
}

function needsMyAction(trade: TradeOfferDTO, userId: string): boolean {
  const me = trade.participants.find((p) => p.userId === userId);
  if (!me) return false;
  if (trade.status === 'pending' && !me.acceptedAt) return true;
  if (trade.status === 'accepted' && !me.completedAt) return true;
  return false;
}

function getTradeBadge(
  trade: TradeOfferDTO,
  userId: string
): { label: string; bg: string; fg: string } {
  const me = trade.participants.find((p) => p.userId === userId);
  if (trade.status === 'completed') {
    return {
      label: 'Completed',
      bg: 'var(--accent-emerald-soft)',
      fg: 'var(--accent-emerald)',
    };
  }
  if (trade.status === 'cancelled' || trade.status === 'expired') {
    return {
      label: trade.status === 'expired' ? 'Expired' : 'Cancelled',
      bg: 'var(--bg-subtle)',
      fg: 'var(--text-muted)',
    };
  }
  if (trade.status === 'accepted') {
    if (me && !me.completedAt) {
      return {
        label: 'Ready to swap',
        bg: 'var(--accent-emerald-soft)',
        fg: 'var(--accent-emerald)',
      };
    }
    return {
      label: 'Agreed',
      bg: 'var(--brand-soft)',
      fg: 'var(--brand-soft-fg)',
    };
  }
  if (me && !me.acceptedAt) {
    return {
      label: 'Needs reply',
      bg: 'var(--brand-soft)',
      fg: 'var(--brand-soft-fg)',
    };
  }
  return {
    label: 'Waiting',
    bg: 'var(--accent-amber-soft)',
    fg: 'var(--accent-amber)',
  };
}

export function TradesView({
  user,
  experimentsMode = false,
  initialTradeId,
  onConsumeInitialTradeId,
  onOpenItem,
  onOpenTrade,
  onSelectTrader,
  onRequireAuth,
  onNotify,
}: TradesViewProps) {
  const qc = useQueryClient();
  const [selectedTradeId, setSelectedTradeId] = useState<string>('');
  const [filterChoice, setFilterChoice] = useState<TradeFilter | null>(null);
  const [chatInput, setChatInput] = useState('');
  const [liveMessages, setLiveMessages] = useState<ChatMessageDTO[]>([]);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [negotiating, setNegotiating] = useState(false);
  const [tradeTool, setTradeTool] = useState<'meetup' | 'quicklist' | null>(null);
  const [meetupLoc, setMeetupLoc] = useState('');
  const [meetupDelivery, setMeetupDelivery] = useState<DeliveryMethod>('public_meetup');
  const [meetupWhen, setMeetupWhen] = useState(() =>
    new Date(Date.now() + 86_400_000).toISOString().slice(0, 16)
  );
  const [quickListNote, setQuickListNote] = useState('');
  const wsRef = useRef<WebSocket | null>(null);
  const chatLogRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);

  // Rating form state
  const [rateeId, setRateeId] = useState('');
  const [overall, setOverall] = useState(5);
  const [showDetailedScores, setShowDetailedScores] = useState(false);
  const [responsiveness, setResponsiveness] = useState(5);
  const [accuracy, setAccuracy] = useState(5);
  const [communication, setCommunication] = useState(5);
  const [ratingComment, setRatingComment] = useState('');

  const tradesQuery = useQuery({
    queryKey: ['trades', user?.id],
    queryFn: () => api.listTrades(),
    enabled: Boolean(user),
  });

  const trades = tradesQuery.data?.trades ?? [];

  useEffect(() => {
    if (!initialTradeId || trades.length === 0) return;
    const match = trades.find((t) => t.id === initialTradeId);
    if (match) {
      setSelectedTradeId(match.id);
      if (!isActiveStatus(match.status)) {
        setFilterChoice('all');
      }
      onConsumeInitialTradeId?.();
    }
  }, [initialTradeId, trades, onConsumeInitialTradeId]);

  const activeTrades = trades.filter((t) => isActiveStatus(t.status));
  const pastTrades = trades.filter((t) => !isActiveStatus(t.status));

  const effectiveFilter: TradeFilter =
    filterChoice ?? (activeTrades.length > 0 ? 'active' : 'all');

  const visibleTrades =
    effectiveFilter === 'active'
      ? activeTrades
      : effectiveFilter === 'past'
        ? pastTrades
        : trades;

  const activeTradeId =
    (selectedTradeId && visibleTrades.some((t) => t.id === selectedTradeId)
      ? selectedTradeId
      : visibleTrades[0]?.id) ||
    trades[0]?.id ||
    '';
  const activeTrade: TradeOfferDTO | undefined = trades.find((t) => t.id === activeTradeId);

  const messagesQuery = useQuery({
    queryKey: ['trade-messages', activeTradeId],
    queryFn: () => api.getTradeMessages(activeTradeId),
    enabled: Boolean(user && activeTradeId),
    refetchInterval: user && activeTradeId && !wsConnected ? 4000 : false,
  });

  useEffect(() => {
    if (messagesQuery.data?.messages) {
      setLiveMessages(messagesQuery.data.messages);
    }
  }, [messagesQuery.data]);

  // Auto-scroll chat log when messages arrive
  useEffect(() => {
    const el = chatLogRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [liveMessages.length, activeTradeId]);

  // Live WebSocket /ws/trades/:id
  useEffect(() => {
    if (!user || !activeTradeId) return;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/trades/${encodeURIComponent(activeTradeId)}`;
    let closed = false;

    try {
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!closed) setWsConnected(true);
      };
      ws.onclose = () => {
        if (!closed) setWsConnected(false);
      };
      ws.onerror = () => {
        if (!closed) setWsConnected(false);
      };
      ws.onmessage = (evt) => {
        try {
          const payload = JSON.parse(String(evt.data)) as RealtimeEvent;
          if (payload.type === 'chat_message') {
            setLiveMessages((prev) =>
              prev.some((m) => m.id === payload.message.id) ? prev : [...prev, payload.message]
            );
          } else if (payload.type === 'comms_message_updated') {
            const updated = payload.message;
            setLiveMessages((prev) =>
              prev.map((m) =>
                m.id === updated.id ? { ...m, metadataJson: updated.metadataJson ?? null } : m
              )
            );
          } else if (payload.type === 'typing') {
            if (payload.userId !== user.id) {
              setTypingUsers((prev) =>
                payload.isTyping
                  ? Array.from(new Set([...prev, payload.userName]))
                  : prev.filter((n) => n !== payload.userName)
              );
            }
          } else if (payload.type === 'trade_updated') {
            void qc.invalidateQueries({ queryKey: ['trades'] });
          }
        } catch {
          // Ignore malformed frame
        }
      };

      return () => {
        closed = true;
        ws.close();
        wsRef.current = null;
      };
    } catch {
      return undefined;
    }
  }, [user, activeTradeId, qc]);

  if (!user) {
    return (
      <section className="bv-card p-8 text-center space-y-3">
        <ArrowLeftRight className="w-8 h-8 text-[var(--brand-primary)] mx-auto" aria-hidden="true" />
        <div className="space-y-1">
          <h1 className="text-xl font-extrabold text-[var(--text-primary)]">
            Sign in to manage your trades
          </h1>
          <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
            Review swap offers, coordinate meetup details in live chat, and confirm completed swaps.
          </p>
        </div>
        <button type="button" onClick={onRequireAuth} className="bv-btn bv-btn-primary">
          Sign In
        </button>
      </section>
    );
  }

  async function handleTradeAction(action: 'accept' | 'complete' | 'cancel') {
    if (!activeTrade) return;
    setBusyAction(action);
    try {
      if (action === 'accept') await api.acceptTrade(activeTrade.id);
      if (action === 'complete') await api.completeTrade(activeTrade.id);
      if (action === 'cancel') await api.cancelTrade(activeTrade.id, 'Cancelled in UI');
      await qc.invalidateQueries({ queryKey: ['trades'] });
      await qc.invalidateQueries({ queryKey: ['items'] });
      const msg =
        action === 'accept'
          ? 'Trade accepted'
          : action === 'complete'
            ? 'Swap marked complete'
            : 'Trade cancelled';
      onNotify('success', msg);
    } catch (err) {
      onNotify('error', `Failed to ${action} trade`, err instanceof Error ? err.message : undefined);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTrade || !chatInput.trim()) return;
    const body = chatInput.trim();
    setChatInput('');
    try {
      const res = await api.sendTradeMessage(activeTrade.id, body);
      setLiveMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
      );
    } catch (err) {
      onNotify('error', 'Failed to send message', err instanceof Error ? err.message : undefined);
    }
  }

  function emitTyping(isTyping: boolean) {
    if (wsRef.current?.readyState === WebSocket.OPEN && user && activeTrade) {
      wsRef.current.send(
        JSON.stringify({
          type: 'typing',
          userId: user.id,
          userName: user.name,
          isTyping,
        })
      );
    }
  }

  async function handleAskAiNegotiator() {
    if (!activeTrade) return;
    setNegotiating(true);
    try {
      const res = await api.askAiNegotiator(activeTrade.id, chatInput.trim() || undefined);
      setLiveMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
      );
    } catch (err) {
      onNotify('error', 'AI helper failed', err instanceof Error ? err.message : undefined);
    } finally {
      setNegotiating(false);
    }
  }

  async function handleSubmitRating(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTrade || !user) return;
    const otherParticipants = activeTrade.participants.filter((p) => p.userId !== user.id);
    const targetRatee = rateeId || otherParticipants[0]?.userId;
    if (!targetRatee) return;

    setBusyAction('rate');
    try {
      await api.rateTrade(activeTrade.id, {
        rateeUserId: targetRatee,
        overall,
        responsiveness: showDetailedScores ? responsiveness : overall,
        accuracy: showDetailedScores ? accuracy : overall,
        communication: showDetailedScores ? communication : overall,
        comment: ratingComment.trim(),
      });
      setRatingComment('');
      await qc.invalidateQueries({ queryKey: ['trades'] });
      onNotify('success', 'Rating submitted!', 'Thank you for helping keep swaps trustworthy.');
    } catch (err) {
      onNotify('error', 'Rating failed', err instanceof Error ? err.message : undefined);
    } finally {
      setBusyAction(null);
    }
  }

  const myParticipant = activeTrade?.participants.find((p) => p.userId === user.id);
  const acceptedCount = activeTrade?.participants.filter((p) => Boolean(p.acceptedAt)).length ?? 0;
  const totalParticipants = activeTrade?.participants.length ?? 0;
  const otherParticipants = activeTrade?.participants.filter((p) => p.userId !== user.id) ?? [];

  const waitingAcceptNames =
    activeTrade?.participants
      .filter((p) => p.userId !== user.id && !p.acceptedAt)
      .map((p) => p.userName || 'Trader') ?? [];
  const waitingCompleteNames =
    activeTrade?.participants
      .filter((p) => p.userId !== user.id && !p.completedAt)
      .map((p) => p.userName || 'Trader') ?? [];

  const stepIndex =
    activeTrade?.status === 'completed'
      ? 3
      : activeTrade?.status === 'accepted'
        ? 2
        : 1;

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Trades Sidebar */}
      <div className="lg:col-span-4 bv-card p-4 space-y-3 self-start">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-lg font-extrabold text-[var(--text-primary)]">
            Your Trades ({trades.length})
          </h1>
        </div>

        {/* Filter Tabs */}
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--bg-subtle)] p-1">
          {(
            [
              { id: 'active', label: `Active (${activeTrades.length})` },
              { id: 'past', label: `Past (${pastTrades.length})` },
              { id: 'all', label: `All (${trades.length})` },
            ] as Array<{ id: TradeFilter; label: string }>
          ).map((tab) => {
            const selected = effectiveFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={selected}
                onClick={() => setFilterChoice(tab.id)}
                className={`bv-btn text-[11px] py-1.5 px-2 ${
                  selected
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                    : 'bv-btn-ghost'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {visibleTrades.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] py-6 text-center">
            {trades.length === 0
              ? 'No trades yet. Propose a swap from Discover or Matches to start chatting!'
              : 'No trades in this filter.'}
          </p>
        ) : (
          <div className="space-y-2">
            {visibleTrades.map((t) => {
              const acc = t.participants.filter((p) => Boolean(p.acceptedAt)).length;
              const badge = getTradeBadge(t, user.id);
              const actionNeeded = needsMyAction(t, user.id);
              const selected = activeTradeId === t.id;

              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTradeId(t.id)}
                  className={`w-full text-left rounded-xl p-3 border transition cursor-pointer space-y-1.5 ${
                    selected
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-soft)]/55'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {actionNeeded ? (
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: 'var(--brand-primary)' }}
                          aria-label="Action needed"
                        />
                      ) : null}
                      <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                        {t.title}
                      </span>
                    </div>
                    <span
                      className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0"
                      style={{ backgroundColor: badge.bg, color: badge.fg }}
                    >
                      {badge.label}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                    <span className="inline-flex items-center gap-1.5">
                      <span>
                        {t.cycleDepth}-way · {acc}/{t.participants.length} agreed
                      </span>
                      {t.proposalKind === 'partial' ? (
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[9px] font-bold"
                          style={{
                            backgroundColor: 'var(--accent-indigo-soft)',
                            color: 'var(--accent-indigo)',
                          }}
                        >
                          Partial
                        </span>
                      ) : null}
                    </span>
                    {isActiveStatus(t.status) ? (
                      <span>{formatTimeRemaining(t.expiresAt)}</span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Trade Room & Progress Details */}
      <div className="lg:col-span-8 space-y-4">
        {!activeTrade ? (
          <div className="bv-card p-10 text-center text-xs text-[var(--text-muted)]">
            Select a trade on the left to review the swap and chat with participants.
          </div>
        ) : (
          <>
            <div className="bv-card p-4 sm:p-5 space-y-4">
              {/* Trade Header */}
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-extrabold text-[var(--text-primary)]">
                      {activeTrade.title}
                    </h2>
                    {activeTrade.proposalKind === 'partial' ? (
                      <span
                        data-testid="trade-partial-badge"
                        className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                        style={{
                          backgroundColor: 'var(--accent-indigo-soft)',
                          color: 'var(--accent-indigo)',
                        }}
                      >
                        Partial / Sub-Offer
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                    <span>
                      {acceptedCount} of {totalParticipants} agreed
                    </span>
                    {isActiveStatus(activeTrade.status) ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                          {formatTimeRemaining(activeTrade.expiresAt)}
                        </span>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>

              {/* 3-Step Visual Progress Stepper */}
              {activeTrade.status === 'cancelled' || activeTrade.status === 'expired' ? (
                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-xs flex items-center gap-2 text-[var(--text-secondary)]">
                  <XCircle className="w-4 h-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                  <span>
                    This trade was{' '}
                    <strong>{activeTrade.status === 'expired' ? 'expired' : 'cancelled'}</strong>.
                    All items remain available for other swaps.
                  </span>
                </div>
              ) : (
                <ol
                  aria-label="Trade progress"
                  className="grid grid-cols-3 gap-2 text-xs"
                >
                  {[
                    { step: 1, label: 'Proposed' },
                    { step: 2, label: 'Agreed & Reserved' },
                    { step: 3, label: 'Completed' },
                  ].map((s) => {
                    const done = stepIndex > s.step || (s.step === 3 && stepIndex === 3);
                    const current = stepIndex === s.step && activeTrade.status !== 'completed';
                    return (
                      <li
                        key={s.step}
                        className={`rounded-xl border px-3 py-2 flex items-center gap-2 ${
                          done
                            ? 'border-[var(--accent-emerald)]/35 bg-[var(--accent-emerald-soft)]/50 text-[var(--accent-emerald)]'
                            : current
                              ? 'border-[var(--brand-primary)] bg-[var(--brand-soft)]/50 text-[var(--text-primary)]'
                              : 'border-[var(--border-default)] bg-[var(--bg-subtle)]/40 text-[var(--text-muted)]'
                        }`}
                      >
                        <span
                          className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold shrink-0 ${
                            done
                              ? 'bg-[var(--accent-emerald)] text-white'
                              : current
                                ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                                : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                          }`}
                        >
                          {done ? <Check className="w-3 h-3" aria-hidden="true" /> : s.step}
                        </span>
                        <span className="font-semibold truncate">{s.label}</span>
                      </li>
                    );
                  })}
                </ol>
              )}

              {/* Clear Next-Step Action Banner */}
              {activeTrade.status === 'pending' && myParticipant && !myParticipant.acceptedAt ? (
                <div className="rounded-xl border border-[var(--brand-primary)]/35 bg-[var(--brand-soft)]/40 p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs space-y-0.5">
                    <p className="font-bold text-[var(--text-primary)]">
                      Action needed: review this swap
                    </p>
                    <p className="text-[var(--text-secondary)]">
                      Check what you give and receive below, then accept to confirm your side.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleTradeAction('accept')}
                      className="bv-btn bv-btn-primary text-xs"
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Accept Trade</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleTradeAction('cancel')}
                      className="bv-btn bv-btn-danger text-xs"
                    >
                      <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Decline</span>
                    </button>
                  </div>
                </div>
              ) : activeTrade.status === 'pending' ? (
                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2 text-xs">
                    <Unlock
                      className="w-4 h-4 text-[var(--text-muted)] shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-bold text-[var(--text-primary)]">
                        Waiting for {waitingAcceptNames.join(', ') || 'other participants'} to accept
                      </p>
                      <p className="text-[var(--text-secondary)]">
                        Items stay available until all {totalParticipants} agree.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleTradeAction('cancel')}
                    className="bv-btn bv-btn-ghost text-xs text-[var(--accent-rose)]"
                  >
                    <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Cancel</span>
                  </button>
                </div>
              ) : activeTrade.status === 'accepted' && myParticipant && !myParticipant.completedAt ? (
                <div
                  className="rounded-xl border border-[var(--accent-emerald)]/35 p-3.5 flex flex-wrap items-center justify-between gap-3"
                  style={{ backgroundColor: 'color-mix(in srgb, var(--accent-emerald-soft) 55%, var(--bg-surface))' }}
                >
                  <div className="flex items-start gap-2 text-xs">
                    <Lock
                      className="w-4 h-4 shrink-0 mt-0.5"
                      style={{ color: 'var(--accent-emerald)' }}
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-bold text-[var(--text-primary)]">
                        All agreed — items are reserved!
                      </p>
                      <p className="text-[var(--text-secondary)]">
                        Arrange the handoff in chat below, then confirm once you&apos;ve swapped.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleTradeAction('complete')}
                      className="bv-btn bv-btn-primary text-xs"
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Confirm Completed</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleTradeAction('cancel')}
                      className="bv-btn bv-btn-ghost text-xs text-[var(--accent-rose)]"
                    >
                      <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Cancel</span>
                    </button>
                  </div>
                </div>
              ) : activeTrade.status === 'accepted' ? (
                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-start gap-2">
                    <CheckCircle2
                      className="w-4 h-4 shrink-0 mt-0.5"
                      style={{ color: 'var(--accent-emerald)' }}
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-bold text-[var(--text-primary)]">
                        You marked this swap complete
                      </p>
                      <p className="text-[var(--text-secondary)]">
                        Waiting for {waitingCompleteNames.join(', ') || 'other participants'} to
                        confirm.
                      </p>
                    </div>
                  </div>
                </div>
              ) : activeTrade.status === 'completed' ? (
                <div
                  className="rounded-xl p-3 text-xs flex items-center gap-2 font-semibold"
                  style={{
                    backgroundColor: 'var(--accent-emerald-soft)',
                    color: 'var(--accent-emerald)',
                  }}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Swap completed! Everything has been settled.</span>
                </div>
              ) : null}

              {/* What's Being Swapped */}
              <div className="space-y-2">
                <h3 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  What&apos;s being swapped
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {activeTrade.legs.map((leg) => {
                    const isGiving = leg.fromUserId === user.id;
                    const isReceiving = leg.toUserId === user.id;
                    const fromName = leg.fromUserName || leg.fromUserId;
                    const toName = leg.toUserName || leg.toUserId;

                    return (
                      <div
                        key={leg.id}
                        className={`rounded-xl border p-3 text-xs space-y-1 ${
                          isReceiving
                            ? 'border-[var(--brand-primary)]/35 bg-[var(--brand-soft)]/30'
                            : 'border-[var(--border-default)] bg-[var(--bg-subtle)]/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider"
                            style={{
                              color: isReceiving
                                ? 'var(--brand-primary)'
                                : isGiving
                                  ? 'var(--text-secondary)'
                                  : 'var(--text-muted)',
                            }}
                          >
                            {isGiving ? (
                              <>
                                <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                                <span>You give → {toName}</span>
                              </>
                            ) : isReceiving ? (
                              <>
                                <ArrowDownLeft className="w-3 h-3" aria-hidden="true" />
                                <span>You receive ← {fromName}</span>
                              </>
                            ) : (
                              <>
                                <ArrowRight className="w-3 h-3" aria-hidden="true" />
                                <span>
                                  {fromName} → {toName}
                                </span>
                              </>
                            )}
                          </span>
                        </div>
                        <div className="flex items-center gap-2.5 pt-0.5">
                          {leg.itemImageUrl ? (
                            <img
                              src={leg.itemImageUrl}
                              alt={leg.itemName || leg.itemId}
                              className="w-11 h-11 rounded-lg object-cover shrink-0 border border-[var(--border-default)] bg-[var(--bg-subtle)]"
                              loading="lazy"
                            />
                          ) : null}
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[var(--text-primary)] truncate">
                              {leg.itemName || leg.itemId}
                            </p>
                            {leg.subItemName ? (
                              <p className="text-[11px] font-semibold text-[var(--brand-primary)] truncate">
                                Sub-listing: {leg.subItemName}
                              </p>
                            ) : null}
                            {leg.specifiedScope ? (
                              <p className="text-[11px] text-[var(--accent-indigo)] font-medium mt-0.5">
                                Partial scope: {leg.specifiedScope}
                              </p>
                            ) : null}
                            {leg.isPartial ? (
                              <p className="text-[10px] text-[var(--text-muted)]">
                                Partial · general listing stays open
                              </p>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Participant Consensus Pills */}
              <div className="flex flex-wrap gap-2 pt-1">
                {activeTrade.participants.map((p) => {
                  const isMe = p.userId === user.id;
                  const state = p.completedAt
                    ? 'Completed'
                    : p.acceptedAt
                      ? 'Agreed'
                      : p.rejectedAt
                        ? 'Declined'
                        : 'Pending';
                  return (
                    <span
                      key={p.id}
                      className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs inline-flex items-center gap-1.5"
                    >
                      {p.completedAt || p.acceptedAt ? (
                        <Check
                          className="w-3.5 h-3.5 shrink-0"
                          style={{ color: 'var(--accent-emerald)' }}
                          aria-hidden="true"
                        />
                      ) : p.rejectedAt ? (
                        <XCircle
                          className="w-3.5 h-3.5 shrink-0"
                          style={{ color: 'var(--accent-rose)' }}
                          aria-hidden="true"
                        />
                      ) : (
                        <Clock
                          className="w-3.5 h-3.5 shrink-0 text-[var(--text-muted)]"
                          aria-hidden="true"
                        />
                      )}
                      {onSelectTrader && !isMe ? (
                        <button
                          type="button"
                          onClick={() =>
                            onSelectTrader({
                              id: p.userId,
                              name: p.userName,
                            })
                          }
                          className="font-semibold text-[var(--text-primary)] hover:text-[var(--brand-primary)] hover:underline bg-transparent border-0 p-0 cursor-pointer"
                        >
                          {p.userName || p.userId}
                        </button>
                      ) : (
                        <span className="font-semibold text-[var(--text-primary)]">
                          {p.userName || p.userId}
                          {isMe ? ' (You)' : ''}
                        </span>
                      )}
                      <span className="text-[var(--text-muted)]">· {state}</span>
                    </span>
                  );
                })}
              </div>

              {/* Simplified 1-Tap Star Rating Form when completed */}
              {activeTrade.status === 'completed' && !activeTrade.hasRatedByMe && otherParticipants.length > 0 ? (
                <form
                  onSubmit={handleSubmitRating}
                  className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-3.5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                      <Star className="w-4 h-4 text-[var(--accent-amber)]" aria-hidden="true" />
                      <span>How did the swap go?</span>
                    </h3>
                    {otherParticipants.length > 1 ? (
                      <select
                        value={rateeId || otherParticipants[0]?.userId}
                        onChange={(e) => setRateeId(e.target.value)}
                        className="bv-select text-xs w-44"
                        aria-label="Trader to rate"
                      >
                        {otherParticipants.map((op) => (
                          <option key={op.userId} value={op.userId}>
                            {op.userName || op.userId}
                          </option>
                        ))}
                      </select>
                    ) : null}
                  </div>

                  {/* Interactive 1-5 Star Buttons */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1" role="group" aria-label="Overall rating">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          aria-label={`${star} star${star > 1 ? 's' : ''}`}
                          aria-pressed={overall === star}
                          onClick={() => setOverall(star)}
                          className="bv-btn bv-btn-ghost p-1 rounded-lg"
                        >
                          <Star
                            className="w-5 h-5"
                            style={{
                              color:
                                star <= overall ? 'var(--accent-amber)' : 'var(--border-strong)',
                              fill: star <= overall ? 'var(--accent-amber)' : 'transparent',
                            }}
                            aria-hidden="true"
                          />
                        </button>
                      ))}
                      <span className="ml-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                        {overall}/5
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowDetailedScores((s) => !s)}
                      className="bv-btn bv-btn-ghost text-[11px] py-1 px-2"
                    >
                      {showDetailedScores ? 'Hide details' : 'Add detailed scores'}
                    </button>
                  </div>

                  {showDetailedScores ? (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs pt-1">
                      {[
                        { label: 'Responsiveness', val: responsiveness, set: setResponsiveness },
                        { label: 'Accuracy', val: accuracy, set: setAccuracy },
                        { label: 'Communication', val: communication, set: setCommunication },
                      ].map((field) => (
                        <label key={field.label} className="space-y-1 block">
                          <span className="text-[11px] text-[var(--text-secondary)]">
                            {field.label}: <strong>{field.val}/5</strong>
                          </span>
                          <input
                            type="range"
                            min={1}
                            max={5}
                            value={field.val}
                            onChange={(e) => field.set(Number(e.target.value))}
                            className="w-full"
                          />
                        </label>
                      ))}
                    </div>
                  ) : null}

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={ratingComment}
                      onChange={(e) => setRatingComment(e.target.value)}
                      placeholder="Optional note about the swap…"
                      className="bv-input text-xs flex-1"
                    />
                    <button
                      type="submit"
                      disabled={busyAction === 'rate'}
                      className="bv-btn bv-btn-primary text-xs shrink-0"
                    >
                      Submit Rating
                    </button>
                  </div>
                </form>
              ) : null}
            </div>

            {/* Realtime Trade Chat Room */}
            <div className="bv-card p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-default)] pb-2.5">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    Live Trade Room
                  </h3>
                  <span
                    className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                    style={{
                      backgroundColor: wsConnected
                        ? 'var(--accent-emerald-soft)'
                        : 'var(--bg-subtle)',
                      color: wsConnected ? 'var(--accent-emerald)' : 'var(--text-muted)',
                    }}
                  >
                    {wsConnected ? 'WS Live' : 'HTTP Sync'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {experimentsMode ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setTradeTool((t) => (t === 'meetup' ? null : 'meetup'))}
                        className={`bv-btn text-xs py-1.5 ${
                          tradeTool === 'meetup' ? 'bv-btn-primary' : 'bv-btn-secondary'
                        }`}
                      >
                        <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Meetup</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setTradeTool((t) => (t === 'quicklist' ? null : 'quicklist'))}
                        className={`bv-btn text-xs py-1.5 ${
                          tradeTool === 'quicklist' ? 'bv-btn-primary' : 'bv-btn-secondary'
                        }`}
                      >
                        <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Quick-List</span>
                      </button>
                    </>
                  ) : null}
                  <button
                    type="button"
                    disabled={negotiating}
                    onClick={() => void handleAskAiNegotiator()}
                    className="bv-btn bv-btn-secondary text-xs py-1.5"
                  >
                    <Bot className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                    <span>{negotiating ? 'Thinking…' : 'Suggest Meetup / Terms'}</span>
                  </button>
                </div>
              </div>

              {experimentsMode && tradeTool === 'meetup' ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!meetupLoc.trim() || !activeTrade) return;
                    setBusyAction('meetup');
                    try {
                      const res = await api.sendCommsMessage('trade', activeTrade.id, {
                        body: `Meetup proposal: ${meetupLoc.trim()}`,
                        card: {
                          cardType: 'meetup_proposal',
                          locationLabel: meetupLoc.trim(),
                          deliveryMethod: meetupDelivery,
                          proposedTimeIso: new Date(meetupWhen).toISOString(),
                        },
                      });
                      setLiveMessages((prev) => [
                        ...prev,
                        {
                          id: res.message.id,
                          tradeOfferId: activeTrade.id,
                          senderUserId: res.message.senderUserId,
                          senderName: res.message.senderName,
                          senderKind: 'user',
                          body: res.message.body,
                          metadataJson: res.message.metadataJson ?? null,
                          createdAt: res.message.createdAt,
                        },
                      ]);
                      setMeetupLoc('');
                      setTradeTool(null);
                    } catch (err) {
                      onNotify('error', 'Failed to propose meetup', err instanceof Error ? err.message : undefined);
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                  className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-3 space-y-2 text-xs"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="text"
                      required
                      value={meetupLoc}
                      onChange={(e) => setMeetupLoc(e.target.value)}
                      placeholder="Public meetup spot"
                      className="bv-input text-xs"
                    />
                    <select
                      value={meetupDelivery}
                      onChange={(e) => setMeetupDelivery(e.target.value as DeliveryMethod)}
                      className="bv-select text-xs"
                    >
                      {DELIVERY_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {m.replace('_', ' ')}
                        </option>
                      ))}
                    </select>
                    <input
                      type="datetime-local"
                      value={meetupWhen}
                      onChange={(e) => setMeetupWhen(e.target.value)}
                      className="bv-input text-xs"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setTradeTool(null)} className="bv-btn bv-btn-ghost text-xs py-1">
                      Cancel
                    </button>
                    <button type="submit" disabled={busyAction !== null} className="bv-btn bv-btn-primary text-xs py-1">
                      Send Meetup Card
                    </button>
                  </div>
                </form>
              ) : null}

              {experimentsMode && tradeTool === 'quicklist' ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!quickListNote.trim() || !activeTrade) return;
                    setBusyAction('quicklist');
                    try {
                      const res = await api.quickListInRoom('trade', activeTrade.id, quickListNote.trim());
                      setLiveMessages((prev) => [
                        ...prev,
                        {
                          id: res.message.id,
                          tradeOfferId: activeTrade.id,
                          senderUserId: res.message.senderUserId,
                          senderName: res.message.senderName,
                          senderKind: 'user',
                          body: res.message.body,
                          metadataJson: res.message.metadataJson ?? null,
                          createdAt: res.message.createdAt,
                        },
                      ]);
                      setQuickListNote('');
                      setTradeTool(null);
                      void qc.invalidateQueries({ queryKey: ['items'] });
                      onNotify('success', 'Quick-listed into trade chat');
                    } catch (err) {
                      onNotify('error', 'Quick-List failed', err instanceof Error ? err.message : undefined);
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                  className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-3 flex gap-2 text-xs"
                >
                  <input
                    type="text"
                    required
                    value={quickListNote}
                    onChange={(e) => setQuickListNote(e.target.value)}
                    placeholder="Add a sweetener listing (e.g. Offering spare camera bag)"
                    className="bv-input text-xs flex-1"
                  />
                  <button type="submit" disabled={busyAction !== null} className="bv-btn bv-btn-primary text-xs shrink-0">
                    List &amp; Share
                  </button>
                </form>
              ) : null}

              <div ref={chatLogRef} className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {liveMessages.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] py-4 text-center">
                    No messages yet. Say hi, pick a public meetup spot, or use a quick reply below.
                  </p>
                ) : (
                  liveMessages.map((msg) => {
                    const isMine = msg.senderUserId === user.id && msg.senderKind === 'user';
                    const isAi = msg.senderKind === 'ai_negotiator';
                    const cardType =
                      msg.metadataJson && typeof msg.metadataJson.cardType === 'string'
                        ? (msg.metadataJson.cardType as CommsCardType)
                        : null;
                    return (
                      <div
                        key={msg.id}
                        className={`rounded-xl px-3.5 py-2 text-xs space-y-1.5 ${
                          isMine
                            ? 'ml-8 bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                            : isAi
                              ? 'mr-4 border border-[var(--accent-indigo)]/30 bg-[var(--accent-indigo-soft)] text-[var(--text-primary)]'
                              : 'mr-8 bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[10px] opacity-80 font-semibold">
                          <span>{isAi ? 'AI Trade Helper' : msg.senderName}</span>
                          <span>{new Date(msg.createdAt).toLocaleTimeString()}</span>
                        </div>
                        <p className="leading-relaxed whitespace-pre-wrap">{msg.body}</p>
                        {experimentsMode && cardType && msg.metadataJson ? (
                          <CommsActionCard
                            messageId={msg.id}
                            cardType={cardType}
                            metadataJson={msg.metadataJson}
                            currentUserId={user.id}
                            busy={busyAction !== null}
                            onCardAction={async (mId, action, itemId) => {
                              setBusyAction('card');
                              try {
                                const res = await api.actOnCommsCard('trade', activeTrade.id, mId, {
                                  action,
                                  itemId,
                                });
                                if (res.message) {
                                  setLiveMessages((prev) =>
                                    prev.map((m) =>
                                      m.id === res.message!.id
                                        ? { ...m, metadataJson: res.message!.metadataJson ?? null }
                                        : m
                                    )
                                  );
                                }
                                void qc.invalidateQueries({ queryKey: ['trade-messages', activeTrade.id] });
                              } catch (err) {
                                onNotify('error', 'Action failed', err instanceof Error ? err.message : undefined);
                              } finally {
                                setBusyAction(null);
                              }
                            }}
                            onOpenItem={onOpenItem}
                            onOpenTrade={onOpenTrade}
                          />
                        ) : null}
                      </div>
                    );
                  })
                )}
              </div>

              {typingUsers.length > 0 ? (
                <p className="text-[11px] italic text-[var(--text-muted)]">
                  {typingUsers.join(', ')} typing…
                </p>
              ) : null}

              {/* Quick-reply chips */}
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {QUICK_REPLIES.map((reply) => (
                  <button
                    key={reply}
                    type="button"
                    onClick={() => {
                      setChatInput(reply);
                      chatInputRef.current?.focus();
                    }}
                    className="bv-btn bv-btn-secondary text-[11px] py-1 px-2.5 rounded-full"
                  >
                    {reply}
                  </button>
                ))}
              </div>

              <form onSubmit={handleSendMessage} className="flex gap-2">
                <input
                  ref={chatInputRef}
                  type="text"
                  value={chatInput}
                  onChange={(e) => {
                    setChatInput(e.target.value);
                    emitTyping(e.target.value.length > 0);
                  }}
                  onBlur={() => emitTyping(false)}
                  placeholder="Write a message…"
                  className="bv-input text-xs flex-1"
                />
                <button
                  type="submit"
                  disabled={!chatInput.trim()}
                  className="bv-btn bv-btn-primary text-xs"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Send</span>
                </button>
              </form>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
