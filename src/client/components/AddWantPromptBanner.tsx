import { useState, type FormEvent } from 'react';
import { ArrowLeftRight, CheckCircle2, Loader2, Plus, Sparkles, X, Zap } from 'lucide-react';
import { api, type ItemDTO, type UserProfileDTO } from '../lib/api';

interface AddWantPromptBannerProps {
  user: UserProfileDTO;
  offerNames: string[];
  offerId?: string;
  onWantCreated: (item: ItemDTO) => void;
  onOpenWantForm: () => void;
  onOpenQuickListWants: (prefill?: string) => void;
  onViewMatches: (itemId?: string) => void;
  onDismiss: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

const WANT_CATEGORIES = [
  'General',
  'Electronics',
  'Cameras & Photo',
  'Audio & Music',
  'Cycling & Outdoors',
  'Tools & Maker',
  'Design & Creative',
  'Home & Studio',
  'Books & Media',
];

function inferWantCategory(raw: string): string {
  const l = raw.toLowerCase();
  if (/\b(lens|camera|tripod|fuji|sony|canon|nikon|gopro)\b/.test(l)) return 'Cameras & Photo';
  if (/\b(mic|microphone|headphone|monitor|synth|guitar|speaker|audio|interface)\b/.test(l)) {
    return 'Audio & Music';
  }
  if (/\b(bike|bicycle|gravel|tent|kayak|camp|ski|board|backpack|trek)\b/.test(l)) {
    return 'Cycling & Outdoors';
  }
  if (/\b(drill|saw|wrench|tool|sander|workbench|makita|dewalt)\b/.test(l)) return 'Tools & Maker';
  if (/\b(lamp|desk|chair|table|espresso|coffee|sofa|blender|kitchen)\b/.test(l)) {
    return 'Home & Studio';
  }
  if (/\b(book|vinyl|record|novel|comic|game)\b/.test(l)) return 'Books & Media';
  if (/\b(figma|design|logo|template|ui|illustration)\b/.test(l)) return 'Design & Creative';
  if (/\b(laptop|macbook|keyboard|mouse|iphone|ipad|tablet|usb|ssd|gpu|keychron)\b/.test(l)) {
    return 'Electronics';
  }
  return 'General';
}

export function AddWantPromptBanner({
  user,
  offerNames,
  offerId,
  onWantCreated,
  onOpenWantForm,
  onOpenQuickListWants,
  onViewMatches,
  onDismiss,
  onNotify,
}: AddWantPromptBannerProps) {
  const [wantText, setWantText] = useState('');
  const [category, setCategory] = useState('General');
  const [categoryTouched, setCategoryTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [addedWants, setAddedWants] = useState<ItemDTO[]>([]);

  const offerSummary =
    offerNames.length === 1
      ? `"${offerNames[0]}"`
      : offerNames.length > 1
        ? `${offerNames.length} offers`
        : 'your offer';

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = wantText.trim();
    if (trimmed.length < 2 || submitting) return;

    setSubmitting(true);
    try {
      const defLoc = user.locations?.find((l) => l.isDefault) ?? user.locations?.[0] ?? null;
      const defaultMethods = user.logisticsPreferences?.defaultDeliveryMethods;
      const resolvedCategory = categoryTouched ? category : inferWantCategory(trimmed);
      const res = await api.createItem({
        intent: 'want',
        listingScope: 'specific',
        itemKind: 'physical',
        flexibility: 'category',
        condition: 'good',
        status: 'available',
        category: resolvedCategory,
        name: trimmed,
        description: `Looking for ${trimmed} to trade.`,
        imageUrls: [],
        specifications: {},
        locationId: defLoc?.id ?? null,
        lat: defLoc?.lat ?? null,
        lng: defLoc?.lng ?? null,
        displayArea: defLoc?.displayArea ?? null,
        locations: defLoc
          ? [
              {
                locationId: defLoc.id,
                label: defLoc.label,
                displayArea: defLoc.displayArea,
                lat: defLoc.lat ?? null,
                lng: defLoc.lng ?? null,
              },
            ]
          : [],
        deliveryMethods: defaultMethods?.length ? [...defaultMethods] : ['public_meetup'],
        availableFrom: null,
        availableUntil: null,
        fixedDate: null,
        logisticsNotes: null,
        desiredCategories: [],
        desiredSummary: null,
        returnWants: [],
        subListings: [],
        projectId: null,
      });

      setAddedWants((prev) => [...prev, res.item]);
      setWantText('');
      setCategory('General');
      setCategoryTouched(false);
      onWantCreated(res.item);
      onNotify('success', 'Want listing added!', `${res.item.name} is now live for matching.`);
    } catch (err) {
      onNotify(
        'error',
        'Could not add Want listing',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="region"
      aria-label="Add want listings for matches"
      data-testid="post-publish-want-prompt"
      className="mb-5 bv-card p-4 sm:p-5 space-y-3"
      style={{
        backgroundColor: 'color-mix(in srgb, var(--accent-indigo-soft) 40%, var(--bg-surface))',
        borderColor: 'color-mix(in srgb, var(--accent-indigo) 32%, var(--border-default))',
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="w-4 h-4 text-[var(--accent-indigo)] shrink-0" aria-hidden="true" />
            <h2 className="text-sm font-extrabold text-[var(--text-primary)] m-0">
              What would you take in return?
            </h2>
          </div>
          <p className="text-xs text-[var(--text-secondary)] m-0">
            Your offer {offerSummary} is live. Add separate Want listings so BarterVerse can create
            direct swaps and 3-way match loops.
          </p>
        </div>

        <button
          type="button"
          data-testid="want-prompt-dismiss"
          aria-label="Dismiss want prompt"
          onClick={onDismiss}
          className="bv-btn bv-btn-ghost p-1 shrink-0"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          data-testid="want-prompt-quick-input"
          aria-label="Item or skill you want in return"
          value={wantText}
          onChange={(e) => {
            const val = e.target.value;
            setWantText(val);
            if (!categoryTouched) {
              setCategory(inferWantCategory(val));
            }
          }}
          placeholder="Add something you'd like in return (e.g. Studio headphones)…"
          className="bv-input text-xs flex-1"
        />
        <select
          data-testid="want-prompt-category"
          aria-label="Want listing category"
          value={category}
          onChange={(e) => {
            setCategoryTouched(true);
            setCategory(e.target.value);
          }}
          className="bv-select text-xs sm:w-44"
        >
          {WANT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <button
          type="submit"
          data-testid="want-prompt-quick-submit"
          disabled={submitting || wantText.trim().length < 2}
          className="bv-btn bv-btn-primary text-xs shrink-0"
        >
          {submitting ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>{submitting ? 'Adding…' : 'Add Want Listing'}</span>
        </button>
      </form>

      {addedWants.length > 0 ? (
        <div
          data-testid="want-prompt-added-list"
          className="flex flex-wrap items-center gap-1.5"
        >
          <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Added:</span>
          {addedWants.map((w) => (
            <span
              key={w.id}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: 'var(--accent-emerald-soft)',
                color: 'var(--accent-emerald)',
              }}
            >
              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
              <span>{w.name}</span>
            </span>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          data-testid="want-prompt-view-matches"
          onClick={() => onViewMatches(addedWants[0]?.id ?? offerId)}
          className="bv-btn bv-btn-secondary text-xs py-1 px-2.5"
        >
          <Sparkles className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
          <span>View Matches</span>
        </button>
        <button
          type="button"
          data-testid="want-prompt-open-single-want"
          onClick={onOpenWantForm}
          className="bv-btn bv-btn-ghost text-xs py-1 px-2.5"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Full Want Form</span>
        </button>
        <button
          type="button"
          data-testid="want-prompt-open-quick-list"
          onClick={() =>
            onOpenQuickListWants(wantText.trim() ? `Looking for ${wantText.trim()}` : undefined)
          }
          className="bv-btn bv-btn-ghost text-xs py-1 px-2.5"
        >
          <Zap className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
          <span>Use Quick-List (AI)</span>
        </button>
      </div>
    </div>
  );
}
