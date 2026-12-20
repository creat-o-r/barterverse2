import { ExternalLink } from 'lucide-react';
import { MakeOfferComposer } from '../components/MakeOfferComposer';
import { ModalDialog } from '../components/ModalDialog';
import type { ItemDTO, UserProfileDTO } from '../lib/api';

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
      <ModalDialog open={false} onClose={onClose} title="Propose Swap" size="lg">
        <div />
      </ModalDialog>
    );
  }

  const title =
    item.intent === 'offer_gift'
      ? 'Request Free Gift'
      : item.listingScope === 'general'
        ? 'Send Partial Proposal'
        : item.intent === 'want'
          ? 'Propose for Want'
          : 'Propose Swap';
  const locText =
    item.itemKind === 'digital' ? 'Remote / Digital' : item.displayArea || null;
  const subtitle = `with ${item.ownerName}${locText ? ` · ${locText}` : ''}`;

  return (
    <ModalDialog
      open={Boolean(item && user)}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      size="lg"
      headerActions={
        <button
          type="button"
          data-testid="make-offer-view-details"
          onClick={() => {
            onClose();
            onViewDetails(item);
          }}
          className="bv-btn bv-btn-ghost text-xs py-1.5 px-2.5 shrink-0"
        >
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">View listing</span>
        </button>
      }
    >
      <MakeOfferComposer
        targetItem={item}
        user={user}
        idPrefix="browse-offer-"
        hideHeader
        showSwapStage
        onSuccess={(tradeId) => {
          onOfferSuccess(tradeId);
          onClose();
        }}
        onCancel={onClose}
        onNotify={onNotify}
      />
    </ModalDialog>
  );
}
