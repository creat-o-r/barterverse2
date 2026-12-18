import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  Bot,
  MapPin,
  Repeat,
  Send,
  Users,
  Zap,
} from 'lucide-react';
import type {
  CommsCardType,
  CommsMessageDTO,
  CommsPresenceDTO,
  CommsRoomScope,
} from '../../core/comms/types';
import { DELIVERY_METHODS, type DeliveryMethod, type RealtimeEvent } from '../../core/domain/types';
import { api, type UserProfileDTO } from '../lib/api';
import { CommsActionCard } from './CommsActionCard';

interface CommsThreadProps {
  scope: CommsRoomScope;
  entityId: string;
  user: UserProfileDTO | null;
  compact?: boolean;
  onRequireAuth: () => void;
  onOpenItem?: (itemId: string) => void;
  onOpenTrade?: (tradeOfferId: string) => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

type ActiveComposerTool = null | 'meetup' | 'counter' | 'quicklist' | 'missing_hop';

export function CommsThread({
  scope,
  entityId,
  user,
  compact = false,
  onRequireAuth,
  onOpenItem,
  onOpenTrade,
  onNotify,
}: CommsThreadProps) {
  const qc = useQueryClient();
  const [liveMessages, setLiveMessages] = useState<CommsMessageDTO[]>([]);
  const [presence, setPresence] = useState<CommsPresenceDTO>({
    roomKey: `${scope}:${entityId}`,
    count: 0,
    users: [],
  });
  const [typingUsers, setTypingUsers] = useState<string[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [bodyInput, setBodyInput] = useState('');
  const [sending, setSending] = useState(false);
  const [cardBusy, setCardBusy] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [activeTool, setActiveTool] = useState<ActiveComposerTool>(null);

  // Meetup composer state
  const [meetupLocation, setMeetupLocation] = useState('');
  const [meetupDelivery, setMeetupDelivery] = useState<DeliveryMethod>('public_meetup');
  const [meetupTime, setMeetupTime] = useState(() => {
    const d = new Date(Date.now() + 86_400_000);
    return d.toISOString().slice(0, 16);
  });
  const [meetupNotes, setMeetupNotes] = useState('');

  // Quick-list inline state
  const [quickListText, setQuickListText] = useState('');

  // Missing-hop composer state
  const [hopOffering, setHopOffering] = useState('');
  const [hopNeeded, setHopNeeded] = useState('');
  const [hopCategory, setHopCategory] = useState('General');

  // Counter-offer composer state
  const [counterOfferedId, setCounterOfferedId] = useState('');
  const [counterRequestedId, setCounterRequestedId] = useState('');
  const [counterNote, setCounterNote] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const logRef = useRef<HTMLDivElement>(null);

  const roomQuery = useQuery({
    queryKey: ['comms-room', scope, entityId, user?.id],
    queryFn: () => api.getCommsRoom(scope, entityId),
    enabled: Boolean(user && entityId),
  });

  const myItemsQuery = useQuery({
    queryKey: ['my-available-items-comms', user?.id],
    queryFn: () =>
      api.listItems({
        ownerId: user?.id,
        status: 'available',
        limit: 50,
      }),
    enabled: Boolean(user),
  });

  const publicItemsQuery = useQuery({
    queryKey: ['public-items-counter-pick'],
    queryFn: () => api.listItems({ status: 'available', limit: 30 }),
    enabled: Boolean(user && activeTool === 'counter'),
  });

  useEffect(() => {
    if (roomQuery.data) {
      setLiveMessages(roomQuery.data.messages);
      setPresence(roomQuery.data.presence);
      void api
        .markCommsRoomRead(scope, entityId)
        .then(() => qc.invalidateQueries({ queryKey: ['comms-inbox'] }))
        .catch(() => undefined);
    }
  }, [roomQuery.data, scope, entityId, qc]);

  useEffect(() => {
    const el = logRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [liveMessages.length, scope, entityId]);

  useEffect(() => {
    if (!user || !entityId) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/rooms/${encodeURIComponent(scope)}/${encodeURIComponent(entityId)}`;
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
          if (payload.type === 'comms_message') {
            setLiveMessages((prev) =>
              prev.some((m) => m.id === payload.message.id) ? prev : [...prev, payload.message]
            );
            void api
              .markCommsRoomRead(scope, entityId)
              .then(() => qc.invalidateQueries({ queryKey: ['comms-inbox'] }))
              .catch(() => undefined);
          } else if (payload.type === 'comms_message_updated') {
            setLiveMessages((prev) =>
              prev.map((m) => (m.id === payload.message.id ? payload.message : m))
            );
          } else if (payload.type === 'presence') {
            setPresence({
              roomKey: payload.roomKey,
              count: payload.count,
              users: payload.users,
            });
          } else if (payload.type === 'typing' && payload.userId !== user.id) {
            setTypingUsers((prev) =>
              payload.isTyping
                ? Array.from(new Set([...prev, payload.userName]))
                : prev.filter((n) => n !== payload.userName)
            );
          }
        } catch {
          // Ignore malformed WS events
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
  }, [user, scope, entityId, qc]);

  if (!user) {
    return (
      <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-4 text-center space-y-2">
        <p className="text-xs text-[var(--text-secondary)]">
          Sign in to join the conversation, ask questions, or propose meetups.
        </p>
        <button type="button" onClick={onRequireAuth} className="bv-btn bv-btn-primary text-xs">
          Sign In
        </button>
      </div>
    );
  }

  const myItems = myItemsQuery.data?.items ?? [];
  const otherItems = (publicItemsQuery.data?.items ?? []).filter((it) => it.ownerId !== user.id);

  function emitTyping(isTyping: boolean) {
    if (wsRef.current?.readyState === WebSocket.OPEN && user) {
      wsRef.current.send(JSON.stringify({ type: 'typing', isTyping }));
    }
  }

  function appendOrReplaceMessage(msg: CommsMessageDTO) {
    setLiveMessages((prev) =>
      prev.some((m) => m.id === msg.id)
        ? prev.map((m) => (m.id === msg.id ? msg : m))
        : [...prev, msg]
    );
  }

  async function handleSendText(e: React.FormEvent) {
    e.preventDefault();
    const text = bodyInput.trim();
    if (!text) return;
    setSending(true);
    setBodyInput('');
    try {
      if (scope === 'federated') {
        const res = await api.sendFederatedMessage({ threadId: entityId, body: text });
        appendOrReplaceMessage(res.message);
        if (!res.delivered && res.deliveryError) {
          onNotify('info', 'Saved locally', `Peer delivery pending: ${res.deliveryError}`);
        }
      } else {
        const res = await api.sendCommsMessage(scope, entityId, { body: text });
        appendOrReplaceMessage(res.message);
      }
      void qc.invalidateQueries({ queryKey: ['comms-inbox'] });
    } catch (err) {
      setBodyInput(text);
      onNotify('error', 'Failed to send message', err instanceof Error ? err.message : undefined);
    } finally {
      setSending(false);
    }
  }

  async function handleSendMeetup(e: React.FormEvent) {
    e.preventDefault();
    if (!meetupLocation.trim()) return;
    setSending(true);
    try {
      const iso = meetupTime ? new Date(meetupTime).toISOString() : new Date().toISOString();
      const res = await api.sendCommsMessage(scope, entityId, {
        body: `Meetup proposal: ${meetupLocation.trim()}`,
        card: {
          cardType: 'meetup_proposal',
          locationLabel: meetupLocation.trim(),
          deliveryMethod: meetupDelivery,
          proposedTimeIso: iso,
          notes: meetupNotes.trim() || undefined,
        },
      });
      appendOrReplaceMessage(res.message);
      setMeetupLocation('');
      setMeetupNotes('');
      setActiveTool(null);
      void qc.invalidateQueries({ queryKey: ['comms-inbox'] });
    } catch (err) {
      onNotify('error', 'Could not send meetup card', err instanceof Error ? err.message : undefined);
    } finally {
      setSending(false);
    }
  }

  async function handleSendCounterOffer(e: React.FormEvent) {
    e.preventDefault();
    const offeredId = counterOfferedId || myItems[0]?.id;
    const requestedId = counterRequestedId || otherItems[0]?.id;
    const targetItem = otherItems.find((i) => i.id === requestedId);
    if (!offeredId || !requestedId || !targetItem) {
      onNotify('error', 'Select both items', 'Pick one of your items and one target item.');
      return;
    }
    setSending(true);
    try {
      const res = await api.sendCommsMessage(scope, entityId, {
        card: {
          cardType: 'counter_offer',
          offeredItemId: offeredId,
          requestedItemId: requestedId,
          targetUserId: targetItem.ownerId,
          note: counterNote.trim() || undefined,
        },
      });
      appendOrReplaceMessage(res.message);
      setCounterNote('');
      setActiveTool(null);
      void qc.invalidateQueries({ queryKey: ['comms-inbox'] });
    } catch (err) {
      onNotify('error', 'Counter-offer failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSending(false);
    }
  }

  async function handleInlineQuickList(e: React.FormEvent) {
    e.preventDefault();
    if (!quickListText.trim()) return;
    setSending(true);
    try {
      const res = await api.quickListInRoom(scope, entityId, quickListText.trim());
      appendOrReplaceMessage(res.message);
      setQuickListText('');
      setActiveTool(null);
      void qc.invalidateQueries({ queryKey: ['items'] });
      void qc.invalidateQueries({ queryKey: ['my-available-items-comms'] });
      if (scope === 'project') {
        void qc.invalidateQueries({ queryKey: ['project', entityId] });
      }
      onNotify('success', 'Listed & shared in thread');
    } catch (err) {
      onNotify('error', 'Quick-List failed', err instanceof Error ? err.message : undefined);
    } finally {
      setSending(false);
    }
  }

  async function handleSendMissingHop(e: React.FormEvent) {
    e.preventDefault();
    if (!hopOffering.trim() || !hopNeeded.trim()) return;
    setSending(true);
    try {
      const res = await api.sendCommsMessage(scope, entityId, {
        card: {
          cardType: 'missing_hop_card',
          offeringItemName: hopOffering.trim(),
          neededDescription: hopNeeded.trim(),
          neededCategory: hopCategory.trim() || 'General',
        },
      });
      appendOrReplaceMessage(res.message);
      setHopOffering('');
      setHopNeeded('');
      setActiveTool(null);
      void qc.invalidateQueries({ queryKey: ['comms-inbox'] });
    } catch (err) {
      onNotify('error', 'Could not post missing-hop card', err instanceof Error ? err.message : undefined);
    } finally {
      setSending(false);
    }
  }

  async function handleCardAction(
    messageId: string,
    action: 'accept' | 'decline' | 'confirm' | 'fill',
    itemId?: string
  ) {
    setCardBusy(true);
    try {
      const res = await api.actOnCommsCard(scope, entityId, messageId, { action, itemId });
      if (res.message) {
        appendOrReplaceMessage(res.message);
      }
      await roomQuery.refetch();
      void qc.invalidateQueries({ queryKey: ['trades'] });
      void qc.invalidateQueries({ queryKey: ['items'] });
      if (scope === 'project') {
        void qc.invalidateQueries({ queryKey: ['project', entityId] });
      }
      if (res.tradeOfferId) {
        onNotify('success', 'Counter-offer accepted!', 'A new trade offer has been created.');
      }
    } catch (err) {
      onNotify('error', 'Action failed', err instanceof Error ? err.message : undefined);
    } finally {
      setCardBusy(false);
    }
  }

  async function handleAiAssist() {
    setAiLoading(true);
    try {
      const res = await api.askRoomAiAssist(scope, entityId, bodyInput.trim() || undefined);
      appendOrReplaceMessage(res.message);
    } catch (err) {
      onNotify('error', 'AI helper failed', err instanceof Error ? err.message : undefined);
    } finally {
      setAiLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-2.5" data-testid={`comms-thread-${scope}`}>
      {/* Status & Presence bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1.5">
          <span
            className="px-2 py-0.5 rounded-full font-bold text-[10px]"
            style={{
              backgroundColor: wsConnected ? 'var(--accent-emerald-soft)' : 'var(--bg-subtle)',
              color: wsConnected ? 'var(--accent-emerald)' : 'var(--text-muted)',
            }}
          >
            {wsConnected ? 'Live WS' : 'Synced'}
          </span>
          {presence.count > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">
              <Users className="w-3 h-3 text-[var(--accent-emerald)]" aria-hidden="true" />
              <span>{presence.count} online</span>
            </span>
          ) : null}
        </div>

        {scope !== 'federated' ? (
          <button
            type="button"
            disabled={aiLoading}
            onClick={() => void handleAiAssist()}
            className="bv-btn bv-btn-ghost text-[11px] py-1 px-2"
          >
            <Bot className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
            <span>{aiLoading ? 'Thinking…' : 'AI Help'}</span>
          </button>
        ) : null}
      </div>

      {/* Messages */}
      <div
        ref={logRef}
        className={`space-y-2 overflow-y-auto pr-1 ${compact ? 'max-h-56' : 'max-h-80'}`}
      >
        {roomQuery.isLoading ? (
          <p className="text-xs text-[var(--text-muted)] py-4 text-center">Loading messages…</p>
        ) : liveMessages.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] py-4 text-center">
            No messages yet. Start the conversation or drop an action card below.
          </p>
        ) : (
          liveMessages.map((msg) => {
            const isMine = msg.senderUserId === user.id && msg.senderKind === 'user';
            const isAi = msg.senderKind === 'ai_negotiator';
            const isSystem = msg.senderKind === 'system';
            const isFederated = msg.senderKind === 'federated';
            const effectiveCardType =
              msg.cardType ??
              (msg.metadataJson && typeof msg.metadataJson.cardType === 'string'
                ? (msg.metadataJson.cardType as CommsCardType)
                : null);

            return (
              <div
                key={msg.id}
                className={`rounded-xl px-3 py-2 text-xs space-y-1.5 ${
                  isMine
                    ? 'ml-6 bg-[var(--brand-primary)]/12 border border-[var(--brand-primary)]/30 text-[var(--text-primary)]'
                    : isAi
                      ? 'mr-4 border border-[var(--accent-indigo)]/30 bg-[var(--accent-indigo-soft)]/50 text-[var(--text-primary)]'
                      : isFederated
                        ? 'mr-4 border border-[var(--accent-indigo)]/35 bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                        : isSystem
                          ? 'bg-[var(--bg-subtle)]/70 border border-[var(--border-default)] text-[var(--text-secondary)]'
                          : 'mr-6 bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[10px] font-semibold text-[var(--text-muted)]">
                  <span>{msg.senderName}</span>
                  <span>{new Date(msg.createdAt).toLocaleTimeString()}</span>
                </div>
                {msg.body ? <p className="leading-relaxed whitespace-pre-wrap">{msg.body}</p> : null}
                {effectiveCardType && msg.metadataJson ? (
                  <CommsActionCard
                    messageId={msg.id}
                    cardType={effectiveCardType}
                    metadataJson={msg.metadataJson}
                    currentUserId={user.id}
                    myAvailableItems={myItems}
                    busy={cardBusy}
                    onCardAction={(mId, action, itemId) => void handleCardAction(mId, action, itemId)}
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

      {/* Embedded Action Card Triggers */}
      {scope !== 'federated' ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {(scope === 'trade' || scope === 'dm' || scope === 'item') && (
            <button
              type="button"
              onClick={() => setActiveTool((t) => (t === 'meetup' ? null : 'meetup'))}
              className={`bv-btn text-[11px] py-1 px-2 rounded-full ${
                activeTool === 'meetup' ? 'bv-btn-primary' : 'bv-btn-secondary'
              }`}
            >
              <MapPin className="w-3 h-3" aria-hidden="true" />
              <span>Meetup</span>
            </button>
          )}
          {(scope === 'dm' || scope === 'trade' || scope === 'item') && (
            <button
              type="button"
              onClick={() => setActiveTool((t) => (t === 'counter' ? null : 'counter'))}
              className={`bv-btn text-[11px] py-1 px-2 rounded-full ${
                activeTool === 'counter' ? 'bv-btn-primary' : 'bv-btn-secondary'
              }`}
            >
              <ArrowLeftRight className="w-3 h-3" aria-hidden="true" />
              <span>Counter-Offer</span>
            </button>
          )}
          {scope === 'project' && (
            <button
              type="button"
              onClick={() => setActiveTool((t) => (t === 'missing_hop' ? null : 'missing_hop'))}
              className={`bv-btn text-[11px] py-1 px-2 rounded-full ${
                activeTool === 'missing_hop' ? 'bv-btn-primary' : 'bv-btn-secondary'
              }`}
            >
              <Repeat className="w-3 h-3" aria-hidden="true" />
              <span>Missing Hop</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTool((t) => (t === 'quicklist' ? null : 'quicklist'))}
            className={`bv-btn text-[11px] py-1 px-2 rounded-full ${
              activeTool === 'quicklist' ? 'bv-btn-primary' : 'bv-btn-secondary'
            }`}
          >
            <Zap className="w-3 h-3" aria-hidden="true" />
            <span>Quick-List Here</span>
          </button>
        </div>
      ) : null}

      {/* Inline Tool Popovers */}
      {activeTool === 'meetup' ? (
        <form
          onSubmit={handleSendMeetup}
          className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-2.5 space-y-2 text-xs"
        >
          <p className="font-bold text-[var(--text-primary)]">Propose Meetup / Handoff</p>
          <input
            type="text"
            required
            value={meetupLocation}
            onChange={(e) => setMeetupLocation(e.target.value)}
            placeholder="Location (e.g. Central Library entrance)"
            className="bv-input text-xs"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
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
              value={meetupTime}
              onChange={(e) => setMeetupTime(e.target.value)}
              className="bv-input text-xs"
            />
          </div>
          <input
            type="text"
            value={meetupNotes}
            onChange={(e) => setMeetupNotes(e.target.value)}
            placeholder="Optional handoff note"
            className="bv-input text-xs"
          />
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTool(null)}
              className="bv-btn bv-btn-ghost text-[11px] py-1"
            >
              Cancel
            </button>
            <button type="submit" disabled={sending} className="bv-btn bv-btn-primary text-[11px] py-1">
              Send Meetup Card
            </button>
          </div>
        </form>
      ) : null}

      {activeTool === 'counter' ? (
        <form
          onSubmit={handleSendCounterOffer}
          className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-2.5 space-y-2 text-xs"
        >
          <p className="font-bold text-[var(--text-primary)]">Send Counter-Offer Card</p>
          <select
            value={counterOfferedId || myItems[0]?.id || ''}
            onChange={(e) => setCounterOfferedId(e.target.value)}
            className="bv-select text-xs"
          >
            {myItems.length === 0 ? (
              <option value="">No available items — use Quick-List first</option>
            ) : (
              myItems.map((it) => (
                <option key={it.id} value={it.id}>
                  You offer: {it.name}
                </option>
              ))
            )}
          </select>
          <select
            value={counterRequestedId || otherItems[0]?.id || ''}
            onChange={(e) => setCounterRequestedId(e.target.value)}
            className="bv-select text-xs"
          >
            {otherItems.length === 0 ? (
              <option value="">Loading available items…</option>
            ) : (
              otherItems.map((it) => (
                <option key={it.id} value={it.id}>
                  For: {it.name} ({it.ownerName})
                </option>
              ))
            )}
          </select>
          <input
            type="text"
            value={counterNote}
            onChange={(e) => setCounterNote(e.target.value)}
            placeholder="Optional terms or sweetener note"
            className="bv-input text-xs"
          />
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTool(null)}
              className="bv-btn bv-btn-ghost text-[11px] py-1"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={sending || myItems.length === 0 || otherItems.length === 0}
              className="bv-btn bv-btn-primary text-[11px] py-1"
            >
              Send Counter-Offer
            </button>
          </div>
        </form>
      ) : null}

      {activeTool === 'quicklist' ? (
        <form
          onSubmit={handleInlineQuickList}
          className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-2.5 space-y-2 text-xs"
        >
          <p className="font-bold text-[var(--text-primary)]">
            Quick-List Straight Into This Thread
          </p>
          <input
            type="text"
            required
            value={quickListText}
            onChange={(e) => setQuickListText(e.target.value)}
            placeholder="e.g. Offering spare Shure SM57 mic, looking for USB-C hub"
            className="bv-input text-xs"
          />
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTool(null)}
              className="bv-btn bv-btn-ghost text-[11px] py-1"
            >
              Cancel
            </button>
            <button type="submit" disabled={sending} className="bv-btn bv-btn-primary text-[11px] py-1">
              List &amp; Share Card
            </button>
          </div>
        </form>
      ) : null}

      {activeTool === 'missing_hop' ? (
        <form
          onSubmit={handleSendMissingHop}
          className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-2.5 space-y-2 text-xs"
        >
          <p className="font-bold text-[var(--text-primary)]">Post Missing-Hop Callout</p>
          <input
            type="text"
            required
            value={hopOffering}
            onChange={(e) => setHopOffering(e.target.value)}
            placeholder="What you're offering (e.g. Espresso grinder)"
            className="bv-input text-xs"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              required
              value={hopNeeded}
              onChange={(e) => setHopNeeded(e.target.value)}
              placeholder="Missing item/skill needed to close loop"
              className="bv-input text-xs"
            />
            <input
              type="text"
              value={hopCategory}
              onChange={(e) => setHopCategory(e.target.value)}
              placeholder="Category"
              className="bv-input text-xs"
            />
          </div>
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTool(null)}
              className="bv-btn bv-btn-ghost text-[11px] py-1"
            >
              Cancel
            </button>
            <button type="submit" disabled={sending} className="bv-btn bv-btn-primary text-[11px] py-1">
              Post Callout
            </button>
          </div>
        </form>
      ) : null}

      {/* Composer */}
      <form onSubmit={handleSendText} className="flex gap-2">
        <input
          type="text"
          value={bodyInput}
          onChange={(e) => {
            setBodyInput(e.target.value);
            emitTyping(e.target.value.length > 0);
          }}
          onBlur={() => emitTyping(false)}
          placeholder={
            scope === 'item'
              ? 'Ask a public question about this listing…'
              : scope === 'project'
                ? 'Chat with traders in this pool…'
                : 'Write a message…'
          }
          className="bv-input text-xs flex-1"
        />
        <button
          type="submit"
          disabled={sending || !bodyInput.trim()}
          className="bv-btn bv-btn-primary text-xs shrink-0"
        >
          <Send className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Send</span>
        </button>
      </form>
    </div>
  );
}
