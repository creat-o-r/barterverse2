import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  ArrowRight,
  Camera,
  ExternalLink,
  Filter,
  Gift,
  Globe,
  Layers,
  LocateFixed,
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
  User,
  Wrench,
  X,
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
  type ItemLocationEntry,
  type ListingScope,
} from '../../core/domain/types';
import { ListingLocationsEditor } from '../components/ListingLocationsEditor';
import { MaxDistanceControl } from '../components/MaxDistanceControl';
import { TrustBadge } from '../components/TrustBadge';
import {
  api,
  type ItemDTO,
  type ItemsFilterParams,
  type RemoteItemDTO,
  type TraderFilterRef,
  type UserProfileDTO,
} from '../lib/api';
import {
  OFFER_LABEL_EXPERIMENTS,
  type OfferLabelExperiment,
} from '../lib/experiments';
import type { ProfileSection } from './ProfileModal';

interface DiscoverViewProps {
  user: UserProfileDTO | null;
  experimentsMode?: boolean;
  offerLabelVariant?: OfferLabelExperiment;
  onChangeOfferLabelVariant?: (variant: OfferLabelExperiment) => void;
  selectedTrader?: TraderFilterRef | null;
  onSelectTrader?: (trader: TraderFilterRef) => void;
  onClearTrader?: () => void;
  onSelectItem: (item: ItemDTO) => void;
  onEditItem?: (item: ItemDTO) => void;
  onMakeOffer?: (item: ItemDTO) => void;
  onAskItem?: (item: ItemDTO) => void;
  onMessageRemoteItem?: (remote: RemoteItemDTO) => void;
  onFindMatches: (item: ItemDTO) => void;
  onOpenCreateItem: () => void;
  onOpenProfile?: (section?: ProfileSection) => void;
  onStartQuickList?: (prompt?: string) => void;
  onRefineInQuickList?: (item: ItemDTO) => void;
  onUserUpdated?: () => Promise<void> | void;
  onNotify?: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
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
      label: 'Free Gift',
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
    label: 'For Trade',
    bg: 'var(--brand-soft)',
    fg: 'var(--brand-soft-fg)',
    Icon: Package,
  };
}

function isConversationalListingQuery(q: string): boolean {
  return /\b(offering|looking for|want|wanted|gifting|swap|trade|have a)\b/i.test(q);
}

function traderInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'T';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export function DiscoverView({
  user,
  experimentsMode = false,
  offerLabelVariant = 'for_trade',
  onChangeOfferLabelVariant,
  selectedTrader = null,
  onSelectTrader,
  onClearTrader,
  onSelectItem,
  onEditItem,
  onMakeOffer,
  onAskItem,
  onMessageRemoteItem,
  onFindMatches,
  onOpenCreateItem,
  onOpenProfile,
  onStartQuickList,
  onRefineInQuickList,
  onUserUpdated,
  onNotify,
}: DiscoverViewProps) {
  const qc = useQueryClient();
  const [searchInput, setSearchInput] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [showDistancePanel, setShowDistancePanel] = useState(false);
  const [originCoord, setOriginCoord] = useState<{ label: string; lat: number; lng: number } | null>(
    null
  );
  const [locatingGps, setLocatingGps] = useState(false);
  const [savingDefaultDist, setSavingDefaultDist] = useState(false);
  const [showBulkLocations, setShowBulkLocations] = useState(false);
  const [bulkMode, setBulkMode] = useState<'add' | 'replace'>('add');
  const [bulkLocations, setBulkLocations] = useState<ItemLocationEntry[]>([]);
  const [selectedBulkIds, setSelectedBulkIds] = useState<string[]>([]);
  const [applyingBulk, setApplyingBulk] = useState(false);
  const [publishingDraftId, setPublishingDraftId] = useState<string | null>(null);
  const [includeFederated, setIncludeFederated] = useState(false);
  const [viewMine, setViewMine] = useState(false);
  const [filters, setFilters] = useState<Omit<ItemsFilterParams, 'ownerId'>>({
    q: '',
    intent: '',
    listingScope: '',
    category: '',
    itemKind: '',
    condition: '',
    status: '',
    maxDistanceKm: null,
    deliveryMethod: '',
    minScore: null,
    sort: 'newest',
    hasImages: false,
    page: 1,
    limit: 20,
  });

  async function handlePublishDraftCard(item: ItemDTO) {
    setPublishingDraftId(item.id);
    try {
      const res = await api.updateItem(item.id, { status: 'available' });
      onNotify?.('success', 'Draft published!', res.item.name);
      void qc.invalidateQueries({ queryKey: ['items'] });
      void qc.invalidateQueries({ queryKey: ['my-drafts'] });
      void qc.invalidateQueries({ queryKey: ['my-quick-list-items'] });
      void qc.invalidateQueries({ queryKey: ['my-items-for-matches'] });
    } catch (err) {
      onNotify?.(
        'error',
        'Could not publish draft',
        err instanceof Error ? err.message : 'Add a description before publishing.'
      );
    } finally {
      setPublishingDraftId(null);
    }
  }

  useEffect(() => {
    setFilters((p) => (p.page === 1 ? p : { ...p, page: 1 }));
    if (selectedTrader && selectedTrader.id !== user?.id) {
      setViewMine(false);
    }
  }, [selectedTrader?.id, user?.id]);

  const effectiveOwnerId = selectedTrader
    ? selectedTrader.id
    : viewMine && user
      ? user.id
      : '';
  const isViewingOwnCatalog = Boolean(user && effectiveOwnerId === user.id);
  const isMyListings = Boolean(experimentsMode && isViewingOwnCatalog);
  const isOtherTraderFilter = Boolean(
    selectedTrader && (!user || selectedTrader.id !== user.id)
  );

  const coordLocations = (user?.locations ?? []).filter((l) => l.lat != null && l.lng != null);
  const defaultCoordLoc = coordLocations.find((l) => l.isDefault) ?? coordLocations[0] ?? null;

  const effectiveFilters: ItemsFilterParams = {
    ...filters,
    lat: originCoord?.lat ?? undefined,
    lng: originCoord?.lng ?? undefined,
    ownerId: effectiveOwnerId,
    photosFirst: experimentsMode && !isMyListings ? true : undefined,
    hasImages: experimentsMode && filters.hasImages ? true : undefined,
  };

  function handleUseDiscoverGps() {
    if (locatingGps) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      onNotify?.('info', 'Geolocation unavailable in this browser');
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setOriginCoord({
          label: 'Current GPS location',
          lat: Number(pos.coords.latitude.toFixed(5)),
          lng: Number(pos.coords.longitude.toFixed(5)),
        });
        setFilters((p) => ({ ...p, page: 1 }));
        setLocatingGps(false);
      },
      (err) => {
        setLocatingGps(false);
        onNotify?.('error', 'Could not get current location', err.message);
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  }

  async function handleSaveDefaultMatchDistance() {
    if (!user || savingDefaultDist) return;
    const km = filters.maxDistanceKm ?? null;
    setSavingDefaultDist(true);
    try {
      await api.updateMe({
        logisticsPreferences: {
          locationSensitive: km !== null,
          ...(km !== null ? { maxDistanceKm: km } : {}),
        },
      });
      await onUserUpdated?.();
      onNotify?.(
        'success',
        'Default match radius saved',
        km !== null ? `Within ${km} km` : 'Any distance'
      );
    } catch (err) {
      onNotify?.(
        'error',
        'Could not save match radius',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setSavingDefaultDist(false);
    }
  }

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['items', effectiveFilters],
    queryFn: () => api.listItems(effectiveFilters),
  });

  const traderProfileQuery = useQuery({
    queryKey: ['trader-profile', selectedTrader?.id],
    queryFn: () => api.getTraderProfile(selectedTrader!.id),
    enabled: Boolean(isOtherTraderFilter && selectedTrader?.id),
    staleTime: 30_000,
    retry: false,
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
    if (isOtherTraderFilter) {
      onClearTrader?.();
    }
    setFilters((prev) => ({
      ...prev,
      q: '',
      intent: '',
      listingScope: '',
      hasImages: false,
      category: '',
      itemKind: '',
      condition: '',
      status: '',
      maxDistanceKm: null,
      deliveryMethod: '',
      minScore: null,
      page: 1,
    }));
  }

  const items = data?.items ?? [];
  const traderProfile = traderProfileQuery.data?.trader ?? null;
  const activeTraderName =
    traderProfile?.name || selectedTrader?.name || items[0]?.ownerName || 'Trader';
  const activeTraderTrades =
    traderProfile?.tradesCompleted ??
    selectedTrader?.tradesCompleted ??
    items[0]?.ownerTradesCompleted ??
    0;
  const activeTraderRating =
    traderProfile?.ratingAvg ??
    selectedTrader?.ratingAvg ??
    items[0]?.ownerRatingAvg ??
    0;

  const activeAdvancedFilterCount = [
    filters.listingScope,
    filters.category,
    filters.itemKind,
    filters.condition,
    filters.deliveryMethod,
    filters.maxDistanceKm,
    filters.minScore,
  ].filter((v) => v !== undefined && v !== null && v !== '').length;
  const activeMobileCollapsedCount =
    activeAdvancedFilterCount +
    (filters.intent ? 1 : 0) +
    (experimentsMode && filters.hasImages ? 1 : 0) +
    (filters.sort && filters.sort !== 'newest' ? 1 : 0) +
    (isViewingOwnCatalog && !experimentsMode ? 1 : 0);
  const mobileSortLabel =
    filters.sort === 'best_match'
      ? 'Best Match'
      : filters.sort === 'closest'
        ? 'Closest'
        : filters.sort === 'highest_rated'
          ? 'Highest Rated'
          : 'Newest';
  const activeLabelVariant: OfferLabelExperiment = experimentsMode
    ? offerLabelVariant
    : 'for_trade';
  const mobileIntentLabel =
    filters.intent === 'offer_trade'
      ? activeLabelVariant === 'offering_swap'
        ? 'Offering'
        : 'For Trade'
      : filters.intent === 'offer_gift'
        ? 'Free Gift'
        : filters.intent === 'want'
          ? activeLabelVariant === 'offering_swap'
            ? 'Looking For'
            : 'Wants'
          : '';
  const mobileChipCount =
    activeMobileCollapsedCount + (isOtherTraderFilter ? 1 : 0);
  const hasAnyActiveFilter = Boolean(
    filters.q ||
      filters.intent ||
      filters.listingScope ||
      isOtherTraderFilter ||
      activeAdvancedFilterCount > 0 ||
      (experimentsMode && filters.hasImages)
  );
  const activeSearchText = filters.q || searchInput.trim();
  const isDraftConversational =
    experimentsMode && activeSearchText.length >= 3 && isConversationalListingQuery(activeSearchText);

  const summaryItems = myItemsSummaryQuery.data?.items ?? [];
  const myOfferCount = summaryItems.filter((i) => i.intent === 'offer_trade').length;
  const myWantCount = summaryItems.filter((i) => i.intent === 'want').length;
  const myGiftCount = summaryItems.filter((i) => i.intent === 'offer_gift').length;
  const myAvailableCount = summaryItems.filter((i) => i.status === 'available').length;
  const myDraftCount = summaryItems.filter((i) => i.status === 'draft').length;
  const myReservedCount = summaryItems.filter((i) => i.status === 'pending').length;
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
                {isViewingOwnCatalog
                  ? 'My Listings'
                  : isOtherTraderFilter
                    ? `${activeTraderName}'s Listings`
                    : 'Discover Barter Inventory'}
              </h1>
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
                  onClick={() => {
                    onClearTrader?.();
                    setViewMine(false);
                    setFilters((p) => ({ ...p, intent: '', page: 1 }));
                  }}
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
                  onClick={() => {
                    onClearTrader?.();
                    setViewMine(true);
                    setFilters((p) => ({ ...p, intent: '', page: 1 }));
                  }}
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
            {isViewingOwnCatalog ? (
              <button
                type="button"
                aria-expanded={showBulkLocations}
                data-testid="bulk-locations-toggle"
                onClick={() => {
                  const next = !showBulkLocations;
                  setShowBulkLocations(next);
                  if (next && selectedBulkIds.length === 0) {
                    setSelectedBulkIds(items.filter((i) => i.ownerId === user?.id).map((i) => i.id));
                  }
                }}
                className="bv-btn bv-btn-secondary text-xs"
              >
                <MapPin className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                <span>Update Locations</span>
              </button>
            ) : null}
            <button
              type="button"
              aria-expanded={showDistancePanel}
              data-testid="discover-distance-trigger"
              onClick={() => setShowDistancePanel((s) => !s)}
              className={`${showFilters ? 'inline-flex' : 'hidden sm:inline-flex'} bv-btn text-xs ${
                filters.maxDistanceKm != null || showDistancePanel
                  ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] border-[var(--brand-primary)]'
                  : 'bv-btn-secondary'
              }`}
            >
              <MapPin className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
              <span>
                {filters.maxDistanceKm != null
                  ? `Within ${filters.maxDistanceKm} km`
                  : 'Distance: Any'}
              </span>
            </button>
            <button
              type="button"
              data-testid="discover-filters-toggle"
              aria-expanded={showFilters}
              onClick={() => setShowFilters((s) => !s)}
              className={`bv-btn text-xs ${
                !showFilters && activeMobileCollapsedCount > 0
                  ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] border-[var(--brand-primary)] sm:bg-[var(--bg-surface)] sm:text-[var(--text-primary)] sm:border-[var(--border-strong)]'
                  : 'bv-btn-secondary'
              }`}
            >
              <Filter className="w-3.5 h-3.5" aria-hidden="true" />
              {showFilters ? (
                <span>Hide Filters</span>
              ) : (
                <>
                  <span className="sm:hidden">
                    {activeMobileCollapsedCount > 0
                      ? `Filters (${activeMobileCollapsedCount})`
                      : 'Filters'}
                  </span>
                  <span className="hidden sm:inline">
                    {activeAdvancedFilterCount > 0
                      ? `Filters (${activeAdvancedFilterCount})`
                      : 'Filters'}
                  </span>
                </>
              )}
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

        <form onSubmit={applySearch} className="flex flex-row items-center gap-2">
          <div className="relative flex-1 min-w-0">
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
            className="hidden sm:block bv-select sm:w-48"
          >
            <option value="best_match">Sort: Best Match</option>
            <option value="newest">Sort: Newest</option>
            <option value="closest">Sort: Closest</option>
            <option value="highest_rated">Sort: Highest Rated</option>
          </select>
          <button type="submit" className="bv-btn bv-btn-primary px-3.5 sm:px-5 shrink-0">
            Search
          </button>
        </form>

        {/* Experiments Card Badge & Offer CTA Variant Switcher */}
        {experimentsMode && onChangeOfferLabelVariant ? (
          <div
            data-testid="exp-offer-label-switcher"
            className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 px-3 py-2 text-xs"
          >
            <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-secondary)] shrink-0">
              <Sparkles className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
              <span>Card labels (Exp):</span>
            </span>
            <div
              role="group"
              aria-label="Card label experiment"
              className="flex flex-wrap items-center gap-1.5"
            >
              {OFFER_LABEL_EXPERIMENTS.map((opt) => {
                const active = offerLabelVariant === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`exp-offer-label-${opt.id}`}
                    aria-pressed={active}
                    title={opt.description}
                    onClick={() => onChangeOfferLabelVariant(opt.id)}
                    className={`bv-btn text-[11px] py-1 px-2.5 rounded-full ${
                      active
                        ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                        : 'bv-btn-secondary'
                    }`}
                  >
                    {opt.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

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

        {/* Dynamic Trader Profile Banner (shown only when a trader profile is clicked) */}
        {isOtherTraderFilter ? (
          <div
            data-testid="active-trader-banner"
            className="rounded-xl border border-[var(--brand-primary)]/35 bg-[var(--brand-soft)]/35 p-2.5 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3"
          >
            <div className="flex items-start gap-2.5 sm:gap-3 min-w-0">
              {traderProfile?.image ? (
                <img
                  src={traderProfile.image}
                  alt={activeTraderName}
                  className="w-10 h-10 rounded-full object-cover border border-[var(--border-default)] shrink-0"
                />
              ) : (
                <div
                  aria-hidden="true"
                  className="w-10 h-10 rounded-full bg-[var(--brand-primary)] text-[var(--brand-primary-fg)] flex items-center justify-center text-xs font-extrabold shrink-0"
                >
                  {traderInitials(activeTraderName)}
                </div>
              )}
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-extrabold text-[var(--text-primary)]">
                    {activeTraderName}
                  </span>
                  <TrustBadge
                    tradesCompleted={activeTraderTrades}
                    ratingAvg={activeTraderRating}
                  />
                </div>
                {traderProfileQuery.isError ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    Trader profile unavailable or hidden.
                  </p>
                ) : (
                  <>
                    {traderProfile?.bio ? (
                      <p className="text-xs text-[var(--text-secondary)] line-clamp-1 sm:line-clamp-2">
                        {traderProfile.bio}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)]">
                      {traderProfile ? (
                        <span>
                          {traderProfile.listingCounts.total} available
                          {traderProfile.listingCounts.offerTrade > 0
                            ? ` · ${traderProfile.listingCounts.offerTrade} offers`
                            : ''}
                          {traderProfile.listingCounts.want > 0
                            ? ` · ${traderProfile.listingCounts.want} wants`
                            : ''}
                          {traderProfile.listingCounts.offerGift > 0
                            ? ` · ${traderProfile.listingCounts.offerGift} gifts`
                            : ''}
                        </span>
                      ) : null}
                      {traderProfile?.areas?.length ? (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-[var(--brand-primary)]" aria-hidden="true" />
                          <span>{traderProfile.areas.join(' · ')}</span>
                        </span>
                      ) : null}
                    </div>
                  </>
                )}
              </div>
            </div>

            <button
              type="button"
              data-testid="clear-trader-filter"
              onClick={() => {
                onClearTrader?.();
                setFilters((p) => ({ ...p, page: 1 }));
              }}
              className="bv-btn bv-btn-secondary text-xs shrink-0 self-start sm:self-center"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span>All Traders</span>
            </button>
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
                onClick={() => setFilters((p) => ({ ...p, intent: '', status: '', page: 1 }))}
                className={`bv-btn text-xs py-1 px-3 rounded-full ${
                  !filters.intent && !filters.status
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                    : 'bv-btn-secondary'
                }`}
              >
                All ({summaryItems.length})
              </button>
              <button
                type="button"
                onClick={() =>
                  setFilters((p) => ({ ...p, intent: 'offer_trade', status: '', page: 1 }))
                }
                className={`bv-btn text-xs py-1 px-3 rounded-full ${
                  filters.intent === 'offer_trade' && !filters.status
                    ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                    : 'bv-btn-secondary'
                }`}
              >
                My Offers ({myOfferCount})
              </button>
              <button
                type="button"
                onClick={() => setFilters((p) => ({ ...p, intent: 'want', status: '', page: 1 }))}
                className={`bv-btn text-xs py-1 px-3 rounded-full ${
                  filters.intent === 'want' && !filters.status
                    ? 'bg-[var(--accent-indigo)] text-white'
                    : 'bv-btn-secondary'
                }`}
              >
                My Wants ({myWantCount})
              </button>
              <button
                type="button"
                onClick={() =>
                  setFilters((p) => ({ ...p, intent: 'offer_gift', status: '', page: 1 }))
                }
                className={`bv-btn text-xs py-1 px-3 rounded-full ${
                  filters.intent === 'offer_gift' && !filters.status
                    ? 'bg-[var(--accent-emerald)] text-white'
                    : 'bv-btn-secondary'
                }`}
              >
                My Gifts ({myGiftCount})
              </button>
              {myDraftCount > 0 ? (
                <button
                  type="button"
                  data-testid="my-listings-drafts-pill"
                  onClick={() => setFilters((p) => ({ ...p, intent: '', status: 'draft', page: 1 }))}
                  className={`bv-btn text-xs py-1 px-3 rounded-full ${
                    filters.status === 'draft'
                      ? 'bg-[var(--accent-amber)] text-white'
                      : 'bv-btn-secondary'
                  }`}
                >
                  Drafts ({myDraftCount})
                </button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
              <span>{myAvailableCount} available</span>
              {myDraftCount > 0 ? <span>· {myDraftCount} draft</span> : null}
              {myReservedCount > 0 ? <span>· {myReservedCount} reserved</span> : null}
              {mySwappedCount > 0 ? <span>· {mySwappedCount} swapped</span> : null}
            </div>
          </div>
        ) : (
          <>
            {/* Quick intent pills (desktop always visible; collapsed on mobile until Filters is opened) */}
            <div
              data-testid="discover-quick-pills"
              className={
                showFilters
                  ? 'flex flex-wrap items-center gap-2'
                  : 'hidden sm:flex flex-wrap items-center gap-2'
              }
            >
              <button
                type="button"
                onClick={() => {
                  onClearTrader?.();
                  setViewMine(false);
                  setFilters((p) => ({
                    ...p,
                    intent: '',
                    listingScope: '',
                    status: '',
                    hasImages: false,
                    page: 1,
                  }));
                }}
                className={`bv-btn text-xs py-1 px-3 rounded-full ${
                  !filters.intent &&
                  !filters.listingScope &&
                  !effectiveOwnerId &&
                  !(experimentsMode && filters.hasImages)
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
              {isOtherTraderFilter ? (
                <button
                  type="button"
                  data-testid="active-trader-filter-chip"
                  aria-label={`Remove trader filter: ${activeTraderName}`}
                  onClick={() => {
                    onClearTrader?.();
                    setFilters((p) => ({ ...p, page: 1 }));
                  }}
                  className="bv-btn text-xs py-1 px-3 rounded-full bg-[var(--accent-indigo)] text-white"
                >
                  <User className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Trader: {activeTraderName}</span>
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              ) : null}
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
                    ? activeLabelVariant === 'offering_swap'
                      ? 'Offering'
                      : 'For Trade'
                    : intent === 'offer_gift'
                      ? 'Free Gift'
                      : activeLabelVariant === 'offering_swap'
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
                  data-testid="discover-my-items-pill"
                  onClick={() => {
                    onClearTrader?.();
                    setViewMine(!isViewingOwnCatalog);
                    setFilters((p) => ({ ...p, page: 1 }));
                  }}
                  className={`bv-btn text-xs py-1 px-3 rounded-full ${
                    isViewingOwnCatalog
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

            {/* Mobile-only active filter chips when collapsed */}
            {!showFilters && mobileChipCount > 0 ? (
              <div
                data-testid="mobile-active-filters"
                className="sm:hidden flex flex-wrap items-center gap-1.5"
              >
                {isOtherTraderFilter ? (
                  <button
                    type="button"
                    data-testid="mobile-active-trader-chip"
                    aria-label={`Remove trader filter: ${activeTraderName}`}
                    onClick={() => {
                      onClearTrader?.();
                      setFilters((p) => ({ ...p, page: 1 }));
                    }}
                    className="bv-btn text-xs py-1 px-2.5 rounded-full bg-[var(--accent-indigo)] text-white"
                  >
                    <User className="w-3 h-3" aria-hidden="true" />
                    <span>Trader: {activeTraderName}</span>
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                ) : null}
                {isViewingOwnCatalog && !experimentsMode ? (
                  <button
                    type="button"
                    aria-label="Remove My Items filter"
                    onClick={() => {
                      onClearTrader?.();
                      setViewMine(false);
                      setFilters((p) => ({ ...p, page: 1 }));
                    }}
                    className="bv-btn text-xs py-1 px-2.5 rounded-full bg-[var(--accent-indigo)] text-white"
                  >
                    <span>My Items</span>
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                ) : null}
                {filters.intent ? (
                  <button
                    type="button"
                    aria-label={`Remove ${mobileIntentLabel} filter`}
                    onClick={() => setFilters((p) => ({ ...p, intent: '', page: 1 }))}
                    className="bv-btn text-xs py-1 px-2.5 rounded-full bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                  >
                    <span>{mobileIntentLabel}</span>
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                ) : null}
                {experimentsMode && filters.hasImages ? (
                  <button
                    type="button"
                    aria-label="Remove With Photos filter"
                    onClick={() => setFilters((p) => ({ ...p, hasImages: false, page: 1 }))}
                    className="bv-btn text-xs py-1 px-2.5 rounded-full bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]"
                  >
                    <span>With Photos</span>
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                ) : null}
                {filters.sort && filters.sort !== 'newest' ? (
                  <button
                    type="button"
                    aria-label={`Reset sort ${mobileSortLabel}`}
                    onClick={() => setFilters((p) => ({ ...p, sort: 'newest', page: 1 }))}
                    className="bv-btn bv-btn-secondary text-xs py-1 px-2.5 rounded-full"
                  >
                    <span>Sort: {mobileSortLabel}</span>
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                ) : null}
                {filters.category ? (
                  <button
                    type="button"
                    aria-label={`Remove category filter: ${filters.category}`}
                    onClick={() => setFilters((p) => ({ ...p, category: '', page: 1 }))}
                    className="bv-btn bv-btn-secondary text-xs py-1 px-2.5 rounded-full"
                  >
                    <span>{filters.category}</span>
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                ) : null}
                {filters.itemKind ? (
                  <button
                    type="button"
                    aria-label={`Remove item kind filter: ${filters.itemKind}`}
                    onClick={() => setFilters((p) => ({ ...p, itemKind: '', page: 1 }))}
                    className="bv-btn bv-btn-secondary text-xs py-1 px-2.5 rounded-full"
                  >
                    <span>{filters.itemKind}</span>
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                ) : null}
                {filters.condition ? (
                  <button
                    type="button"
                    aria-label={`Remove condition filter: ${filters.condition.replace('_', ' ')}`}
                    onClick={() => setFilters((p) => ({ ...p, condition: '', page: 1 }))}
                    className="bv-btn bv-btn-secondary text-xs py-1 px-2.5 rounded-full"
                  >
                    <span>{filters.condition.replace('_', ' ')}</span>
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                ) : null}
                {filters.deliveryMethod ? (
                  <button
                    type="button"
                    aria-label={`Remove delivery filter: ${filters.deliveryMethod.replace('_', ' ')}`}
                    onClick={() => setFilters((p) => ({ ...p, deliveryMethod: '', page: 1 }))}
                    className="bv-btn bv-btn-secondary text-xs py-1 px-2.5 rounded-full"
                  >
                    <span>{filters.deliveryMethod.replace('_', ' ')}</span>
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                ) : null}
                {filters.maxDistanceKm != null ? (
                  <button
                    type="button"
                    aria-label={`Remove distance filter: Within ${filters.maxDistanceKm} km`}
                    onClick={() => setFilters((p) => ({ ...p, maxDistanceKm: null, page: 1 }))}
                    className="bv-btn bv-btn-secondary text-xs py-1 px-2.5 rounded-full"
                  >
                    <span>Within {filters.maxDistanceKm} km</span>
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                ) : null}
                {filters.minScore != null ? (
                  <button
                    type="button"
                    aria-label={`Remove min score filter: ${filters.minScore}`}
                    onClick={() => setFilters((p) => ({ ...p, minScore: null, page: 1 }))}
                    className="bv-btn bv-btn-secondary text-xs py-1 px-2.5 rounded-full"
                  >
                    <span>Score ≥ {filters.minScore}</span>
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                ) : null}
                {mobileChipCount >= 2 ? (
                  <button
                    type="button"
                    onClick={() => {
                      resetFilters();
                      setViewMine(false);
                      setFilters((p) => ({ ...p, sort: 'newest', page: 1 }));
                    }}
                    className="bv-btn bv-btn-ghost text-xs py-1 px-2"
                  >
                    Clear all
                  </button>
                ) : null}
              </div>
            ) : null}
          </>
        )}

        {/* Collapsible Bulk Location Updater for own listings */}
        {isViewingOwnCatalog && showBulkLocations ? (
          <div
            data-testid="bulk-locations-panel"
            className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-subtle)]/40 p-3.5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-xs font-bold text-[var(--text-primary)]">
                  Bulk Update Locations ({selectedBulkIds.length} selected)
                </h2>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Add meetup areas or replace locations across selected listings.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedBulkIds(
                      items.filter((i) => i.ownerId === user?.id).map((i) => i.id)
                    )
                  }
                  className="bv-btn bv-btn-ghost text-[11px] py-1 px-2"
                >
                  Select all shown ({items.filter((i) => i.ownerId === user?.id).length})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedBulkIds([])}
                  className="bv-btn bv-btn-ghost text-[11px] py-1 px-2"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-[var(--text-secondary)]">Mode:</span>
              <button
                type="button"
                aria-pressed={bulkMode === 'add'}
                onClick={() => setBulkMode('add')}
                className={`bv-btn text-xs py-1 px-2.5 ${
                  bulkMode === 'add'
                    ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] border-[var(--brand-primary)]'
                    : 'bv-btn-secondary'
                }`}
              >
                Add location(s)
              </button>
              <button
                type="button"
                aria-pressed={bulkMode === 'replace'}
                onClick={() => setBulkMode('replace')}
                className={`bv-btn text-xs py-1 px-2.5 ${
                  bulkMode === 'replace'
                    ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] border-[var(--brand-primary)]'
                    : 'bv-btn-secondary'
                }`}
              >
                Replace location(s)
              </button>
            </div>

            <ListingLocationsEditor
              compact
              locations={bulkLocations}
              onChange={setBulkLocations}
              savedLocations={user?.locations ?? []}
              onLocationCreated={onUserUpdated}
              onNotify={onNotify ?? (() => {})}
              disabled={applyingBulk}
              legend="Locations to apply"
              testIdPrefix="bulk-locations"
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowBulkLocations(false)}
                className="bv-btn bv-btn-secondary text-xs py-1.5"
              >
                Close
              </button>
              <button
                type="button"
                disabled={
                  applyingBulk ||
                  selectedBulkIds.length === 0 ||
                  (bulkMode === 'add' && bulkLocations.length === 0)
                }
                data-testid="bulk-locations-apply"
                onClick={async () => {
                  setApplyingBulk(true);
                  try {
                    const res = await api.bulkUpdateItemLocations({
                      itemIds: selectedBulkIds,
                      mode: bulkMode,
                      locations: bulkLocations,
                    });
                    await qc.invalidateQueries({ queryKey: ['items'] });
                    onNotify?.(
                      'success',
                      `Updated locations on ${res.updatedCount} listing${res.updatedCount === 1 ? '' : 's'}`
                    );
                    setShowBulkLocations(false);
                  } catch (err) {
                    onNotify?.(
                      'error',
                      'Bulk location update failed',
                      err instanceof Error ? err.message : undefined
                    );
                  } finally {
                    setApplyingBulk(false);
                  }
                }}
                className="bv-btn bv-btn-primary text-xs py-1.5"
              >
                {applyingBulk
                  ? 'Applying…'
                  : `Apply to ${selectedBulkIds.length} listing${selectedBulkIds.length === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>
        ) : null}

        {/* Collapsible Distance Slider + Origin Picker */}
        {showDistancePanel ? (
          <div
            data-testid="discover-distance-panel"
            className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/40 p-3.5 space-y-3"
          >
            <MaxDistanceControl
              value={filters.maxDistanceKm ?? null}
              onChange={(next) =>
                setFilters((p) => ({
                  ...p,
                  maxDistanceKm: next,
                  page: 1,
                }))
              }
              label="Browse Within Distance"
              testIdPrefix="discover-distance"
              helperText="Digital and digital-delivery listings remain visible regardless of distance."
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-default)] text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                  From:
                </span>
                {coordLocations.map((loc) => {
                  const active =
                    originCoord !== null
                      ? originCoord.lat === loc.lat && originCoord.lng === loc.lng
                      : defaultCoordLoc?.id === loc.id;
                  return (
                    <button
                      key={loc.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setOriginCoord({
                          label: `${loc.label} — ${loc.displayArea}`,
                          lat: loc.lat!,
                          lng: loc.lng!,
                        });
                        setFilters((p) => ({ ...p, page: 1 }));
                      }}
                      className={`bv-btn text-[11px] py-1 px-2 rounded-full ${
                        active
                          ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] border-[var(--brand-primary)]'
                          : 'bv-btn-secondary'
                      }`}
                    >
                      {loc.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  disabled={locatingGps}
                  onClick={handleUseDiscoverGps}
                  data-testid="discover-distance-gps"
                  className={`bv-btn text-[11px] py-1 px-2 rounded-full ${
                    originCoord?.label === 'Current GPS location'
                      ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] border-[var(--brand-primary)]'
                      : 'bv-btn-secondary'
                  }`}
                >
                  <LocateFixed className="w-3 h-3 text-[var(--brand-primary)]" aria-hidden="true" />
                  <span>{locatingGps ? 'Locating…' : 'Use my GPS'}</span>
                </button>
                {!originCoord && !defaultCoordLoc ? (
                  <span className="text-[11px] text-[var(--text-muted)]">
                    Tip: use GPS or save a place with coordinates to measure distance.
                  </span>
                ) : null}
              </div>

              {user ? (
                <button
                  type="button"
                  disabled={savingDefaultDist}
                  data-testid="discover-distance-save-default"
                  onClick={() => void handleSaveDefaultMatchDistance()}
                  className="bv-btn bv-btn-secondary text-[11px] py-1 px-2.5 shrink-0"
                >
                  {savingDefaultDist ? 'Saving…' : 'Save as my match default'}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* Expanded Filter grid */}
        {showFilters ? (
          <div
            data-testid="discover-filters-panel"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 pt-2 border-t border-[var(--border-default)]"
          >
            <div className="sm:hidden">
              <label
                htmlFor="discover-mobile-sort"
                className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1"
              >
                Sort by
              </label>
              <select
                id="discover-mobile-sort"
                value={filters.sort ?? 'newest'}
                onChange={(e) =>
                  setFilters((p) => ({
                    ...p,
                    sort: e.target.value as ItemsFilterParams['sort'],
                    page: 1,
                  }))
                }
                className="bv-select text-xs"
              >
                <option value="best_match">Sort: Best Match</option>
                <option value="newest">Sort: Newest</option>
                <option value="closest">Sort: Closest</option>
                <option value="highest_rated">Sort: Highest Rated</option>
              </select>
            </div>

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
              <label
                htmlFor="discover-filter-max-distance"
                className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1"
              >
                Max Distance (km)
              </label>
              <div className="space-y-1.5">
                <input
                  id="discover-filter-max-distance"
                  type="number"
                  min={1}
                  max={2000}
                  placeholder="Any"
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
                <div className="flex flex-wrap gap-1">
                  {([null, 10, 25, 50, 100] as const).map((km) => {
                    const active = (filters.maxDistanceKm ?? null) === km;
                    return (
                      <button
                        key={km ?? 'any'}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setFilters((p) => ({ ...p, maxDistanceKm: km, page: 1 }))
                        }
                        className={`bv-btn text-[10px] py-0.5 px-1.5 rounded-full ${
                          active
                            ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                            : 'bv-btn-secondary'
                        }`}
                      >
                        {km === null ? 'Any' : `${km}km`}
                      </button>
                    );
                  })}
                </div>
              </div>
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
              {isOtherTraderFilter ? (
                <button
                  type="button"
                  onClick={() => {
                    onClearTrader?.();
                    setFilters((p) => ({ ...p, page: 1 }));
                  }}
                  className="bv-btn bv-btn-secondary text-xs"
                >
                  Show all traders
                </button>
              ) : null}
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
        ) : isOtherTraderFilter ? (
          <div className="bv-card p-10 text-center space-y-3">
            <p className="text-base font-bold text-[var(--text-primary)]">
              No matching listings for {activeTraderName}
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              {filters.q || filters.intent || activeAdvancedFilterCount > 0 || (experimentsMode && filters.hasImages)
                ? 'Try clearing other filters or return to all traders.'
                : 'This trader has no active public listings right now.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onClearTrader?.();
                  setFilters((p) => ({ ...p, page: 1 }));
                }}
                className="bv-btn bv-btn-primary text-xs"
              >
                Show all traders
              </button>
              {filters.q || filters.intent || activeAdvancedFilterCount > 0 || (experimentsMode && filters.hasImages) ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setFilters((p) => ({
                      ...p,
                      q: '',
                      intent: '',
                      hasImages: false,
                      category: '',
                      itemKind: '',
                      condition: '',
                      maxDistanceKm: null,
                      deliveryMethod: '',
                      minScore: null,
                      page: 1,
                    }));
                  }}
                  className="bv-btn bv-btn-secondary text-xs"
                >
                  Clear other filters
                </button>
              ) : null}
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
            const badgeText =
              activeLabelVariant === 'offering_swap'
                ? item.intent === 'want'
                  ? 'Looking For'
                  : item.intent === 'offer_gift'
                    ? 'Free Gift'
                    : 'Offering'
                : badge.label;
            const hideTradeBadge =
              activeLabelVariant === 'minimal' &&
              !isMyListings &&
              item.intent === 'offer_trade';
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
                      {experimentsMode && (!hideTradeBadge || (isOwn && !isMyListings)) ? (
                        <>
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/60 via-black/15 to-transparent"
                          />
                          <div className="absolute bottom-2.5 left-2.5 flex items-center gap-1.5 flex-wrap">
                            {!hideTradeBadge ? (
                              <span
                                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold shadow-sm"
                                style={{ backgroundColor: badge.bg, color: badge.fg }}
                              >
                                <BadgeIcon className="w-3 h-3" />
                                {badgeText}
                              </span>
                            ) : null}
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
                          {!hideTradeBadge ? (
                            <span
                              className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                              style={{ backgroundColor: badge.bg, color: badge.fg }}
                            >
                              <BadgeIcon className="w-3 h-3" />
                              {badgeText}
                            </span>
                          ) : null}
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

                    <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-[var(--text-muted)]">
                      {item.itemKind === 'digital' ? (
                        <span className="inline-flex items-center gap-1 text-[var(--brand-primary)] font-medium">
                          <Globe className="w-3 h-3" /> Remote / Digital
                        </span>
                      ) : (() => {
                        const cardLocs =
                          item.locations && item.locations.length > 0
                            ? item.locations
                            : item.displayArea
                              ? [{ displayArea: item.displayArea, label: null }]
                              : [];
                        if (cardLocs.length === 0) return null;
                        const fullTitle = cardLocs
                          .map((l) => (l.label ? `${l.label} — ${l.displayArea}` : l.displayArea))
                          .join(', ');
                        return (
                          <span className="inline-flex items-center gap-1" title={fullTitle}>
                            <MapPin className="w-3 h-3" />
                            {cardLocs[0].displayArea}
                            {cardLocs.length > 1 ? ` +${cardLocs.length - 1} more` : ''}
                            {typeof item.distanceKm === 'number'
                              ? ` (${item.distanceKm.toFixed(1)} km)`
                              : ''}
                          </span>
                        );
                      })()}
                      <span>· {item.condition.replace('_', ' ')}</span>
                      {item.status !== 'available' ? (
                        <span className="uppercase font-bold text-[var(--accent-amber)]">
                          · {item.status}
                        </span>
                      ) : null}
                    </div>

                    {isViewingOwnCatalog && showBulkLocations && isOwn ? (
                      <label className="flex items-center gap-2 pt-1 text-xs font-semibold text-[var(--text-primary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedBulkIds.includes(item.id)}
                          onChange={(e) => {
                            setSelectedBulkIds((prev) =>
                              e.target.checked
                                ? prev.includes(item.id)
                                  ? prev
                                  : [...prev, item.id]
                                : prev.filter((id) => id !== item.id)
                            );
                          }}
                        />
                        <span>Include in bulk location update</span>
                      </label>
                    ) : null}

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

                <div className="px-4 py-3 border-t border-[var(--border-default)] bg-[var(--bg-subtle)]/50 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    data-testid="card-trader-button"
                    aria-label={isOwn ? 'View your listings' : `Filter listings by ${item.ownerName}`}
                    title={isOwn ? 'View your listings' : `View ${item.ownerName}'s profile & listings`}
                    onClick={() =>
                      onSelectTrader?.({
                        id: item.ownerId,
                        name: item.ownerName,
                        ratingAvg: item.ownerRatingAvg,
                        tradesCompleted: item.ownerTradesCompleted,
                      })
                    }
                    className="group flex items-center gap-2 min-w-0 bg-transparent border-0 p-0 text-left cursor-pointer hover:text-[var(--brand-primary)] transition-colors"
                  >
                    <span className="text-xs font-semibold text-[var(--text-primary)] group-hover:text-[var(--brand-primary)] group-hover:underline truncate">
                      {item.ownerName}
                    </span>
                    <TrustBadge
                      tradesCompleted={item.ownerTradesCompleted}
                      ratingAvg={item.ownerRatingAvg}
                      compact
                    />
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isMyListings && isOwn ? (
                      <>
                        {onRefineInQuickList ? (
                          <button
                            type="button"
                            onClick={() => onRefineInQuickList(item)}
                            className="bv-btn bv-btn-secondary text-xs py-1 px-2"
                            title={item.status === 'draft' ? 'Resume in AI Quick-List' : 'Refine with AI Quick-List'}
                          >
                            <Zap className="w-3 h-3 text-[var(--brand-primary)]" />
                            <span>{item.status === 'draft' ? 'Resume' : 'Refine'}</span>
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => (onEditItem ? onEditItem(item) : onSelectItem(item))}
                          className="bv-btn bv-btn-secondary text-xs py-1 px-2"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>Edit</span>
                        </button>
                        {item.status === 'draft' ? (
                          <button
                            type="button"
                            data-testid="card-publish-draft"
                            disabled={publishingDraftId === item.id}
                            onClick={() => void handlePublishDraftCard(item)}
                            className="bv-btn bv-btn-primary text-xs py-1 px-2.5"
                          >
                            <span>{publishingDraftId === item.id ? 'Publishing…' : 'Publish'}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onFindMatches(item)}
                            className="bv-btn bv-btn-primary text-xs py-1 px-2.5"
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>Matches</span>
                          </button>
                        )}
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
                          className="bv-btn bv-btn-secondary text-xs py-1 px-2.5"
                        >
                          Details
                        </button>
                        {!isOwn && item.status === 'available' && onMakeOffer ? (
                          <button
                            type="button"
                            data-testid="card-make-offer-button"
                            onClick={() => onMakeOffer(item)}
                            className="bv-btn bv-btn-primary text-xs py-1 px-2.5"
                          >
                            {item.intent === 'offer_gift' ? (
                              <>
                                <Gift className="w-3 h-3" aria-hidden="true" />
                                <span>Claim</span>
                              </>
                            ) : (
                              <>
                                <ArrowLeftRight className="w-3 h-3" aria-hidden="true" />
                                <span>
                                  {activeLabelVariant === 'offering_swap'
                                    ? item.intent === 'want'
                                      ? 'I Have This'
                                      : 'Propose Swap'
                                    : 'Make Offer'}
                                </span>
                              </>
                            )}
                          </button>
                        ) : null}
                        {isOwn ? (
                          <>
                            <button
                              type="button"
                              onClick={() => (onEditItem ? onEditItem(item) : onSelectItem(item))}
                              className="bv-btn bv-btn-secondary text-xs py-1 px-2"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                            {item.status === 'draft' ? (
                              <button
                                type="button"
                                data-testid="card-publish-draft"
                                disabled={publishingDraftId === item.id}
                                onClick={() => void handlePublishDraftCard(item)}
                                className="bv-btn bv-btn-primary text-xs py-1 px-2.5"
                              >
                                {publishingDraftId === item.id ? 'Publishing…' : 'Publish'}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onFindMatches(item)}
                                className="bv-btn bv-btn-primary text-xs py-1 px-2.5"
                              >
                                <Sparkles className="w-3 h-3" />
                                Matches
                              </button>
                            )}
                          </>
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

                    <div className="px-4 py-3 border-t border-[var(--border-default)] bg-[var(--bg-subtle)]/50 flex flex-wrap items-center justify-between gap-2">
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
