import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  Ban,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Flag,
  Globe,
  Layers,
  Mail,
  MapPin,
  MessageCircle,
  Pencil,
  Plus,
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
  onSelectItem?: (item: ItemDTO) => void;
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
  onSelectItem,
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
  const qc = useQueryClient();
  const [copied, setCopied] = useState(false);
  const [showShareFallback, setShowShareFallback] = useState(false);
  const [showReportForm, setShowReportForm] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [proposeMyItemId, setProposeMyItemId] = useState('');
  const [proposeNotes, setProposeNotes] = useState('');
  const [isPartialOffer, setIsPartialOffer] = useState(false);
  const [specifiedScope, setSpecifiedScope] = useState('');
  const [targetSubListingId, setTargetSubListingId] = useState('');
  const [showAddSubForm, setShowAddSubForm] = useState(false);
  const [subName, setSubName] = useState('');
  const [subDesc, setSubDesc] = useState('');
  const [savingSub, setSavingSub] = useState(false);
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

  useEffect(() => {
    setActivePhotoIdx(0);
    setEditing(false);
    setShowAddSubForm(false);
    setSubName('');
    setSubDesc('');
    setIsPartialOffer(item?.listingScope === 'general');
    setSpecifiedScope('');
    setTargetSubListingId('');
  }, [item?.id, item?.listingScope]);

  const detailQuery = useQuery({
    queryKey: ['item-detail', item?.id],
    queryFn: () => api.getItem(item!.id),
    enabled: Boolean(item?.id),
  });

  const detailItem = detailQuery.data?.item ?? item;
  const isOwn = Boolean(user && detailItem && user.id === detailItem.ownerId);

  const myItemsQuery = useQuery({
    queryKey: ['my-available-items', user?.id],
    queryFn: () =>
      api.listItems({
        ownerId: user?.id,
        status: 'available',
        limit: 50,
      }),
    enabled: Boolean(user && detailItem && !isOwn),
  });

  if (!detailItem) {
    return (
      <ModalDialog open={false} onClose={onClose} title="Item">
        <div />
      </ModalDialog>
    );
  }

  const badge = intentBadge(detailItem.intent);
  const shareUrl = `${window.location.origin}/items/${encodeURIComponent(detailItem.id)}`;
  const shareText = `${detailItem.name} on BarterVerse v2 — ${detailItem.intent.replace('_', ' ')}`;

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

  async function handleAddSubListing(e: React.FormEvent) {
    e.preventDefault();
    if (!detailItem || subName.trim().length < 2) return;
    setSavingSub(true);
    try {
      const res = await api.createSubListing(detailItem.id, {
        name: subName.trim(),
        category: detailItem.category,
        description: subDesc.trim() || undefined,
        specifications: {},
      });
      setSubName('');
      setSubDesc('');
      setShowAddSubForm(false);
      await qc.invalidateQueries({ queryKey: ['item-detail', detailItem.id] });
      await qc.invalidateQueries({ queryKey: ['items'] });
      onNotify('success', 'Sub-listing added', res.item.name);
    } catch (err) {
      onNotify('error', 'Failed to add sub-listing', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingSub(false);
    }
  }

  async function handleProposeDirectTrade() {
    if (!user || !detailItem) return;
    const myItems = myItemsQuery.data?.items ?? [];
    const selectedId = proposeMyItemId || myItems[0]?.id;
    const cleanScope = specifiedScope.trim() || null;
    const chosenSubId =
      detailItem.listingScope === 'general' && targetSubListingId ? targetSubListingId : null;
    const effectivePartial =
      detailItem.listingScope === 'general' ? !chosenSubId : isPartialOffer;

    setBusy(true);
    try {
      if (detailItem.intent === 'offer_gift') {
        await api.createTrade({
          title: chosenSubId
            ? `Gift Claim (Sub-listing): ${detailItem.name}`
            : `Gift Claim: ${detailItem.name}`,
          notes: proposeNotes.trim() || `Requesting ${detailItem.name} via Gift It Forward.`,
          proposalKind: effectivePartial ? 'partial' : 'full',
          cycleDepth: 2,
          legs: [
            {
              fromUserId: detailItem.ownerId,
              toUserId: user.id,
              itemId: detailItem.id,
              isPartial: effectivePartial,
              specifiedScope: effectivePartial ? cleanScope : null,
              subItemId: chosenSubId,
            },
          ],
        });
      } else if (detailItem.intent === 'want') {
        if (!selectedId) {
          onNotify('error', 'Select one of your items', 'Create an available item first to propose a swap.');
          return;
        }
        await api.createTrade({
          title: effectivePartial
            ? `Partial Offer for Want: ${detailItem.name}`
            : `Offer for Want: ${detailItem.name}`,
          notes: proposeNotes.trim(),
          proposalKind: effectivePartial || detailItem.listingScope === 'general' ? 'partial' : 'full',
          cycleDepth: 2,
          legs: [
            {
              fromUserId: user.id,
              toUserId: detailItem.ownerId,
              itemId: selectedId,
              wantItemId: chosenSubId ?? detailItem.id,
              isPartial: effectivePartial || detailItem.listingScope === 'general',
              specifiedScope: cleanScope,
            },
          ],
        });
      } else {
        if (!selectedId) {
          onNotify('error', 'Select one of your items', 'Create an available item first to propose a swap.');
          return;
        }
        const subNameLabel = detailItem.subListings?.find((s) => s.id === chosenSubId)?.name;
        await api.createTrade({
          title: chosenSubId
            ? `Swap: ${subNameLabel || detailItem.name}`
            : effectivePartial
              ? `Partial Swap: ${detailItem.name}`
              : `Swap: ${detailItem.name}`,
          notes: proposeNotes.trim(),
          proposalKind: effectivePartial ? 'partial' : 'full',
          cycleDepth: 2,
          legs: [
            {
              fromUserId: user.id,
              toUserId: detailItem.ownerId,
              itemId: selectedId,
              wantItemId: chosenSubId ?? detailItem.id,
              isPartial: isPartialOffer && detailItem.listingScope === 'specific',
              specifiedScope: isPartialOffer && detailItem.listingScope === 'specific' ? cleanScope : null,
            },
            {
              fromUserId: detailItem.ownerId,
              toUserId: user.id,
              itemId: detailItem.id,
              wantItemId: selectedId,
              isPartial: effectivePartial,
              specifiedScope: effectivePartial ? cleanScope : null,
              subItemId: chosenSubId,
            },
          ],
        });
      }
      onNotify('success', 'Trade proposal sent!', `Check Trades & Chat to coordinate with ${detailItem.ownerName}.`);
      onProposeTradeSuccess();
      onClose();
    } catch (err) {
      onNotify('error', 'Could not propose trade', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!detailItem) return;
    setBusy(true);
    try {
      await api.deleteItem(detailItem.id);
      onNotify('success', 'Listing removed', detailItem.name);
      onItemDeleted();
      onClose();
    } catch (err) {
      onNotify('error', 'Delete failed', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleBlockOwner() {
    if (!detailItem) return;
    setBusy(true);
    try {
      await api.blockUser(detailItem.ownerId, 'Blocked from item detail');
      onNotify('info', `Blocked ${detailItem.ownerName}`, 'Their items are now hidden from your matches.');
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
    if (!detailItem || !reportReason.trim()) return;
    setBusy(true);
    try {
      await api.createReport({
        targetType: 'item',
        targetId: detailItem.id,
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
    if (!detailItem) return;
    setSavingImages(true);
    try {
      const res = await api.updateItem(detailItem.id, { imageUrls: nextUrls });
      setActivePhotoIdx((prev) =>
        nextUrls.length === 0 ? 0 : Math.min(prev, nextUrls.length - 1)
      );
      onItemUpdated?.(res.item);
      await qc.invalidateQueries({ queryKey: ['item-detail', detailItem.id] });
      onNotify('success', 'Listing photos updated');
    } catch (err) {
      onNotify('error', 'Could not save photos', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingImages(false);
    }
  }

  function startEditing() {
    if (!detailItem) return;
    setEditName(detailItem.name);
    setEditCategory(detailItem.category);
    setEditCondition(detailItem.condition);
    setEditDescription(detailItem.description);
    setEditDesiredSummary(detailItem.desiredSummary ?? '');
    setEditing(true);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!detailItem) return;
    setSavingEdit(true);
    try {
      const res = await api.updateItem(detailItem.id, {
        name: editName.trim(),
        category: editCategory.trim(),
        ...(detailItem.itemKind === 'physical' ? { condition: editCondition } : {}),
        description: editDescription.trim(),
        ...(detailItem.intent === 'offer_trade'
          ? { desiredSummary: editDesiredSummary.trim() || null }
          : {}),
      });
      onItemUpdated?.(res.item);
      await qc.invalidateQueries({ queryKey: ['item-detail', detailItem.id] });
      setEditing(false);
      onNotify('success', 'Listing updated', res.item.name);
    } catch (err) {
      onNotify('error', 'Failed to update listing', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingEdit(false);
    }
  }

  const safePhotoIdx =
    detailItem.imageUrls.length === 0 ? 0 : Math.min(activePhotoIdx, detailItem.imageUrls.length - 1);
  const specEntries = Object.entries(detailItem.specifications ?? {});
  const myOfferables = (myItemsQuery.data?.items ?? []).filter((i) => i.id !== detailItem.id);
  const selectedMineId = proposeMyItemId || myOfferables[0]?.id || '';
  const availableSubListings = (detailItem.subListings ?? []).filter((s) => s.status === 'available');

  return (
    <ModalDialog
      open={Boolean(detailItem)}
      onClose={onClose}
      title={detailItem.name}
      subtitle={`${detailItem.category} · ${detailItem.itemKind}${detailItem.listingScope === 'general' ? ' · General Listing' : ''}`}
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
                href={`mailto:?subject=${encodeURIComponent(detailItem.name)}&body=${encodeURIComponent(`${shareText}\n\n${shareUrl}`)}`}
                className="bv-btn bv-btn-secondary text-xs py-1.5 no-underline"
              >
                <Mail className="w-3.5 h-3.5" />
                Email
              </a>
            </div>
          </div>
        ) : null}

        {detailItem.imageUrls.length > 0 ? (
          <div className="space-y-2" data-testid="item-detail-gallery">
            <div className="relative aspect-[16/10] max-h-80 w-full overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]">
              <img
                src={detailItem.imageUrls[safePhotoIdx]}
                alt={`${detailItem.name} photo ${safePhotoIdx + 1}`}
                className="w-full h-full object-contain"
              />
              {detailItem.imageUrls.length > 1 ? (
                <>
                  <span
                    data-testid="item-detail-photo-counter"
                    className="absolute bottom-2.5 right-2.5 rounded-full bg-black/70 text-white px-2.5 py-0.5 text-[11px] font-semibold"
                  >
                    {safePhotoIdx + 1} / {detailItem.imageUrls.length}
                  </span>
                  <button
                    type="button"
                    aria-label="Previous photo"
                    onClick={() =>
                      setActivePhotoIdx(
                        (safePhotoIdx - 1 + detailItem.imageUrls.length) % detailItem.imageUrls.length
                      )
                    }
                    className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/60 text-white hover:bg-black/80 p-1.5 border-0 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next photo"
                    onClick={() => setActivePhotoIdx((safePhotoIdx + 1) % detailItem.imageUrls.length)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/60 text-white hover:bg-black/80 p-1.5 border-0 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </>
              ) : null}
            </div>

            {detailItem.imageUrls.length > 1 ? (
              <div className="flex flex-wrap gap-2">
                {detailItem.imageUrls.map((url, idx) => (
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
              images={detailItem.imageUrls}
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
          {detailItem.listingScope === 'general' ? (
            <span
              data-testid="detail-scope-general"
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold"
              style={{
                backgroundColor: 'var(--accent-indigo-soft)',
                color: 'var(--accent-indigo)',
              }}
            >
              <Layers className="w-3.5 h-3.5" aria-hidden="true" />
              <span>General Listing</span>
            </span>
          ) : detailItem.parentItem ? (
            <button
              type="button"
              data-testid="detail-parent-link"
              onClick={() => onSelectItem?.(detailItem.parentItem!)}
              className="rounded-full px-2.5 py-1 text-xs font-semibold bg-[var(--accent-indigo-soft)] text-[var(--accent-indigo)] border-0 cursor-pointer hover:opacity-85"
            >
              Sub-listing of: {detailItem.parentItem.name}
            </button>
          ) : detailItem.parentItemName ? (
            <span className="rounded-full px-2.5 py-1 text-xs font-semibold bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
              Sub-listing of: {detailItem.parentItemName}
            </span>
          ) : null}
          <span className="rounded-full px-2.5 py-1 text-xs font-medium bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
            Flexibility: {detailItem.flexibility}
          </span>
          <span className="rounded-full px-2.5 py-1 text-xs font-medium bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
            Condition: {detailItem.condition.replace('_', ' ')}
          </span>
          <span className="rounded-full px-2.5 py-1 text-xs font-medium bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
            Status: {detailItem.status}
          </span>
        </div>

        <p className="text-sm leading-relaxed text-[var(--text-primary)] whitespace-pre-line">
          {detailItem.description}
        </p>

        {/* Specified Sub-Listings section for General Listings */}
        {detailItem.listingScope === 'general' ? (
          <div className="bv-card p-3.5 space-y-3" data-testid="detail-sub-listings-section">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Specified Sub-Listings ({detailItem.subListings?.length ?? 0})
                </h2>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Individual items or portions broken out from this general listing.
                </p>
              </div>
              {isOwn ? (
                <button
                  type="button"
                  data-testid="add-sub-listing-toggle"
                  onClick={() => setShowAddSubForm((s) => !s)}
                  className="bv-btn bv-btn-secondary text-xs py-1 px-2.5"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add Sub-Listing</span>
                </button>
              ) : null}
            </div>

            {isOwn && showAddSubForm ? (
              <form
                onSubmit={handleAddSubListing}
                className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3 space-y-2"
              >
                <div>
                  <label
                    htmlFor="sub-listing-name"
                    className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                  >
                    Sub-Listing Title
                  </label>
                  <input
                    id="sub-listing-name"
                    required
                    minLength={2}
                    maxLength={180}
                    value={subName}
                    onChange={(e) => setSubName(e.target.value)}
                    placeholder="e.g. Godox SL60W LED Video Light"
                    className="bv-input text-xs"
                  />
                </div>
                <div>
                  <label
                    htmlFor="sub-listing-desc"
                    className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                  >
                    Description (optional)
                  </label>
                  <input
                    id="sub-listing-desc"
                    value={subDesc}
                    onChange={(e) => setSubDesc(e.target.value)}
                    placeholder="Includes Bowens reflector and power cord."
                    className="bv-input text-xs"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddSubForm(false)}
                    className="bv-btn bv-btn-secondary text-xs py-1"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingSub}
                    data-testid="save-sub-listing-btn"
                    className="bv-btn bv-btn-primary text-xs py-1"
                  >
                    {savingSub ? 'Adding…' : 'Save Sub-Listing'}
                  </button>
                </div>
              </form>
            ) : null}

            {detailItem.subListings && detailItem.subListings.length > 0 ? (
              <ul className="space-y-1.5">
                {detailItem.subListings.map((sub) => (
                  <li key={sub.id}>
                    <button
                      type="button"
                      onClick={() => onSelectItem?.(sub)}
                      className="w-full text-left rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 hover:bg-[var(--bg-subtle)] px-3 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors"
                    >
                      <div className="min-w-0">
                        <span className="block text-xs font-bold text-[var(--text-primary)] truncate">
                          {sub.name}
                        </span>
                        <span className="block text-[11px] text-[var(--text-secondary)] truncate">
                          {sub.description}
                        </span>
                      </div>
                      <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-default)] text-[var(--text-secondary)] shrink-0">
                        {sub.status}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[var(--text-muted)]">
                No specified sub-listings yet — traders can still propose a partial offer directly.
              </p>
            )}
          </div>
        ) : null}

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
              {detailItem.itemKind === 'digital' ? (
                <>
                  <Globe className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                  <span>Remote / Digital delivery</span>
                </>
              ) : (
                <>
                  <MapPin className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                  <span>{detailItem.displayArea || 'Flexible location'}</span>
                </>
              )}
            </p>
            <p className="text-[var(--text-secondary)]">
              Methods: {detailItem.deliveryMethods.map((m) => m.replace('_', ' ')).join(', ')}
            </p>
            {detailItem.logisticsNotes ? (
              <p className="text-[var(--text-muted)]">{detailItem.logisticsNotes}</p>
            ) : null}
          </div>

          <div className="bv-card p-3.5 space-y-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Trader
            </h2>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-[var(--text-primary)]">{detailItem.ownerName}</span>
              <TrustBadge
                tradesCompleted={detailItem.ownerTradesCompleted}
                ratingAvg={detailItem.ownerRatingAvg}
              />
            </div>
            {user && !isOwn ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {experimentsMode && onMessageTrader ? (
                  <button
                    type="button"
                    data-testid="item-detail-message-trader"
                    onClick={() => onMessageTrader(detailItem.ownerId, detailItem.id)}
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

        {detailItem.desiredSummary || (detailItem.linkedReturnWants && detailItem.linkedReturnWants.length > 0) ? (
          <div className="bv-card p-3.5 space-y-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Wanted in Return
            </h2>
            {detailItem.desiredSummary ? (
              <p className="text-xs text-[var(--text-primary)]">{detailItem.desiredSummary}</p>
            ) : null}
            {detailItem.linkedReturnWants && detailItem.linkedReturnWants.length > 0 ? (
              <ul className="space-y-1 text-xs text-[var(--text-secondary)]">
                {detailItem.linkedReturnWants.map((w) => (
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
                  onClick={() => onMessageTrader(detailItem.ownerId, detailItem.id)}
                  className="bv-btn bv-btn-ghost text-[11px] py-0.5 px-2 text-[var(--brand-primary)]"
                >
                  Move to Private DM
                </button>
              ) : null}
            </div>
            <CommsThread
              scope="item"
              entityId={detailItem.id}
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
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Edit Listing Details
              </h2>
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
              {detailItem.itemKind === 'physical' ? (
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
              {detailItem.intent === 'offer_trade' ? (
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
                    onRefineInQuickList(detailItem);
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
                  onFindMatches(detailItem);
                  onClose();
                }}
                className="bv-btn bv-btn-primary text-xs"
              >
                <Sparkles className="w-4 h-4" />
                Explore Matches &amp; 3-Way Cycles
              </button>
            </div>
          </div>
        ) : user && detailItem.status === 'available' ? (
          <div className="bv-card p-4 space-y-3 bg-[var(--bg-subtle)]/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                {detailItem.intent === 'offer_gift'
                  ? 'Request This Gift'
                  : detailItem.listingScope === 'general'
                    ? 'Propose Partial / Sub-Offer'
                    : detailItem.intent === 'want'
                      ? 'Offer a Match for This Want'
                      : 'Propose Direct Swap'}
              </h2>
              {detailItem.listingScope === 'general' ? (
                <span className="text-[11px] font-medium text-[var(--accent-indigo)]">
                  General listing stays open for other partial offers
                </span>
              ) : null}
            </div>

            {detailItem.listingScope === 'general' && availableSubListings.length > 0 ? (
              <div>
                <label
                  htmlFor="propose-target-sub"
                  className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
                >
                  Target Portion / Specified Sub-Listing
                </label>
                <select
                  id="propose-target-sub"
                  value={targetSubListingId}
                  onChange={(e) => setTargetSubListingId(e.target.value)}
                  className="bv-select text-xs"
                >
                  <option value="">Partial offer on general listing (specify below)</option>
                  {availableSubListings.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      Specified sub-listing: {sub.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}

            {detailItem.listingScope === 'specific' ? (
              <div className="flex items-center gap-2">
                <input
                  id="partial-offer-toggle"
                  data-testid="partial-offer-toggle"
                  type="checkbox"
                  checked={isPartialOffer}
                  onChange={(e) => setIsPartialOffer(e.target.checked)}
                />
                <label
                  htmlFor="partial-offer-toggle"
                  className="text-xs font-medium text-[var(--text-secondary)] cursor-pointer"
                >
                  Propose as partial / sub-offer (specify scope without locking full pool)
                </label>
              </div>
            ) : null}

            {(detailItem.listingScope === 'general' && !targetSubListingId) ||
            (detailItem.listingScope === 'specific' && isPartialOffer) ? (
              <div>
                <label
                  htmlFor="partial-scope-input"
                  className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
                >
                  Specific portion or sub-offer scope
                </label>
                <input
                  id="partial-scope-input"
                  type="text"
                  value={specifiedScope}
                  onChange={(e) => setSpecifiedScope(e.target.value)}
                  placeholder="e.g. Just the C-stand + diffusion cloth, or 2 hours of setup"
                  className="bv-input text-xs"
                />
              </div>
            ) : null}

            {detailItem.intent !== 'offer_gift' ? (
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
                data-testid="send-trade-proposal-btn"
                disabled={busy || (detailItem.intent !== 'offer_gift' && myOfferables.length === 0)}
                onClick={handleProposeDirectTrade}
                className="bv-btn bv-btn-primary text-xs"
              >
                <ArrowLeftRight className="w-4 h-4" />
                <span>
                  {busy
                    ? 'Sending…'
                    : detailItem.intent === 'offer_gift'
                      ? 'Claim Gift'
                      : detailItem.listingScope === 'general' && !targetSubListingId
                        ? 'Send Partial Proposal'
                        : 'Send Trade Proposal'}
                </span>
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </ModalDialog>
  );
}
