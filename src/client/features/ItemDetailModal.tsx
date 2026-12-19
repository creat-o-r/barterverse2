import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowLeftRight,
  Ban,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Flag,
  Globe,
  Layers,
  Loader2,
  LogIn,
  Mail,
  MapPin,
  Maximize2,
  MessageCircle,
  Package,
  Pencil,
  Plus,
  Repeat,
  Send,
  Share2,
  ShieldAlert,
  Sparkles,
  Tag,
  Trash2,
  Truck,
  User,
  X,
  Zap,
} from 'lucide-react';
import {
  DELIVERY_METHODS,
  FLEXIBILITIES,
  ITEM_CONDITIONS,
  ITEM_INTENTS,
  ITEM_KINDS,
  type DeliveryMethod,
  type Flexibility,
  type ItemCondition,
  type ItemIntent,
  type ItemKind,
  type ItemLocationEntry,
  type ItemStatus,
  type ListingScope,
} from '../../core/domain/types';
import { CommsThread } from '../components/CommsThread';
import { GeneralListingImageGenerator } from '../components/GeneralListingImageGenerator';
import { ListingImagePicker } from '../components/ListingImagePicker';
import { ListingLocationsEditor } from '../components/ListingLocationsEditor';
import { ModalDialog } from '../components/ModalDialog';
import { TrustBadge } from '../components/TrustBadge';
import { api, type ItemDTO, type TraderFilterRef, type UserProfileDTO } from '../lib/api';
import { intentBadge } from './DiscoverView';

const EDIT_CATEGORIES = [
  'Electronics',
  'Cameras & Photo',
  'Audio & Music',
  'Cycling & Outdoors',
  'Tools & Maker',
  'Design & Creative',
  'Home & Studio',
  'Books & Media',
  'Photography',
  'Music & Audio',
  'Sports & Outdoors',
  'Home & Furniture',
  'Tools & DIY',
  'Services',
  'Digital',
  'General',
];

function itemToEditLocations(it: ItemDTO): ItemLocationEntry[] {
  if (it.locations && it.locations.length > 0) {
    return it.locations.map((l) => ({ ...l }));
  }
  if (it.displayArea && it.displayArea.trim()) {
    return [
      {
        locationId: it.locationId,
        label: null,
        displayArea: it.displayArea.trim(),
        lat: it.lat,
        lng: it.lng,
      },
    ];
  }
  return [];
}

function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

interface ItemDetailModalProps {
  item: ItemDTO | null;
  initialEdit?: boolean;
  onClose: () => void;
  user: UserProfileDTO | null;
  experimentsMode?: boolean;
  onUserUpdated?: () => Promise<void> | void;
  onFilterByTrader?: (trader: TraderFilterRef) => void;
  onOwnerBlocked?: (ownerId: string) => void;
  onSelectItem?: (item: ItemDTO) => void;
  onFindMatches: (item: ItemDTO) => void;
  onRefineInQuickList?: (item: ItemDTO) => void;
  onProposeTradeSuccess: () => void;
  onItemUpdated?: (item: ItemDTO) => void;
  onItemDeleted: () => void;
  onRequireAuth?: () => void;
  onOpenCreateItem?: () => void;
  onMessageTrader?: (targetUserId: string, contextItemId?: string) => void;
  onOpenTrade?: (tradeOfferId: string) => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase();
}

function formatKindLabel(kind: ItemKind): string {
  if (kind === 'service') return 'Skill / Service';
  if (kind === 'digital') return 'Digital';
  return 'Physical Item';
}

function formatFlexibilityLabel(flex: Flexibility): string {
  if (flex === 'strict') return 'Strict match';
  if (flex === 'any') return 'Open to anything';
  return 'Open in category';
}

function formatConditionLabel(cond: ItemCondition, kind: ItemKind): string {
  if (kind !== 'physical' || cond === 'not_applicable') return 'Service / Digital';
  return cond
    .split('_')
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ');
}

function formatShortDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function RelatedListingRow({
  title,
  items,
  onOpen,
}: {
  title: string;
  items: ItemDTO[];
  onOpen: (item: ItemDTO) => void;
}) {
  if (items.length === 0) return null;
  return (
    <section className="space-y-3" aria-label={title}>
      <h2 className="text-sm font-extrabold text-[var(--text-primary)]">{title}</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {items.map((rel) => {
          const badge = intentBadge(rel.intent);
          return (
            <button
              key={rel.id}
              type="button"
              data-testid="item-detail-related-card"
              onClick={() => onOpen(rel)}
              className="bv-card overflow-hidden text-left hover:border-[var(--brand-primary)]/60 transition-colors cursor-pointer flex flex-col p-0"
            >
              {rel.imageUrls[0] ? (
                <div className="aspect-[16/10] w-full bg-[var(--bg-subtle)] overflow-hidden border-b border-[var(--border-default)]">
                  <img
                    src={rel.imageUrls[0]}
                    alt=""
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                </div>
              ) : (
                <div className="h-20 w-full bg-[var(--bg-subtle)]/70 border-b border-[var(--border-default)] flex items-center justify-center text-[var(--text-muted)]">
                  <Package className="w-5 h-5" aria-hidden="true" />
                </div>
              )}
              <div className="p-3 space-y-1.5 min-w-0 flex-1 flex flex-col justify-between">
                <div className="space-y-1">
                  <span
                    className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold"
                    style={{ backgroundColor: badge.bg, color: badge.fg }}
                  >
                    {badge.label}
                  </span>
                  <p className="text-xs font-bold text-[var(--text-primary)] line-clamp-1 m-0">
                    {rel.name}
                  </p>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] truncate m-0">
                  {rel.itemKind === 'digital' ? 'Remote / Digital' : rel.displayArea || rel.category}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function ItemDetailModal({
  item,
  initialEdit = false,
  onClose,
  user,
  experimentsMode = false,
  onUserUpdated,
  onFilterByTrader,
  onOwnerBlocked,
  onSelectItem,
  onFindMatches,
  onRefineInQuickList,
  onProposeTradeSuccess,
  onItemUpdated,
  onItemDeleted,
  onRequireAuth,
  onOpenCreateItem,
  onMessageTrader,
  onOpenTrade,
  onNotify,
}: ItemDetailModalProps) {
  const qc = useQueryClient();
  const scrollContainerRef = useRef<HTMLDivElement>(null);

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
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [savingImages, setSavingImages] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editIntent, setEditIntent] = useState<ItemIntent>('offer_trade');
  const [editCategory, setEditCategory] = useState('');
  const [editItemKind, setEditItemKind] = useState<ItemKind>('physical');
  const [editCondition, setEditCondition] = useState<ItemCondition>('good');
  const [editFlexibility, setEditFlexibility] = useState<Flexibility>('category');
  const [editStatus, setEditStatus] = useState<ItemStatus>('available');
  const [editListingScope, setEditListingScope] = useState<ListingScope>('specific');
  const [editDescription, setEditDescription] = useState('');
  const [editLocations, setEditLocations] = useState<ItemLocationEntry[]>([]);
  const [editDeliveryMethods, setEditDeliveryMethods] = useState<DeliveryMethod[]>(['public_meetup']);
  const [editAvailableFrom, setEditAvailableFrom] = useState('');
  const [editAvailableUntil, setEditAvailableUntil] = useState('');
  const [editLogisticsNotes, setEditLogisticsNotes] = useState('');
  const [editDesiredSummary, setEditDesiredSummary] = useState('');
  const [editSpecs, setEditSpecs] = useState<Array<{ key: string; val: string }>>([]);
  const [savingEdit, setSavingEdit] = useState(false);
  const [autoFilling, setAutoFilling] = useState(false);

  const detailQuery = useQuery({
    queryKey: ['item-detail', item?.id],
    queryFn: () => api.getItem(item!.id),
    enabled: Boolean(item?.id),
  });

  const detailItem = detailQuery.data?.item ?? item;

  const isOwn = Boolean(user && detailItem && user.id === detailItem.ownerId);

  function populateEditFields(it: ItemDTO) {
    setEditName(it.name);
    setEditIntent(it.intent);
    setEditCategory(it.category);
    setEditItemKind(it.itemKind);
    setEditCondition(it.condition);
    setEditFlexibility(it.flexibility);
    setEditStatus(it.status);
    setEditListingScope(it.listingScope ?? 'specific');
    setEditDescription(it.description);
    setEditLocations(itemToEditLocations(it));
    setEditDeliveryMethods(
      it.deliveryMethods?.length ? [...it.deliveryMethods] : ['public_meetup']
    );
    setEditAvailableFrom(toDateInputValue(it.availableFrom));
    setEditAvailableUntil(toDateInputValue(it.availableUntil));
    setEditLogisticsNotes(it.logisticsNotes ?? '');
    setEditDesiredSummary(it.desiredSummary ?? '');
    setEditSpecs(
      Object.entries(it.specifications ?? {}).map(([key, val]) => ({ key, val }))
    );
  }

  useEffect(() => {
    setActivePhotoIdx(0);
    setLightboxOpen(false);
    setConfirmDelete(false);
    setShowShareFallback(false);
    setShowReportForm(false);
    setShowAddSubForm(false);
    setSubName('');
    setSubDesc('');
    setIsPartialOffer(detailItem?.listingScope === 'general');
    setSpecifiedScope('');
    setTargetSubListingId('');
    scrollContainerRef.current?.scrollTo({ top: 0 });
    const target = detailItem ?? item;
    if (target && initialEdit && user && user.id === target.ownerId) {
      populateEditFields(target);
      setEditing(true);
    } else {
      setEditing(false);
    }
  }, [item?.id, item?.listingScope, initialEdit, user?.id]);

  // Arrow-key gallery navigation + Escape to close zoomed photo cleanly
  const photoCount = detailItem?.imageUrls.length ?? 0;
  useEffect(() => {
    if (!detailItem) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';
      if (e.key === 'Escape' && lightboxOpen) {
        e.preventDefault();
        setLightboxOpen(false);
        return;
      }
      if (isTyping || photoCount <= 1) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setActivePhotoIdx((idx) => (idx - 1 + photoCount) % photoCount);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setActivePhotoIdx((idx) => (idx + 1) % photoCount);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detailItem, lightboxOpen, photoCount]);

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

  const moreFromOwnerQuery = useQuery({
    queryKey: ['owner-other-items', detailItem?.ownerId],
    queryFn: () =>
      api.listItems({
        ownerId: detailItem!.ownerId,
        status: 'available',
        limit: 5,
      }),
    enabled: Boolean(detailItem),
    staleTime: 30_000,
  });

  const similarItemsQuery = useQuery({
    queryKey: ['similar-category-items', detailItem?.category],
    queryFn: () =>
      api.listItems({
        category: detailItem!.category,
        status: 'available',
        limit: 5,
      }),
    enabled: Boolean(detailItem),
    staleTime: 30_000,
  });

  if (!detailItem) {
    return (
      <ModalDialog open={false} onClose={onClose} title="Item" size="full" hideHeader>
        <div />
      </ModalDialog>
    );
  }

  const currentItem = detailItem;
  const badge = intentBadge(currentItem.intent);
  const shareUrl = `${window.location.origin}/items/${encodeURIComponent(currentItem.id)}`;
  const shareText = `${currentItem.name} on BarterVerse v2 — ${currentItem.intent.replace('_', ' ')}`;

  async function handleAddSubListing(e: React.FormEvent) {
    e.preventDefault();
    if (subName.trim().length < 2) return;
    setSavingSub(true);
    try {
      const res = await api.createSubListing(currentItem.id, {
        name: subName.trim(),
        category: currentItem.category,
        description: subDesc.trim() || undefined,
        specifications: {},
      });
      setSubName('');
      setSubDesc('');
      setShowAddSubForm(false);
      await qc.invalidateQueries({ queryKey: ['item-detail', currentItem.id] });
      await qc.invalidateQueries({ queryKey: ['items'] });
      onNotify('success', 'Sub-listing added', res.item.name);
    } catch (err) {
      onNotify('error', 'Failed to add sub-listing', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingSub(false);
    }
  }

  async function handleShare() {
    if (navigator.share) {
      try {
        await navigator.share({
          title: currentItem.name ?? 'BarterVerse Listing',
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
    if (!user) return;
    const myItems = myItemsQuery.data?.items ?? [];
    const selectedId = proposeMyItemId || myItems[0]?.id;
    const cleanScope = specifiedScope.trim() || null;
    const chosenSubId =
      currentItem.listingScope === 'general' && targetSubListingId ? targetSubListingId : null;
    const effectivePartial =
      currentItem.listingScope === 'general' ? !chosenSubId : isPartialOffer;

    setBusy(true);
    try {
      if (currentItem.intent === 'offer_gift') {
        await api.createTrade({
          title: chosenSubId
            ? `Gift Claim (Sub-listing): ${currentItem.name}`
            : `Gift Claim: ${currentItem.name}`,
          notes: proposeNotes.trim() || `Requesting ${currentItem.name} via Gift It Forward.`,
          proposalKind: effectivePartial ? 'partial' : 'full',
          cycleDepth: 2,
          legs: [
            {
              fromUserId: currentItem.ownerId,
              toUserId: user.id,
              itemId: currentItem.id,
              isPartial: effectivePartial,
              specifiedScope: effectivePartial ? cleanScope : null,
              subItemId: chosenSubId,
            },
          ],
        });
      } else if (currentItem.intent === 'want') {
        if (!selectedId) {
          onNotify('error', 'Select one of your items', 'Create an available item first to propose a swap.');
          return;
        }
        await api.createTrade({
          title: effectivePartial
            ? `Partial Offer for Want: ${currentItem.name}`
            : `Offer for Want: ${currentItem.name}`,
          notes: proposeNotes.trim(),
          proposalKind: effectivePartial || currentItem.listingScope === 'general' ? 'partial' : 'full',
          cycleDepth: 2,
          legs: [
            {
              fromUserId: user.id,
              toUserId: currentItem.ownerId,
              itemId: selectedId,
              wantItemId: chosenSubId ?? currentItem.id,
              isPartial: effectivePartial || currentItem.listingScope === 'general',
              specifiedScope: cleanScope,
            },
          ],
        });
      } else {
        if (!selectedId) {
          onNotify('error', 'Select one of your items', 'Create an available item first to propose a swap.');
          return;
        }
        const subNameLabel = currentItem.subListings?.find((s) => s.id === chosenSubId)?.name;
        await api.createTrade({
          title: chosenSubId
            ? `Swap: ${subNameLabel || currentItem.name}`
            : effectivePartial
              ? `Partial Swap: ${currentItem.name}`
              : `Swap: ${currentItem.name}`,
          notes: proposeNotes.trim(),
          proposalKind: effectivePartial ? 'partial' : 'full',
          cycleDepth: 2,
          legs: [
            {
              fromUserId: user.id,
              toUserId: currentItem.ownerId,
              itemId: selectedId,
              wantItemId: chosenSubId ?? currentItem.id,
              isPartial: isPartialOffer && currentItem.listingScope === 'specific',
              specifiedScope: isPartialOffer && currentItem.listingScope === 'specific' ? cleanScope : null,
            },
            {
              fromUserId: currentItem.ownerId,
              toUserId: user.id,
              itemId: currentItem.id,
              wantItemId: selectedId,
              isPartial: effectivePartial,
              specifiedScope: effectivePartial ? cleanScope : null,
              subItemId: chosenSubId,
            },
          ],
        });
      }
      onNotify('success', 'Trade proposal sent!', `Check Trades & Chat to coordinate with ${currentItem.ownerName}.`);
      onProposeTradeSuccess();
      onClose();
    } catch (err) {
      onNotify('error', 'Could not propose trade', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    setBusy(true);
    try {
      await api.deleteItem(currentItem.id);
      onNotify('success', 'Listing removed', currentItem.name);
      onItemDeleted();
      onClose();
    } catch (err) {
      onNotify('error', 'Delete failed', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function handleBlockOwner() {
    setBusy(true);
    try {
      await api.blockUser(currentItem.ownerId, 'Blocked from item detail');
      onNotify('info', `Blocked ${currentItem.ownerName}`, 'Their items are now hidden from your matches.');
      onOwnerBlocked?.(currentItem.ownerId);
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
    if (!reportReason.trim()) return;
    setBusy(true);
    try {
      await api.createReport({
        targetType: 'item',
        targetId: currentItem.id,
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
    setSavingImages(true);
    try {
      const res = await api.updateItem(currentItem.id, { imageUrls: nextUrls });
      setActivePhotoIdx((prev) =>
        nextUrls.length === 0 ? 0 : Math.min(prev, nextUrls.length - 1)
      );
      onItemUpdated?.(res.item);
      await qc.invalidateQueries({ queryKey: ['item-detail', currentItem.id] });
      onNotify('success', 'Listing photos updated');
    } catch (err) {
      onNotify('error', 'Could not save photos', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingImages(false);
    }
  }

  function startEditing() {
    populateEditFields(currentItem);
    setEditing(true);
  }

  function toggleEditDelivery(method: DeliveryMethod) {
    setEditDeliveryMethods((prev) =>
      prev.includes(method)
        ? prev.length > 1
          ? prev.filter((m) => m !== method)
          : prev
        : [...prev, method]
    );
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (
      editAvailableFrom &&
      editAvailableUntil &&
      new Date(editAvailableFrom).getTime() > new Date(editAvailableUntil).getTime()
    ) {
      onNotify('error', 'Available From must be before or equal to Available Until');
      return;
    }

    setSavingEdit(true);
    try {
      const nextSpecs: Record<string, string> = {};
      for (const row of editSpecs) {
        if (row.key.trim() && row.val.trim()) {
          nextSpecs[row.key.trim()] = row.val.trim();
        }
      }
      const nextLocations = editItemKind === 'digital' ? [] : editLocations;
      const primaryLoc = nextLocations[0] ?? null;

      const res = await api.updateItem(currentItem.id, {
        intent: editIntent,
        itemKind: editItemKind,
        listingScope: editListingScope,
        flexibility: editIntent === 'offer_gift' ? 'any' : editFlexibility,
        condition: editItemKind === 'physical' ? editCondition : 'not_applicable',
        ...(currentItem.status !== 'pending' && currentItem.status !== 'traded'
          ? { status: editStatus }
          : {}),
        name: editName.trim(),
        category: editCategory.trim(),
        description: editDescription.trim(),
        specifications: nextSpecs,
        deliveryMethods: editDeliveryMethods,
        locations: nextLocations,
        locationId: primaryLoc?.locationId ?? null,
        lat: primaryLoc?.lat ?? null,
        lng: primaryLoc?.lng ?? null,
        displayArea: primaryLoc?.displayArea ?? null,
        availableFrom: editAvailableFrom ? new Date(editAvailableFrom).toISOString() : null,
        availableUntil: editAvailableUntil ? new Date(editAvailableUntil).toISOString() : null,
        logisticsNotes: editLogisticsNotes.trim() || null,
        desiredSummary: editIntent === 'offer_trade' ? editDesiredSummary.trim() || null : null,
        ...(editIntent === 'offer_gift' ? { desiredCategories: [] } : {}),
      });
      onItemUpdated?.(res.item);
      await qc.invalidateQueries({ queryKey: ['item-detail', currentItem.id] });
      setEditing(false);
      onNotify('success', 'Listing updated', res.item.name);
    } catch (err) {
      onNotify('error', 'Failed to update listing', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleAutoFillFromPhoto() {
    if (currentItem.imageUrls.length === 0 || autoFilling) return;
    setAutoFilling(true);
    try {
      const res = await api.parseQuickList('', [], {
        images: currentItem.imageUrls.map((url) => ({ url })),
      });
      const first = res.extractedItems?.[0];
      if (!first) {
        onNotify('info', 'Could not extract details from photo');
        return;
      }
      setEditName(first.name);
      setEditCategory(first.category);
      setEditDescription(first.description);
      if (currentItem.itemKind === 'physical') {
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
    currentItem.imageUrls.length === 0 ? 0 : Math.min(activePhotoIdx, currentItem.imageUrls.length - 1);
  const specEntries = Object.entries(currentItem.specifications ?? {});
  const myOfferables = (myItemsQuery.data?.items ?? []).filter((i) => i.id !== currentItem.id);
  const selectedMineId = proposeMyItemId || myOfferables[0]?.id || '';
  const selectedMineItem = myOfferables.find((i) => i.id === selectedMineId) ?? null;
  const availableSubListings = (currentItem.subListings ?? []).filter((s) => s.status === 'available');

  const moreFromOwner = (moreFromOwnerQuery.data?.items ?? [])
    .filter((i) => i.id !== currentItem.id)
    .slice(0, 4);
  const ownerItemIds = new Set(moreFromOwner.map((i) => i.id));
  const similarItems = (similarItemsQuery.data?.items ?? [])
    .filter((i) => i.id !== currentItem.id && !ownerItemIds.has(i.id))
    .slice(0, 4);

  const listedDateLabel = formatShortDate(currentItem.createdAt);
  const availableFromLabel = formatShortDate(currentItem.availableFrom);
  const availableUntilLabel = formatShortDate(currentItem.availableUntil);
  const hasReturnWantsSection = Boolean(
    currentItem.desiredSummary ||
      (currentItem.desiredCategories && currentItem.desiredCategories.length > 0) ||
      (currentItem.linkedReturnWants && currentItem.linkedReturnWants.length > 0)
  );

  return (
    <ModalDialog
      open={Boolean(currentItem)}
      onClose={onClose}
      title={currentItem.name}
      size="full"
      hideHeader
      closedBy={lightboxOpen ? 'none' : 'any'}
    >
      {/* Full-page sticky header bar */}
      <header
        data-testid="item-detail-topbar"
        className="sticky top-0 z-20 border-b border-[var(--border-default)] bg-[color-mix(in_srgb,var(--bg-surface)_94%,transparent)] backdrop-blur-md shrink-0"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              data-testid="item-detail-back-button"
              onClick={onClose}
              className="bv-btn bv-btn-ghost text-xs px-2.5 py-1.5 shrink-0"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Back</span>
            </button>

            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] truncate border-l border-[var(--border-default)] pl-2.5">
              <span className="font-semibold text-[var(--text-secondary)]">{currentItem.category}</span>
              <span aria-hidden="true">·</span>
              <span>{formatKindLabel(currentItem.itemKind)}</span>
              {currentItem.listingScope === 'general' ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-[var(--accent-indigo)]">General Pool</span>
                </>
              ) : null}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleCopyLink}
              className="bv-btn bv-btn-ghost text-xs py-1.5 px-2.5"
              title="Copy direct listing link"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-[var(--accent-emerald)]" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy Link'}</span>
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="bv-btn bv-btn-secondary text-xs py-1.5 px-2.5"
            >
              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Share</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label={`Close ${currentItem.name}`}
              className="bv-btn bv-btn-ghost p-1.5 rounded-lg"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Scrollable full-page body */}
      <div ref={scrollContainerRef} className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-8">
          {showShareFallback ? (
            <div className="bv-card p-4 bg-[var(--bg-subtle)]/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-[var(--text-primary)] m-0">
                  Share this listing
                </p>
                <p className="text-[11px] font-mono text-[var(--text-muted)] truncate m-0 mt-0.5">
                  {shareUrl}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="bv-btn bv-btn-primary text-xs py-1.5 px-3"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy Link'}</span>
                </button>
                <a
                  href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="bv-btn bv-btn-secondary text-xs py-1.5 no-underline"
                >
                  X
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
                  href={`mailto:?subject=${encodeURIComponent(currentItem.name)}&body=${encodeURIComponent(`${shareText}\n\n${shareUrl}`)}`}
                  className="bv-btn bv-btn-secondary text-xs py-1.5 no-underline"
                >
                  <Mail className="w-3.5 h-3.5" />
                  Email
                </a>
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
            {/* Left column: Hero gallery, listing details, return wants, specs, logistics, Q&A */}
            <div className="lg:col-span-7 xl:col-span-8 space-y-6 min-w-0">
              {currentItem.imageUrls.length > 0 ? (
                <div className="space-y-3" data-testid="item-detail-gallery">
                  <div className="relative aspect-[16/10] sm:aspect-[16/9] max-h-[520px] w-full overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--bg-subtle)] shadow-sm">
                    <img
                      src={currentItem.imageUrls[safePhotoIdx]}
                      alt={`${currentItem.name} photo ${safePhotoIdx + 1}`}
                      onClick={() => setLightboxOpen(true)}
                      className="w-full h-full object-contain cursor-zoom-in"
                    />
                    <button
                      type="button"
                      data-testid="item-detail-zoom-button"
                      onClick={() => setLightboxOpen(true)}
                      aria-label="Expand photo full screen"
                      className="absolute top-3 right-3 rounded-full bg-black/65 hover:bg-black/85 text-white px-2.5 py-1.5 text-[11px] font-semibold inline-flex items-center gap-1 border-0 cursor-pointer"
                    >
                      <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span className="hidden sm:inline">Expand</span>
                    </button>

                    {currentItem.imageUrls.length > 1 ? (
                      <>
                        <span
                          data-testid="item-detail-photo-counter"
                          className="absolute bottom-3 right-3 rounded-full bg-black/70 text-white px-3 py-1 text-xs font-semibold"
                        >
                          {safePhotoIdx + 1} / {currentItem.imageUrls.length}
                        </span>
                        <button
                          type="button"
                          aria-label="Previous photo"
                          onClick={() =>
                            setActivePhotoIdx(
                              (safePhotoIdx - 1 + currentItem.imageUrls.length) %
                                currentItem.imageUrls.length
                            )
                          }
                          className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-black/60 text-white hover:bg-black/85 p-2 border-0 cursor-pointer"
                        >
                          <ChevronLeft className="w-5 h-5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label="Next photo"
                          onClick={() =>
                            setActivePhotoIdx((safePhotoIdx + 1) % currentItem.imageUrls.length)
                          }
                          className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-black/60 text-white hover:bg-black/85 p-2 border-0 cursor-pointer"
                        >
                          <ChevronRight className="w-5 h-5" aria-hidden="true" />
                        </button>
                      </>
                    ) : null}
                  </div>

                  {currentItem.imageUrls.length > 1 ? (
                    <div className="flex flex-wrap gap-2">
                      {currentItem.imageUrls.map((url, idx) => (
                        <button
                          key={`${url}-${idx}`}
                          type="button"
                          aria-label={`View photo ${idx + 1}`}
                          aria-pressed={idx === safePhotoIdx}
                          onClick={() => setActivePhotoIdx(idx)}
                          className={`rounded-xl overflow-hidden border-2 p-0 cursor-pointer bg-[var(--bg-subtle)] transition-all ${
                            idx === safePhotoIdx
                              ? 'border-[var(--brand-primary)] ring-2 ring-[color-mix(in_srgb,var(--brand-primary)_25%,transparent)] opacity-100'
                              : 'border-transparent opacity-70 hover:opacity-100'
                          }`}
                        >
                          <img src={url} alt="" className="w-20 h-16 object-cover block" />
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {isOwn ? (
                <div className="bv-card p-4 bg-[var(--bg-subtle)]/35 space-y-3">
                  <ListingImagePicker
                    compact
                    label="Manage Photos"
                    images={currentItem.imageUrls}
                    disabled={savingImages}
                    onChange={handleOwnerImagesChange}
                    onNotify={onNotify}
                    testIdPrefix="item-detail"
                  />
                  {currentItem.listingScope === 'general' ? (
                    <GeneralListingImageGenerator
                      compact
                      title={currentItem.name}
                      description={currentItem.description}
                      category={currentItem.category}
                      intent={currentItem.intent}
                      itemKind={currentItem.itemKind}
                      subListingNames={(currentItem.subListings ?? []).map((s) => s.name)}
                      existingImageCount={currentItem.imageUrls.length}
                      disabled={savingImages}
                      testIdPrefix="item-detail"
                      onAddImages={(urls) =>
                        handleOwnerImagesChange([...currentItem.imageUrls, ...urls].slice(0, 5))
                      }
                      onNotify={onNotify}
                    />
                  ) : null}
                </div>
              ) : null}

              {/* Listing Title & Key Highlights */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold"
                    style={{ backgroundColor: badge.bg, color: badge.fg }}
                  >
                    {badge.label}
                  </span>
                  {currentItem.listingScope === 'general' ? (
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
                  ) : currentItem.parentItem ? (
                    <button
                      type="button"
                      data-testid="detail-parent-link"
                      onClick={() => onSelectItem?.(currentItem.parentItem!)}
                      className="rounded-full px-2.5 py-1 text-xs font-semibold bg-[var(--accent-indigo-soft)] text-[var(--accent-indigo)] border-0 cursor-pointer hover:opacity-85"
                    >
                      Sub-listing of: {currentItem.parentItem.name}
                    </button>
                  ) : currentItem.parentItemName ? (
                    <span className="rounded-full px-2.5 py-1 text-xs font-semibold bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                      Sub-listing of: {currentItem.parentItemName}
                    </span>
                  ) : null}
                  <span
                    className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                      currentItem.status === 'available'
                        ? 'bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)]'
                        : currentItem.status === 'draft'
                          ? 'bg-[var(--bg-subtle)] text-[var(--accent-amber)] border border-[var(--accent-amber)]/40'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {currentItem.status === 'available'
                      ? 'Available'
                      : currentItem.status === 'draft'
                        ? 'Draft'
                        : currentItem.status}
                  </span>
                  <span className="rounded-full px-2.5 py-1 text-xs font-medium bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                    {currentItem.category}
                  </span>
                  {listedDateLabel ? (
                    <span className="text-xs text-[var(--text-muted)] ml-auto">
                      Listed {listedDateLabel}
                    </span>
                  ) : null}
                </div>

                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--text-primary)] m-0 leading-tight">
                  {currentItem.name}
                </h1>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="bv-card p-3 space-y-0.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1">
                      <Tag className="w-3 h-3" aria-hidden="true" />
                      Type
                    </span>
                    <p className="text-xs font-bold text-[var(--text-primary)] m-0">
                      {formatKindLabel(currentItem.itemKind)}
                    </p>
                  </div>
                  <div className="bv-card p-3 space-y-0.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1">
                      <Layers className="w-3 h-3" aria-hidden="true" />
                      Condition
                    </span>
                    <p className="text-xs font-bold text-[var(--text-primary)] m-0">
                      {formatConditionLabel(currentItem.condition, currentItem.itemKind)}
                    </p>
                  </div>
                  <div className="bv-card p-3 space-y-0.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1">
                      <Repeat className="w-3 h-3" aria-hidden="true" />
                      Flexibility
                    </span>
                    <p className="text-xs font-bold text-[var(--text-primary)] m-0">
                      {formatFlexibilityLabel(currentItem.flexibility)}
                    </p>
                  </div>
                  <div className="bv-card p-3 space-y-0.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1">
                      {currentItem.itemKind === 'digital' ? (
                        <Globe className="w-3 h-3" aria-hidden="true" />
                      ) : (
                        <MapPin className="w-3 h-3" aria-hidden="true" />
                      )}
                      Location
                    </span>
                    <p className="text-xs font-bold text-[var(--text-primary)] truncate m-0">
                      {currentItem.itemKind === 'digital'
                        ? 'Remote / Digital'
                        : currentItem.displayArea
                          ? `${currentItem.displayArea}${typeof currentItem.distanceKm === 'number' ? ` · ${currentItem.distanceKm.toFixed(1)} km` : ''}`
                          : 'Flexible'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Owner Inline Edit Form (available in both Regular & Experiments) */}
              {isOwn && editing ? (
                <form
                  onSubmit={handleSaveEdit}
                  data-testid="item-detail-edit-form"
                  className="bv-card p-4 bg-[var(--bg-subtle)]/35 space-y-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] m-0">
                      Edit Listing &amp; Locations
                    </h2>
                    {currentItem.imageUrls.length > 0 ? (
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
                        htmlFor="detail-edit-intent"
                        className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                      >
                        Listing Intent
                      </label>
                      <select
                        id="detail-edit-intent"
                        value={editIntent}
                        onChange={(e) => {
                          const next = e.target.value as ItemIntent;
                          setEditIntent(next);
                          if (next === 'offer_gift') {
                            setEditFlexibility('any');
                            setEditDesiredSummary('');
                          }
                        }}
                        className="bv-select text-xs"
                      >
                        {ITEM_INTENTS.map((it) => (
                          <option key={it} value={it}>
                            {it === 'offer_trade'
                              ? 'Offer Trade'
                              : it === 'offer_gift'
                                ? 'Gift It Forward'
                                : 'Want / Seeking'}
                          </option>
                        ))}
                      </select>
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
                        list="detail-edit-category-list"
                        required
                        value={editCategory}
                        onChange={(e) => setEditCategory(e.target.value)}
                        className="bv-input text-xs"
                      />
                      <datalist id="detail-edit-category-list">
                        {EDIT_CATEGORIES.map((c) => (
                          <option key={c} value={c} />
                        ))}
                      </datalist>
                    </div>
                    <div>
                      <label
                        htmlFor="detail-edit-kind"
                        className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                      >
                        Item Kind
                      </label>
                      <select
                        id="detail-edit-kind"
                        value={editItemKind}
                        onChange={(e) => {
                          const next = e.target.value as ItemKind;
                          setEditItemKind(next);
                          if (next === 'digital' && !editDeliveryMethods.includes('digital')) {
                            setEditDeliveryMethods(['digital']);
                          }
                        }}
                        className="bv-select text-xs"
                      >
                        {ITEM_KINDS.map((k) => (
                          <option key={k} value={k}>
                            {k}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="detail-edit-condition"
                        className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                      >
                        Condition
                      </label>
                      <select
                        id="detail-edit-condition"
                        value={editItemKind === 'physical' ? editCondition : 'not_applicable'}
                        disabled={editItemKind !== 'physical'}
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
                    <div>
                      <label
                        htmlFor="detail-edit-flexibility"
                        className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                      >
                        Match Flexibility
                      </label>
                      <select
                        id="detail-edit-flexibility"
                        value={editIntent === 'offer_gift' ? 'any' : editFlexibility}
                        disabled={editIntent === 'offer_gift'}
                        onChange={(e) => setEditFlexibility(e.target.value as Flexibility)}
                        className="bv-select text-xs"
                      >
                        {FLEXIBILITIES.map((f) => (
                          <option key={f} value={f}>
                            {f}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="detail-edit-status"
                        className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                      >
                        Listing Status
                      </label>
                      <select
                        id="detail-edit-status"
                        value={editStatus}
                        disabled={currentItem.status === 'pending' || currentItem.status === 'traded'}
                        onChange={(e) => setEditStatus(e.target.value as ItemStatus)}
                        className="bv-select text-xs"
                      >
                        <option value="available">available</option>
                        <option value="draft">draft</option>
                        <option value="archived">archived</option>
                        {currentItem.status === 'pending' ? (
                          <option value="pending">pending (in trade)</option>
                        ) : null}
                        {currentItem.status === 'traded' ? (
                          <option value="traded">traded</option>
                        ) : null}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="detail-edit-scope"
                        className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                      >
                        Listing Scope
                      </label>
                      <select
                        id="detail-edit-scope"
                        value={editListingScope}
                        onChange={(e) => setEditListingScope(e.target.value as ListingScope)}
                        className="bv-select text-xs"
                      >
                        <option value="specific">Specific Listing</option>
                        <option value="general">General Pool (open to partial offers)</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label
                        htmlFor="detail-edit-desc"
                        className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                      >
                        Description
                      </label>
                      <textarea
                        id="detail-edit-desc"
                        rows={4}
                        required
                        minLength={3}
                        value={editDescription}
                        onChange={(e) => setEditDescription(e.target.value)}
                        className="bv-textarea text-xs"
                      />
                    </div>
                    {editItemKind !== 'digital' ? (
                      <div className="sm:col-span-2">
                        <ListingLocationsEditor
                          locations={editLocations}
                          onChange={setEditLocations}
                          savedLocations={user?.locations ?? []}
                          onLocationCreated={onUserUpdated}
                          onNotify={onNotify}
                          disabled={savingEdit}
                          testIdPrefix="item-detail-locations"
                        />
                      </div>
                    ) : null}
                    <div className="sm:col-span-2">
                      <span className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                        Delivery Methods
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {DELIVERY_METHODS.map((m) => {
                          const active = editDeliveryMethods.includes(m);
                          return (
                            <button
                              key={m}
                              type="button"
                              aria-pressed={active}
                              onClick={() => toggleEditDelivery(m)}
                              className={`bv-btn text-xs py-1 px-2.5 ${
                                active
                                  ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] border-[var(--brand-primary)]'
                                  : 'bv-btn-secondary'
                              }`}
                            >
                              {m.replace('_', ' ')}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div>
                      <label
                        htmlFor="detail-edit-avail-from"
                        className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                      >
                        Available From
                      </label>
                      <input
                        id="detail-edit-avail-from"
                        type="date"
                        value={editAvailableFrom}
                        onChange={(e) => setEditAvailableFrom(e.target.value)}
                        className="bv-input text-xs"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="detail-edit-avail-until"
                        className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                      >
                        Available Until
                      </label>
                      <input
                        id="detail-edit-avail-until"
                        type="date"
                        value={editAvailableUntil}
                        onChange={(e) => setEditAvailableUntil(e.target.value)}
                        className="bv-input text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label
                        htmlFor="detail-edit-logistics-notes"
                        className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1"
                      >
                        Logistics Notes
                      </label>
                      <input
                        id="detail-edit-logistics-notes"
                        type="text"
                        value={editLogisticsNotes}
                        onChange={(e) => setEditLogisticsNotes(e.target.value)}
                        placeholder="Weekends preferred, meet outside cafe"
                        className="bv-input text-xs"
                      />
                    </div>
                    {editIntent === 'offer_trade' ? (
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
                    <div className="sm:col-span-2 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                          Structured Specifications
                        </span>
                        <button
                          type="button"
                          onClick={() => setEditSpecs((p) => [...p, { key: '', val: '' }])}
                          className="bv-btn bv-btn-ghost text-xs py-1 px-2"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add Spec
                        </button>
                      </div>
                      {editSpecs.map((row, idx) => (
                        <div key={idx} className="grid grid-cols-12 gap-2">
                          <input
                            type="text"
                            placeholder="Spec"
                            aria-label={`Spec #${idx + 1}`}
                            value={row.key}
                            onChange={(e) =>
                              setEditSpecs((p) =>
                                p.map((r, i) => (i === idx ? { ...r, key: e.target.value } : r))
                              )
                            }
                            className="bv-input col-span-5 text-xs"
                          />
                          <input
                            type="text"
                            placeholder="Value"
                            aria-label={`Specification #${idx + 1} value`}
                            value={row.val}
                            onChange={(e) =>
                              setEditSpecs((p) =>
                                p.map((r, i) => (i === idx ? { ...r, val: e.target.value } : r))
                              )
                            }
                            className="bv-input col-span-6 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => setEditSpecs((p) => p.filter((_, i) => i !== idx))}
                            aria-label="Remove spec"
                            className="bv-btn bv-btn-ghost col-span-1 p-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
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

              {/* About / Description */}
              <section className="bv-card p-5 space-y-2.5">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] m-0">
                  About This Listing
                </h2>
                <p className="text-sm sm:text-[15px] leading-relaxed text-[var(--text-primary)] whitespace-pre-line m-0">
                  {currentItem.description}
                </p>
              </section>

              {/* Specified Sub-Listings section for General Listings */}
              {currentItem.listingScope === 'general' ||
              (currentItem.subListings?.length ?? 0) > 0 ? (
                <section className="bv-card p-5 space-y-3" data-testid="detail-sub-listings-section">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] m-0">
                        Specified Sub-Listings ({currentItem.subListings?.length ?? 0})
                      </h2>
                      <p className="text-[11px] text-[var(--text-secondary)] m-0 mt-0.5">
                        Individual items or portions broken out from this general listing.
                      </p>
                    </div>
                    {isOwn && currentItem.listingScope === 'general' ? (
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

                  {currentItem.subListings && currentItem.subListings.length > 0 ? (
                    <ul className="space-y-1.5 m-0 p-0 list-none">
                      {currentItem.subListings.map((sub) => (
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
                    <p className="text-xs text-[var(--text-muted)] m-0">
                      No specified sub-listings yet — traders can still propose a partial offer directly.
                    </p>
                  )}
                </section>
              ) : null}

              {/* Wanted in Return */}
              {hasReturnWantsSection ? (
                <section
                  className="rounded-2xl border p-5 space-y-3"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--brand-soft) 38%, var(--bg-surface))',
                    borderColor: 'color-mix(in srgb, var(--brand-primary) 28%, var(--border-default))',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--brand-soft-fg)] inline-flex items-center gap-1.5 m-0">
                      <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Wanted in Return</span>
                    </h2>
                  </div>
                  {currentItem.desiredSummary ? (
                    <p className="text-sm font-medium text-[var(--text-primary)] m-0">
                      {currentItem.desiredSummary}
                    </p>
                  ) : null}
                  {currentItem.desiredCategories && currentItem.desiredCategories.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {currentItem.desiredCategories.map((cat) => (
                        <span
                          key={cat}
                          className="rounded-full bg-[var(--bg-surface)] border border-[var(--border-default)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]"
                        >
                          {cat}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {currentItem.linkedReturnWants && currentItem.linkedReturnWants.length > 0 ? (
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 m-0 p-0 list-none">
                      {currentItem.linkedReturnWants.map((w) => (
                        <li
                          key={w.id}
                          className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2 text-xs flex items-center justify-between gap-2"
                        >
                          <span className="font-bold text-[var(--text-primary)] truncate">
                            {w.name}
                          </span>
                          <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                            {w.category}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </section>
              ) : null}

              {/* Specifications */}
              {specEntries.length > 0 ? (
                <section className="bv-card p-5 space-y-3">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] m-0">
                    Specifications
                  </h2>
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs m-0">
                    {specEntries.map(([k, v]) => (
                      <div
                        key={k}
                        className="flex justify-between gap-3 border-b border-[var(--border-default)] pb-1.5"
                      >
                        <dt className="text-[var(--text-muted)] capitalize">{k}</dt>
                        <dd className="font-semibold text-[var(--text-primary)] m-0 text-right">
                          {v}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ) : null}

              {/* Exchange & Availability Details */}
              <section className="bv-card p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] m-0">
                    Pickup &amp; Exchange Logistics
                  </h2>
                  {isOwn && !editing && currentItem.itemKind !== 'digital' ? (
                    <button
                      type="button"
                      data-testid="item-detail-change-locations"
                      onClick={startEditing}
                      className="bv-btn bv-btn-ghost text-[11px] py-0.5 px-1.5 text-[var(--brand-primary)]"
                    >
                      Change / add locations
                    </button>
                  ) : null}
                </div>
                {currentItem.itemKind === 'digital' ? (
                  <p className="text-xs text-[var(--text-primary)] inline-flex items-center gap-1.5 m-0">
                    <Globe className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                    <span>Remote / Digital delivery</span>
                  </p>
                ) : (
                  (() => {
                    const displayLocs = itemToEditLocations(currentItem);
                    if (displayLocs.length === 0) {
                      return (
                        <p className="text-xs text-[var(--text-primary)] inline-flex items-center gap-1.5 m-0">
                          <MapPin className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                          <span>Flexible location</span>
                        </p>
                      );
                    }
                    return (
                      <ul className="space-y-1 m-0 p-0 list-none text-xs" data-testid="item-detail-locations-display">
                        {displayLocs.map((loc, idx) => (
                          <li key={`${loc.displayArea}-${idx}`} className="text-[var(--text-primary)] flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" aria-hidden="true" />
                            <span>
                              {loc.label ? (
                                <>
                                  <strong>{loc.label}</strong> — {loc.displayArea}
                                </>
                              ) : (
                                loc.displayArea
                              )}
                            </span>
                            {displayLocs.length > 1 && idx === 0 ? (
                              <span className="rounded-full bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] px-1.5 py-0.5 text-[10px] font-semibold">
                                Primary
                              </span>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    );
                  })()
                )}
                <div className="flex flex-wrap gap-2">
                  {currentItem.deliveryMethods.map((m) => (
                    <span
                      key={m}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-default)] px-3 py-1 text-xs font-semibold text-[var(--text-primary)]"
                    >
                      <Truck className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                      <span>{m.replace('_', ' ')}</span>
                    </span>
                  ))}
                </div>
                {(availableFromLabel || availableUntilLabel) ? (
                  <p className="text-xs text-[var(--text-secondary)] inline-flex items-center gap-1.5 m-0">
                    <Calendar className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                    <span>
                      Available{' '}
                      {availableFromLabel ? `from ${availableFromLabel}` : ''}
                      {availableFromLabel && availableUntilLabel ? ' ' : ''}
                      {availableUntilLabel ? `until ${availableUntilLabel}` : ''}
                    </span>
                  </p>
                ) : null}
                {currentItem.logisticsNotes ? (
                  <p className="text-xs text-[var(--text-secondary)] bg-[var(--bg-subtle)]/60 rounded-xl px-3 py-2 m-0">
                    {currentItem.logisticsNotes}
                  </p>
                ) : null}
              </section>

              {/* Embedded Public Listing Q&A (Experiments UI) */}
              {experimentsMode ? (
                <section
                  data-testid="item-qa-section"
                  className="bv-card p-5 space-y-3 bg-[var(--bg-subtle)]/25"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] inline-flex items-center gap-1.5 m-0">
                      <MessageCircle
                        className="w-3.5 h-3.5 text-[var(--brand-primary)]"
                        aria-hidden="true"
                      />
                      <span>Public Questions &amp; Answers</span>
                    </h2>
                    {!isOwn && onMessageTrader && user ? (
                      <button
                        type="button"
                        onClick={() => onMessageTrader(currentItem.ownerId, currentItem.id)}
                        className="bv-btn bv-btn-ghost text-[11px] py-0.5 px-2 text-[var(--brand-primary)]"
                      >
                        Move to Private DM
                      </button>
                    ) : null}
                  </div>
                  <CommsThread
                    scope="item"
                    entityId={currentItem.id}
                    user={user}
                    compact
                    onRequireAuth={() => {
                      onClose();
                      onRequireAuth?.();
                    }}
                    onOpenTrade={onOpenTrade}
                    onNotify={onNotify}
                  />
                </section>
              ) : null}
            </div>

            {/* Right Sticky Sidebar: Swap Proposal / Owner Actions + Trader Card */}
            <aside
              data-testid="item-detail-sidebar"
              className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-6 space-y-4 min-w-0"
            >
              {isOwn ? (
                <div className="bv-card p-5 space-y-3 border-[var(--brand-primary)]/30">
                  <h2 className="text-sm font-extrabold text-[var(--text-primary)] m-0">
                    Manage Your Listing
                  </h2>

                  {currentItem.status === 'draft' ? (
                    <button
                      type="button"
                      data-testid="item-detail-publish-draft"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          const res = await api.updateItem(currentItem.id, { status: 'available' });
                          onItemUpdated?.(res.item);
                          await qc.invalidateQueries({ queryKey: ['item-detail', currentItem.id] });
                          await qc.invalidateQueries({ queryKey: ['items'] });
                          await qc.invalidateQueries({ queryKey: ['my-drafts'] });
                          onNotify('success', 'Listing published!', res.item.name);
                        } catch (err) {
                          onNotify(
                            'error',
                            'Could not publish draft',
                            err instanceof Error
                              ? err.message
                              : 'Add a description before publishing.'
                          );
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="bv-btn bv-btn-primary w-full justify-center text-xs py-2.5"
                    >
                      <Send className="w-4 h-4" aria-hidden="true" />
                      <span>{busy ? 'Publishing…' : 'Publish Listing'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onFindMatches(currentItem);
                        onClose();
                      }}
                      className="bv-btn bv-btn-primary w-full justify-center text-xs py-2.5"
                    >
                      <Sparkles className="w-4 h-4" aria-hidden="true" />
                      <span>Explore Matches &amp; 3-Way Cycles</span>
                    </button>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
                    {!editing ? (
                      <button
                        type="button"
                        data-testid="item-detail-edit-button"
                        onClick={startEditing}
                        className="bv-btn bv-btn-secondary w-full justify-center text-xs"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Edit Details</span>
                      </button>
                    ) : null}

                    {onRefineInQuickList ? (
                      <button
                        type="button"
                        onClick={() => {
                          onRefineInQuickList(currentItem);
                          onClose();
                        }}
                        className="bv-btn bv-btn-secondary w-full justify-center text-xs"
                      >
                        <Zap className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                        <span>Refine in Quick-List</span>
                      </button>
                    ) : null}
                  </div>

                  <div className="pt-3 border-t border-[var(--border-default)]">
                    {confirmDelete ? (
                      <div className="space-y-2">
                        <p className="text-[11px] font-semibold text-[var(--accent-rose)] m-0">
                          Permanently remove this listing?
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={handleDelete}
                            className="bv-btn bv-btn-danger flex-1 justify-center text-xs py-1.5"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(false)}
                            className="bv-btn bv-btn-secondary text-xs py-1.5"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmDelete(true)}
                        className="bv-btn bv-btn-ghost w-full justify-center text-xs text-[var(--accent-rose)]"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Delete Listing</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : user && currentItem.status === 'available' ? (
                <div className="bv-card p-5 space-y-4 border-[var(--brand-primary)]/35">
                  <div>
                    <h2 className="text-base font-extrabold text-[var(--text-primary)] m-0">
                      {currentItem.intent === 'offer_gift'
                        ? 'Request This Gift'
                        : currentItem.listingScope === 'general'
                          ? 'Propose Partial / Sub-Offer'
                          : currentItem.intent === 'want'
                            ? 'Offer Something They Want'
                            : 'Propose Direct Swap'}
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)] m-0 mt-0.5">
                      {currentItem.intent === 'offer_gift'
                        ? 'Send a friendly pickup note to claim this gift.'
                        : currentItem.listingScope === 'general'
                          ? 'General listing stays open for other partial offers.'
                          : 'Pair one of your active listings to propose a zero-cash trade.'}
                    </p>
                  </div>

                  {currentItem.listingScope === 'general' && availableSubListings.length > 0 ? (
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

                  {currentItem.listingScope === 'specific' ? (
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

                  {(currentItem.listingScope === 'general' && !targetSubListingId) ||
                  (currentItem.listingScope === 'specific' && isPartialOffer) ? (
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

                  {currentItem.intent !== 'offer_gift' ? (
                    <div className="space-y-3">
                      {selectedMineItem ? (
                        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/65 p-2.5 flex items-center gap-2 text-xs">
                          <span className="min-w-0 flex-1 font-semibold text-[var(--text-primary)] truncate">
                            {selectedMineItem.name}
                          </span>
                          <ArrowLeftRight
                            className="w-4 h-4 shrink-0 text-[var(--brand-primary)]"
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1 font-semibold text-[var(--text-primary)] truncate text-right">
                            {currentItem.name}
                          </span>
                        </div>
                      ) : null}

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

                      {myOfferables.length === 0 && onOpenCreateItem ? (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenCreateItem();
                          }}
                          className="bv-btn bv-btn-secondary w-full justify-center text-xs"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>List an Item to Swap</span>
                        </button>
                      ) : null}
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

                  <button
                    type="button"
                    data-testid="send-trade-proposal-btn"
                    disabled={busy || (currentItem.intent !== 'offer_gift' && myOfferables.length === 0)}
                    onClick={handleProposeDirectTrade}
                    className="bv-btn bv-btn-primary w-full justify-center text-xs py-2.5"
                  >
                    <ArrowLeftRight className="w-4 h-4" aria-hidden="true" />
                    <span>
                      {busy
                        ? 'Sending…'
                        : currentItem.intent === 'offer_gift'
                          ? 'Claim Gift'
                          : currentItem.listingScope === 'general' && !targetSubListingId
                            ? 'Send Partial Proposal'
                            : 'Send Trade Proposal'}
                    </span>
                  </button>
                </div>
              ) : user ? (
                <div className="bv-card p-5 space-y-1.5 bg-[var(--bg-subtle)]/55">
                  <h2 className="text-sm font-bold text-[var(--text-primary)] m-0">
                    Unavailable for New Proposals
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)] m-0">
                    This listing is currently marked as <strong>{currentItem.status}</strong>.
                  </p>
                </div>
              ) : (
                <div className="bv-card p-5 space-y-3 border-[var(--brand-primary)]/30">
                  <h2 className="text-base font-extrabold text-[var(--text-primary)] m-0">
                    Interested in trading?
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)] m-0">
                    Sign in to propose a direct swap, claim a gift, or explore 3-way barter cycles.
                  </p>
                  <button
                    type="button"
                    data-testid="item-detail-signin-cta"
                    onClick={() => {
                      onClose();
                      onRequireAuth?.();
                    }}
                    className="bv-btn bv-btn-primary w-full justify-center text-xs py-2.5"
                  >
                    <LogIn className="w-4 h-4" aria-hidden="true" />
                    <span>Sign In to Propose Swap</span>
                  </button>
                </div>
              )}

              {/* Trader Trust Card */}
              <div className="bv-card p-5 space-y-3">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] m-0">
                  Listed By
                </h2>
                <div className="flex items-center gap-3">
                  <span
                    className="flex h-10 w-10 items-center justify-center rounded-full text-xs font-extrabold shrink-0"
                    style={{
                      backgroundColor: 'var(--brand-soft)',
                      color: 'var(--brand-soft-fg)',
                    }}
                    aria-hidden="true"
                  >
                    {getInitials(currentItem.ownerName)}
                  </span>
                  <div className="min-w-0 flex-1 space-y-1">
                    {onFilterByTrader ? (
                      <button
                        type="button"
                        data-testid="item-detail-trader-name"
                        onClick={() =>
                          onFilterByTrader({
                            id: currentItem.ownerId,
                            name: currentItem.ownerName,
                            ratingAvg: currentItem.ownerRatingAvg,
                            tradesCompleted: currentItem.ownerTradesCompleted,
                          })
                        }
                        className="text-sm font-bold text-[var(--text-primary)] hover:text-[var(--brand-primary)] hover:underline bg-transparent border-0 p-0 text-left cursor-pointer truncate block max-w-full"
                      >
                        {currentItem.ownerName}
                      </button>
                    ) : (
                      <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                        {currentItem.ownerName}
                      </div>
                    )}
                    <TrustBadge
                      tradesCompleted={currentItem.ownerTradesCompleted}
                      ratingAvg={currentItem.ownerRatingAvg}
                    />
                  </div>
                </div>

                {onFilterByTrader || (user && !isOwn) ? (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-default)]">
                    {onFilterByTrader ? (
                      <button
                        type="button"
                        data-testid="item-detail-filter-trader"
                        onClick={() =>
                          onFilterByTrader({
                            id: currentItem.ownerId,
                            name: currentItem.ownerName,
                            ratingAvg: currentItem.ownerRatingAvg,
                            tradesCompleted: currentItem.ownerTradesCompleted,
                          })
                        }
                        className="bv-btn bv-btn-secondary text-xs py-1.5 px-2.5"
                      >
                        <User className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                        <span>{isOwn ? 'View my listings' : 'View trader listings'}</span>
                      </button>
                    ) : null}
                    {user && !isOwn && experimentsMode && onMessageTrader ? (
                      <button
                        type="button"
                        data-testid="item-detail-message-trader"
                        onClick={() => onMessageTrader(currentItem.ownerId, currentItem.id)}
                        className="bv-btn bv-btn-primary text-xs py-1.5 px-3"
                      >
                        <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Message Trader</span>
                      </button>
                    ) : null}
                    {user && !isOwn ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setShowReportForm((s) => !s)}
                          className="bv-btn bv-btn-ghost text-xs py-1 px-2"
                        >
                          <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Report</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleBlockOwner}
                          className="bv-btn bv-btn-ghost text-xs py-1 px-2 text-[var(--accent-rose)]"
                        >
                          <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Block</span>
                        </button>
                      </>
                    ) : null}
                  </div>
                ) : null}

                {showReportForm ? (
                  <form
                    onSubmit={handleSubmitReport}
                    className="pt-2 border-t border-[var(--border-default)] space-y-2.5"
                  >
                    <label
                      htmlFor="report-reason"
                      className="block text-xs font-semibold text-[var(--text-primary)]"
                    >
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
                        <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Submit Report</span>
                      </button>
                    </div>
                  </form>
                ) : null}
              </div>
            </aside>
          </div>

          {/* Bottom discovery rows */}
          {moreFromOwner.length > 0 || similarItems.length > 0 ? (
            <div className="border-t border-[var(--border-default)] pt-6 space-y-6">
              <RelatedListingRow
                title={`More from ${currentItem.ownerName}`}
                items={moreFromOwner}
                onOpen={(rel) => onSelectItem?.(rel)}
              />
              <RelatedListingRow
                title={`Similar in ${currentItem.category}`}
                items={similarItems}
                onOpen={(rel) => onSelectItem?.(rel)}
              />
            </div>
          ) : null}
        </div>
      </div>

      {/* Full-bleed Photo Lightbox */}
      {lightboxOpen && currentItem.imageUrls[safePhotoIdx] ? (
        <div
          data-testid="item-detail-lightbox"
          className="fixed inset-0 z-50 bg-black/92 backdrop-blur-sm flex flex-col"
        >
          <div className="flex items-center justify-between px-4 sm:px-6 h-14 text-white shrink-0">
            <span className="text-xs font-semibold">
              {currentItem.name}
              {currentItem.imageUrls.length > 1
                ? ` · ${safePhotoIdx + 1} / ${currentItem.imageUrls.length}`
                : ''}
            </span>
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              aria-label="Close photo zoom"
              className="rounded-full bg-white/15 hover:bg-white/25 text-white p-2 border-0 cursor-pointer"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
          <div className="relative flex-1 min-h-0 flex items-center justify-center p-4">
            <img
              src={currentItem.imageUrls[safePhotoIdx]}
              alt={`${currentItem.name} enlarged photo ${safePhotoIdx + 1}`}
              onClick={() => setLightboxOpen(false)}
              className="max-w-full max-h-full object-contain cursor-zoom-out"
            />
            {currentItem.imageUrls.length > 1 ? (
              <>
                <button
                  type="button"
                  aria-label="Previous photo"
                  onClick={() =>
                    setActivePhotoIdx(
                      (safePhotoIdx - 1 + currentItem.imageUrls.length) %
                        currentItem.imageUrls.length
                    )
                  }
                  className="absolute left-4 top-1/2 -translate-y-1/2 rounded-full bg-white/15 hover:bg-white/30 text-white p-2.5 border-0 cursor-pointer"
                >
                  <ChevronLeft className="w-6 h-6" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Next photo"
                  onClick={() => setActivePhotoIdx((safePhotoIdx + 1) % currentItem.imageUrls.length)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 rounded-full bg-white/15 hover:bg-white/30 text-white p-2.5 border-0 cursor-pointer"
                >
                  <ChevronRight className="w-6 h-6" aria-hidden="true" />
                </button>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </ModalDialog>
  );
}
