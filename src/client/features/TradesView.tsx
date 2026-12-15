import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  Bot,
  Check,
  Clock,
  Lock,
  Send,
  Star,
  Unlock,
  XCircle,
} from 'lucide-react';
import type { ChatMessageDTO, RealtimeEvent } from '../../core/domain/types';
import { api, type TradeOfferDTO, type UserProfileDTO } from '../lib/api';

interface TradesViewProps {
  user: UserProfileDTO | null;
  onRequireAuth: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

function formatTimeRemaining(iso: string): string {
  const diffMs = new Date(iso).getTime() - Date.now();
  if (diffMs <= 0) return 'Expired';
  const hrs = Math.floor(diffMs / 3_600_000);
  const mins = Math.floor((diffMs % 3_600_000) / 60_000);
  return hrs > 0 ? `${hrs}h ${mins}m left` : `${mins}m left`;
}

export function TradesView({ user, onRequireAuth, onNotify }: TradesViewProps) {
  const qc = useQueryClient();
  const [selectedTradeId, setSelectedTradeId] = useState<string>('');
  const [chatInput, setChatInput] = useState('');
  const [liveMessages, setLiveMessages] = useState<ChatMessageDTO[]>([]);
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [negotiating, setNegotiating] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  // Rating form state
  const [rateeId, setRateeId] = useState('');
  const [overall, setOverall] = useState(5);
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
  const activeTradeId = selectedTradeId || trades[0]?.id || '';
  const activeTrade: TradeOfferDTO | undefined = trades.find((t) => t.id === activeTradeId);

  const messagesQuery = useQuery({
    queryKey: ['trade-messages', activeTradeId],
    queryFn: () => api.getTradeMessages(activeTradeId),
    enabled: Boolean(user && activeTradeId),
  });

  useEffect(() => {
    if (messagesQuery.data?.messages) {
      setLiveMessages(messagesQuery.data.messages);
    }
  }, [messagesQuery.data]);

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
        <ArrowLeftRight className="w-8 h-8 text-[var(--brand-primary)] mx-auto" />
        <h1 className="text-xl font-extrabold text-[var(--text-primary)]">
          Sign in to manage Trades &amp; Live Chat Rooms
        </h1>
        <button type="button" onClick={onRequireAuth} className="bv-btn bv-btn-primary">
          Sign In / Quick-Login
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
      onNotify('success', `Trade ${action}ed`);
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
      onNotify('error', 'AI Negotiator failed', err instanceof Error ? err.message : undefined);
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
        responsiveness,
        accuracy,
        communication,
        comment: ratingComment.trim(),
      });
      setRatingComment('');
      await qc.invalidateQueries({ queryKey: ['trades'] });
      onNotify('success', 'Rating submitted!', 'Trader reputation updated.');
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

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Trades Sidebar */}
      <div className="lg:col-span-4 bv-card p-4 space-y-3">
        <h1 className="text-lg font-extrabold text-[var(--text-primary)]">
          Active &amp; Past Trades ({trades.length})
        </h1>
        {trades.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] py-6 text-center">
            No trades yet. Propose a swap or 3-way cycle from Discover or Matches!
          </p>
        ) : (
          <div className="space-y-2">
            {trades.map((t) => {
              const acc = t.participants.filter((p) => Boolean(p.acceptedAt)).length;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTradeId(t.id)}
                  className={`w-full text-left rounded-xl p-3 border transition cursor-pointer space-y-1 ${
                    activeTradeId === t.id
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-soft)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[var(--text-primary)] truncate">
                      {t.title}
                    </span>
                    <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                      {t.status}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                    <span>
                      {t.cycleDepth}-way · {acc}/{t.participants.length} accepted
                    </span>
                    <span>{formatTimeRemaining(t.expiresAt)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Trade Room & Consensus Details */}
      <div className="lg:col-span-8 space-y-4">
        {!activeTrade ? (
          <div className="bv-card p-10 text-center text-xs text-[var(--text-muted)]">
            Select a trade on the left to inspect participant consensus and open the live Trade Room.
          </div>
        ) : (
          <>
            <div className="bv-card p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-extrabold text-[var(--text-primary)]">
                    {activeTrade.title}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2 mt-1 text-xs">
                    <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold bg-[var(--bg-subtle)] text-[var(--text-primary)]">
                      {acceptedCount}/{totalParticipants} Accepted
                    </span>
                    <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                      <Clock className="w-3.5 h-3.5" />
                      {formatTimeRemaining(activeTrade.expiresAt)}
                    </span>
                    {activeTrade.status === 'accepted' ? (
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold"
                        style={{
                          backgroundColor: 'var(--accent-emerald-soft)',
                          color: 'var(--accent-emerald)',
                        }}
                      >
                        <Lock className="w-3 h-3" /> Atomic Inventory Lock Active
                      </span>
                    ) : activeTrade.status === 'pending' ? (
                      <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                        <Unlock className="w-3 h-3" /> Items stay available until all {totalParticipants}{' '}
                        accept
                      </span>
                    ) : null}
                  </div>
                </div>

                {/* Action buttons */}
                <div className="flex flex-wrap items-center gap-2">
                  {activeTrade.status === 'pending' && myParticipant && !myParticipant.acceptedAt ? (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleTradeAction('accept')}
                      className="bv-btn bv-btn-primary text-xs"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Accept Trade</span>
                    </button>
                  ) : null}
                  {activeTrade.status === 'accepted' && myParticipant && !myParticipant.completedAt ? (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleTradeAction('complete')}
                      className="bv-btn bv-btn-primary text-xs"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Confirm Completed</span>
                    </button>
                  ) : null}
                  {(activeTrade.status === 'pending' || activeTrade.status === 'accepted') ? (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleTradeAction('cancel')}
                      className="bv-btn bv-btn-danger text-xs"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Cancel</span>
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Legs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {activeTrade.legs.map((leg) => (
                  <div
                    key={leg.id}
                    className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3 text-xs space-y-1"
                  >
                    <p className="font-bold text-[var(--text-primary)]">
                      {leg.fromUserName || leg.fromUserId} → {leg.toUserName || leg.toUserId}
                    </p>
                    <p className="text-[var(--brand-primary)] font-semibold">
                      Item: {leg.itemName || leg.itemId}
                    </p>
                  </div>
                ))}
              </div>

              {/* Participant Consensus Pills */}
              <div className="flex flex-wrap gap-2">
                {activeTrade.participants.map((p) => {
                  const state = p.completedAt
                    ? 'Completed'
                    : p.acceptedAt
                      ? 'Accepted'
                      : p.rejectedAt
                        ? 'Rejected'
                        : 'Pending';
                  return (
                    <span
                      key={p.id}
                      className="rounded-lg border border-[var(--border-default)] px-2.5 py-1 text-xs flex items-center gap-1.5"
                    >
                      <span className="font-semibold text-[var(--text-primary)]">
                        {p.userName || p.userId}
                      </span>
                      <span className="text-[var(--text-muted)]">· {state}</span>
                    </span>
                  );
                })}
              </div>

              {/* Rating form when completed */}
              {activeTrade.status === 'completed' && !activeTrade.hasRatedByMe && otherParticipants.length > 0 ? (
                <form
                  onSubmit={handleSubmitRating}
                  className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                      <Star className="w-4 h-4 text-[var(--accent-amber)]" />
                      Rate Your Counterparty
                    </h3>
                    {otherParticipants.length > 1 ? (
                      <select
                        value={rateeId || otherParticipants[0]?.userId}
                        onChange={(e) => setRateeId(e.target.value)}
                        className="bv-select text-xs w-44"
                      >
                        {otherParticipants.map((op) => (
                          <option key={op.userId} value={op.userId}>
                            {op.userName || op.userId}
                          </option>
                        ))}
                      </select>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    {[
                      { label: 'Overall', val: overall, set: setOverall },
                      { label: 'Responsiveness', val: responsiveness, set: setResponsiveness },
                      { label: 'Accuracy', val: accuracy, set: setAccuracy },
                      { label: 'Communication', val: communication, set: setCommunication },
                    ].map((field) => (
                      <label key={field.label} className="space-y-1 block">
                        <span className="text-[11px] text-[var(--text-secondary)]">
                          {field.label}: <strong>{field.val}★</strong>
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
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={ratingComment}
                      onChange={(e) => setRatingComment(e.target.value)}
                      placeholder="Quick review comment…"
                      className="bv-input text-xs flex-1"
                    />
                    <button
                      type="submit"
                      disabled={busyAction === 'rate'}
                      className="bv-btn bv-btn-primary text-xs"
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

                <button
                  type="button"
                  disabled={negotiating}
                  onClick={() => void handleAskAiNegotiator()}
                  className="bv-btn bv-btn-secondary text-xs py-1.5"
                >
                  <Bot className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                  <span>{negotiating ? 'Thinking…' : '🤖 Ask AI Negotiator'}</span>
                </button>
              </div>

              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {liveMessages.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] py-4 text-center">
                    No messages yet. Coordinate meetup time, shipping, or ask the AI Negotiator!
                  </p>
                ) : (
                  liveMessages.map((msg) => {
                    const isMine = msg.senderUserId === user.id && msg.senderKind === 'user';
                    const isAi = msg.senderKind === 'ai_negotiator';
                    return (
                      <div
                        key={msg.id}
                        className={`rounded-xl px-3.5 py-2 text-xs space-y-0.5 ${
                          isMine
                            ? 'ml-8 bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                            : isAi
                              ? 'mr-4 border border-[var(--accent-indigo)]/30 bg-[var(--accent-indigo-soft)] text-[var(--text-primary)]'
                              : 'mr-8 bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[10px] opacity-80 font-semibold">
                          <span>{isAi ? '🤖 AI Trade Negotiator' : msg.senderName}</span>
                          <span>{new Date(msg.createdAt).toLocaleTimeString()}</span>
                        </div>
                        <p className="leading-relaxed whitespace-pre-wrap">{msg.body}</p>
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

              <form onSubmit={handleSendMessage} className="flex gap-2 pt-1">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => {
                    setChatInput(e.target.value);
                    emitTyping(e.target.value.length > 0);
                  }}
                  onBlur={() => emitTyping(false)}
                  placeholder="Write a message or prompt for AI Negotiator…"
                  className="bv-input text-xs flex-1"
                />
                <button type="submit" disabled={!chatInput.trim()} className="bv-btn bv-btn-primary text-xs">
                  <Send className="w-3.5 h-3.5" />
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
