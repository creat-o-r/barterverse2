import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, Loader2, Package, Plus, Sparkles } from 'lucide-react';
import {
  ITEM_CONDITIONS,
  ITEM_KINDS,
  type CreateItemInput,
  type ItemCondition,
  type ItemKind,
} from '../../core/domain/types';
import { api, type ItemDTO, type UserProfileDTO } from '../lib/api';
import { ListingImagePicker } from './ListingImagePicker';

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
  onSuccess: (createdTradeId?: string) => void;
  onCancel?: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

function defaultCategoryForTarget(targetCategory: string): string {
  return OFFER_CATEGORIES.includes(targetCategory) ? targetCategory : 'General';
}

export function MakeOfferComposer({
  targetItem,
  user,
  idPrefix = '',
  hideHeader = false,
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
  const [proposeNotes, setProposeNotes] = useState('');
  const [isPartialOffer, setIsPartialOffer] = useState(
    () => targetItem.listingScope === 'general'
  );
  const [specifiedScope, setSpecifiedScope] = useState('');
  const [targetSubListingId, setTargetSubListingId] = useState('');

  // Inline new offer listing state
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

  const existingSelectRef = useRef<HTMLSelectElement>(null);
  const newNameRef = useRef<HTMLInputElement>(null);
  const newDescRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setOfferSource('existing');
    setSourceTouched(false);
    setProposeMyItemId('');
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

  // Auto-select "New listing" when the user has zero available listings to offer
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

  const selectedMineId = proposeMyItemId || myOfferables[0]?.id || '';
  const selectedMineItem = myOfferables.find((i) => i.id === selectedMineId) ?? null;

  const isGift = effectiveTarget.intent === 'offer_gift';
  const showSubPicker = effectiveTarget.listingScope === 'general' && availableSubListings.length > 0;
  const showPartialToggle = effectiveTarget.listingScope === 'specific';
  const showScopeInput =
    (effectiveTarget.listingScope === 'general' && !targetSubListingId) ||
    (effectiveTarget.listingScope === 'specific' && isPartialOffer);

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
    const chosenSubId =
      effectiveTarget.listingScope === 'general' && targetSubListingId
        ? targetSubListingId
        : null;
    const effectivePartial =
      effectiveTarget.listingScope === 'general' ? !chosenSubId : isPartialOffer;

    if (effectiveTarget.intent === 'offer_gift') {
      return api.createTrade({
        title: chosenSubId
          ? `Gift Claim (Sub-listing): ${effectiveTarget.name}`
          : `Gift Claim: ${effectiveTarget.name}`,
        notes: proposeNotes.trim() || `Requesting ${effectiveTarget.name} via Gift It Forward.`,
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
      throw new Error('Select an available listing or create a new one to offer.');
    }

    if (effectiveTarget.intent === 'want') {
      return api.createTrade({
        title: effectivePartial
          ? `Partial Offer for Want: ${effectiveTarget.name}`
          : `Offer for Want: ${effectiveTarget.name}`,
        notes: proposeNotes.trim(),
        proposalKind:
          effectivePartial || effectiveTarget.listingScope === 'general' ? 'partial' : 'full',
        cycleDepth: 2,
        legs: [
          {
            fromUserId: user.id,
            toUserId: effectiveTarget.ownerId,
            itemId: offeredItemId,
            wantItemId: chosenSubId ?? effectiveTarget.id,
            isPartial: effectivePartial || effectiveTarget.listingScope === 'general',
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
          isPartial: isPartialOffer && effectiveTarget.listingScope === 'specific',
          specifiedScope:
            isPartialOffer && effectiveTarget.listingScope === 'specific' ? cleanScope : null,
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
        onNotify('error', 'Could not propose trade', msg);
      } finally {
        setBusy(false);
      }
      return;
    }

    if (offerSource === 'existing') {
      if (!selectedMineId) {
        const msg = 'Select one of your available listings or switch to New listing.';
        setFieldErrors({ existingItem: msg });
        setFormError(msg);
        existingSelectRef.current?.focus();
        return;
      }

      setBusy(true);
      try {
        const tradeRes = await sendTradeWithItem(selectedMineId);
        await qc.invalidateQueries({ queryKey: ['trades'] });
        onNotify(
          'success',
          'Offer sent!',
          `Check Trades & Chat to coordinate with ${effectiveTarget.ownerName}.`
        );
        onSuccess(tradeRes.trade.id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not send trade proposal.';
        setFormError(msg);
        onNotify('error', 'Could not propose trade', msg);
      } finally {
        setBusy(false);
      }
      return;
    }

    // New listing branch
    const nextErrors: FieldErrors = {
      newName: validateNewName(newName),
      newDescription: validateNewDescription(newDescription),
    };
    if (nextErrors.newName || nextErrors.newDescription) {
      setFieldErrors(nextErrors);
      setFormError('Fix the highlighted fields before sending your offer.');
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
      onNotify('error', 'Cannot send offer yet', msg);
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
        'Offer sent!',
        `Listed "${createdItemName}" and proposed a swap with ${effectiveTarget.ownerName}.`
      );
      onSuccess(tradeRes.trade.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not send trade proposal.';
      if (createdItemId) {
        await Promise.all([
          qc.invalidateQueries({ queryKey: ['items'] }),
          qc.invalidateQueries({ queryKey: ['my-available-items'] }),
          qc.invalidateQueries({ queryKey: ['my-items-for-matches'] }),
        ]);
        setOfferSource('existing');
        setSourceTouched(true);
        setProposeMyItemId(createdItemId);
        const recoveryMsg = `${msg} Your new listing was saved and selected above — fix the issue and resend without duplicating it.`;
        setFormError(recoveryMsg);
        onNotify(
          'error',
          'Listing saved, offer not sent',
          'Your new listing was saved and selected above — fix the issue and resend without duplicating it.'
        );
      } else {
        setFormError(msg);
        onNotify('error', 'Could not create offer', msg);
      }
    } finally {
      setBusy(false);
    }
  }

  const headerTitle = isGift
    ? 'Request This Gift'
    : effectiveTarget.listingScope === 'general'
      ? 'Propose Partial / Sub-Offer'
      : effectiveTarget.intent === 'want'
        ? 'Offer Something They Want'
        : 'Make an Offer';

  const headerSubtitle = isGift
    ? 'Send a friendly pickup note to claim this gift.'
    : effectiveTarget.listingScope === 'general'
      ? 'General listing stays open for other partial offers.'
      : 'Offer one of your existing listings or create a new listing inline.';

  const submitLabel = busy
    ? offerSource === 'new' && !isGift
      ? 'Creating & Sending…'
      : 'Sending…'
    : isGift
      ? 'Claim Gift'
      : offerSource === 'new'
        ? 'Create & Send Offer'
        : effectiveTarget.listingScope === 'general' && !targetSubListingId
          ? 'Send Partial Proposal'
          : 'Send Trade Proposal';

  const existingSelectId = `${idPrefix}propose-my-item`;
  const targetSubId = `${idPrefix}propose-target-sub`;
  const partialToggleId = `${idPrefix}partial-offer-toggle`;
  const partialScopeId = `${idPrefix}partial-scope-input`;
  const notesId = `${idPrefix}propose-notes`;
  const newNameId = `${idPrefix}new-offer-name`;
  const newDescId = `${idPrefix}new-offer-description`;
  const newCatId = `${idPrefix}new-offer-category`;
  const newKindId = `${idPrefix}new-offer-kind`;
  const newCondId = `${idPrefix}new-offer-condition`;
  const sourceRadioName = `${idPrefix}offer-source`;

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

      {showSubPicker ? (
        <div>
          <label
            htmlFor={targetSubId}
            className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
          >
            Target Portion / Specified Sub-Listing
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
                Specified sub-listing: {sub.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {showPartialToggle ? (
        <div className="flex items-start gap-2">
          <input
            id={partialToggleId}
            name="isPartialOffer"
            data-testid="partial-offer-toggle"
            type="checkbox"
            checked={isPartialOffer}
            onChange={(e) => setIsPartialOffer(e.target.checked)}
            className="mt-0.5"
          />
          <label
            htmlFor={partialToggleId}
            className="text-xs font-medium text-[var(--text-secondary)] cursor-pointer leading-snug"
          >
            Propose as partial / sub-offer (specify scope without locking full pool)
          </label>
        </div>
      ) : null}

      {showScopeInput ? (
        <div>
          <label
            htmlFor={partialScopeId}
            className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
          >
            Specific portion or sub-offer scope
          </label>
          <input
            id={partialScopeId}
            name="specifiedScope"
            type="text"
            value={specifiedScope}
            onChange={(e) => setSpecifiedScope(e.target.value)}
            placeholder="e.g. Just the C-stand + diffusion cloth, or 2 hours of setup"
            className="bv-input text-xs"
          />
        </div>
      ) : null}

      {!isGift ? (
        <div className="space-y-3">
          <fieldset className="border-0 p-0 m-0 min-w-0">
            <legend className="text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
              What are you offering?
            </legend>
            <div className="grid grid-cols-2 gap-2">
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
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-bold transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--brand-primary)] ${
                    offerSource === 'existing'
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-soft)] text-[var(--brand-soft-fg)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-subtle)]/50 text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <Package className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    Existing listing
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
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-bold transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--brand-primary)] ${
                    offerSource === 'new'
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-soft)] text-[var(--brand-soft-fg)]'
                      : 'border-[var(--border-default)] bg-[var(--bg-subtle)]/50 text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">New listing</span>
                </span>
              </label>
            </div>
          </fieldset>

          {offerSource === 'existing' ? (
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
                    {effectiveTarget.name}
                  </span>
                </div>
              ) : null}

              <div>
                <label
                  htmlFor={existingSelectId}
                  className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
                >
                  Offer one of your available items
                </label>
                <select
                  ref={existingSelectRef}
                  id={existingSelectId}
                  name="myItemId"
                  value={selectedMineId}
                  aria-invalid={fieldErrors.existingItem ? 'true' : undefined}
                  aria-describedby={fieldErrors.existingItem ? `${existingSelectId}-err` : undefined}
                  onChange={(e) => {
                    setProposeMyItemId(e.target.value);
                    clearFieldError('existingItem');
                  }}
                  className="bv-select text-xs"
                >
                  {myItemsQuery.isLoading ? (
                    <option value="">Loading your listings…</option>
                  ) : myOfferables.length === 0 ? (
                    <option value="">No available items yet</option>
                  ) : (
                    myOfferables.map((mine) => {
                      const intentSuffix =
                        mine.intent === 'want'
                          ? ' · Want'
                          : mine.intent === 'offer_gift'
                            ? ' · Gift'
                            : '';
                      return (
                        <option key={mine.id} value={mine.id}>
                          {mine.name} ({mine.category}
                          {intentSuffix})
                        </option>
                      );
                    })
                  )}
                </select>
                {fieldErrors.existingItem ? (
                  <p
                    id={`${existingSelectId}-err`}
                    className="text-[11px] font-medium text-[var(--accent-rose)] mt-1 m-0"
                  >
                    {fieldErrors.existingItem}
                  </p>
                ) : null}
              </div>

              {!myItemsQuery.isLoading && myOfferables.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/40 p-3 text-center space-y-2">
                  <p className="text-xs text-[var(--text-secondary)] m-0">
                    You don&apos;t have any available listings yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setOfferSource('new');
                      setSourceTouched(true);
                      setFormError(null);
                      setFieldErrors({});
                    }}
                    className="bv-btn bv-btn-secondary w-full justify-center text-xs"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Create a new offer listing instead</span>
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/35 p-3 space-y-3">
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
                  Description <span aria-hidden="true" className="text-[var(--accent-rose)]">*</span>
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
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
                Publishes an available Offer Trade listing using your saved default location &amp;
                delivery preferences and attaches it to this proposal.
              </p>
            </div>
          )}
        </div>
      ) : null}

      <div>
        <label
          htmlFor={notesId}
          className="block text-xs font-semibold text-[var(--text-secondary)] mb-1"
        >
          Message / pickup notes (optional)
        </label>
        <input
          id={notesId}
          name="notes"
          type="text"
          value={proposeNotes}
          onChange={(e) => setProposeNotes(e.target.value)}
          placeholder="Can meet downtown Saturday morning or ship via courier."
          className="bv-input text-xs"
        />
      </div>

      {formError ? (
        <div
          role="alert"
          className="rounded-xl border border-[var(--accent-rose)]/40 bg-[var(--accent-rose-soft)]/50 px-3 py-2 text-xs font-medium text-[var(--accent-rose)]"
        >
          {formError}
        </div>
      ) : null}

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
    </form>
  );
}
