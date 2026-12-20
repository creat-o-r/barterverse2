import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  ChevronDown,
  Gift,
  Globe,
  Loader2,
  MapPin,
  Package,
  Plus,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  ITEM_CONDITIONS,
  ITEM_KINDS,
  type CreateItemInput,
  type ItemCondition,
  type ItemKind,
} from '../../core/domain/types';
import { api, type ItemDTO, type UserProfileDTO } from '../lib/api';
import { ListingImagePicker } from './ListingImagePicker';
import { TrustBadge } from './TrustBadge';

const OFFER_CATEGORIES = [
  'Electronics',
  'Cameras & Photo',
  'Audio & Music',
  'Cycling & Outdoors',
  'Tools & Maker',
  'Design & Creative',
  'Home & Studio',
  'Books & Media',
  'General',
];

const PHYSICAL_CONDITIONS = ITEM_CONDITIONS.filter(
  (c): c is Exclude<ItemCondition, 'not_applicable'> => c !== 'not_applicable'
);

const SWAP_NOTE_CHIPS = [
  'Interested in swapping!',
  'Happy to meet locally',
  'Can share more photos',
] as const;

const GIFT_NOTE_CHIPS = [
  'Would love to pick this up!',
  'Flexible on pickup time',
  'Thanks for gifting this!',
] as const;

type OfferSource = 'existing' | 'new';

interface FieldErrors {
  existingItem?: string;
  newName?: string;
  newDescription?: string;
}

export interface MakeOfferComposerProps {
  targetItem: ItemDTO;
  user: UserProfileDTO;
  idPrefix?: string;
  hideHeader?: boolean;
  showSwapStage?: boolean;
  onSuccess: (createdTradeId?: string) => void;
  onCancel?: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

function defaultCategoryForTarget(targetCategory: string): string {
  return OFFER_CATEGORIES.includes(targetCategory) ? targetCategory : 'General';
}

function formatConditionShort(condition: ItemCondition, itemKind: ItemKind): string {
  if (itemKind === 'digital') return 'Digital';
  if (itemKind === 'service') return 'Skill / Service';
  if (condition === 'not_applicable') return 'Physical';
  return condition
    .split('_')
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ');
}

function OfferThumb({
  src,
  fallback,
  tone = 'neutral',
  size = 'md',
}: {
  src?: string | null;
  fallback: 'package' | 'plus' | 'gift';
  tone?: 'neutral' | 'brand' | 'emerald';
  size?: 'md' | 'lg';
}) {
  const sizeClass = size === 'lg' ? 'w-14 h-14' : 'w-11 h-11';
  if (src) {
    return (
      <img
        src={src}
        alt=""
        className={`${sizeClass} rounded-xl object-cover border border-[var(--border-default)] shrink-0 bg-[var(--bg-subtle)]`}
      />
    );
  }
  const toneClass =
    tone === 'emerald'
      ? 'bg-[var(--accent-emerald-soft)] text-[var(--accent-emerald)] border-[var(--accent-emerald)]/25'
      : tone === 'brand'
        ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] border-[var(--brand-primary)]/25'
        : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-default)]';

  return (
    <div
      aria-hidden="true"
      className={`${sizeClass} rounded-xl border flex items-center justify-center shrink-0 ${toneClass}`}
    >
      {fallback === 'gift' ? (
        <Gift className="w-5 h-5" />
      ) : fallback === 'plus' ? (
        <Plus className="w-4 h-4" />
      ) : (
        <Package className="w-4 h-4" />
      )}
    </div>
  );
}

