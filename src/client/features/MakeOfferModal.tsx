import { ExternalLink, Globe, MapPin, Package } from 'lucide-react';
import { MakeOfferComposer } from '../components/MakeOfferComposer';
import { ModalDialog } from '../components/ModalDialog';
import { TrustBadge } from '../components/TrustBadge';
import type { ItemDTO, UserProfileDTO } from '../lib/api';
import { intentBadge } from './DiscoverView';

export interface MakeOfferModalProps {
  item: ItemDTO | null;
  user: UserProfileDTO | null;
  onClose: () => void;
  onViewDetails: (item: ItemDTO) => void;
  onOfferSuccess: (createdTradeId?: string) => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

export function MakeOfferModal({
  item,
  user,
  onClose,
  onViewDetails,
  onOfferSuccess,
  onNotify,
}: MakeOfferModalProps) {
  if (!item || !user) {
    return (
      <ModalDialog open={false} onClose={onClose} title="Make a Proposal" size="lg">
        <div />
      </ModalDialog>
    );
  }

  const badge = intentBadge(item.intent);
  const title =
    item.intent === 'offer_gift'
      ? 'Request This Gift'
      : item.listingScope === 'general'
        ? 'Send Partial Proposal'
        : item.intent === 'want'
          ? 'Propose for This Want'
          : 'Make a Proposal';
  const subtitle =
    item.intent === 'offer_gift'
      ? `Send a pickup note to ${item.ownerName}.`
      : `Pick one of your existing offers or create a new offer to propose to ${item.ownerName}.`;

  return (
    <ModalDialog
      open={Boolean(item && user)}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      size="lg"
    >
      <div className="space-y-4">
        <div
          data-testid="make-offer-target-summary"
          className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/55 p-3 flex flex-col sm:flex-row sm:items-center gap-3"
        >
          {item.imageUrls[0] ? (
            <img
              src={item.imageUrls[0]}
              alt=""
              className="w-16 h-16 rounded-lg object-cover border border-[var(--border-default)] shrink-0"
            />
          ) : (
            <div className="w-16 h-16 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] flex items-center justify-center text-[var(--text-muted)] shrink-0">
              <Package className="w-5 h-5" aria-hidden="true" />
            </div>
          )}

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold"
                style={{ backgroundColor: badge.bg, color: badge.fg }}
              >
                {badge.label}
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">{item.category}</span>
            </div>
            <p className="text-sm font-bold text-[var(--text-primary)] truncate m-0">
              {item.name}
            </p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--text-secondary)]">
              <span className="font-semibold text-[var(--text-primary)]">{item.ownerName}</span>
              <TrustBadge
                tradesCompleted={item.ownerTradesCompleted}
                ratingAvg={item.ownerRatingAvg}
                compact
              />
              {item.itemKind === 'digital' ? (
                <span className="inline-flex items-center gap-1 text-[var(--brand-primary)]">
                  <Globe className="w-3 h-3" aria-hidden="true" />
                  Remote / Digital
                </span>
              ) : item.displayArea ? (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3 h-3" aria-hidden="true" />
                  {item.displayArea}
                </span>
              ) : null}
            </div>
            {item.desiredSummary ? (
              <p className="text-[11px] text-[var(--text-secondary)] line-clamp-1 m-0">
                <strong className="text-[var(--text-primary)]">Takes in return:</strong>{' '}
                {item.desiredSummary}
              </p>
            ) : null}
          </div>

          <button
            type="button"
            data-testid="make-offer-view-details"
            onClick={() => {
              onClose();
              onViewDetails(item);
            }}
            className="bv-btn bv-btn-secondary text-xs py-1.5 px-2.5 shrink-0 self-start sm:self-center"
          >
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            <span>View full listing</span>
          </button>
        </div>

        <MakeOfferComposer
          targetItem={item}
          user={user}
          idPrefix="browse-offer-"
          hideHeader
          onSuccess={(tradeId) => {
            onOfferSuccess(tradeId);
            onClose();
          }}
          onCancel={onClose}
          onNotify={onNotify}
        />
      </div>
    </ModalDialog>
  );
}
