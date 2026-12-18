import { useState } from 'react';
import {
  ArrowLeftRight,
  Bot,
  CalendarClock,
  Check,
  ExternalLink,
  MapPin,
  PackagePlus,
  Repeat,
  XCircle,
  Zap,
} from 'lucide-react';
import type {
  AiMediatorCardPayload,
  CommsCardType,
  CounterOfferCardPayload,
  ItemContextCardPayload,
  MeetupProposalCardPayload,
  MissingHopCardPayload,
  QuickListCardPayload,
} from '../../core/comms/types';
import type { ItemDTO } from '../lib/api';

interface CommsActionCardProps {
  messageId: string;
  cardType: CommsCardType;
  metadataJson: Record<string, unknown>;
  currentUserId: string;
  myAvailableItems?: ItemDTO[];
  busy?: boolean;
  onCardAction?: (
    messageId: string,
    action: 'accept' | 'decline' | 'confirm' | 'fill',
    itemId?: string
  ) => void;
  onOpenItem?: (itemId: string) => void;
  onOpenTrade?: (tradeOfferId: string) => void;
}

export function CommsActionCard({
  messageId,
  cardType,
  metadataJson,
  currentUserId,
  myAvailableItems = [],
  busy = false,
  onCardAction,
  onOpenItem,
  onOpenTrade,
}: CommsActionCardProps) {
  const [selectedFillItemId, setSelectedFillItemId] = useState('');

  if (cardType === 'counter_offer') {
    const meta = metadataJson as unknown as CounterOfferCardPayload;
    const isTarget = currentUserId === meta.targetUserId;
    const isParticipant = isTarget || currentUserId === meta.proposerUserId;
    return (
      <div
        data-testid="comms-card-counter-offer"
        className="rounded-xl border border-[var(--brand-primary)]/35 bg-[var(--bg-surface)] p-3 text-xs space-y-2 shadow-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-bold text-[var(--brand-primary)]">
            <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Counter-Offer</span>
          </span>
          <span
            className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
            style={{
              backgroundColor:
                meta.status === 'accepted'
                  ? 'var(--accent-emerald-soft)'
                  : meta.status === 'declined'
                    ? 'var(--bg-subtle)'
                    : 'var(--brand-soft)',
              color:
                meta.status === 'accepted'
                  ? 'var(--accent-emerald)'
                  : meta.status === 'declined'
                    ? 'var(--text-muted)'
                    : 'var(--brand-soft-fg)',
            }}
          >
            {meta.status}
          </span>
        </div>

        <p className="font-semibold text-[var(--text-primary)]">{meta.title}</p>
        <div className="grid grid-cols-2 gap-2 rounded-lg bg-[var(--bg-subtle)] p-2 text-[11px]">
          <div className="min-w-0">
            <span className="block text-[10px] uppercase text-[var(--text-muted)]">Offered</span>
            <span className="font-semibold text-[var(--text-primary)] truncate block">
              {meta.offeredItemName || meta.offeredItemId}
            </span>
          </div>
          <div className="min-w-0 border-l border-[var(--border-default)] pl-2">
            <span className="block text-[10px] uppercase text-[var(--text-muted)]">Requested</span>
            <span className="font-semibold text-[var(--text-primary)] truncate block">
              {meta.requestedItemName || meta.requestedItemId}
            </span>
          </div>
        </div>
        {meta.note ? <p className="text-[11px] text-[var(--text-secondary)]">{meta.note}</p> : null}

        {meta.status === 'open' && isParticipant && onCardAction ? (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {isTarget ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => onCardAction(messageId, 'accept')}
                className="bv-btn bv-btn-primary text-[11px] py-1 px-2.5"
              >
                <Check className="w-3 h-3" aria-hidden="true" />
                <span>Accept &amp; Create Trade</span>
              </button>
            ) : null}
            <button
              type="button"
              disabled={busy}
              onClick={() => onCardAction(messageId, 'decline')}
              className="bv-btn bv-btn-ghost text-[11px] py-1 px-2 text-[var(--accent-rose)]"
            >
              <XCircle className="w-3 h-3" aria-hidden="true" />
              <span>{isTarget ? 'Decline' : 'Withdraw'}</span>
            </button>
          </div>
        ) : null}

        {meta.resultingTradeOfferId && onOpenTrade ? (
          <button
            type="button"
            onClick={() => onOpenTrade(meta.resultingTradeOfferId!)}
            className="bv-btn bv-btn-secondary text-[11px] py-1 px-2.5"
          >
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
            <span>Open Trade Room</span>
          </button>
        ) : null}
      </div>
    );
  }

  if (cardType === 'meetup_proposal') {
    const meta = metadataJson as unknown as MeetupProposalCardPayload;
    const confirmed = meta.confirmedByUserIds ?? [];
    const alreadyConfirmed = confirmed.includes(currentUserId);
    let formattedTime = meta.proposedTimeIso;
    try {
      const d = new Date(meta.proposedTimeIso);
      if (!Number.isNaN(d.getTime())) {
        formattedTime = d.toLocaleString();
      }
    } catch {
      // Keep raw string
    }

    return (
      <div
        data-testid="comms-card-meetup"
        className="rounded-xl border border-[var(--accent-emerald)]/35 bg-[var(--bg-surface)] p-3 text-xs space-y-2 shadow-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-bold text-[var(--accent-emerald)]">
            <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Meetup Proposal</span>
          </span>
          <span
            className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
            style={{
              backgroundColor:
                meta.status === 'confirmed'
                  ? 'var(--accent-emerald-soft)'
                  : meta.status === 'declined'
                    ? 'var(--bg-subtle)'
                    : 'var(--brand-soft)',
              color:
                meta.status === 'confirmed'
                  ? 'var(--accent-emerald)'
                  : meta.status === 'declined'
                    ? 'var(--text-muted)'
                    : 'var(--brand-soft-fg)',
            }}
          >
            {meta.status} ({confirmed.length} confirmed)
          </span>
        </div>

        <div className="space-y-1 text-[11px]">
          <p className="font-semibold text-[var(--text-primary)]">{meta.locationLabel}</p>
          <p className="text-[var(--text-secondary)] inline-flex items-center gap-1.5">
            <CalendarClock className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-hidden="true" />
            <span>
              {formattedTime} · {meta.deliveryMethod.replace('_', ' ')}
            </span>
          </p>
          {meta.notes ? <p className="text-[var(--text-muted)]">{meta.notes}</p> : null}
        </div>

        {meta.status === 'open' && onCardAction ? (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {!alreadyConfirmed ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => onCardAction(messageId, 'confirm')}
                className="bv-btn bv-btn-primary text-[11px] py-1 px-2.5"
              >
                <Check className="w-3 h-3" aria-hidden="true" />
                <span>Confirm Meetup</span>
              </button>
            ) : (
              <span className="text-[11px] text-[var(--accent-emerald)] font-semibold">
                You confirmed
              </span>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => onCardAction(messageId, 'decline')}
              className="bv-btn bv-btn-ghost text-[11px] py-1 px-2 text-[var(--accent-rose)]"
            >
              Decline
            </button>
          </div>
        ) : null}
      </div>
    );
  }

  if (cardType === 'quick_list_card') {
    const meta = metadataJson as unknown as QuickListCardPayload;
    return (
      <div
        data-testid="comms-card-quick-list"
        className="rounded-xl border border-[var(--brand-primary)]/30 bg-[var(--bg-surface)] p-3 text-xs space-y-2"
      >
        <div className="flex items-center gap-1.5 font-bold text-[var(--brand-primary)]">
          <Zap className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Inline Quick-Listed</span>
        </div>
        <div className="space-y-1.5">
          {(meta.items ?? []).map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-2 rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1.5"
            >
              <div className="min-w-0">
                <p className="font-semibold text-[var(--text-primary)] truncate">{item.name}</p>
                <p className="text-[10px] text-[var(--text-muted)]">
                  {item.intent.replace('_', ' ')} · {item.category}
                </p>
              </div>
              {onOpenItem ? (
                <button
                  type="button"
                  onClick={() => onOpenItem(item.id)}
                  className="bv-btn bv-btn-secondary text-[10px] py-1 px-2 shrink-0"
                >
                  View
                </button>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (cardType === 'ai_mediator_card') {
    const meta = metadataJson as unknown as AiMediatorCardPayload;
    const suggestions = Array.isArray(meta.suggestions) ? meta.suggestions : [];
    if (suggestions.length === 0) return null;
    return (
      <div
        data-testid="comms-card-ai-mediator"
        className="rounded-xl border border-[var(--accent-indigo)]/25 bg-[var(--bg-surface)]/80 p-2.5 text-[11px] space-y-1.5 mt-1.5"
      >
        <div className="flex items-center gap-1 font-bold text-[var(--accent-indigo)]">
          <Bot className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Suggested Next Steps</span>
        </div>
        <ul className="list-disc pl-4 space-y-0.5 text-[var(--text-secondary)]">
          {suggestions.map((s, idx) => (
            <li key={idx}>{s}</li>
          ))}
        </ul>
      </div>
    );
  }

  if (cardType === 'missing_hop_card') {
    const meta = metadataJson as unknown as MissingHopCardPayload;
    const effectiveItemId = selectedFillItemId || myAvailableItems[0]?.id || '';
    return (
      <div
        data-testid="comms-card-missing-hop"
        className="rounded-xl border border-[var(--accent-indigo)]/35 bg-[var(--bg-surface)] p-3 text-xs space-y-2 shadow-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-bold text-[var(--accent-indigo)]">
            <Repeat className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Missing-Hop 3-Way Callout</span>
          </span>
          <span
            className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
            style={{
              backgroundColor:
                meta.status === 'filled' ? 'var(--accent-emerald-soft)' : 'var(--accent-amber-soft)',
              color: meta.status === 'filled' ? 'var(--accent-emerald)' : 'var(--accent-amber)',
            }}
          >
            {meta.status === 'filled' ? 'Filled' : 'Hop Needed'}
          </span>
        </div>

        <div className="rounded-lg bg-[var(--bg-subtle)] p-2 space-y-1 text-[11px]">
          <p className="text-[var(--text-secondary)]">
            <strong className="text-[var(--text-primary)]">{meta.offeringUserName}</strong> offers{' '}
            <strong className="text-[var(--text-primary)]">{meta.offeringItemName}</strong>
          </p>
          <p className="text-[var(--text-secondary)]">
            Looking for: <strong className="text-[var(--brand-primary)]">{meta.neededDescription}</strong>{' '}
            <span className="text-[var(--text-muted)]">({meta.neededCategory})</span>
          </p>
        </div>

        {meta.status === 'filled' ? (
          <p className="text-[11px] font-semibold text-[var(--accent-emerald)]">
            Filled by {meta.filledByUserName} with &ldquo;{meta.filledByItemName}&rdquo;
          </p>
        ) : onCardAction ? (
          myAvailableItems.length > 0 ? (
            <div className="flex flex-col sm:flex-row gap-1.5 pt-0.5">
              <select
                value={effectiveItemId}
                onChange={(e) => setSelectedFillItemId(e.target.value)}
                aria-label="Select item to fill missing hop"
                className="bv-select text-[11px] flex-1"
              >
                {myAvailableItems.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.name} ({it.category})
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busy || !effectiveItemId}
                onClick={() => onCardAction(messageId, 'fill', effectiveItemId)}
                className="bv-btn bv-btn-primary text-[11px] py-1 px-2.5 shrink-0"
              >
                <PackagePlus className="w-3 h-3" aria-hidden="true" />
                <span>Fill Hop</span>
              </button>
            </div>
          ) : (
            <p className="text-[11px] text-[var(--text-muted)]">
              List an available item (or use Quick-List Inline) to step in and fill this hop.
            </p>
          )
        ) : null}
      </div>
    );
  }

  if (cardType === 'item_context_card') {
    const meta = metadataJson as unknown as ItemContextCardPayload;
    return (
      <div
        data-testid="comms-card-item-context"
        className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 text-xs flex items-center justify-between gap-2.5"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {meta.imageUrl ? (
            <img
              src={meta.imageUrl}
              alt={meta.name}
              className="w-10 h-10 rounded-lg object-cover shrink-0 border border-[var(--border-default)]"
            />
          ) : null}
          <div className="min-w-0">
            <p className="font-bold text-[var(--text-primary)] truncate">{meta.name}</p>
            <p className="text-[10px] text-[var(--text-muted)] truncate">
              {meta.intent.replace('_', ' ')} · {meta.category}
              {meta.ownerName ? ` · ${meta.ownerName}` : ''}
            </p>
          </div>
        </div>
        {onOpenItem ? (
          <button
            type="button"
            onClick={() => onOpenItem(meta.itemId)}
            className="bv-btn bv-btn-secondary text-[11px] py-1 px-2 shrink-0"
          >
            View
          </button>
        ) : null}
      </div>
    );
  }

  return null;
}