export function MakeOfferComposer({
  targetItem,
  user,
  idPrefix = '',
  hideHeader = false,
  showSwapStage = false,
  onSuccess,
  onCancel,
  onNotify,
}: MakeOfferComposerProps) {
  const qc = useQueryClient();

  const detailQuery = useQuery({
    queryKey: ['item-detail', targetItem.id],
    queryFn: () => api.getItem(targetItem.id),
    enabled: targetItem.listingScope === 'general' && targetItem.subListings === undefined,
  });

  const effectiveTarget = detailQuery.data?.item ?? targetItem;

  const myItemsQuery = useQuery({
    queryKey: ['my-available-items', user.id],
    queryFn: () =>
      api.listItems({
        ownerId: user.id,
        status: 'available',
        limit: 50,
      }),
    enabled: effectiveTarget.intent !== 'offer_gift',
  });

  const myOfferables = useMemo(() => {
    const raw = (myItemsQuery.data?.items ?? []).filter((i) => i.id !== effectiveTarget.id);
    return [...raw].sort((a, b) => {
      const aOffer = a.intent === 'offer_trade' ? 0 : 1;
      const bOffer = b.intent === 'offer_trade' ? 0 : 1;
      return aOffer - bOffer;
    });
  }, [myItemsQuery.data?.items, effectiveTarget.id]);

  const availableSubListings = useMemo(
    () => (effectiveTarget.subListings ?? []).filter((s) => s.status === 'available'),
    [effectiveTarget.subListings]
  );

  const [offerSource, setOfferSource] = useState<OfferSource>('existing');
  const [sourceTouched, setSourceTouched] = useState(false);
  const [proposeMyItemId, setProposeMyItemId] = useState('');
  const [offerSearch, setOfferSearch] = useState('');
  const [proposeNotes, setProposeNotes] = useState('');
  const [isPartialOffer, setIsPartialOffer] = useState(
    () => targetItem.listingScope === 'general'
  );
  const [specifiedScope, setSpecifiedScope] = useState('');
  const [targetSubListingId, setTargetSubListingId] = useState('');

  // Inline new offer state
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newCategory, setNewCategory] = useState(() =>
    defaultCategoryForTarget(targetItem.category)
  );
  const [newItemKind, setNewItemKind] = useState<ItemKind>('physical');
  const [newCondition, setNewCondition] = useState<ItemCondition>('good');
  const [newImageUrls, setNewImageUrls] = useState<string[]>([]);
  const [autoFilling, setAutoFilling] = useState(false);

  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const existingPickerRef = useRef<HTMLDivElement>(null);
  const newNameRef = useRef<HTMLInputElement>(null);
  const newDescRef = useRef<HTMLTextAreaElement>(null);
  const notesRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setOfferSource('existing');
    setSourceTouched(false);
    setProposeMyItemId('');
    setOfferSearch('');
    setProposeNotes('');
    setIsPartialOffer(targetItem.listingScope === 'general');
    setSpecifiedScope('');
    setTargetSubListingId('');
    setNewName('');
    setNewDescription('');
    setNewCategory(defaultCategoryForTarget(targetItem.category));
    setNewItemKind('physical');
    setNewCondition('good');
    setNewImageUrls([]);
    setAutoFilling(false);
    setFormError(null);
    setFieldErrors({});
  }, [targetItem.id, targetItem.listingScope, targetItem.category]);

  // Auto-select "New offer" when the user has zero available offers
  useEffect(() => {
    if (
      effectiveTarget.intent !== 'offer_gift' &&
      !myItemsQuery.isLoading &&
      myOfferables.length === 0 &&
      !sourceTouched
    ) {
      setOfferSource('new');
    }
  }, [effectiveTarget.intent, myItemsQuery.isLoading, myOfferables.length, sourceTouched]);

  const filteredOfferables = useMemo(() => {
    const q = offerSearch.trim().toLowerCase();
    if (!q) return myOfferables;
    return myOfferables.filter(
      (i) => i.name.toLowerCase().includes(q) || i.category.toLowerCase().includes(q)
    );
  }, [myOfferables, offerSearch]);

  const selectedMineId = proposeMyItemId || myOfferables[0]?.id || '';
  const selectedMineItem = myOfferables.find((i) => i.id === selectedMineId) ?? null;

  const isGift = effectiveTarget.intent === 'offer_gift';
  const isGeneral = effectiveTarget.listingScope === 'general';
  const showSubPicker = isGeneral && availableSubListings.length > 0;
  const noteChips = isGift ? GIFT_NOTE_CHIPS : SWAP_NOTE_CHIPS;

  function clearFieldError(field: keyof FieldErrors) {
    setFieldErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
    setFormError(null);
  }

  function validateNewName(val: string): string | undefined {
    if (val.trim().length < 2) {
      return 'Enter a title of at least 2 characters for your new offer.';
    }
    return undefined;
  }

  function validateNewDescription(val: string): string | undefined {
    if (val.trim().length < 3) {
      return 'Add a short description (at least 3 characters).';
    }
    return undefined;
  }

  function applyNoteChip(chip: string) {
    setProposeNotes((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return chip;
      if (trimmed.toLowerCase().includes(chip.toLowerCase())) return prev;
      return `${trimmed} ${chip}`;
    });
    notesRef.current?.focus();
  }

  async function handleAutoFillFromPhoto() {
    if (newImageUrls.length === 0 || autoFilling) return;
    setAutoFilling(true);
    try {
      const res = await api.parseQuickList('', [], {
        images: newImageUrls.map((url) => ({ url })),
      });
      const first = res.extractedItems?.[0];
      if (!first) {
        onNotify('info', 'Could not extract details from photo');
        return;
      }
      if (first.name) {
        setNewName(first.name);
        clearFieldError('newName');
      }
      if (first.description) {
        setNewDescription(first.description);
        clearFieldError('newDescription');
      }
      if (first.category) {
        setNewCategory(defaultCategoryForTarget(first.category));
      }
      if (first.itemKind) {
        setNewItemKind(first.itemKind);
      }
      if (first.itemKind === 'physical' && first.condition && first.condition !== 'not_applicable') {
        setNewCondition(first.condition);
      }
      onNotify('success', 'Filled offer details from photo', first.name);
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

  async function sendTradeWithItem(offeredItemId: string | null) {
    const cleanScope = specifiedScope.trim() || null;
    const chosenSubId = isGeneral && targetSubListingId ? targetSubListingId : null;
    const effectivePartial = isGeneral ? !chosenSubId : isPartialOffer;

    if (effectiveTarget.intent === 'offer_gift') {
      return api.createTrade({
        title: chosenSubId
          ? `Gift Claim (Sub-listing): ${effectiveTarget.name}`
          : `Gift Claim: ${effectiveTarget.name}`,
        notes: proposeNotes.trim() || `Requesting ${effectiveTarget.name} via Free Gift.`,
        proposalKind: effectivePartial ? 'partial' : 'full',
        cycleDepth: 2,
        legs: [
          {
            fromUserId: effectiveTarget.ownerId,
            toUserId: user.id,
            itemId: effectiveTarget.id,
            isPartial: effectivePartial,
            specifiedScope: effectivePartial ? cleanScope : null,
            subItemId: chosenSubId,
          },
        ],
      });
    }

    if (!offeredItemId) {
      throw new Error('Select an available offer or create a new one.');
    }

    if (effectiveTarget.intent === 'want') {
      return api.createTrade({
        title: effectivePartial
          ? `Partial Offer for Want: ${effectiveTarget.name}`
          : `Offer for Want: ${effectiveTarget.name}`,
        notes: proposeNotes.trim(),
        proposalKind: effectivePartial || isGeneral ? 'partial' : 'full',
        cycleDepth: 2,
        legs: [
          {
            fromUserId: user.id,
            toUserId: effectiveTarget.ownerId,
            itemId: offeredItemId,
            wantItemId: chosenSubId ?? effectiveTarget.id,
            isPartial: effectivePartial || isGeneral,
            specifiedScope: cleanScope,
          },
        ],
      });
    }

    const subNameLabel = effectiveTarget.subListings?.find((s) => s.id === chosenSubId)?.name;
    return api.createTrade({
      title: chosenSubId
        ? `Swap: ${subNameLabel || effectiveTarget.name}`
        : effectivePartial
          ? `Partial Swap: ${effectiveTarget.name}`
          : `Swap: ${effectiveTarget.name}`,
      notes: proposeNotes.trim(),
      proposalKind: effectivePartial ? 'partial' : 'full',
      cycleDepth: 2,
      legs: [
        {
          fromUserId: user.id,
          toUserId: effectiveTarget.ownerId,
          itemId: offeredItemId,
          wantItemId: chosenSubId ?? effectiveTarget.id,
          isPartial: isPartialOffer && !isGeneral,
          specifiedScope: isPartialOffer && !isGeneral ? cleanScope : null,
        },
        {
          fromUserId: effectiveTarget.ownerId,
          toUserId: user.id,
          itemId: effectiveTarget.id,
          wantItemId: offeredItemId,
          isPartial: effectivePartial,
          specifiedScope: effectivePartial ? cleanScope : null,
          subItemId: chosenSubId,
        },
      ],
    });
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setFormError(null);

    if (isGift) {
      setBusy(true);
      try {
        const tradeRes = await sendTradeWithItem(null);
        await qc.invalidateQueries({ queryKey: ['trades'] });
        onNotify(
          'success',
          'Gift claim sent!',
          `Check Trades & Chat to coordinate with ${effectiveTarget.ownerName}.`
        );
        onSuccess(tradeRes.trade.id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not send gift claim.';
        setFormError(msg);
        onNotify('error', 'Could not request gift', msg);
      } finally {
        setBusy(false);
      }
      return;
    }

    if (offerSource === 'existing') {
      if (!selectedMineId) {
        const msg = 'Select one of your available offers or switch to New offer.';
        setFieldErrors({ existingItem: msg });
        setFormError(msg);
        existingPickerRef.current?.focus();
        return;
      }

      setBusy(true);
      try {
        const tradeRes = await sendTradeWithItem(selectedMineId);
        await qc.invalidateQueries({ queryKey: ['trades'] });
        onNotify(
          'success',
          'Proposal sent!',
          `Check Trades & Chat to coordinate with ${effectiveTarget.ownerName}.`
        );
        onSuccess(tradeRes.trade.id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not send proposal.';
        setFormError(msg);
        onNotify('error', 'Could not send proposal', msg);
      } finally {
        setBusy(false);
      }
      return;
    }

    // New offer branch
    const nextErrors: FieldErrors = {
      newName: validateNewName(newName),
      newDescription: validateNewDescription(newDescription),
    };
    if (nextErrors.newName || nextErrors.newDescription) {
      setFieldErrors(nextErrors);
      setFormError('Fix the highlighted fields before sending your proposal.');
      if (nextErrors.newName) {
        newNameRef.current?.focus();
      } else {
        newDescRef.current?.focus();
      }
      return;
    }

    if (!user.emailVerified) {
      const msg = 'Verified email is required before proposing trades.';
      setFormError(msg);
      onNotify('error', 'Cannot send proposal yet', msg);
      return;
    }

    setBusy(true);
    let createdItemId: string | null = null;
    let createdItemName = newName.trim();
    try {
      const defaultLoc =
        newItemKind !== 'digital'
          ? (user.locations?.find((l) => l.isDefault) ?? user.locations?.[0] ?? null)
          : null;
      const defaultDeliveryMethods =
        newItemKind === 'digital'
          ? (['digital'] as CreateItemInput['deliveryMethods'])
          : user.logisticsPreferences?.defaultDeliveryMethods?.length
            ? [...user.logisticsPreferences.defaultDeliveryMethods]
            : (['public_meetup'] as CreateItemInput['deliveryMethods']);

      const itemPayload: CreateItemInput = {
        intent: 'offer_trade',
        listingScope: 'specific',
        itemKind: newItemKind,
        flexibility: 'category',
        condition: newItemKind === 'physical' ? newCondition : 'not_applicable',
        status: 'available',
        category: newCategory,
        name: newName.trim(),
        description: newDescription.trim(),
        imageUrls: newImageUrls,
        specifications: {},
        locationId: defaultLoc?.id ?? null,
        lat: defaultLoc?.lat ?? null,
        lng: defaultLoc?.lng ?? null,
        displayArea: defaultLoc?.displayArea ?? null,
        locations: defaultLoc
          ? [
              {
                locationId: defaultLoc.id,
                label: defaultLoc.label,
                displayArea: defaultLoc.displayArea,
                lat: defaultLoc.lat ?? null,
                lng: defaultLoc.lng ?? null,
              },
            ]
          : [],
        deliveryMethods: defaultDeliveryMethods,
        desiredCategories: [],
        desiredSummary: null,
        returnWants: [],
        subListings: [],
        projectId: null,
      };

      const created = await api.createItem(itemPayload);
      createdItemId = created.item.id;
      createdItemName = created.item.name;

      const tradeRes = await sendTradeWithItem(created.item.id);

      await Promise.all([
        qc.invalidateQueries({ queryKey: ['items'] }),
        qc.invalidateQueries({ queryKey: ['my-available-items'] }),
        qc.invalidateQueries({ queryKey: ['my-items-for-matches'] }),
        qc.invalidateQueries({ queryKey: ['trades'] }),
      ]);

      onNotify(
        'success',
        'Proposal sent!',
        `Listed "${createdItemName}" and proposed a swap with ${effectiveTarget.ownerName}.`
      );
      onSuccess(tradeRes.trade.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not send proposal.';
      if (createdItemId) {
        await Promise.all([
          qc.invalidateQueries({ queryKey: ['items'] }),
          qc.invalidateQueries({ queryKey: ['my-available-items'] }),
          qc.invalidateQueries({ queryKey: ['my-items-for-matches'] }),
        ]);
        setOfferSource('existing');
        setSourceTouched(true);
        setProposeMyItemId(createdItemId);
        const recoveryMsg = `${msg} Your new offer was saved and selected above — fix the issue and resend without duplicating it.`;
        setFormError(recoveryMsg);
        onNotify(
          'error',
          'Offer saved, proposal not sent',
          'Your new offer was saved and selected above — fix the issue and resend without duplicating it.'
        );
      } else {
        setFormError(msg);
        onNotify('error', 'Could not create proposal', msg);
      }
    } finally {
      setBusy(false);
    }
  }

  const headerTitle = isGift
    ? 'Request This Gift'
    : isGeneral
      ? 'Send Partial Proposal'
      : effectiveTarget.intent === 'want'
        ? 'Propose for This Want'
        : 'Make a Proposal';

  const headerSubtitle = isGift
    ? 'Send a friendly pickup note to claim this gift.'
    : isGeneral
      ? 'Their general pool stays open for other partial proposals.'
      : 'Pick one of your existing offers or create a new offer inline.';

  const submitLabel = busy
    ? offerSource === 'new' && !isGift
      ? 'Creating & Sending…'
      : 'Sending…'
    : isGift
      ? 'Claim Gift'
      : offerSource === 'new'
        ? 'Create & Send Proposal'
        : isGeneral && !targetSubListingId
          ? 'Send Partial Proposal'
          : 'Send Proposal';

  const existingPickerId = `${idPrefix}propose-my-item`;
  const targetSubId = `${idPrefix}propose-target-sub`;
  const partialToggleId = `${idPrefix}partial-offer-toggle`;
  const partialScopeId = `${idPrefix}partial-scope-input`;
  const notesId = `${idPrefix}propose-notes`;
  const offerFilterId = `${idPrefix}offer-filter-input`;
  const newNameId = `${idPrefix}new-offer-name`;
  const newDescId = `${idPrefix}new-offer-description`;
  const newCatId = `${idPrefix}new-offer-category`;
  const newKindId = `${idPrefix}new-offer-kind`;
  const newCondId = `${idPrefix}new-offer-condition`;
  const sourceRadioName = `${idPrefix}offer-source`;

  // Live preview values for the left side of the Swap Stage
  const previewIsReady =
    offerSource === 'existing' ? Boolean(selectedMineItem) : newName.trim().length >= 2;
  const previewTitle =
    offerSource === 'existing'
      ? selectedMineItem?.name || (myItemsQuery.isLoading ? 'Loading…' : 'Pick an offer below')
      : newName.trim() || 'Your new offer';
  const previewMeta =
    offerSource === 'existing'
      ? selectedMineItem
        ? `${selectedMineItem.category} · ${formatConditionShort(selectedMineItem.condition, selectedMineItem.itemKind)}`
        : 'Select from your catalog'
      : newName.trim()
        ? `${newCategory} · ${formatConditionShort(newCondition, newItemKind)}`
        : 'Drafting inline…';
  const previewImg =
    offerSource === 'existing' ? selectedMineItem?.imageUrls[0] : newImageUrls[0];

  const targetLocationLabel =
    effectiveTarget.itemKind === 'digital' ? 'Remote / Digital' : effectiveTarget.displayArea;

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {!hideHeader ? (
        <div>
          <h2 className="text-base font-extrabold text-[var(--text-primary)] m-0">
            {headerTitle}
          </h2>
          <p className="text-xs text-[var(--text-secondary)] m-0 mt-0.5">{headerSubtitle}</p>
        </div>
      ) : null}

      {/* Visual Swap Stage (shown in quick modal; skipped in full-page sidebar) */}
      {showSwapStage ? (
        isGift ? (
          <div
            data-testid="make-offer-target-summary"
            className="rounded-2xl border border-[var(--accent-emerald)]/30 bg-[var(--accent-emerald-soft)]/35 p-3.5 flex items-center gap-3 min-w-0"
          >
            <OfferThumb
              src={effectiveTarget.imageUrls[0]}
              fallback="gift"
              tone="emerald"
              size="lg"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-emerald-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent-emerald)]">
                <Gift className="w-3 h-3" aria-hidden="true" />
                Free Gift
              </span>
              <p className="text-sm font-extrabold text-[var(--text-primary)] truncate m-0">
                {effectiveTarget.name}
              </p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-secondary)]">
                <span>
                  From <strong className="text-[var(--text-primary)]">{effectiveTarget.ownerName}</strong>
                </span>
                {targetLocationLabel ? (
                  <span className="inline-flex items-center gap-0.5">
                    {effectiveTarget.itemKind === 'digital' ? (
                      <Globe className="w-3 h-3 text-[var(--brand-primary)]" aria-hidden="true" />
                    ) : (
                      <MapPin className="w-3 h-3" aria-hidden="true" />
                    )}
                    {targetLocationLabel}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch gap-2">
            {/* Left side: You offer (live updates!) */}
            <div
              data-testid="proposal-stage-yours"
              className={`rounded-2xl border p-3 flex items-center gap-2.5 min-w-0 transition-colors ${
                previewIsReady
                  ? 'border-[var(--brand-primary)]/45 bg-[var(--bg-surface)] shadow-xs'
                  : 'border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/35'
              }`}
            >
              <OfferThumb
                src={previewImg}
                fallback={offerSource === 'new' ? 'plus' : 'package'}
                tone={previewIsReady ? 'brand' : 'neutral'}
              />
              <div className="min-w-0 flex-1 space-y-0.5">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-[var(--brand-soft-fg)]">
                  You offer
                </span>
                <p
                  className={`text-xs font-extrabold truncate m-0 ${
                    previewIsReady ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {previewTitle}
                </p>
                <p className="text-[11px] text-[var(--text-muted)] truncate m-0">{previewMeta}</p>
              </div>
            </div>

            {/* Center swap connector */}
            <div className="flex items-center justify-center shrink-0">
              <span
                aria-hidden="true"
                className="w-8 h-8 rounded-full bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] border border-[var(--brand-primary)]/25 flex items-center justify-center shadow-xs"
              >
                {effectiveTarget.intent === 'want' ? (
                  <ArrowRight className="w-4 h-4 rotate-90 sm:rotate-0" />
                ) : (
                  <ArrowLeftRight className="w-4 h-4 rotate-90 sm:rotate-0" />
                )}
              </span>
            </div>

            {/* Right side: You receive / They want */}
            <div
              data-testid="make-offer-target-summary"
              className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3 flex items-center gap-2.5 min-w-0"
            >
              <OfferThumb src={effectiveTarget.imageUrls[0]} fallback="package" tone="neutral" />
              <div className="min-w-0 flex-1 space-y-0.5">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  {effectiveTarget.intent === 'want' ? 'They want' : 'You receive'}
                </span>
                <p className="text-xs font-extrabold text-[var(--text-primary)] truncate m-0">
                  {effectiveTarget.name}
                </p>
                <div className="flex items-center gap-1.5 min-w-0 text-[11px] text-[var(--text-secondary)]">
                  <span className="truncate">{effectiveTarget.ownerName}</span>
                  <TrustBadge
                    tradesCompleted={effectiveTarget.ownerTradesCompleted}
                    ratingAvg={effectiveTarget.ownerRatingAvg}
                    compact
                  />
                </div>
              </div>
            </div>
          </div>
        )
      ) : null}

      {/* General pool target portion picker (always directly visible for general listings) */}
      {isGeneral ? (
        <div className="rounded-xl border border-[var(--accent-indigo)]/25 bg-[var(--accent-indigo-soft)]/25 p-3 space-y-2.5">
          {showSubPicker ? (
            <div>
              <label
                htmlFor={targetSubId}
                className="block text-xs font-semibold text-[var(--text-primary)] mb-1"
              >
                Target item or portion
              </label>
              <select
                id={targetSubId}
                name="targetSubListingId"
                value={targetSubListingId}
                onChange={(e) => setTargetSubListingId(e.target.value)}
                className="bv-select text-xs"
              >
                <option value="">Partial offer on general listing (specify below)</option>
                {availableSubListings.map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    Sub-listing: {sub.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {!targetSubListingId ? (
            <div>
              <label
                htmlFor={partialScopeId}
                className="block text-xs font-semibold text-[var(--text-primary)] mb-1"
              >
                Which part are you proposing for?
              </label>
              <input
                id={partialScopeId}
                name="specifiedScope"
                type="text"
                value={specifiedScope}
                onChange={(e) => setSpecifiedScope(e.target.value)}
                placeholder="e.g. Just the C-stand + diffuser, or 2 hours of setup"
                className="bv-input text-xs"
              />
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Offer source segmented toggle + picker / inline new offer form */}
      {!isGift ? (
        <div className="space-y-3">
          <fieldset className="border-0 p-0 m-0 min-w-0">
            <legend className="sr-only">Choose offer source</legend>
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--bg-subtle)] p-1 border border-[var(--border-default)]">
              <label className="relative cursor-pointer block min-w-0">
                <input
                  type="radio"
                  name={sourceRadioName}
                  value="existing"
                  data-testid="offer-source-existing"
                  checked={offerSource === 'existing'}
                  onChange={() => {
                    setOfferSource('existing');
                    setSourceTouched(true);
                    setFormError(null);
                    setFieldErrors({});
                  }}
                  className="sr-only peer"
                />
                <span
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-bold transition-all peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--brand-primary)] ${
                    offerSource === 'existing'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Package className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    Existing offer
                    {!myItemsQuery.isLoading ? ` (${myOfferables.length})` : ''}
                  </span>
                </span>
              </label>

              <label className="relative cursor-pointer block min-w-0">
                <input
                  type="radio"
                  name={sourceRadioName}
                  value="new"
                  data-testid="offer-source-new"
                  checked={offerSource === 'new'}
                  onChange={() => {
                    setOfferSource('new');
                    setSourceTouched(true);
                    setFormError(null);
                    setFieldErrors({});
                  }}
                  className="sr-only peer"
                />
                <span
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-bold transition-all peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--brand-primary)] ${
                    offerSource === 'new'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">New offer</span>
                </span>
              </label>
            </div>
          </fieldset>

          {offerSource === 'existing' ? (
            <div className="space-y-2">
              {myOfferables.length > 4 ? (
                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id={offerFilterId}
                    type="search"
                    value={offerSearch}
                    onChange={(e) => setOfferSearch(e.target.value)}
                    placeholder="Filter your offers…"
                    aria-label="Filter your offers"
                    className="bv-input text-xs pl-8 py-1.5"
                  />
                </div>
              ) : null}

              <div
                ref={existingPickerRef}
                id={existingPickerId}
                role="radiogroup"
                tabIndex={-1}
                aria-label="Choose one of your available offers"
                aria-invalid={fieldErrors.existingItem ? 'true' : undefined}
                aria-describedby={fieldErrors.existingItem ? `${existingPickerId}-err` : undefined}
                className="space-y-2 max-h-56 overflow-y-auto pr-0.5 outline-none"
              >
                {myItemsQuery.isLoading ? (
                  <>
                    <div className="h-[62px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] animate-pulse" />
                    <div className="h-[62px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] animate-pulse" />
                  </>
                ) : myOfferables.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/35 p-4 text-center space-y-2">
                    <p className="text-xs font-semibold text-[var(--text-primary)] m-0">
                      No available offers yet
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] m-0">
                      Add one inline and attach it to this proposal in one step.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setOfferSource('new');
                        setSourceTouched(true);
                        setFormError(null);
                        setFieldErrors({});
                      }}
                      className="bv-btn bv-btn-secondary text-xs py-1.5 px-3"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Create a new offer</span>
                    </button>
                  </div>
                ) : filteredOfferables.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] text-center py-4 m-0">
                    No offers match &ldquo;{offerSearch.trim()}&rdquo;.
                  </p>
                ) : (
                  filteredOfferables.map((mine) => {
                    const selected = mine.id === selectedMineId;
                    const condLabel = formatConditionShort(mine.condition, mine.itemKind);
                    return (
                      <label
                        key={mine.id}
                        data-testid="existing-offer-card"
                        className="relative block cursor-pointer"
                      >
                        <input
                          type="radio"
                          name={`${idPrefix}existing-offer-id`}
                          value={mine.id}
                          checked={selected}
                          onChange={() => {
                            setProposeMyItemId(mine.id);
                            clearFieldError('existingItem');
                          }}
                          className="sr-only peer"
                        />
                        <span
                          className={`flex items-center gap-3 rounded-xl border p-2.5 transition-colors min-w-0 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--brand-primary)] ${
                            selected
                              ? 'border-[var(--brand-primary)] bg-[var(--brand-soft)]/35'
                              : 'border-[var(--border-default)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                          }`}
                        >
                          <OfferThumb
                            src={mine.imageUrls[0]}
                            fallback="package"
                            tone={selected ? 'brand' : 'neutral'}
                          />
                          <span className="min-w-0 flex-1 space-y-0.5 block">
                            <span className="block text-xs font-bold text-[var(--text-primary)] truncate">
                              {mine.name}
                            </span>
                            <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                              <span className="truncate">{mine.category}</span>
                              <span aria-hidden="true">·</span>
                              <span>{condLabel}</span>
                              {mine.intent !== 'offer_trade' ? (
                                <span className="rounded-full bg-[var(--bg-subtle)] border border-[var(--border-default)] px-1.5 py-0 text-[10px] font-semibold text-[var(--text-secondary)]">
                                  {mine.intent === 'want' ? 'Want' : 'Gift'}
                                </span>
                              ) : null}
                            </span>
                          </span>
                          <span
                            aria-hidden="true"
                            className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                              selected
                                ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                                : 'border border-[var(--border-strong)] bg-[var(--bg-surface)]'
                            }`}
                          >
                            {selected ? <Check className="w-3 h-3 stroke-[3]" /> : null}
                          </span>
                        </span>
                      </label>
                    );
                  })
                )}
              </div>

              {fieldErrors.existingItem ? (
                <p
                  id={`${existingPickerId}-err`}
                  className="text-[11px] font-medium text-[var(--accent-rose)] m-0"
                >
                  {fieldErrors.existingItem}
                </p>
              ) : null}
            </div>
          ) : (
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-3.5 space-y-3">
              <div>
                <label
                  htmlFor={newNameId}
                  className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
                >
                  Offer title <span aria-hidden="true" className="text-[var(--accent-rose)]">*</span>
                </label>
                <input
                  ref={newNameRef}
                  id={newNameId}
                  name="newOfferName"
                  data-testid="new-offer-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={180}
                  value={newName}
                  aria-invalid={fieldErrors.newName ? 'true' : undefined}
                  aria-describedby={fieldErrors.newName ? `${newNameId}-err` : undefined}
                  onChange={(e) => {
                    setNewName(e.target.value);
                    clearFieldError('newName');
                  }}
                  onBlur={() => {
                    if (newName.trim().length > 0) {
                      const err = validateNewName(newName);
                      setFieldErrors((p) => ({ ...p, newName: err }));
                    }
                  }}
                  placeholder="e.g. Sony headphones or 2 hrs design help"
                  className="bv-input text-xs"
                />
                {fieldErrors.newName ? (
                  <p
                    id={`${newNameId}-err`}
                    className="text-[11px] font-medium text-[var(--accent-rose)] mt-1 m-0"
                  >
                    {fieldErrors.newName}
                  </p>
                ) : null}
              </div>

              <div>
                <label
                  htmlFor={newDescId}
                  className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
                >
                  Short description{' '}
                  <span aria-hidden="true" className="text-[var(--accent-rose)]">*</span>
                </label>
                <textarea
                  ref={newDescRef}
                  id={newDescId}
                  name="newOfferDescription"
                  data-testid="new-offer-description"
                  required
                  minLength={3}
                  maxLength={4000}
                  rows={2}
                  value={newDescription}
                  aria-invalid={fieldErrors.newDescription ? 'true' : undefined}
                  aria-describedby={fieldErrors.newDescription ? `${newDescId}-err` : undefined}
                  onChange={(e) => {
                    setNewDescription(e.target.value);
                    clearFieldError('newDescription');
                  }}
                  onBlur={() => {
                    if (newDescription.trim().length > 0) {
                      const err = validateNewDescription(newDescription);
                      setFieldErrors((p) => ({ ...p, newDescription: err }));
                    }
                  }}
                  placeholder="Condition, what's included, or service details…"
                  className="bv-textarea text-xs"
                />
                {fieldErrors.newDescription ? (
                  <p
                    id={`${newDescId}-err`}
                    className="text-[11px] font-medium text-[var(--accent-rose)] mt-1 m-0"
                  >
                    {fieldErrors.newDescription}
                  </p>
                ) : null}
              </div>

              <div
                className={`grid grid-cols-1 gap-2.5 ${
                  newItemKind === 'physical' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
                }`}
              >
                <div>
                  <label
                    htmlFor={newCatId}
                    className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
                  >
                    Category
                  </label>
                  <select
                    id={newCatId}
                    name="newOfferCategory"
                    data-testid="new-offer-category"
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    className="bv-select text-xs"
                  >
                    {OFFER_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor={newKindId}
                    className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
                  >
                    Type
                  </label>
                  <select
                    id={newKindId}
                    name="newOfferKind"
                    data-testid="new-offer-kind"
                    value={newItemKind}
                    onChange={(e) => setNewItemKind(e.target.value as ItemKind)}
                    className="bv-select text-xs"
                  >
                    {ITEM_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {k === 'service'
                          ? 'Skill / Service'
                          : k === 'digital'
                            ? 'Digital'
                            : 'Physical Item'}
                      </option>
                    ))}
                  </select>
                </div>

                {newItemKind === 'physical' ? (
                  <div>
                    <label
                      htmlFor={newCondId}
                      className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
                    >
                      Condition
                    </label>
                    <select
                      id={newCondId}
                      name="newOfferCondition"
                      data-testid="new-offer-condition"
                      value={newCondition}
                      onChange={(e) => setNewCondition(e.target.value as ItemCondition)}
                      className="bv-select text-xs"
                    >
                      {PHYSICAL_CONDITIONS.map((c) => (
                        <option key={c} value={c}>
                          {c
                            .split('_')
                            .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
                            .join(' ')}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}
              </div>

              <div className="space-y-2">
                <ListingImagePicker
                  compact
                  label="Photos (optional)"
                  images={newImageUrls}
                  disabled={busy || autoFilling}
                  onChange={setNewImageUrls}
                  onNotify={onNotify}
                  testIdPrefix={`${idPrefix}new-offer`}
                />
                {newImageUrls.length > 0 ? (
                  <button
                    type="button"
                    disabled={busy || autoFilling}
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

              <p className="text-[11px] text-[var(--text-muted)] m-0 leading-relaxed">
                Also published as an Offer in your catalog using your default location.
              </p>
            </div>
          )}
        </div>
      ) : null}

      {/* Progressive disclosure for optional partial swap on specific listings */}
      {!isGeneral ? (
        <details
          data-testid="partial-offer-disclosure"
          className="group rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/35 px-3 py-2"
        >
          <summary className="text-xs font-semibold text-[var(--text-secondary)] cursor-pointer select-none list-none flex items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
            <span className="flex items-center gap-2 min-w-0">
              <span>Partial swap or specific portion?</span>
              {isPartialOffer ? (
                <span className="rounded-full bg-[var(--brand-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--brand-soft-fg)]">
                  Active
                </span>
              ) : null}
            </span>
            <ChevronDown
              className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>

          <div className="pt-2.5 mt-2 border-t border-[var(--border-default)]/70 space-y-2.5">
            <label
              htmlFor={partialToggleId}
              className="flex items-start gap-2 cursor-pointer"
            >
              <input
                id={partialToggleId}
                name="isPartialOffer"
                data-testid="partial-offer-toggle"
                type="checkbox"
                checked={isPartialOffer}
                onChange={(e) => setIsPartialOffer(e.target.checked)}
                className="mt-0.5 shrink-0"
              />
              <span className="space-y-0.5">
                <span className="block text-xs font-semibold text-[var(--text-primary)]">
                  Only proposing part of this listing
                </span>
                <span className="block text-[11px] text-[var(--text-muted)]">
                  Keeps the rest of their listing open for other swaps.
                </span>
              </span>
            </label>

            {isPartialOffer ? (
              <div>
                <label
                  htmlFor={partialScopeId}
                  className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
                >
                  Which part?
                </label>
                <input
                  id={partialScopeId}
                  name="specifiedScope"
                  type="text"
                  value={specifiedScope}
                  onChange={(e) => setSpecifiedScope(e.target.value)}
                  placeholder="e.g. Just 2 of the chairs, or 1 hour of help"
                  className="bv-input text-xs"
                />
              </div>
            ) : null}
          </div>
        </details>
      ) : null}

      {/* Message box + 1-click starter chips */}
      <div className="space-y-1.5">
        <label
          htmlFor={notesId}
          className="block text-xs font-semibold text-[var(--text-secondary)]"
        >
          Message <span className="font-normal text-[var(--text-muted)]">(optional)</span>
        </label>
        <textarea
          ref={notesRef}
          id={notesId}
          name="notes"
          rows={2}
          value={proposeNotes}
          onChange={(e) => setProposeNotes(e.target.value)}
          placeholder="Add a friendly note about pickup, timing, or details…"
          className="bv-textarea text-xs"
        />
        <div className="flex flex-wrap gap-1.5">
          {noteChips.map((chip) => (
            <button
              key={chip}
              type="button"
              data-testid="proposal-note-chip"
              onClick={() => applyNoteChip(chip)}
              className="rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 hover:bg-[var(--brand-soft)]/50 hover:border-[var(--brand-primary)]/40 hover:text-[var(--brand-soft-fg)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] cursor-pointer transition-colors"
            >
              {chip}
            </button>
          ))}
        </div>
      </div>

      {formError ? (
        <div
          role="alert"
          className="rounded-xl border border-[var(--accent-rose)]/40 bg-[var(--accent-rose-soft)]/50 px-3 py-2 text-xs font-medium text-[var(--accent-rose)]"
        >
          {formError}
        </div>
      ) : null}

      {/* Quiet reassurance + action footer */}
      <div className="pt-2 border-t border-[var(--border-default)] space-y-2.5">
        <p className="text-[11px] text-[var(--text-muted)] m-0">
          {isGift
            ? 'The owner will confirm pickup details in Trades & Chat.'
            : 'Items stay available until both sides accept.'}
        </p>

        <div className={onCancel ? 'flex flex-wrap items-center justify-end gap-2' : ''}>
          {onCancel ? (
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="bv-btn bv-btn-secondary text-xs py-2.5 px-4"
            >
              Cancel
            </button>
          ) : null}
          <button
            type="submit"
            data-testid="send-trade-proposal-btn"
            disabled={busy}
            className={`bv-btn bv-btn-primary justify-center text-xs py-2.5 ${
              onCancel ? 'px-5 flex-1 sm:flex-initial' : 'w-full'
            }`}
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <ArrowLeftRight className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{submitLabel}</span>
          </button>
        </div>
      </div>
    </form>
  );
}
