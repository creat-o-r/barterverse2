import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  Ban,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Flag,
  Globe,
  Loader2,
  Mail,
  MapPin,
  MessageCircle,
  Pencil,
  Share2,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import { ITEM_CONDITIONS, type ItemCondition } from '../../core/domain/types';
import { CommsThread } from '../components/CommsThread';
import { ListingImagePicker } from '../components/ListingImagePicker';
import { ModalDialog } from '../components/ModalDialog';
import { TrustBadge } from '../components/TrustBadge';
import { api, type ItemDTO, type UserProfileDTO } from '../lib/api';
import { intentBadge } from './DiscoverView';

interface ItemDetailModalProps {
  item: ItemDTO | null;
  onClose: () => void;
  user: UserProfileDTO | null;
  experimentsMode?: boolean;
  onFindMatches: (item: ItemDTO) => void;
  onRefineInQuickList?: (item: ItemDTO) => void;
  onProposeTradeSuccess: () => void;
  onItemUpdated?: (item: ItemDTO) => void;
  onItemDeleted: () => void;
  onRequireAuth?: () => void;
  onMessageTrader?: (targetUserId: string, contextItemId?: string) => void;
  onOpenTrade?: (tradeOfferId: string) => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

export function ItemDetailModal({
  item,
  onClose,
  user,
  experimentsMode = false,
  onFindMatches,
  onRefineInQuickList,
  onProposeTradeSuccess,
  onItemUpdated,
  onItemDeleted,
  onRequireAuth,
  onMessageTrader,
  onOpenTrade,
  onNotify,
}: ItemDetailModalProps) {
  const [copied, setCopied] = useState(false);
  const [showShareFallback, setShowShareFallback] = useState(false);
  const [showReportForm, setShowReportForm] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [proposeMyItemId, setProposeMyItemId] = useState('');
  const [proposeNotes, setProposeNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);
  const [savingImages, setSavingImages] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editCondition, setEditCondition] = useState<ItemCondition>('good');
  const [editDescription, setEditDescription] = useState('');
  const [editDesiredSummary, setEditDesiredSummary] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [autoFilling, setAutoFilling] = useState(false);

  useEffect(() => {
    setActivePhotoIdx(0);
    setEditing(false);
  }, [item?.id]);

  const isOwn = Boolean(user && item && user.id === item.ownerId);

  const myItemsQuery = useQuery({
    queryKey: ['my-available-items', user?.id],
    queryFn: () =>
      api.listItems({
        ownerId: user?.id,
        status: 'available',
        limit: 50,
      }),
    enabled: Boolean(user && item && !isOwn),
  });

  if (!item) {
    return (
      <ModalDialog open={false} onClose={onClose} title="Item">
        <div />
      </ModalDialog>
    );
  }

  const badge = intentBadge(item.intent);
  const shareUrl = `${window.location.origin}/items/${encodeURIComponent(item.id)}`;
  const shareText = `${item.name} on BarterVerse v2 — ${item.intent.replace('_', ' ')}`;

