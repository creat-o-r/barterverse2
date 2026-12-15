import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Filter,
  Gift,
  Globe,
  MapPin,
  Package,
  Plus,
  Search,
  Sparkles,
  Wrench,
} from 'lucide-react';
import {
  DELIVERY_METHODS,
  ITEM_CONDITIONS,
  ITEM_INTENTS,
  ITEM_KINDS,
  type DeliveryMethod,
  type ItemCondition,
  type ItemIntent,
  type ItemKind,
} from '../../core/domain/types';
import { TrustBadge } from '../components/TrustBadge';
import {
  ValueTierBadge,
  ValueTierGuideButton,
  ValueTierStrip,
} from '../components/ValueTier';
import { api, type ItemDTO, type ItemsFilterParams, type UserProfileDTO } from '../lib/api';

interface DiscoverViewProps {
  user: UserProfileDTO | null;
  onSelectItem: (item: ItemDTO) => void;
  onFindMatches: (item: ItemDTO) => void;
  onOpenCreateItem: () => void;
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

export function DiscoverView({
  user,
  onSelectItem,
  onFindMatches,
  onOpenCreateItem,
}: DiscoverViewProps) {
  const [searchInput, setSearchInput] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [filters, setFilters] = useState<ItemsFilterParams>({
    q: '',
    intent: '',
    category: '',
    itemKind: '',
    condition: '',
    valueTier: null,
    maxDistanceKm: null,
    deliveryMethod: '',
    minScore: null,
    sort: 'newest',
    page: 1,
    limit: 20,
    ownerId: '',
  });

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['items', filters],
    queryFn: () => api.listItems(filters),
  });

  function applySearch(e: React.FormEvent) {
    e.preventDefault();
    setFilters((prev) => ({ ...prev, q: searchInput.trim(), page: 1 }));
  }

  const items = data?.items ?? [];

  return (
    <section className="space-y-5">
      {/* Header & Search bar */}
      <div className="bv-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-[var(--text-primary)]">
              Discover Barter Inventory
            </h1>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-0.5">
              Hybrid semantic + full-text catalog with geo-radius, delivery, and gift-it-forward filters.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ValueTierGuideButton />
            <button
              type="button"
              onClick={() => setShowFilters((s) => !s)}
              className="bv-btn bv-btn-secondary text-xs"
            >
              <Filter className="w-3.5 h-3.5" />
              <span>{showFilters ? 'Hide Filters' : 'Filters'}</span>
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

        {/* Quick intent pills */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setFilters((p) => ({ ...p, intent: '', ownerId: '', valueTier: null, page: 1 }))
            }
            className={`bv-btn text-xs py-1 px-3 rounded-full ${
              !filters.intent && !filters.ownerId && !filters.valueTier
                ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                : 'bv-btn-secondary'
            }`}
          >
            All Listings
          </button>
          {ITEM_INTENTS.map((intent) => {
            const label =
              intent === 'offer_trade'
                ? 'Offer Trade'
                : intent === 'offer_gift'
                  ? 'Gift It Forward'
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
          {user ? (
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
        </div>

        {/* Always-visible Swap Tiers filter & scale bar */}
        <ValueTierStrip
          selectedTier={filters.valueTier ?? null}
          onSelectTier={(tier) => setFilters((p) => ({ ...p, valueTier: tier, page: 1 }))}
        />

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
        <div className="bv-card p-10 text-center space-y-2">
          <p className="text-base font-bold text-[var(--text-primary)]">No matching listings found</p>
          <p className="text-xs text-[var(--text-muted)]">
            Try widening your radius, clearing filters, or creating a new listing.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((item) => {
            const badge = intentBadge(item.intent);
            const BadgeIcon = badge.Icon;
            const isOwn = user?.id === item.ownerId;
            return (
              <article
                key={item.id}
                className="bv-card overflow-hidden flex flex-col justify-between hover:border-[var(--border-strong)] transition"
              >
                <div>
                  {item.imageUrls[0] ? (
                    <div className="aspect-[16/9] w-full overflow-hidden bg-[var(--bg-subtle)] border-b border-[var(--border-default)]">
                      <img
                        src={item.imageUrls[0]}
                        alt={item.name}
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                    </div>
                  ) : null}
                  <div className="p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                        style={{ backgroundColor: badge.bg, color: badge.fg }}
                      >
                        <BadgeIcon className="w-3 h-3" />
                        {badge.label}
                      </span>
                      <ValueTierBadge
                        tier={item.estimatedValueTier}
                        itemKind={item.itemKind}
                        variant="default"
                        interactive
                        isGift={item.intent === 'offer_gift'}
                      />
                    </div>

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
                      <p className="text-[11px] rounded-lg px-2.5 py-1.5 bg-[var(--bg-subtle)] text-[var(--text-secondary)] line-clamp-1">
                        <strong className="text-[var(--text-primary)]">Takes in return:</strong>{' '}
                        {item.desiredSummary}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-[var(--text-muted)]">
                      <span className="inline-flex items-center gap-1 font-medium text-[var(--text-secondary)]">
                        {item.itemKind === 'digital' || item.itemKind === 'service' ? (
                          <Globe className="w-3 h-3 text-[var(--brand-primary)]" />
                        ) : (
                          <Wrench className="w-3 h-3" />
                        )}
                        {item.category}
                      </span>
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
                    <button
                      type="button"
                      onClick={() => onSelectItem(item)}
                      className="bv-btn bv-btn-secondary text-xs py-1 px-2.5"
                    >
                      Details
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
    </section>
  );
}
