import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Layers, Loader2, LocateFixed, Plus, Sparkles, Trash2 } from 'lucide-react';
import {
  DELIVERY_METHODS,
  FLEXIBILITIES,
  ITEM_CONDITIONS,
  ITEM_INTENTS,
  ITEM_KINDS,
  type CreateItemInput,
  type DeliveryMethod,
  type Flexibility,
  type ItemCondition,
  type ItemIntent,
  type ItemKind,
  type ListingScope,
  type ReturnWantDraft,
  type SubListingDraft,
} from '../../core/domain/types';
import { ListingImagePicker, type UploadedImageMeta } from '../components/ListingImagePicker';
import { ModalDialog } from '../components/ModalDialog';
import { api, type UserProfileDTO } from '../lib/api';
import type { ByoAiConnection } from '../lib/byo-ai/types';
import { findNearestCuratedPlace, roundPrivacyCoords } from '../lib/locations';

export interface CreateItemFormProps {
  user: UserProfileDTO | null;
  experimentsMode?: boolean;
  byoConnection?: ByoAiConnection | null;
  onCreated: () => void;
  onCancel?: () => void;
  onOpenLocations?: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

interface CreateItemModalProps {
  open: boolean;
  onClose: () => void;
  user: UserProfileDTO | null;
  onCreated: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

const CATEGORIES = [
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

function mapCanonicalCategoryToCreateForm(cat: string): string {
  const lower = cat.toLowerCase();
  if (lower.includes('photo') || lower.includes('camera')) return 'Cameras & Photo';
  if (lower.includes('music') || lower.includes('audio')) return 'Audio & Music';
  if (lower.includes('sport') || lower.includes('cycl') || lower.includes('outdoor')) {
    return 'Cycling & Outdoors';
  }
  if (lower.includes('tool') || lower.includes('diy') || lower.includes('maker')) {
    return 'Tools & Maker';
  }
  if (lower.includes('home') || lower.includes('furniture') || lower.includes('studio')) {
    return 'Home & Studio';
  }
  if (lower.includes('digital') || lower.includes('design') || lower.includes('service')) {
    return 'Design & Creative';
  }
  if (lower.includes('electronic')) return 'Electronics';
  return CATEGORIES.includes(cat) ? cat : 'General';
}

export function CreateItemForm({
  user,
  experimentsMode = false,
  byoConnection: _byoConnection,
  onCreated,
  onCancel,
  onOpenLocations,
  onNotify,
}: CreateItemFormProps) {
  const defaultSavedLocation =
    user?.locations?.find((l) => l.isDefault) ?? user?.locations?.[0] ?? null;
  const [intent, setIntent] = useState<ItemIntent>('offer_trade');
  const [listingScope, setListingScope] = useState<ListingScope>('specific');
  const [parentItemId, setParentItemId] = useState('');
  const [subListings, setSubListings] = useState<SubListingDraft[]>([]);
  const [itemKind, setItemKind] = useState<ItemKind>('physical');
  const [flexibility, setFlexibility] = useState<Flexibility>('category');
  const [condition, setCondition] = useState<ItemCondition>('good');
  const [category, setCategory] = useState('Electronics');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [deliveryMethods, setDeliveryMethods] = useState<DeliveryMethod[]>(['public_meetup']);
  const [locationId, setLocationId] = useState(defaultSavedLocation?.id ?? '');
  const [displayArea, setDisplayArea] = useState(defaultSavedLocation?.displayArea ?? 'Downtown');
  const [customCoords, setCustomCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locatingItemGps, setLocatingItemGps] = useState(false);
  const [logisticsNotes, setLogisticsNotes] = useState('');
  const [availableFrom, setAvailableFrom] = useState('');
  const [availableUntil, setAvailableUntil] = useState('');
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [imageMetaByUrl, setImageMetaByUrl] = useState<Record<string, UploadedImageMeta>>({});

  // Specifications key/value list
  const [specs, setSpecs] = useState<Array<{ key: string; val: string }>>([]);

  // Inline Linked Return-Wants ("What would you take in return?")
  const [desiredSummary, setDesiredSummary] = useState('');
  const [desiredCategories, setDesiredCategories] = useState<string[]>([]);
  const [returnWants, setReturnWants] = useState<ReturnWantDraft[]>([
    { name: '', category: 'Electronics', flexibility: 'category' },
  ]);

  const [submitting, setSubmitting] = useState(false);
  const [autoFilling, setAutoFilling] = useState(false);

  const myGeneralQuery = useQuery({
    queryKey: ['my-general-listings', user?.id],
    queryFn: () =>
      api.listItems({
        ownerId: user?.id,
        listingScope: 'general',
        status: 'available',
        limit: 50,
      }),
    enabled: Boolean(user?.id && listingScope === 'specific'),
  });
  const matchingParents = (myGeneralQuery.data?.items ?? []).filter((g) => g.intent === intent);

  async function handleAutoFillFromPhoto() {
    if (imageUrls.length === 0 || autoFilling) return;
    setAutoFilling(true);
    try {
      const hintParts = [
        name.trim() ? `Current title hint: ${name.trim()}` : '',
        description.trim() ? `Notes: ${description.trim()}` : '',
      ].filter(Boolean);
      const res = await api.parseQuickList(hintParts.join('. '), [], {
        images: imageUrls.map((url) => {
          const meta = imageMetaByUrl[url];
          return {
            url,
            ...(meta?.key ? { key: meta.key } : {}),
            ...(meta?.name ? { name: meta.name } : {}),
            ...(meta?.mimeType ? { mimeType: meta.mimeType } : {}),
          };
        }),
      });
      const first = res.extractedItems?.[0];
      if (!first) {
        onNotify('info', 'Could not extract details from photo');
        return;
      }
      setName(first.name);
      setDescription(first.description);
      setCategory(mapCanonicalCategoryToCreateForm(first.category));
      setItemKind(first.itemKind);
      setCondition(first.condition);
      if (first.deliveryMethods?.length) {
        setDeliveryMethods(first.deliveryMethods);
      }
      const specEntries = Object.entries(first.specifications ?? {}).map(([key, val]) => ({
        key,
        val,
      }));
      if (specEntries.length > 0) {
        setSpecs(specEntries);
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

  function toggleDelivery(method: DeliveryMethod) {
    setDeliveryMethods((prev) =>
      prev.includes(method)
        ? prev.length > 1
          ? prev.filter((m) => m !== method)
          : prev
        : [...prev, method]
    );
  }

  function toggleDesiredCategory(cat: string) {
    setDesiredCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    setSubmitting(true);

    try {
      const loc = user.locations?.find((l) => l.id === locationId);
      const specMap: Record<string, string> = {};
      for (const s of specs) {
        if (s.key.trim() && s.val.trim()) {
          specMap[s.key.trim()] = s.val.trim();
        }
      }

      const validReturnWants =
        intent === 'offer_trade'
          ? returnWants.filter((w) => w.name.trim().length >= 2)
          : [];

      const validSubListings =
        listingScope === 'general'
          ? subListings
              .filter((s) => s.name.trim().length >= 2)
              .map((s) => ({
                ...s,
                name: s.name.trim(),
                category: (s.category || category).trim(),
                description: s.description?.trim() || undefined,
              }))
          : [];

      const payload: CreateItemInput = {
        intent,
        listingScope,
        parentItemId: listingScope === 'specific' && parentItemId ? parentItemId : null,
        itemKind,
        flexibility,
        condition: itemKind === 'physical' ? condition : 'not_applicable',
        category,
        name: name.trim(),
        description: description.trim(),
        imageUrls,
        specifications: specMap,
        locationId: loc ? loc.id : null,
        lat: loc ? loc.lat : (customCoords?.lat ?? null),
        lng: loc ? loc.lng : (customCoords?.lng ?? null),
        displayArea: loc ? loc.displayArea : displayArea.trim() || null,
        deliveryMethods,
        availableFrom: availableFrom ? new Date(availableFrom).toISOString() : null,
        availableUntil: availableUntil ? new Date(availableUntil).toISOString() : null,
        fixedDate: null,
        logisticsNotes: logisticsNotes.trim() || null,
        desiredCategories: intent === 'offer_trade' ? desiredCategories : [],
        desiredSummary: intent === 'offer_trade' ? desiredSummary.trim() || null : null,
        returnWants: validReturnWants,
        subListings: validSubListings,
        projectId: null,
      };

      const created = await api.createItem(payload);
      const rwCount = created.createdReturnWants?.length ?? validReturnWants.length;
      const subCount = created.createdSubListings?.length ?? validSubListings.length;
      const detailParts = [
        created.item.name,
        subCount > 0 ? `+ ${subCount} sub-listing(s)` : '',
        rwCount > 0 ? `+ ${rwCount} return-want(s)` : '',
      ].filter(Boolean);
      onNotify('success', 'Listing published!', detailParts.join(' '));
      setName('');
      setDescription('');
      setDesiredSummary('');
      setReturnWants([{ name: '', category: 'Electronics', flexibility: 'category' }]);
      setSubListings([]);
      setParentItemId('');
      setListingScope('specific');
      setImageUrls([]);
      setSpecs([]);
      onCreated();
    } catch (err) {
      onNotify('error', 'Failed to create item', err instanceof Error ? err.message : undefined);
    } finally {
      setSubmitting(false);
    }
  }

  function handleUseMyLocationForItem() {
    if (locatingItemGps) return;
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      onNotify('info', 'Browser geolocation unavailable', 'Use Profile → Locations to pick a city.');
      return;
    }
    setLocatingItemGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const rounded = roundPrivacyCoords(pos.coords.latitude, pos.coords.longitude, 2);
        setLocationId('');
        setCustomCoords(rounded);
        void api
          .reverseGeocode(rounded.lat, rounded.lng)
          .then((res) => {
            const nearest = findNearestCuratedPlace(rounded.lat, rounded.lng);
            const resolvedArea =
              res.displayArea && res.displayArea !== 'My Neighborhood'
                ? res.displayArea
                : nearest?.displayArea ?? res.displayArea ?? 'My Neighborhood';
            setDisplayArea(resolvedArea);
          })
          .catch(() => {
            const nearest = findNearestCuratedPlace(rounded.lat, rounded.lng);
            if (nearest) setDisplayArea(nearest.displayArea);
          })
          .finally(() => setLocatingItemGps(false));
      },
      () => {
        setLocatingItemGps(false);
        onNotify('info', 'Could not read current location');
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 120_000 }
    );
  }

  const returnWantsSection =
    intent === 'offer_trade' ? (
      <div
        className="rounded-xl p-4 border space-y-3"
        style={{
          backgroundColor: 'var(--bg-subtle)',
          borderColor: 'var(--border-strong)',
        }}
      >
        <div>
          <h2 className="text-sm font-bold text-[var(--text-primary)]">
            What would you take in return?
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Automatically spawns linked &ldquo;want&rdquo; nodes so 2-way swaps and 3-way cycles never starve.
          </p>
        </div>

        <div>
          <label htmlFor="desired-summary" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
            Return Preference Summary
          </label>
          <input
            id="desired-summary"
            type="text"
            value={desiredSummary}
            onChange={(e) => setDesiredSummary(e.target.value)}
            placeholder="e.g. Gravel bike, studio monitors, or mechanical keyboard"
            className="bv-input text-xs"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => toggleDesiredCategory(c)}
              className={`text-[11px] px-2.5 py-1 rounded-full border cursor-pointer ${
                desiredCategories.includes(c)
                  ? 'border-[var(--brand-primary)] bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] font-semibold'
                  : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              Linked Return-Want Cards ({returnWants.length}/5)
            </span>
            {returnWants.length < 5 ? (
              <button
                type="button"
                onClick={() =>
                  setReturnWants((p) => [
                    ...p,
                    {
                      name: '',
                      category: 'Electronics',
                      flexibility: 'category',
                    },
                  ])
                }
                className="bv-btn bv-btn-secondary text-xs py-1 px-2"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Return Want
              </button>
            ) : null}
          </div>
          {returnWants.map((rw, idx) => (
            <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
              <input
                type="text"
                placeholder="Item wanted (e.g. Shure SM7B mic)"
                value={rw.name}
                onChange={(e) =>
                  setReturnWants((p) =>
                    p.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                  )
                }
                className="bv-input sm:col-span-6 text-xs"
              />
              <select
                aria-label="Return want category"
                value={rw.category}
                onChange={(e) =>
                  setReturnWants((p) =>
                    p.map((x, i) => (i === idx ? { ...x, category: e.target.value } : x))
                  )
                }
                className="bv-select sm:col-span-4 text-xs"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setReturnWants((p) => p.filter((_, i) => i !== idx))}
                aria-label="Remove return want"
                className="bv-btn bv-btn-ghost sm:col-span-2 text-xs py-1"
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      </div>
    ) : null;

  const secondaryDetailsFields = (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="item-flexibility" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
            Match Flexibility
          </label>
          <select
            id="item-flexibility"
            value={flexibility}
            onChange={(e) => setFlexibility(e.target.value as Flexibility)}
            className="bv-select"
          >
            {FLEXIBILITIES.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label htmlFor="item-area" className="block text-xs font-semibold text-[var(--text-secondary)]">
              Location / Saved Place
            </label>
            {onOpenLocations ? (
              <button
                type="button"
                data-testid="create-item-manage-locations"
                onClick={onOpenLocations}
                className="text-[11px] font-semibold text-[var(--brand-primary)] hover:underline cursor-pointer border-0 bg-transparent p-0"
              >
                Manage locations
              </button>
            ) : null}
          </div>
          {user?.locations && user.locations.length > 0 ? (
            <div className="space-y-1.5">
              <select
                id="item-area"
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="bv-select"
              >
                <option value="">Custom ({displayArea})</option>
                {user.locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.label} — {loc.displayArea}
                  </option>
                ))}
              </select>
              {!locationId ? (
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    aria-label="Custom neighborhood or city"
                    value={displayArea}
                    onChange={(e) => setDisplayArea(e.target.value)}
                    placeholder="Neighborhood or city"
                    className="bv-input text-xs flex-1"
                  />
                  <button
                    type="button"
                    disabled={locatingItemGps}
                    onClick={handleUseMyLocationForItem}
                    className="bv-btn bv-btn-secondary text-xs py-1.5 px-2.5 shrink-0"
                  >
                    <LocateFixed className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                    <span>{locatingItemGps ? 'Locating…' : 'Use GPS'}</span>
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <input
                id="item-area"
                type="text"
                value={displayArea}
                onChange={(e) => setDisplayArea(e.target.value)}
                placeholder="Neighborhood or city"
                className="bv-input flex-1"
              />
              <button
                type="button"
                disabled={locatingItemGps}
                onClick={handleUseMyLocationForItem}
                className="bv-btn bv-btn-secondary text-xs py-2 px-2.5 shrink-0"
              >
                <LocateFixed className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                <span>{locatingItemGps ? 'Locating…' : 'Use my location'}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Delivery methods */}
      <div>
        <span className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
          Delivery Methods
        </span>
        <div className="flex flex-wrap gap-2">
          {DELIVERY_METHODS.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => toggleDelivery(m)}
              className={`bv-btn text-xs py-1 px-2.5 ${
                deliveryMethods.includes(m)
                  ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] border-[var(--brand-primary)]'
                  : 'bv-btn-secondary'
              }`}
            >
              {m.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      {/* Specifications */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[var(--text-secondary)]">
            Structured Specs (mount, size, wattage…)
          </span>
          <button
            type="button"
            onClick={() => setSpecs((p) => [...p, { key: '', val: '' }])}
            className="bv-btn bv-btn-ghost text-xs py-1 px-2"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Spec
          </button>
        </div>
        {specs.map((row, idx) => (
          <div key={idx} className="grid grid-cols-12 gap-2">
            <input
              type="text"
              placeholder="Spec name (e.g. mount)"
              value={row.key}
              onChange={(e) =>
                setSpecs((p) =>
                  p.map((r, i) => (i === idx ? { ...r, key: e.target.value } : r))
                )
              }
              className="bv-input col-span-5 text-xs"
            />
            <input
              type="text"
              placeholder="Value (e.g. Sony E)"
              value={row.val}
              onChange={(e) =>
                setSpecs((p) =>
                  p.map((r, i) => (i === idx ? { ...r, val: e.target.value } : r))
                )
              }
              className="bv-input col-span-6 text-xs"
            />
            <button
              type="button"
              onClick={() => setSpecs((p) => p.filter((_, i) => i !== idx))}
              className="bv-btn bv-btn-ghost col-span-1 p-1"
              aria-label="Remove spec"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>

      {/* Temporal availability */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label htmlFor="avail-from" className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
            Available From
          </label>
          <input
            id="avail-from"
            type="date"
            value={availableFrom}
            onChange={(e) => setAvailableFrom(e.target.value)}
            className="bv-input text-xs"
          />
        </div>
        <div>
          <label htmlFor="avail-until" className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
            Available Until
          </label>
          <input
            id="avail-until"
            type="date"
            value={availableUntil}
            onChange={(e) => setAvailableUntil(e.target.value)}
            className="bv-input text-xs"
          />
        </div>
        <div>
          <label htmlFor="logistics-notes" className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
            Logistics Notes
          </label>
          <input
            id="logistics-notes"
            type="text"
            value={logisticsNotes}
            onChange={(e) => setLogisticsNotes(e.target.value)}
            placeholder="Weekends preferred"
            className="bv-input text-xs"
          />
        </div>
      </div>
    </div>
  );

  return (
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Intent Selector */}
        <div>
          <span className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
            Listing Intent
          </span>
          <div className="grid grid-cols-3 gap-2">
            {ITEM_INTENTS.map((val) => {
              const title =
                val === 'offer_trade'
                  ? experimentsMode
                    ? 'Offering to Trade'
                    : 'Offer Trade'
                  : val === 'offer_gift'
                    ? experimentsMode
                      ? 'Free Gift'
                      : 'Gift It Forward'
                    : experimentsMode
                      ? 'Looking For'
                      : 'Want / Seeking';
              return (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    setIntent(val);
                    setParentItemId('');
                  }}
                  className={`bv-btn text-xs py-2.5 ${
                    intent === val
                      ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                      : 'bv-btn-secondary'
                  }`}
                >
                  {title}
                </button>
              );
            })}
          </div>
        </div>

        {/* Listing Scope Selector (Specific vs General) */}
        <fieldset className="space-y-2 border-0 p-0 m-0">
          <legend className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
            Listing Scope
          </legend>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              data-testid="scope-specific"
              aria-pressed={listingScope === 'specific'}
              onClick={() => setListingScope('specific')}
              className={`bv-btn text-xs py-2 ${
                listingScope === 'specific'
                  ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                  : 'bv-btn-secondary'
              }`}
            >
              Specific Listing
            </button>
            <button
              type="button"
              data-testid="scope-general"
              aria-pressed={listingScope === 'general'}
              onClick={() => {
                setListingScope('general');
                setParentItemId('');
                if (flexibility === 'strict') setFlexibility('any');
              }}
              className={`bv-btn text-xs py-2 ${
                listingScope === 'general'
                  ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                  : 'bv-btn-secondary'
              }`}
            >
              <Layers className="w-3.5 h-3.5" aria-hidden="true" />
              <span>General Listing</span>
            </button>
          </div>
          {listingScope === 'general' ? (
            <p className="text-[11px] text-[var(--text-secondary)]">
              General listings stay open across multiple partial offers and can contain specified sub-listings.
            </p>
          ) : matchingParents.length > 0 ? (
            <div>
              <label
                htmlFor="parent-listing-select"
                className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1"
              >
                Attach as sub-listing of (optional)
              </label>
              <select
                id="parent-listing-select"
                data-testid="parent-listing-select"
                value={parentItemId}
                onChange={(e) => setParentItemId(e.target.value)}
                className="bv-select text-xs"
              >
                <option value="">Standalone specific listing</option>
                {matchingParents.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.category})
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </fieldset>

        {listingScope === 'general' ? (
          <div
            className="rounded-xl p-4 border space-y-3"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-strong)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  Specified Sub-Listings (optional)
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Break out specific items or services under this general listing so people can claim or match them individually.
                </p>
              </div>
              {subListings.length < 10 ? (
                <button
                  type="button"
                  data-testid="add-inline-sub-listing"
                  onClick={() =>
                    setSubListings((p) => [
                      ...p,
                      { name: '', category, description: '', specifications: {} },
                    ])
                  }
                  className="bv-btn bv-btn-secondary text-xs py-1 px-2.5 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add Sub-Listing</span>
                </button>
              ) : null}
            </div>
            {subListings.map((sub, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <input
                  type="text"
                  data-testid={`inline-sub-listing-name-${idx}`}
                  placeholder="Sub-listing title (e.g. Aputure Light Dome)"
                  value={sub.name}
                  onChange={(e) =>
                    setSubListings((p) =>
                      p.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x))
                    )
                  }
                  className="bv-input sm:col-span-5 text-xs"
                />
                <input
                  type="text"
                  data-testid={`inline-sub-listing-desc-${idx}`}
                  placeholder="Short detail (optional)"
                  value={sub.description ?? ''}
                  onChange={(e) =>
                    setSubListings((p) =>
                      p.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x))
                    )
                  }
                  className="bv-input sm:col-span-5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => setSubListings((p) => p.filter((_, i) => i !== idx))}
                  className="bv-btn bv-btn-ghost sm:col-span-2 text-xs py-1"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        ) : null}

        {/* Basic Info */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label htmlFor="item-name" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Title
            </label>
            <input
              id="item-name"
              required
              minLength={2}
              maxLength={180}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Sony A7 III Mirrorless Camera Body"
              className="bv-input"
            />
          </div>

          <div>
            <label htmlFor="item-category" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Category
            </label>
            <select
              id="item-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="bv-select"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="item-kind" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Item Kind
            </label>
            <select
              id="item-kind"
              value={itemKind}
              onChange={(e) => {
                const next = e.target.value as ItemKind;
                setItemKind(next);
                if (next === 'digital' && !deliveryMethods.includes('digital')) {
                  setDeliveryMethods(['digital']);
                }
              }}
              className="bv-select"
            >
              {ITEM_KINDS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>

          <div className={experimentsMode ? 'sm:col-span-2' : ''}>
            <label htmlFor="item-condition" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Condition
            </label>
            <select
              id="item-condition"
              value={itemKind === 'physical' ? condition : 'not_applicable'}
              disabled={itemKind !== 'physical'}
              onChange={(e) => setCondition(e.target.value as ItemCondition)}
              className="bv-select"
            >
              {ITEM_CONDITIONS.map((c) => (
                <option key={c} value={c}>
                  {c.replace('_', ' ')}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="item-desc" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
              Description (include negations like &ldquo;NO cracked screens&rdquo; for AI accuracy)
            </label>
            <textarea
              id="item-desc"
              rows={3}
              required
              minLength={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Clean shutter count, includes 2 batteries. No damaged lenses please."
              className="bv-textarea"
            />
          </div>

          <div className="sm:col-span-2 space-y-2">
            <ListingImagePicker
              images={imageUrls}
              onChange={setImageUrls}
              onUploadedMeta={(metaList) => {
                setImageMetaByUrl((prev) => {
                  const next = { ...prev };
                  for (const m of metaList) {
                    next[m.url] = m;
                  }
                  return next;
                });
              }}
              onNotify={onNotify}
              testIdPrefix="create-item"
            />
            {imageUrls.length > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-3 py-2">
                <span className="text-[11px] text-[var(--text-secondary)]">
                  Want AI to draft the title, category, specs &amp; description from your photo?
                </span>
                <button
                  type="button"
                  data-testid="create-item-autofill-photo"
                  disabled={autoFilling || submitting}
                  onClick={() => void handleAutoFillFromPhoto()}
                  className="bv-btn bv-btn-secondary text-xs py-1 px-2.5 shrink-0"
                >
                  {autoFilling ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                  )}
                  <span>{autoFilling ? 'Analyzing photo…' : 'Auto-fill from Photo'}</span>
                </button>
              </div>
            ) : null}
          </div>
        </div>

        {experimentsMode ? (
          <>
            {returnWantsSection}
            <details className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/35 p-3">
              <summary className="text-xs font-semibold text-[var(--text-secondary)] cursor-pointer select-none">
                Optional details (location, delivery, specs &amp; dates)
              </summary>
              <div className="pt-3">{secondaryDetailsFields}</div>
            </details>
          </>
        ) : (
          <>
            {secondaryDetailsFields}
            {returnWantsSection}
          </>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-default)]">
          {onCancel ? (
            <button type="button" onClick={onCancel} className="bv-btn bv-btn-secondary">
              Cancel
            </button>
          ) : null}
          <button type="submit" disabled={submitting} className="bv-btn bv-btn-primary">
            {submitting ? 'Publishing…' : 'Publish Listing'}
          </button>
        </div>
      </form>
  );
}

export function CreateItemModal({
  open,
  onClose,
  user,
  onCreated,
  onNotify,
}: CreateItemModalProps) {
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Create Listing"
      subtitle="Post an offer, gift, or want with photos and meetup preferences"
      size="lg"
    >
      <CreateItemForm
        user={user}
        onCreated={() => {
          onCreated();
          onClose();
        }}
        onCancel={onClose}
        onNotify={onNotify}
      />
    </ModalDialog>
  );
}