  async function handleShare() {
    if (navigator.share) {
      try {
        await navigator.share({
          title: item?.name ?? 'BarterVerse Listing',
          text: shareText,
          url: shareUrl,
        });
        return;
      } catch {
        // User cancelled or share unsupported — fall through to universal share sheet
      }
    }
    setShowShareFallback((s) => !s);
  }

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      onNotify('success', 'Link copied', shareUrl);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify('error', 'Clipboard unavailable', shareUrl);
    }
  }

  async function handleProposeDirectTrade() {
    if (!user || !item) return;
    const myItems = myItemsQuery.data?.items ?? [];
    const selectedId = proposeMyItemId || myItems[0]?.id;

    setBusy(true);
    try {
      if (item.intent === 'offer_gift') {
        await api.createTrade({
          title: `Gift Claim: ${item.name}`,
          notes: proposeNotes.trim() || `Requesting ${item.name} via Gift It Forward.`,
          cycleDepth: 2,
          legs: [
            {
              fromUserId: item.ownerId,
              toUserId: user.id,
              itemId: item.id,
            },
          ],
        });
      } else {
        if (!selectedId) {
          onNotify('error', 'Select one of your items', 'Create an available item first to propose a swap.');
          return;
        }
        await api.createTrade({
          title: `Swap: ${item.name}`,
          notes: proposeNotes.trim(),
          cycleDepth: 2,
          legs: [
            {
              fromUserId: user.id,
              toUserId: item.ownerId,
              itemId: selectedId,
              wantItemId: item.id,
            },
            {
              fromUserId: item.ownerId,
              toUserId: user.id,
              itemId: item.id,
              wantItemId: selectedId,
            },
          ],
        });
      }
      onNotify('success', 'Trade proposal sent!', `Check Trades & Chat to coordinate with ${item.ownerName}.`);
      onProposeTradeSuccess();
      onClose();
    } catch (err) {
      onNotify('error', 'Could not propose trade', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!item) return;
    setBusy(true);
    try {
      await api.deleteItem(item.id);
      onNotify('success', 'Listing removed', item.name);
      onItemDeleted();
      onClose();
    } catch (err) {
      onNotify('error', 'Delete failed', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleBlockOwner() {
    if (!item) return;
    setBusy(true);
    try {
      await api.blockUser(item.ownerId, 'Blocked from item detail');
      onNotify('info', `Blocked ${item.ownerName}`, 'Their items are now hidden from your matches.');
      onItemDeleted();
      onClose();
    } catch (err) {
      onNotify('error', 'Block failed', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!item || !reportReason.trim()) return;
    setBusy(true);
    try {
      await api.createReport({
        targetType: 'item',
        targetId: item.id,
        reason: reportReason.trim(),
        severity: 'medium',
      });
      onNotify('success', 'Report submitted', 'Moderators will review this listing.');
      setShowReportForm(false);
      setReportReason('');
    } catch (err) {
      onNotify('error', 'Report failed', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleOwnerImagesChange(nextUrls: string[]) {
    if (!item) return;
    setSavingImages(true);
    try {
      const res = await api.updateItem(item.id, { imageUrls: nextUrls });
      setActivePhotoIdx((prev) =>
        nextUrls.length === 0 ? 0 : Math.min(prev, nextUrls.length - 1)
      );
      onItemUpdated?.(res.item);
      onNotify('success', 'Listing photos updated');
    } catch (err) {
      onNotify('error', 'Could not save photos', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingImages(false);
    }
  }

  function startEditing() {
    if (!item) return;
    setEditName(item.name);
    setEditCategory(item.category);
    setEditCondition(item.condition);
    setEditDescription(item.description);
    setEditDesiredSummary(item.desiredSummary ?? '');
    setEditing(true);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!item) return;
    setSavingEdit(true);
    try {
      const res = await api.updateItem(item.id, {
        name: editName.trim(),
        category: editCategory.trim(),
        ...(item.itemKind === 'physical' ? { condition: editCondition } : {}),
        description: editDescription.trim(),
        ...(item.intent === 'offer_trade'
          ? { desiredSummary: editDesiredSummary.trim() || null }
          : {}),
      });
      onItemUpdated?.(res.item);
      setEditing(false);
      onNotify('success', 'Listing updated', res.item.name);
    } catch (err) {
      onNotify('error', 'Failed to update listing', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleAutoFillFromPhoto() {
    if (!item || item.imageUrls.length === 0 || autoFilling) return;
    setAutoFilling(true);
    try {
      const res = await api.parseQuickList('', [], {
        images: item.imageUrls.map((url) => ({ url })),
      });
      const first = res.extractedItems?.[0];
      if (!first) {
        onNotify('info', 'Could not extract details from photo');
        return;
      }
      setEditName(first.name);
      setEditCategory(first.category);
      setEditDescription(first.description);
      if (item.itemKind === 'physical') {
        setEditCondition(first.condition);
      }
      onNotify('success', 'Filled listing details from photo', first.name);
    } catch (err) {
      onNotify(
        'error',
        'Auto-fill from photo failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setAutoFilling(false);
    }
  }

  const safePhotoIdx =
    item.imageUrls.length === 0 ? 0 : Math.min(activePhotoIdx, item.imageUrls.length - 1);
  const specEntries = Object.entries(item.specifications ?? {});
  const myOfferables = (myItemsQuery.data?.items ?? []).filter((i) => i.id !== item.id);
  const selectedMineId = proposeMyItemId || myOfferables[0]?.id || '';

  return (
    <ModalDialog
      open={Boolean(item)}
      onClose={onClose}
      title={item.name}
      subtitle={`${item.category} · ${item.itemKind}`}
      size="lg"
      headerActions={
        <button type="button" onClick={handleShare} className="bv-btn bv-btn-secondary text-xs py-1.5">
          <Share2 className="w-3.5 h-3.5" />
          <span>Share</span>
        </button>
      }
    >
      <div className="space-y-5">
        {showShareFallback ? (
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[var(--text-primary)]">
                Share this listing
              </span>
              <button
                type="button"
                onClick={handleCopyLink}
                className="bv-btn bv-btn-primary text-xs py-1 px-2.5"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy Link'}</span>
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <a
                href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`}
                target="_blank"
                rel="noreferrer"
                className="bv-btn bv-btn-secondary text-xs py-1.5 no-underline"
              >
                Share on X
              </a>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(`${shareText} ${shareUrl}`)}`}
                target="_blank"
                rel="noreferrer"
                className="bv-btn bv-btn-secondary text-xs py-1.5 no-underline"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                WhatsApp
              </a>
              <a
                href={`mailto:?subject=${encodeURIComponent(item.name)}&body=${encodeURIComponent(`${shareText}\n\n${shareUrl}`)}`}
                className="bv-btn bv-btn-secondary text-xs py-1.5 no-underline"
              >
                <Mail className="w-3.5 h-3.5" />
                Email
              </a>
            </div>
          </div>
        ) : null}

        {item.imageUrls.length > 0 ? (
          <div className="space-y-2" data-testid="item-detail-gallery">
            <div className="relative aspect-[16/10] max-h-80 w-full overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]">
              <img
                src={item.imageUrls[safePhotoIdx]}
                alt={`${item.name} photo ${safePhotoIdx + 1}`}
                className="w-full h-full object-contain"
              />
              {item.imageUrls.length > 1 ? (
                <>
                  <span
                    data-testid="item-detail-photo-counter"
                    className="absolute bottom-2.5 right-2.5 rounded-full bg-black/70 text-white px-2.5 py-0.5 text-[11px] font-semibold"
                  >
                    {safePhotoIdx + 1} / {item.imageUrls.length}
                  </span>
                  <button
                    type="button"
                    aria-label="Previous photo"
                    onClick={() =>
                      setActivePhotoIdx(
                        (safePhotoIdx - 1 + item.imageUrls.length) % item.imageUrls.length
                      )
                    }
                    className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/60 text-white hover:bg-black/80 p-1.5 border-0 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next photo"
                    onClick={() => setActivePhotoIdx((safePhotoIdx + 1) % item.imageUrls.length)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/60 text-white hover:bg-black/80 p-1.5 border-0 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </>
              ) : null}
            </div>

            {item.imageUrls.length > 1 ? (
              <div className="flex flex-wrap gap-2">
                {item.imageUrls.map((url, idx) => (
                  <button
                    key={`${url}-${idx}`}
                    type="button"
                    aria-label={`View photo ${idx + 1}`}
                    aria-pressed={idx === safePhotoIdx}
                    onClick={() => setActivePhotoIdx(idx)}
                    className={`rounded-lg overflow-hidden border-2 p-0 cursor-pointer bg-[var(--bg-subtle)] transition-opacity ${
                      idx === safePhotoIdx
                        ? 'border-[var(--brand-primary)] opacity-100'
                        : 'border-transparent opacity-70 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={url}
                      alt=""
                      className="w-14 h-14 object-cover block"
                    />
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {isOwn ? (
          <div className="bv-card p-3.5 bg-[var(--bg-subtle)]/35">
            <ListingImagePicker
              compact
              label="Manage Photos"
              images={item.imageUrls}
              disabled={savingImages}
              onChange={handleOwnerImagesChange}
              onNotify={onNotify}
              testIdPrefix="item-detail"
            />
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold"
            style={{ backgroundColor: badge.bg, color: badge.fg }}
          >
            {badge.label}
          </span>
          <span className="rounded-full px-2.5 py-1 text-xs font-medium bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
            Flexibility: {item.flexibility}
          </span>
          <span className="rounded-full px-2.5 py-1 text-xs font-medium bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
            Condition: {item.condition.replace('_', ' ')}
          </span>
          <span className="rounded-full px-2.5 py-1 text-xs font-medium bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
            Status: {item.status}
          </span>
        </div>

        <p className="text-sm leading-relaxed text-[var(--text-primary)] whitespace-pre-line">
          {item.description}
        </p>

        {specEntries.length > 0 ? (
          <div className="bv-card p-3.5 space-y-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Specifications
            </h2>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 text-xs">
              {specEntries.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-2 border-b border-[var(--border-default)] pb-1">
                  <dt className="text-[var(--text-muted)]">{k}</dt>
                  <dd className="font-semibold text-[var(--text-primary)]">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        ) : null}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="bv-card p-3.5 space-y-1.5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Logistics
            </h2>
            <p className="text-[var(--text-primary)] inline-flex items-center gap-1.5">
              {item.itemKind === 'digital' ? (
                <>
                  <Globe className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                  <span>Remote / Digital delivery</span>
                </>
              ) : (
                <>
                  <MapPin className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                  <span>{item.displayArea || 'Flexible location'}</span>
                </>
              )}
            </p>
            <p className="text-[var(--text-secondary)]">
              Methods: {item.deliveryMethods.map((m) => m.replace('_', ' ')).join(', ')}
            </p>
            {item.logisticsNotes ? (
              <p className="text-[var(--text-muted)]">{item.logisticsNotes}</p>
            ) : null}
          </div>

          <div className="bv-card p-3.5 space-y-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Trader
            </h2>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-[var(--text-primary)]">{item.ownerName}</span>
              <TrustBadge
                tradesCompleted={item.ownerTradesCompleted}
                ratingAvg={item.ownerRatingAvg}
              />
            </div>
            {user && !isOwn ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {experimentsMode && onMessageTrader ? (
                  <button
                    type="button"
                    data-testid="item-detail-message-trader"
                    onClick={() => onMessageTrader(item.ownerId, item.id)}
                    className="bv-btn bv-btn-primary text-xs py-1 px-2.5"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>Message Trader</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setShowReportForm((s) => !s)}
                  className="bv-btn bv-btn-ghost text-xs py-1 px-2"
                >
                  <Flag className="w-3.5 h-3.5" />
                  Report
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleBlockOwner}
                  className="bv-btn bv-btn-ghost text-xs py-1 px-2 text-[var(--accent-rose)]"
                >
                  <Ban className="w-3.5 h-3.5" />
                  Block User
                </button>
              </div>
            ) : null}
          </div>
        </div>

        {item.desiredSummary || (item.linkedReturnWants && item.linkedReturnWants.length > 0) ? (
          <div className="bv-card p-3.5 space-y-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Wanted in Return
            </h2>
            {item.desiredSummary ? (
              <p className="text-xs text-[var(--text-primary)]">{item.desiredSummary}</p>
            ) : null}
            {item.linkedReturnWants && item.linkedReturnWants.length > 0 ? (
              <ul className="space-y-1 text-xs text-[var(--text-secondary)]">
                {item.linkedReturnWants.map((w) => (
                  <li key={w.id} className="flex items-center justify-between">
                    <span className="font-semibold text-[var(--text-primary)]">{w.name}</span>
                    <span>{w.category}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        {/* Embedded Public Listing Q&A (Experiments UI) */}
        {experimentsMode ? (
          <div
            data-testid="item-qa-section"
            className="bv-card p-3.5 space-y-2.5 bg-[var(--bg-subtle)]/25"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] inline-flex items-center gap-1.5">
                <MessageCircle className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                <span>Public Questions &amp; Answers</span>
              </h2>
              {!isOwn && onMessageTrader && user ? (
                <button
                  type="button"
                  onClick={() => onMessageTrader(item.ownerId, item.id)}
                  className="bv-btn bv-btn-ghost text-[11px] py-0.5 px-2 text-[var(--brand-primary)]"
                >
                  Move to Private DM
                </button>
              ) : null}
            </div>
            <CommsThread
              scope="item"
              entityId={item.id}
              user={user}
              compact
              onRequireAuth={() => {
                onClose();
                onRequireAuth?.();
              }}
              onOpenTrade={onOpenTrade}
              onNotify={onNotify}
            />
          </div>
        ) : null}

        {showReportForm ? (
          <form onSubmit={handleSubmitReport} className="bv-card p-3.5 space-y-2.5">
            <label htmlFor="report-reason" className="block text-xs font-semibold text-[var(--text-primary)]">
              Why are you reporting this listing?
            </label>
            <textarea
              id="report-reason"
              rows={2}
              required
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Prohibited item, counterfeit claim, misleading condition…"
              className="bv-textarea text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowReportForm(false)}
                className="bv-btn bv-btn-secondary text-xs"
              >
                Cancel
              </button>
              <button type="submit" disabled={busy} className="bv-btn bv-btn-danger text-xs">
                Submit Report
              </button>
            </div>
          </form>
        ) : null}

        {experimentsMode && isOwn && editing ? (
          <form
            onSubmit={handleSaveEdit}
            data-testid="item-detail-edit-form"
            className="bv-card p-3.5 bg-[var(--bg-subtle)]/35 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Edit Listing Details
              </h2>
              {item.imageUrls.length > 0 ? (
                <button
                  type="button"
                  data-testid="item-detail-autofill-photo"
                  disabled={autoFilling || savingEdit}
                  onClick={() => void handleAutoFillFromPhoto()}
                  className="bv-btn bv-btn-secondary text-xs py-1 px-2.5"
                >
                  {autoFilling ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      <span>Analyzing photo…</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                      <span>Auto-fill from photo</span>
                    </>
                  )}
                </button>
              ) : null}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="sm:col-span-2">
                <label
                  htmlFor="detail-edit-name"
                  className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                >
                  Title
                </label>
                <input
                  id="detail-edit-name"
                  required
                  minLength={2}
                  maxLength={180}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="bv-input text-xs"
                />
              </div>
              <div>
                <label
                  htmlFor="detail-edit-category"
                  className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                >
                  Category
                </label>
                <input
                  id="detail-edit-category"
                  required
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="bv-input text-xs"
                />
              </div>
              {item.itemKind === 'physical' ? (
                <div>
                  <label
                    htmlFor="detail-edit-condition"
                    className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                  >
                    Condition
                  </label>
                  <select
                    id="detail-edit-condition"
                    value={editCondition}
                    onChange={(e) => setEditCondition(e.target.value as ItemCondition)}
                    className="bv-select text-xs"
                  >
                    {ITEM_CONDITIONS.map((c) => (
                      <option key={c} value={c}>
                        {c.replace('_', ' ')}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              <div className="sm:col-span-2">
                <label
                  htmlFor="detail-edit-desc"
                  className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                >
                  Description
                </label>
                <textarea
                  id="detail-edit-desc"
                  rows={3}
                  required
                  minLength={3}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="bv-textarea text-xs"
                />
              </div>
              {item.intent === 'offer_trade' ? (
                <div className="sm:col-span-2">
                  <label
                    htmlFor="detail-edit-desired"
                    className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                  >
                    Return Preference Summary
                  </label>
                  <input
                    id="detail-edit-desired"
                    type="text"
                    value={editDesiredSummary}
                    onChange={(e) => setEditDesiredSummary(e.target.value)}
                    placeholder="e.g. Gravel bike or studio monitors"
                    className="bv-input text-xs"
                  />
                </div>
              ) : null}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="bv-btn bv-btn-secondary text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                data-testid="item-detail-save-edit"
                className="bv-btn bv-btn-primary text-xs"
              >
                {savingEdit ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </form>
        ) : null}

        {/* Actions */}
        {isOwn ? (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-default)]">
            <button
              type="button"
              disabled={busy}
              onClick={handleDelete}
              className="bv-btn bv-btn-danger text-xs"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Listing
            </button>
            <div className="flex flex-wrap items-center gap-2">
              {experimentsMode && !editing ? (
                <button
                  type="button"
                  data-testid="item-detail-edit-button"
                  onClick={startEditing}
                  className="bv-btn bv-btn-secondary text-xs"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit Details</span>
                </button>
              ) : null}
              {onRefineInQuickList ? (
                <button
                  type="button"
                  onClick={() => {
                    onRefineInQuickList(item);
                    onClose();
                  }}
                  className="bv-btn bv-btn-secondary text-xs"
                >
                  <Zap className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                  Refine in Quick-List
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  onFindMatches(item);
                  onClose();
                }}
                className="bv-btn bv-btn-primary text-xs"
              >
                <Sparkles className="w-4 h-4" />
                Explore Matches &amp; 3-Way Cycles
              </button>
            </div>
          </div>
        ) : user && item.status === 'available' ? (
          <div className="bv-card p-4 space-y-3 bg-[var(--bg-subtle)]/40">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              {item.intent === 'offer_gift' ? 'Request This Gift' : 'Propose Direct Swap'}
            </h2>
            {item.intent !== 'offer_gift' ? (
              <div>
                <label
                  htmlFor="propose-my-item"
                  className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
                >
                  Offer one of your available items
                </label>
                <select
                  id="propose-my-item"
                  value={selectedMineId}
                  onChange={(e) => setProposeMyItemId(e.target.value)}
                  className="bv-select text-xs"
                >
                  {myOfferables.length === 0 ? (
                    <option value="">No available items yet — create one first</option>
                  ) : (
                    myOfferables.map((mine) => (
                      <option key={mine.id} value={mine.id}>
                        {mine.name} ({mine.category})
                      </option>
                    ))
                  )}
                </select>
              </div>
            ) : null}
            <div>
              <label
                htmlFor="propose-notes"
                className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
              >
                Message / pickup notes (optional)
              </label>
              <input
                id="propose-notes"
                type="text"
                value={proposeNotes}
                onChange={(e) => setProposeNotes(e.target.value)}
                placeholder="Can meet downtown Saturday morning or ship via courier."
                className="bv-input text-xs"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy || (item.intent !== 'offer_gift' && myOfferables.length === 0)}
                onClick={handleProposeDirectTrade}
                className="bv-btn bv-btn-primary text-xs"
              >
                <ArrowLeftRight className="w-4 h-4" />
                <span>{busy ? 'Sending…' : item.intent === 'offer_gift' ? 'Claim Gift' : 'Send Trade Proposal'}</span>
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </ModalDialog>
  );
}
