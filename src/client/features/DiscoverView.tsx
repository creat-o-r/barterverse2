import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Camera,
  ExternalLink,
  Filter,
  Gift,
  Globe,
  Layers,
  MapPin,
  MessageCircle,
  Package,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  DELIVERY_METHODS,
  ITEM_CONDITIONS,
  ITEM_INTENTS,
  ITEM_KINDS,
  LISTING_SCOPES,
  type DeliveryMethod,
  type ItemCondition,
  type ItemIntent,
  type ItemKind,
  type ListingScope,
} from '../../core/domain/types';
import { TrustBadge } from '../components/TrustBadge';
import {
  api,
  type ItemDTO,
  type ItemsFilterParams,
  type RemoteItemDTO,
  type UserProfileDTO,
} from '../lib/api';
import type { ProfileSection } from './ProfileModal';

interface DiscoverViewProps {
  user: UserProfileDTO | null;
  experimentsMode?: boolean;
  onSelectItem: (item: ItemDTO) => void;
  onAskItem?: (item: ItemDTO) => void;
  onMessageRemoteItem?: (remote: RemoteItemDTO) => void;
  onFindMatches: (item: ItemDTO) => void;
  onOpenCreateItem: () => void;
  onOpenProfile?: (section?: ProfileSection) => void;
  onStartQuickList?: (prompt?: string) => void;
  onRefineInQuickList?: (item: ItemDTO) => void;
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

const MIN_SCORE_PRESETS = [
  { label: 'Any score', value: '' },
  { label: 'Exploratory ≥ 0.40', value: '0.4' },
  { label: 'Good ≥ 0.60', value: '0.6' },
  { label: 'Strong ≥ 0.80', value: '0.8' },
] as const;

export function intentBadge(intent: ItemIntent) {
  if (intent === 'offer_gift') {
    return {
      label: 'Gift It Forward',
      bg: 'var(--accent-emerald-soft)',
      fg: 'var(--accent-emerald)',
      Icon: Gift,
    };
  }
  if (intent === 'want') {
    return {
      label: 'Wanted',
      bg: 'var(--accent-indigo-soft)',
      fg: 'var(--accent-indigo)',
      Icon: Search,
    };
  }
  return {
    label: 'Offer Trade',
    bg: 'var(--brand-soft)',
    fg: 'var(--brand-soft-fg)',
    Icon: Package,
  };
}

function isConversationalListingQuery(q: string): boolean {
  return /\b(offering|looking for|want|wanted|gifting|swap|trade|have a)\b/i.test(q);
}

export function DiscoverView({
  user,
  experimentsMode = false,
  onSelectItem,
  onAskItem,
  onMessageRemoteItem,
  onFindMatches,
  onOpenCreateItem,
  onOpenProfile,
  onStartQuickList,
  onRefineInQuickList,
}: DiscoverViewProps) {
  const [searchInput, setSearchInput] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [includeFederated, setIncludeFederated] = useState(false);
  const [filters, setFilters] = useState<ItemsFilterParams>({
    q: '',
    intent: '',
    listingScope: '',
    category: '',
    itemKind: '',
    condition: '',
    maxDistanceKm: null,
    deliveryMethod: '',
    minScore: null,
    sort: 'newest',
    hasImages: false,
    page: 1,
    limit: 20,
    ownerId: '',
  });

  const isMyListings = Boolean(experimentsMode && user && filters.ownerId === user.id);

  const effectiveFilters: ItemsFilterParams = {
    ...filters,
    photosFirst: experimentsMode && !isMyListings ? true : undefined,
    hasImages: experimentsMode && filters.hasImages ? true : undefined,
  };

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['items', effectiveFilters],
    queryFn: () => api.listItems(effectiveFilters),
  });

  const myItemsSummaryQuery = useQuery({
    queryKey: ['items', 'my-summary', user?.id],
    queryFn: () => api.listItems({ ownerId: user!.id, limit: 50 }),
    enabled: Boolean(isMyListings && user?.id),
  });

  const remoteQuery = useQuery({
    queryKey: [
      'remote-items',
      {
        q: effectiveFilters.q,
        intent: effectiveFilters.intent,
        category: effectiveFilters.category,
        itemKind: effectiveFilters.itemKind,
      },
    ],
    queryFn: () =>
      api.listRemoteItems({
        q: effectiveFilters.q,
        intent: effectiveFilters.intent,
        category: effectiveFilters.category,
        itemKind: effectiveFilters.itemKind,
        limit: 12,
      }),
    enabled: includeFederated && !isMyListings,
  });

  const remoteItems: RemoteItemDTO[] = remoteQuery.data?.items ?? [];

  function applySearch(e: React.FormEvent) {
    e.preventDefault();
    setFilters((prev) => ({ ...prev, q: searchInput.trim(), page: 1 }));
  }

  function resetFilters() {
    setSearchInput('');
    setFilters((prev) => ({
      ...prev,
      q: '',
      intent: '',
      listingScope: '',
      hasImages: false,
      category: '',
      itemKind: '',
      condition: '',
      maxDistanceKm: null,
      deliveryMethod: '',
      minScore: null,
      page: 1,
    }));
  }

  const items = data?.items ?? [];
  const activeAdvancedFilterCount = [
    filters.listingScope,
    filters.category,
    filters.itemKind,
    filters.condition,
    filters.deliveryMethod,
    filters.maxDistanceKm,
    filters.minScore,
  ].filter((v) => v !== undefined && v !== null && v !== '').length;
  const hasAnyActiveFilter = Boolean(
    filters.q || filters.intent || filters.listingScope || activeAdvancedFilterCount > 0 || (experimentsMode && filters.hasImages)
  );
  const activeSearchText = filters.q || searchInput.trim();
  const isDraftConversational =
    experimentsMode && activeSearchText.length >= 3 && isConversationalListingQuery(activeSearchText);

  const summaryItems = myItemsSummaryQuery.data?.items ?? [];
  const myOfferCount = summaryItems.filter((i) => i.intent === 'offer_trade').length;
  const myWantCount = summaryItems.filter((i) => i.intent === 'want').length;
  const myGiftCount = summaryItems.filter((i) => i.intent === 'offer_gift').length;
  const myAvailableCount = summaryItems.filter((i) => i.status === 'available').length;
  const myReservedCount = summaryItems.filter(
    (i) => i.status !== 'available' && i.status !== 'traded' && i.status !== 'archived'
  ).length;
  const mySwappedCount = summaryItems.filter((i) => i.status === 'traded').length;
  const defaultLocation = user?.locations?.find((l) => l.isDefault) ?? user?.locations?.[0] ?? null;
  const maxDistanceKm = user?.logisticsPreferences?.maxDistanceKm ?? 25;

  return (
    <section className="space-y-5">
      {/* Header & Search bar */}
      <div className="bv-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-[var(--text-primary)]">
                {isMyListings ? 'My Listings' : 'Discover Barter Inventory'}
              </h1>
              {!experimentsMode ? (
                <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-0.5">
                  Hybrid semantic + full-text catalog with geo-radius, delivery, and gift-it-forward filters.
                </p>
              ) : null}
            </div>

            {experimentsMode && user ? (
              <div
                role="tablist"
                aria-label="Catalog view"
                className="inline-flex items-center rounded-xl bg-[var(--bg-subtle)] p-1 border border-[var(--border-default)]"
              >
                <button
                  type="button"
                  role="tab"
                  data-testid="discover-browse-tab"
                  aria-selected={!isMyListings}
                  onClick={() =>
                    setFilters((p) => ({ ...p, ownerId: '', intent: '', page: 1 }))
                  }
                  className={`bv-btn text-xs py-1 px-3 ${
                    !isMyListings
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                      : 'bv-btn-ghost'
                  }`}
                >
                  Browse All
                </button>
                <button
                  type="button"
                  role="tab"
                  data-testid="discover-my-listings-tab"
                  aria-selected={isMyListings}
                  onClick={() =>
                    setFilters((p) => ({ ...p, ownerId: user.id, intent: '', page: 1 }))
                  }
                  className={`bv-btn text-xs py-1 px-3 ${
                    isMyListings
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                      : 'bv-btn-ghost'
                  }`}
                >
                  My Listings
                </button>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {user && onOpenProfile ? (
              <button
                type="button"
                data-testid="discover-preferences-button"
                onClick={() => onOpenProfile('locations')}
                title="Change location, distance radius & matching preferences"
                className="bv-btn bv-btn-secondary text-xs max-w-full"
              >
                <MapPin className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {defaultLocation
                    ? `${defaultLocation.displayArea} · ${maxDistanceKm} km`
                    : 'Set location & prefs'}
                </span>
                <SlidersHorizontal className="w-3 h-3 text-[var(--text-muted)] shrink-0" aria-hidden="true" />
              </button>
            ) : null}
            {experimentsMode && hasAnyActiveFilter ? (
              <button
                type="button"
                onClick={resetFilters}
                className="bv-btn bv-btn-ghost text-xs"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reset</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setShowFilters((s) => !s)}
              className="bv-btn bv-btn-secondary text-xs"
            >
              <Filter className="w-3.5 h-3.5" />
              <span>
                {showFilters
                  ? 'Hide Filters'
                  : experimentsMode && activeAdvancedFilterCount > 0
                    ? `Filters (${activeAdvancedFilterCount})`
                    : 'Filters'}
              </span>
            </button>
            {user ? (
              <button
                type="button"
                onClick={onOpenCreateItem}
                className="bv-btn bv-btn-primary text-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Listing</span>
              </button>
            ) : null}
          </div>
        </div>

        <form onSubmit={applySearch} className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search cameras, audio gear, carpentry, React mentoring, gifts…"
              className="bv-input pl-9"
              enterKeyHint="search"
            />
          </div>
          <select
            aria-label="Sort listings"
            value={filters.sort ?? 'newest'}
            onChange={(e) =>
              setFilters((p) => ({
                ...p,
                sort: e.target.value as ItemsFilterParams['sort'],
                page: 1,
              }))
            }
            className="bv-select sm:w-48"
          >
            <option value="best_match">Sort: Best Match</option>
            <option value="newest">Sort: Newest</option>
            <option value="closest">Sort: Closest</option>
            <option value="highest_rated">Sort: Highest Rated</option>
          </select>
          <button type="submit" className="bv-btn bv-btn-primary px-5">
            Search
          </button>
        </form>

        {/* Experiments Search -> AI Quick-List Bridge */}
        {experimentsMode && (isDraftConversational || (Boolean(filters.q) && items.length > 0)) ? (
          <div
            data-testid="search-ai-bridge"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/70 px-3 py-2 text-xs"
          >
            {isDraftConversational ? (
              <>
                <span className="text-[var(--text-secondary)]">
                  Looks like a listing — send &ldquo;
                  <strong className="text-[var(--text-primary)]">{activeSearchText}</strong>&rdquo;
                  straight to AI Quick-List?
                </span>
                <button
                  type="button"
                  data-testid="search-ai-open-direct"
                  onClick={() => onStartQuickList?.(activeSearchText)}
                  className="bv-btn bv-btn-primary text-[11px] py-1 px-2.5"
                >
                  <Zap className="w-3 h-3" aria-hidden="true" />
                  <span>Open in AI Quick-List</span>
                  <ArrowRight className="w-3 h-3" aria-hidden="true" />
                </button>
              </>
            ) : (
              <>
                <span className="text-[var(--text-secondary)]">
                  Didn&apos;t find the exact &ldquo;
                  <strong className="text-[var(--text-primary)]">{filters.q}</strong>&rdquo;?
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onStartQuickList?.(`Looking for ${filters.q}`)}
                    className="bv-btn bv-btn-secondary text-[11px] py-1 px-2.5"
                  >
                    <Zap className="w-3 h-3 text-[var(--brand-primary)]" aria-hidden="true" />
                    <span>Post as Want (AI)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onStartQuickList?.(`Offering ${filters.q}`)}
                    className="bv-btn bv-btn-secondary text-[11px] py-1 px-2.5"
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />
                    <span>Offer yours (AI)</span>
                  </button>
                </div>
              </>
            )}
          </div>
        ) : null}

        {/* Dedicated My Listings Summary & Group Tabs (Experiments mode) */}
        {isMyListings ? (
          <div
            data-testid="my-listings-summary"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setFilters((p) => ({ ...p, intent: '', page: 1 }))}
                className={`bv-btn text-xs py-1 px-3 rounded-full ${
                  !filters.intent
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                    : 'bv-btn-secondary'
                }`}
              >
                All ({summaryItems.length})
              </button>
              <button
                type="button"
                onClick={() => setFilters((p) => ({ ...p, intent: 'offer_trade', page: 1 }))}
                className={`bv-btn text-xs py-1 px-3 rounded-full ${
                  filters.intent === 'offer_trade'
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                    : 'bv-btn-secondary'
                }`}
              >
                My Offers ({myOfferCount})
              </button>
              <button
                type="button"
                onClick={() => setFilters((p) => ({ ...p, intent: 'want', page: 1 }))}
                className={`bv-btn text-xs py-1 px-3 rounded-full ${
                  filters.intent === 'want'
                    ? 'bg-[var(--accent-indigo)] text-white'
                    : 'bv-btn-secondary'
                }`}
              >
                My Wants ({myWantCount})
              </button>
              <button
                type="button"
                onClick={() => setFilters((p) => ({ ...p, intent: 'offer_gift', page: 1 }))}
                className={`bv-btn text-xs py-1 px-3 rounded-full ${
                  filters.intent === 'offer_gift'
                    ? 'bg-[var(--accent-emerald)] text-white'
                    : 'bv-btn-secondary'
                }`}
              >
                My Gifts ({myGiftCount})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
              <span>{myAvailableCount} available</span>
              {myReservedCount > 0 ? <span>· {myReservedCount} reserved</span> : null}
              {mySwappedCount > 0 ? <span>· {mySwappedCount} swapped</span> : null}
            </div>
          </div>
        ) : (
          /* Quick intent pills */
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setFilters((p) => ({
                  ...p,
                  intent: '',
                  listingScope: '',
                  ownerId: '',
                  hasImages: false,
                  page: 1,
                }))
              }
              className={`bv-btn text-xs py-1 px-3 rounded-full ${
                !filters.intent && !filters.listingScope && !filters.ownerId && !(experimentsMode && filters.hasImages)
                  ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                  : 'bv-btn-secondary'
              }`}
            >
              All Listings
            </button>
            <button
              type="button"
              data-testid="filter-general-scope"
              aria-pressed={filters.listingScope === 'general'}
              onClick={() =>
                setFilters((p) => ({
                  ...p,
                  listingScope: p.listingScope === 'general' ? '' : 'general',
                  page: 1,
                }))
              }
              className={`bv-btn text-xs py-1 px-3 rounded-full ${
                filters.listingScope === 'general'
                  ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                  : 'bv-btn-secondary'
              }`}
            >
              <Layers className="w-3.5 h-3.5" aria-hidden="true" />
              <span>General Pools</span>
            </button>
            {experimentsMode ? (
              <button
                type="button"
                data-testid="filter-with-photos"
                aria-pressed={Boolean(filters.hasImages)}
                onClick={() =>
                  setFilters((p) => ({ ...p, hasImages: !p.hasImages, page: 1 }))
                }
                className={`bv-btn text-xs py-1 px-3 rounded-full ${
                  filters.hasImages
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                    : 'bv-btn-secondary'
                }`}
              >
                <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                <span>With Photos</span>
              </button>
            ) : null}
            {ITEM_INTENTS.map((intent) => {
              const label =
                intent === 'offer_trade'
                  ? experimentsMode
                    ? 'Offering'
                    : 'Offer Trade'
                  : intent === 'offer_gift'
                    ? experimentsMode
                      ? 'Free Gift'
                      : 'Gift It Forward'
                    : experimentsMode
                      ? 'Looking For'
                      : 'Wants';
              return (
                <button
                  key={intent}
                  type="button"
                  onClick={() =>
                    setFilters((p) => ({
                      ...p,
                      intent: p.intent === intent ? '' : intent,
                      page: 1,
                    }))
                  }
                  className={`bv-btn text-xs py-1 px-3 rounded-full ${
                    filters.intent === intent
                      ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                      : 'bv-btn-secondary'
                  }`}
                >
                  {label}
                </button>
              );
            })}
            {user && !experimentsMode ? (
              <button
                type="button"
                onClick={() =>
                  setFilters((p) => ({
                    ...p,
                    ownerId: p.ownerId === user.id ? '' : user.id,
                    page: 1,
                  }))
                }
                className={`bv-btn text-xs py-1 px-3 rounded-full ${
                  filters.ownerId === user.id
                    ? 'bg-[var(--accent-indigo)] text-white'
                    : 'bv-btn-secondary'
                }`}
              >
                My Items
              </button>
            ) : null}
            <button
              type="button"
              data-testid="toggle-federated-network"
              aria-pressed={includeFederated}
              onClick={() => setIncludeFederated((v) => !v)}
              className={`bv-btn text-xs py-1 px-3 rounded-full ${
                includeFederated
                  ? 'bg-[var(--accent-indigo)] text-white'
                  : 'bv-btn-secondary'
              }`}
            >
              <Globe className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Other communities</span>
            </button>
          </div>
        )}

        {/* Expanded Filter grid */}
        {showFilters ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 pt-2 border-t border-[var(--border-default)]">
            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
                Category
              </label>
              <select
                value={filters.category ?? ''}
                onChange={(e) =>
                  setFilters((p) => ({ ...p, category: e.target.value, page: 1 }))
                }
                className="bv-select text-xs"
              >
                <option value="">All Categories</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
                Item Kind
              </label>
              <select
                value={filters.itemKind ?? ''}
                onChange={(e) =>
                  setFilters((p) => ({
                    ...p,
                    itemKind: e.target.value as ItemKind | '',
                    page: 1,
                  }))
                }
                className="bv-select text-xs"
              >
                <option value="">Any Kind</option>
                {ITEM_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
                Condition
              </label>
              <select
                value={filters.condition ?? ''}
                onChange={(e) =>
                  setFilters((p) => ({
                    ...p,
                    condition: e.target.value as ItemCondition | '',
                    page: 1,
                  }))
                }
                className="bv-select text-xs"
              >
                <option value="">Any Condition</option>
                {ITEM_CONDITIONS.map((c) => (
                  <option key={c} value={c}>
                    {c.replace('_', ' ')}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
                Delivery Method
              </label>
              <select
                value={filters.deliveryMethod ?? ''}
                onChange={(e) =>
                  setFilters((p) => ({
                    ...p,
                    deliveryMethod: e.target.value as DeliveryMethod | '',
                    page: 1,
                  }))
                }
                className="bv-select text-xs"
              >
                <option value="">Any Delivery</option>
                {DELIVERY_METHODS.map((d) => (
                  <option key={d} value={d}>
                    {d.replace('_', ' ')}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
                Max Distance (km)
              </label>
              <input
                type="number"
                min={1}
                max={2000}
                placeholder="e.g. 25"
                value={filters.maxDistanceKm ?? ''}
                onChange={(e) =>
                  setFilters((p) => ({
                    ...p,
                    maxDistanceKm: e.target.value ? Number(e.target.value) : null,
                    page: 1,
                  }))
                }
                className="bv-input text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
                Min Match Preset
              </label>
              <select
                value={filters.minScore ?? ''}
                onChange={(e) =>
                  setFilters((p) => ({
                    ...p,
                    minScore: e.target.value ? Number(e.target.value) : null,
                    page: 1,
                  }))
                }
                className="bv-select text-xs"
              >
                {MIN_SCORE_PRESETS.map((preset) => (
                  <option key={preset.label} value={preset.value}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
                Listing Scope
              </label>
              <select
                value={filters.listingScope ?? ''}
                onChange={(e) =>
                  setFilters((p) => ({
                    ...p,
                    listingScope: e.target.value as ListingScope | '',
                    page: 1,
                  }))
                }
                className="bv-select text-xs"
              >
                <option value="">All Scopes</option>
                {LISTING_SCOPES.map((s) => (
                  <option key={s} value={s}>
                    {s === 'general' ? 'General Listings' : 'Specific Listings'}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : null}
      </div>

      {/* Results Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="bv-card p-4 h-52 animate-pulse bg-[var(--bg-subtle)]" />
          ))}
        </div>
      ) : isError ? (
        <div className="bv-card p-6 text-center space-y-2">
          <p className="text-sm font-semibold text-[var(--accent-rose)]">
            {error instanceof Error ? error.message : 'Unable to load catalog.'}
          </p>
          <button type="button" onClick={() => void refetch()} className="bv-btn bv-btn-secondary text-xs">
            Retry
          </button>
        </div>
      ) : items.length === 0 ? (
        experimentsMode && filters.q ? (
          <div data-testid="search-ai-empty-cta" className="bv-card p-8 sm:p-10 text-center space-y-4">
            <div className="space-y-1.5">
              <Zap className="w-8 h-8 text-[var(--brand-primary)] mx-auto" aria-hidden="true" />
              <p className="text-base font-extrabold text-[var(--text-primary)]">
                No listings for &ldquo;{filters.q}&rdquo; yet
              </p>
              <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
                Let AI turn your search into a listing so matching traders can find you automatically.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                data-testid="search-ai-post-want"
                onClick={() =>
                  onStartQuickList?.(
                    isConversationalListingQuery(filters.q!)
                      ? filters.q
                      : `Looking for ${filters.q}`
                  )
                }
                className="bv-btn bv-btn-primary text-xs"
              >
                <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Post as a Want with AI</span>
              </button>
              <button
                type="button"
                data-testid="search-ai-post-offer"
                onClick={() =>
                  onStartQuickList?.(
                    isConversationalListingQuery(filters.q!) ? filters.q : `Offering ${filters.q}`
                  )
                }
                className="bv-btn bv-btn-secondary text-xs"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Offer yours with AI</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setFilters((p) => ({ ...p, q: '', page: 1 }));
                }}
                className="bv-btn bv-btn-ghost text-xs"
              >
                Clear search
              </button>
            </div>
          </div>
        ) : isMyListings ? (
          <div className="bv-card p-10 text-center space-y-3">
            <p className="text-base font-bold text-[var(--text-primary)]">
              No personal listings match this filter
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              Post something you offer, need, or want to gift in seconds.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => onStartQuickList?.()}
                className="bv-btn bv-btn-primary text-xs"
              >
                <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Post with AI</span>
              </button>
              <button
                type="button"
                onClick={onOpenCreateItem}
                className="bv-btn bv-btn-secondary text-xs"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Single Item</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="bv-card p-10 text-center space-y-2">
            <p className="text-base font-bold text-[var(--text-primary)]">No matching listings found</p>
            <p className="text-xs text-[var(--text-muted)]">
              Try widening your radius, clearing filters, or creating a new listing.
            </p>
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((item) => {
            const badge = intentBadge(item.intent);
            const BadgeIcon = badge.Icon;
            const isOwn = user?.id === item.ownerId;
            const badgeText = experimentsMode
              ? item.intent === 'want'
                ? 'Looking For'
                : item.intent === 'offer_gift'
                  ? 'Free Gift'
                  : 'Offering'
              : badge.label;
            const cardAccentClass = experimentsMode
              ? item.intent === 'want'
                ? 'border-dashed border-[var(--accent-indigo)]/60'
                : item.intent === 'offer_gift'
                  ? 'border-t-[3px] border-t-[var(--accent-emerald)]'
                  : 'border-t-[3px] border-t-[var(--brand-primary)]'
              : '';
            return (
              <article
                key={item.id}
                className={`bv-card overflow-hidden flex flex-col justify-between hover:border-[var(--border-strong)] transition ${cardAccentClass}`}
              >
                <div>
                  {item.imageUrls[0] ? (
                    <button
                      type="button"
                      onClick={() => onSelectItem(item)}
                      aria-label={`View ${item.name} photos`}
                      className={`relative ${
                        experimentsMode ? 'aspect-[4/3]' : 'aspect-[16/9]'
                      } w-full overflow-hidden bg-[var(--bg-subtle)] border-0 border-b border-[var(--border-default)] p-0 cursor-pointer block`}
                    >
                      <img
                        src={item.imageUrls[0]}
                        alt={item.name}
                        className="w-full h-full object-cover transition-transform duration-200 hover:scale-[1.02]"
                        loading="lazy"
                      />
                      {experimentsMode ? (
                        <>
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/60 via-black/15 to-transparent"
                          />
                          <div className="absolute bottom-2.5 left-2.5 flex items-center gap-1.5 flex-wrap">
                            <span
                              className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold shadow-sm"
                              style={{ backgroundColor: badge.bg, color: badge.fg }}
                            >
                              <BadgeIcon className="w-3 h-3" />
                              {badgeText}
                            </span>
                            {isOwn && !isMyListings ? (
                              <span className="rounded-full px-2 py-0.5 text-[10px] font-bold bg-black/70 text-white">
                                Yours
                              </span>
                            ) : null}
                          </div>
                        </>
                      ) : null}
                      {item.imageUrls.length > 1 ? (
                        <span className="absolute bottom-2 right-2 rounded-full bg-black/70 text-white px-2 py-0.5 text-[10px] font-bold">
                          {item.imageUrls.length} photos
                        </span>
                      ) : null}
                    </button>
                  ) : null}
                  <div
                    className={`p-4 space-y-2.5 ${
                      experimentsMode && item.intent === 'want' && !item.imageUrls[0]
                        ? 'bg-[var(--accent-indigo-soft)]/25'
                        : ''
                    }`}
                  >
                    {!(experimentsMode && item.imageUrls[0]) ? (
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                            style={{ backgroundColor: badge.bg, color: badge.fg }}
                          >
                            <BadgeIcon className="w-3 h-3" />
                            {badgeText}
                          </span>
                          {item.listingScope === 'general' ? (
                            <span
                              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold"
                              style={{
                                backgroundColor: 'var(--accent-indigo-soft)',
                                color: 'var(--accent-indigo)',
                              }}
                            >
                              <Layers className="w-3 h-3" aria-hidden="true" />
                              <span>
                                General
                                {item.subListingCount ? ` · ${item.subListingCount} sub` : ''}
                              </span>
                            </span>
                          ) : item.parentItemId ? (
                            <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                              Sub-listing{item.parentItemName ? ` · ${item.parentItemName}` : ''}
                            </span>
                          ) : null}
                          {experimentsMode && isOwn && !isMyListings ? (
                            <span className="rounded-full px-2 py-0.5 text-[10px] font-bold bg-[var(--bg-subtle)] border border-[var(--border-default)] text-[var(--text-secondary)]">
                              Yours
                            </span>
                          ) : null}
                        </div>
                        <span className="text-[11px] font-medium text-[var(--text-muted)] inline-flex items-center gap-1">
                          {item.itemKind === 'digital' || item.itemKind === 'service' ? (
                            <Globe className="w-3 h-3 text-[var(--brand-primary)]" />
                          ) : (
                            <Wrench className="w-3 h-3" />
                          )}
                          {item.category}
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[var(--text-muted)]">
                        <span className="inline-flex items-center gap-1">
                          {item.itemKind === 'digital' || item.itemKind === 'service' ? (
                            <Globe className="w-3 h-3 text-[var(--brand-primary)]" />
                          ) : (
                            <Wrench className="w-3 h-3" />
                          )}
                          {item.category}
                        </span>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => onSelectItem(item)}
                      className="text-left bg-transparent border-0 p-0 cursor-pointer block w-full"
                    >
                      <h2 className="text-base font-bold text-[var(--text-primary)] hover:text-[var(--brand-primary)] transition line-clamp-1">
                        {item.name}
                      </h2>
                    </button>

                    <p className="text-xs text-[var(--text-secondary)] line-clamp-2 leading-relaxed">
                      {item.description}
                    </p>

                    {item.desiredSummary ? (
                      <p
                        className={`text-[11px] rounded-lg px-2.5 py-1.5 line-clamp-1 ${
                          experimentsMode
                            ? 'bg-[var(--brand-soft)]/55 text-[var(--brand-soft-fg)] border border-[var(--brand-primary)]/20'
                            : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        <strong className={experimentsMode ? '' : 'text-[var(--text-primary)]'}>
                          {experimentsMode ? 'In return →' : 'Takes in return:'}
                        </strong>{' '}
                        {item.desiredSummary}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-[var(--text-muted)]">
                      {item.itemKind === 'digital' ? (
                        <span className="inline-flex items-center gap-1 text-[var(--brand-primary)] font-medium">
                          <Globe className="w-3 h-3" /> Remote / Digital
                        </span>
                      ) : item.displayArea ? (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3" />
                          {item.displayArea}
                          {typeof item.distanceKm === 'number'
                            ? ` (${item.distanceKm.toFixed(1)} km)`
                            : ''}
                        </span>
                      ) : null}
                      <span>· {item.condition.replace('_', ' ')}</span>
                      {item.status !== 'available' ? (
                        <span className="uppercase font-bold text-[var(--accent-amber)]">
                          · {item.status}
                        </span>
                      ) : null}
                    </div>

                    {isMyListings && isOwn && item.imageUrls.length === 0 ? (
                      <button
                        type="button"
                        data-testid="nudge-add-photo"
                        onClick={() => onSelectItem(item)}
                        className="w-full rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/40 hover:border-[var(--brand-primary)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--brand-primary)] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>+ Add photo to feature in Browse</span>
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="px-4 py-3 border-t border-[var(--border-default)] bg-[var(--bg-subtle)]/50 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {item.ownerName}
                    </span>
                    <TrustBadge
                      tradesCompleted={item.ownerTradesCompleted}
                      ratingAvg={item.ownerRatingAvg}
                      compact
                    />
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isMyListings && isOwn ? (
                      <>
                        {onRefineInQuickList ? (
                          <button
                            type="button"
                            onClick={() => onRefineInQuickList(item)}
                            className="bv-btn bv-btn-secondary text-xs py-1 px-2"
                            title="Refine with AI Quick-List"
                          >
                            <Zap className="w-3 h-3 text-[var(--brand-primary)]" />
                            <span>Refine</span>
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => onSelectItem(item)}
                          className="bv-btn bv-btn-secondary text-xs py-1 px-2"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onFindMatches(item)}
                          className="bv-btn bv-btn-primary text-xs py-1 px-2.5"
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>Matches</span>
                        </button>
                      </>
                    ) : (
                      <>
                        {experimentsMode && !isOwn && onAskItem ? (
                          <button
                            type="button"
                            onClick={() => onAskItem(item)}
                            title="Ask a question in Q&A"
                            className="bv-btn bv-btn-ghost text-xs py-1 px-2"
                          >
                            <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Ask</span>
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => onSelectItem(item)}
                          className={`bv-btn text-xs py-1 px-2.5 ${
                            experimentsMode && !isOwn && (item.intent === 'want' || item.intent === 'offer_gift')
                              ? 'bv-btn-primary'
                              : 'bv-btn-secondary'
                          }`}
                        >
                          {experimentsMode && !isOwn
                            ? item.intent === 'want'
                              ? 'I have this'
                              : item.intent === 'offer_gift'
                                ? 'Claim'
                                : 'Details'
                            : 'Details'}
                        </button>
                        {isOwn ? (
                          <button
                            type="button"
                            onClick={() => onFindMatches(item)}
                            className="bv-btn bv-btn-primary text-xs py-1 px-2.5"
                          >
                            <Sparkles className="w-3 h-3" />
                            Matches
                          </button>
                        ) : null}
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {data && (data.page > 1 || data.hasMore) ? (
        <div className="flex items-center justify-between pt-2">
          <span className="text-xs text-[var(--text-muted)]">
            Page {data.page} · {data.total} total listings
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={data.page <= 1}
              onClick={() => setFilters((p) => ({ ...p, page: Math.max(1, (p.page ?? 1) - 1) }))}
              className="bv-btn bv-btn-secondary text-xs"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={!data.hasMore}
              onClick={() => setFilters((p) => ({ ...p, page: (p.page ?? 1) + 1 }))}
              className="bv-btn bv-btn-secondary text-xs"
            >
              Next
            </button>
          </div>
        </div>
      ) : null}

      {/* From Other Communities */}
      {includeFederated && !isMyListings ? (
        <div className="space-y-3 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--text-primary)] inline-flex items-center gap-1.5">
              <Globe className="w-4 h-4 text-[var(--accent-indigo)]" />
              <span>From Other Communities ({remoteQuery.data?.total ?? remoteItems.length})</span>
            </h2>
            <span className="text-[11px] text-[var(--text-muted)]">
              Shared listings from connected BarterVerse communities
            </span>
          </div>

          {remoteQuery.isLoading ? (
            <div className="bv-card p-6 text-center text-xs text-[var(--text-muted)]">
              Loading listings from other communities…
            </div>
          ) : remoteItems.length === 0 ? (
            <div className="bv-card p-6 text-center text-xs text-[var(--text-muted)]">
              {experimentsMode
                ? 'No listings from other communities yet. Connect another community hub in Open Lab → Network.'
                : 'No listings from other communities yet. Switch to Experiments in the footer to connect hubs in Open Lab → Network.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {remoteItems.map((remote) => {
                const badge = intentBadge(remote.intent);
                const BadgeIcon = badge.Icon;
                let originHost = remote.originNode;
                try {
                  originHost = new URL(remote.originNode).host;
                } catch {
                  // Keep string fallback
                }
                return (
                  <article
                    key={remote.id}
                    data-testid="federated-item-card"
                    className="bv-card overflow-hidden flex flex-col justify-between"
                  >
                    <div>
                      {remote.imageUrls[0] ? (
                        <div className="aspect-[16/9] w-full overflow-hidden bg-[var(--bg-subtle)] border-b border-[var(--border-default)]">
                          <img
                            src={remote.imageUrls[0]}
                            alt={remote.name}
                            className="w-full h-full object-cover"
                            loading="lazy"
                          />
                        </div>
                      ) : null}
                      <div className="p-4 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                              style={{ backgroundColor: badge.bg, color: badge.fg }}
                            >
                              <BadgeIcon className="w-3 h-3" />
                              {badge.label}
                            </span>
                            <span className="rounded-full bg-[var(--accent-indigo-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-indigo)]">
                              From {remote.peerName || originHost}
                            </span>
                            {remote.signatureVerified ? (
                              <span
                                title="Ed25519 signature verified"
                                className="inline-flex items-center gap-0.5 rounded-full bg-[var(--accent-emerald-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent-emerald)]"
                              >
                                <ShieldCheck className="w-3 h-3" />
                                Verified
                              </span>
                            ) : null}
                          </div>
                          <span className="text-[11px] font-medium text-[var(--text-muted)]">
                            {remote.category}
                          </span>
                        </div>

                        <h3 className="text-base font-bold text-[var(--text-primary)] line-clamp-1">
                          {remote.name}
                        </h3>
                        <p className="text-xs text-[var(--text-secondary)] line-clamp-2 leading-relaxed">
                          {remote.description}
                        </p>
                        {remote.desiredSummary ? (
                          <p className="text-[11px] rounded-lg px-2.5 py-1.5 bg-[var(--bg-subtle)] text-[var(--text-secondary)] line-clamp-1">
                            <strong className="text-[var(--text-primary)]">Takes in return:</strong>{' '}
                            {remote.desiredSummary}
                          </p>
                        ) : null}
                        <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-[var(--text-muted)]">
                          {remote.displayArea ? (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="w-3 h-3" />
                              {remote.displayArea}
                            </span>
                          ) : null}
                          <span>· {remote.condition.replace('_', ' ')}</span>
                        </div>
                      </div>
                    </div>

                    <div className="px-4 py-3 border-t border-[var(--border-default)] bg-[var(--bg-subtle)]/50 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                          {remote.ownerHandle}
                        </span>
                        <TrustBadge
                          tradesCompleted={remote.ownerTradesCompleted}
                          ratingAvg={remote.ownerRatingAvg}
                          compact
                        />
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {experimentsMode && onMessageRemoteItem ? (
                          <button
                            type="button"
                            data-testid="federated-message-button"
                            onClick={() => onMessageRemoteItem(remote)}
                            className="bv-btn bv-btn-primary text-xs py-1 px-2.5"
                          >
                            <MessageCircle className="w-3 h-3" aria-hidden="true" />
                            <span>Message</span>
                          </button>
                        ) : null}
                        <a
                          href={remote.canonicalUri}
                          target="_blank"
                          rel="noreferrer"
                          title={`Open on ${originHost}`}
                          className="bv-btn bv-btn-secondary text-xs py-1 px-2.5 shrink-0"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>View listing</span>
                        </a>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
