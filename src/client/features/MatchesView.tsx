import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Brain,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  Gift,
  Lightbulb,
  MapPin,
  MessageCircle,
  MessageSquareText,
  Plus,
  RefreshCw,
  Repeat,
  SlidersHorizontal,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import type {
  CycleProposal,
  DismissReason,
  ItemIntent,
  MatcherExecutionMode,
  MatchResultCard,
} from '../../core/domain/types';
import { MaxDistanceControl } from '../components/MaxDistanceControl';
import { ScoreBar } from '../components/ScoreBar';
import { TrustBadge } from '../components/TrustBadge';
import { api, type ItemDTO, type TraderFilterRef, type UserProfileDTO } from '../lib/api';
import { runClientDeepRerank } from '../lib/byo-ai/reranker';
import type { ByoAiConnection } from '../lib/byo-ai/types';
import type { TestCaseDraft } from './OpenCollabModal';
import type { ProfileSection } from './ProfileModal';

interface MatchesViewProps {
  user: UserProfileDTO | null;
  experimentsMode?: boolean;
  initialItemId: string | null;
  byoConnection: ByoAiConnection | null;
  qaMode?: boolean;
  onSelectTrader?: (trader: TraderFilterRef) => void;
  onSuggestTestCase?: (draft: TestCaseDraft) => void;
  onOpenConnectAi: () => void;
  onOpenProfile?: (section?: ProfileSection) => void;
  onRequireAuth: () => void;
  onUserUpdated?: () => Promise<void> | void;
  onOpenCreateItem?: () => void;
  onOpenAddWant?: () => void;
  onOpenQuickList?: () => void;
  onTradeCreated: () => void;
  onMessageTrader?: (targetUserId: string, contextItemId?: string) => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

const DISMISS_OPTIONS: Array<{ code: DismissReason; label: string }> = [
  { code: 'wrong_specs', label: 'Wrong specs' },
  { code: 'unfair_value', label: 'Feels uneven' },
  { code: 'bad_logistics', label: 'Too far / logistics' },
  { code: 'not_interested', label: 'Not interested' },
];

const FALLBACK_STRATEGIES = [
  { id: 'auto', label: 'Auto (Thompson Sampling)' },
  { id: 'det_fts_rules@v1', label: 'Deterministic FTS + Rules' },
  { id: 'det_hybrid_rrf@v1', label: 'Hybrid Vector + RRF' },
  { id: 'fast_llm_edge@v1', label: 'Fast LLM Edge' },
  { id: 'frontier_bundle@v1', label: 'Frontier Bundle Auditor' },
  { id: 'learned_ltr@v1', label: 'Learned LTR Combiner' },
];

function intentTag(intent: ItemIntent): string {
  if (intent === 'offer_gift') return 'Gifting';
  if (intent === 'want') return 'Wanted';
  return 'Offering';
}

function getMatchQualityBadge(pct: number): { label: string; bg: string; fg: string } {
  if (pct >= 80) {
    return {
      label: `Great match · ${pct}%`,
      bg: 'var(--accent-emerald-soft)',
      fg: 'var(--accent-emerald)',
    };
  }
  if (pct >= 65) {
    return {
      label: `Good match · ${pct}%`,
      bg: 'var(--brand-soft)',
      fg: 'var(--brand-soft-fg)',
    };
  }
  return {
    label: `Possible match · ${pct}%`,
    bg: 'var(--bg-subtle)',
    fg: 'var(--text-secondary)',
  };
}

function getSwapSummary(
  queryItem: ItemDTO | undefined,
  card: MatchResultCard
): { isGift: boolean; giveLabel: string; getLabel: string } {
  const cand = card.candidateItem;
  if (card.isGiftOverride || cand.intent === 'offer_gift') {
    return {
      isGift: true,
      giveLabel: 'No swap needed',
      getLabel: cand.name,
    };
  }

  if (!queryItem) {
    return {
      isGift: false,
      giveLabel: 'Your listing',
      getLabel: cand.name,
    };
  }

  if (queryItem.intent === 'want') {
    return {
      isGift: false,
      giveLabel: card.reciprocalItem ? card.reciprocalItem.name : `Your offer for ${queryItem.name}`,
      getLabel: cand.name,
    };
  }

  return {
    isGift: false,
    giveLabel: queryItem.name,
    getLabel:
      cand.intent === 'want'
        ? card.reciprocalItem
          ? card.reciprocalItem.name
          : `Swap for their want: ${cand.name}`
        : cand.name,
  };
}

export function MatchesView({
  user,
  experimentsMode = false,
  initialItemId,
  byoConnection,
  qaMode = false,
  onSelectTrader,
  onSuggestTestCase,
  onOpenConnectAi,
  onOpenProfile,
  onRequireAuth,
  onUserUpdated,
  onOpenCreateItem,
  onOpenAddWant,
  onOpenQuickList,
  onTradeCreated,
  onMessageTrader,
  onNotify,
}: MatchesViewProps) {
  const qc = useQueryClient();
  const [selectedItemId, setSelectedItemId] = useState<string>(initialItemId ?? '');
  const [strategyId, setStrategyId] = useState<string>(
    user?.preferredMatcherStrategy || 'auto'
  );
  const [compareStrategyId, setCompareStrategyId] = useState<string>('det_fts_rules@v1');
  const [mode, setMode] = useState<MatcherExecutionMode>('single');
  const [activeSubTab, setActiveSubTab] = useState<'direct' | 'cycles'>('direct');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showDistancePanel, setShowDistancePanel] = useState(false);
  const [draftDistanceKm, setDraftDistanceKm] = useState<number | null>(() =>
    user?.logisticsPreferences.locationSensitive === false
      ? null
      : (user?.logisticsPreferences.maxDistanceKm ?? 25)
  );
  const [savingDistance, setSavingDistance] = useState(false);

  const [overrideCards, setOverrideCards] = useState<MatchResultCard[] | null>(null);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  const [dismissMenuFor, setDismissMenuFor] = useState<string | null>(null);
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);
  const [rationales, setRationales] = useState<Record<string, { text: string; tips: string[] }>>({});
  const [loadingExplainId, setLoadingExplainId] = useState<string | null>(null);
  const [deepMatching, setDeepMatching] = useState(false);
  const [proposingKey, setProposingKey] = useState<string | null>(null);
  const [partialScopes, setPartialScopes] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!user) return;
    setDraftDistanceKm(
      user.logisticsPreferences.locationSensitive === false
        ? null
        : (user.logisticsPreferences.maxDistanceKm ?? 25)
    );
  }, [
    user?.id,
    user?.logisticsPreferences.locationSensitive,
    user?.logisticsPreferences.maxDistanceKm,
  ]);

  async function commitMatchDistance(nextKm: number | null) {
    if (!user) return;
    setDraftDistanceKm(nextKm);
    setSavingDistance(true);
    try {
      await api.updateMe({
        logisticsPreferences: {
          locationSensitive: nextKm !== null,
          ...(nextKm !== null ? { maxDistanceKm: nextKm } : {}),
        },
      });
      await onUserUpdated?.();
      await qc.invalidateQueries({ queryKey: ['matches'] });
      onNotify(
        'success',
        'Match radius updated',
        nextKm !== null ? `Within ${nextKm} km` : 'Any distance'
      );
    } catch (err) {
      onNotify(
        'error',
        'Could not update match radius',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setSavingDistance(false);
    }
  }

  useEffect(() => {
    if (initialItemId) {
      setSelectedItemId(initialItemId);
      setOverrideCards(null);
      setDismissedIds(new Set());
    }
  }, [initialItemId]);

  const myItemsQuery = useQuery({
    queryKey: ['my-items-for-matches', user?.id],
    queryFn: () =>
      api.listItems({
        ownerId: user?.id,
        status: 'available',
        limit: 50,
      }),
    enabled: Boolean(user),
  });

  const strategiesQuery = useQuery({
    queryKey: ['learning-strategies'],
    queryFn: () => api.listStrategies(),
  });

  const effectiveItemId = selectedItemId || myItemsQuery.data?.items[0]?.id || '';

  const matchesQuery = useQuery({
    queryKey: ['matches', effectiveItemId, strategyId, mode, compareStrategyId],
    queryFn: () =>
      api.getMatches(effectiveItemId, {
        strategyId,
        mode,
        compareStrategyId: mode === 'compare' ? compareStrategyId : undefined,
      }),
    enabled: Boolean(effectiveItemId),
  });

  useEffect(() => {
    setOverrideCards(null);
    setDismissedIds(new Set());
    setDismissMenuFor(null);
  }, [effectiveItemId, strategyId, mode, compareStrategyId]);

  if (!user) {
    return (
      <section className="bv-card p-8 text-center space-y-3">
        <Sparkles className="w-8 h-8 text-[var(--brand-primary)] mx-auto" aria-hidden="true" />
        <h1 className="text-xl font-extrabold text-[var(--text-primary)]">
          Sign in to see your matches
        </h1>
        <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
          Pick any of your listings to discover direct swaps, free gifts, and 3-person trade loops
          near you.
        </p>
        <button type="button" onClick={onRequireAuth} className="bv-btn bv-btn-primary">
          Sign In
        </button>
      </section>
    );
  }

  const myItems: ItemDTO[] = myItemsQuery.data?.items ?? [];
  const myOfferCount = myItems.filter((i) => i.intent === 'offer_trade').length;
  const myWantCount = myItems.filter((i) => i.intent === 'want').length;
  const strategies =
    strategiesQuery.data?.strategies.length
      ? [{ id: 'auto', label: 'Auto (Thompson Sampling)' }, ...strategiesQuery.data.strategies]
      : FALLBACK_STRATEGIES;

  const baseMatches = overrideCards ?? matchesQuery.data?.matches ?? [];
  const visibleMatches = baseMatches.filter((m) => !dismissedIds.has(m.candidateItem.id));
  const cycles = matchesQuery.data?.cycles ?? [];
  const queryItem = matchesQuery.data?.queryItem ?? myItems.find((i) => i.id === effectiveItemId);

  async function handleDeepMatch() {
    if (!queryItem || visibleMatches.length === 0) return;
    setDeepMatching(true);
    try {
      if (byoConnection) {
        const reranked = await runClientDeepRerank(queryItem, visibleMatches, byoConnection);
        setOverrideCards(reranked);
        onNotify(
          'success',
          `AI Deep Match complete (${byoConnection.label})`,
          'Matches re-ranked with your personal AI.'
        );
      } else {
        const res = await api.rerankMatches(queryItem.id, 'frontier_bundle@v1');
        setOverrideCards(res.matches);
        onNotify(
          'success',
          'AI Deep Match complete',
          'Top matches audited for fit and fairness.'
        );
      }
    } catch (err) {
      onNotify('error', 'AI Deep Match failed', err instanceof Error ? err.message : undefined);
    } finally {
      setDeepMatching(false);
    }
  }

  async function handleExplain(card: MatchResultCard) {
    if (!queryItem) return;
    const cid = card.candidateItem.id;
    if (expandedCardId === cid) {
      setExpandedCardId(null);
      return;
    }
    setExpandedCardId(cid);
    if (rationales[cid]) return;

    setLoadingExplainId(cid);
    try {
      if (card.impressionId) {
        void api.recordMatchOutcome({ impressionId: card.impressionId, eventType: 'explain' });
      }
      const res = await api.explainMatch({
        queryItemId: queryItem.id,
        candidateItemId: cid,
        signals: card.signals,
      });
      setRationales((p) => ({
        ...p,
        [cid]: { text: res.rationale, tips: res.negotiationTips ?? [] },
      }));
    } catch (err) {
      setRationales((p) => ({
        ...p,
        [cid]: {
          text:
            card.signals.rationale ||
            (err instanceof Error ? err.message : 'Explanation unavailable.'),
          tips: [],
        },
      }));
    } finally {
      setLoadingExplainId(null);
    }
  }

  async function handleDismiss(card: MatchResultCard, reasonCode: DismissReason) {
    setDismissedIds((prev) => new Set([...prev, card.candidateItem.id]));
    setDismissMenuFor(null);
    if (card.impressionId) {
      try {
        await api.recordMatchOutcome({
          impressionId: card.impressionId,
          eventType: 'dismiss',
          reasonCode,
        });
      } catch {
        // Non-blocking telemetry
      }
    }
    onNotify('info', 'Match hidden', 'Thanks — future matches will adapt.');
  }

  async function handleProposeSwap(card: MatchResultCard) {
    if (!queryItem || !user) return;
    setProposingKey(card.candidateItem.id);
    try {
      if (card.impressionId) {
        void api.recordMatchOutcome({
          impressionId: card.impressionId,
          eventType: 'propose_trade',
        });
      }

      const cand = card.candidateItem;
      const customScope = partialScopes[cand.id]?.trim() || null;
      const isPartialProposal =
        card.matchScope === 'partial' ||
        queryItem.listingScope === 'general' ||
        cand.listingScope === 'general';
      const legs: Array<{
        fromUserId: string;
        toUserId: string;
        itemId: string;
        wantItemId?: string | null;
        isPartial?: boolean;
        specifiedScope?: string | null;
      }> = [];

      if (card.isGiftOverride || cand.intent === 'offer_gift') {
        legs.push({
          fromUserId: cand.ownerId,
          toUserId: user.id,
          itemId: cand.id,
          isPartial: cand.listingScope === 'general',
          specifiedScope: cand.listingScope === 'general' ? customScope : null,
        });
      } else if (queryItem.intent === 'want') {
        legs.push({
          fromUserId: cand.ownerId,
          toUserId: user.id,
          itemId: cand.id,
          wantItemId: queryItem.id,
          isPartial: cand.listingScope === 'general',
          specifiedScope: cand.listingScope === 'general' ? customScope : null,
        });
        if (card.reciprocalItem) {
          legs.push({
            fromUserId: user.id,
            toUserId: cand.ownerId,
            itemId: card.reciprocalItem.id,
            isPartial: card.reciprocalItem.listingScope === 'general',
          });
        }
      } else {
        legs.push({
          fromUserId: user.id,
          toUserId: cand.ownerId,
          itemId: queryItem.id,
          wantItemId: cand.id,
          isPartial: queryItem.listingScope === 'general',
          specifiedScope: queryItem.listingScope === 'general' ? customScope : null,
        });
        const returnItem = cand.intent === 'want' ? card.reciprocalItem : cand;
        if (returnItem) {
          legs.push({
            fromUserId: cand.ownerId,
            toUserId: user.id,
            itemId: returnItem.id,
            wantItemId: queryItem.id,
            isPartial: returnItem.listingScope === 'general',
            specifiedScope: returnItem.listingScope === 'general' ? customScope : null,
          });
        }
      }

      await api.createTrade({
        title: card.isGiftOverride
          ? `Gift: ${cand.name}`
          : isPartialProposal
            ? `Partial Swap: ${queryItem.name} ↔ ${cand.name}`
            : `Swap: ${queryItem.name} ↔ ${cand.name}`,
        notes: card.signals.bundleAdjustment?.note ?? '',
        proposalKind: isPartialProposal ? 'partial' : 'full',
        cycleDepth: 2,
        legs,
      });

      onNotify('success', 'Swap proposed!', 'Opening live trade room.');
      onTradeCreated();
    } catch (err) {
      onNotify('error', 'Could not propose swap', err instanceof Error ? err.message : undefined);
    } finally {
      setProposingKey(null);
    }
  }

  async function handleProposeCycle(cycle: CycleProposal) {
    setProposingKey(cycle.cycleId);
    try {
      await api.createTrade({
        title: `3-Way Swap: ${cycle.hops.map((h) => h.item.name).join(' → ')}`,
        notes: `Combined cycle probability ${(cycle.combinedProbability * 100).toFixed(0)}%`,
        cycleDepth: cycle.depth,
        legs: cycle.hops.map((hop) => ({
          fromUserId: hop.fromUserId,
          toUserId: hop.toUserId,
          itemId: hop.item.id,
          wantItemId: hop.wantItem?.id ?? null,
        })),
      });
      onNotify(
        'success',
        '3-Way Swap proposed!',
        'Items stay available until all 3 people accept.'
      );
      onTradeCreated();
    } catch (err) {
      onNotify('error', 'Cycle proposal failed', err instanceof Error ? err.message : undefined);
    } finally {
      setProposingKey(null);
    }
  }

  const advancedVisible = showAdvanced || qaMode;
  const defaultLocation = user?.locations?.find((l) => l.isDefault) ?? user?.locations?.[0] ?? null;
  const maxDistanceKm = user?.logisticsPreferences?.maxDistanceKm ?? 25;

  return (
    <section className="space-y-5">
      {/* Header & Simple Controls */}
      <div className="bv-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-extrabold text-[var(--text-primary)]">
              Matches &amp; 3-Way Swaps
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Pick one of your listings to see direct swaps and 3-person trade loops.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {user && onOpenProfile ? (
              <button
                type="button"
                data-testid="matches-preferences-button"
                onClick={() => onOpenProfile(defaultLocation ? 'profile' : 'locations')}
                title="Adjust matching score threshold, max distance & saved locations"
                className="bv-btn bv-btn-secondary text-xs max-w-full"
              >
                <MapPin className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {defaultLocation
                    ? `${defaultLocation.displayArea} · ${maxDistanceKm} km`
                    : 'Preferences & Location'}
                </span>
              </button>
            ) : null}

            <button
              type="button"
              disabled={deepMatching || !queryItem || visibleMatches.length === 0}
              onClick={handleDeepMatch}
              className="bv-btn bv-btn-primary text-xs"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {deepMatching
                  ? 'Auditing…'
                  : byoConnection
                    ? 'AI Deep Match (BYO-AI)'
                    : 'AI Deep Match'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void matchesQuery.refetch()}
              disabled={!effectiveItemId || matchesQuery.isFetching}
              className="bv-btn bv-btn-secondary text-xs"
              aria-label="Refresh matches"
              title="Refresh matches"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${matchesQuery.isFetching ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <button
              type="button"
              aria-expanded={showDistancePanel}
              data-testid="matches-distance-trigger"
              onClick={() => setShowDistancePanel((s) => !s)}
              className={`bv-btn text-xs ${
                showDistancePanel || draftDistanceKm !== null
                  ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)] border-[var(--brand-primary)]'
                  : 'bv-btn-secondary'
              }`}
            >
              <MapPin className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
              <span>
                {draftDistanceKm !== null ? `Radius: ${draftDistanceKm} km` : 'Radius: Any'}
              </span>
            </button>

            <button
              type="button"
              aria-expanded={advancedVisible}
              onClick={() => setShowAdvanced((s) => !s)}
              className={`bv-btn text-xs ${
                advancedVisible ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-fg)]' : 'bv-btn-ghost'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Advanced</span>
            </button>
          </div>
        </div>

        {/* Collapsible Live Match Radius Control */}
        {showDistancePanel ? (
          <div
            data-testid="matches-distance-panel"
            className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/45 p-3.5"
          >
            <MaxDistanceControl
              compact
              value={draftDistanceKm}
              onChange={setDraftDistanceKm}
              onCommit={(nextKm) => void commitMatchDistance(nextKm)}
              maxKm={5000}
              saving={savingDistance}
              label="Match Radius"
              testIdPrefix="matches-distance"
              helperText="Changes apply immediately to your direct swaps & 3-way match loops."
            />
          </div>
        ) : null}

        {/* Primary listing selector */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="flex-1 max-w-xl">
            <label
              htmlFor="match-item-select"
              className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1"
            >
              Find matches for
            </label>
            <select
              id="match-item-select"
              value={effectiveItemId}
              onChange={(e) => setSelectedItemId(e.target.value)}
              className="bv-select text-xs font-medium"
            >
              {myItems.length === 0 ? (
                <option value="">No active listings yet</option>
              ) : (
                myItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.listingScope === 'general'
                      ? '[General] '
                      : item.parentItemId
                        ? '↳ '
                        : ''}
                    {intentTag(item.intent)} · {item.name}
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Clean segmented sub-tabs */}
          <div className="inline-flex items-center rounded-xl bg-[var(--bg-subtle)] p-1 border border-[var(--border-default)] self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setActiveSubTab('direct')}
              className={`bv-btn text-xs py-1.5 px-3 ${
                activeSubTab === 'direct'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'bv-btn-ghost'
              }`}
            >
              <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Direct Swaps ({visibleMatches.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('cycles')}
              className={`bv-btn text-xs py-1.5 px-3 ${
                activeSubTab === 'cycles'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                  : 'bv-btn-ghost'
              }`}
            >
              <Repeat className="w-3.5 h-3.5" aria-hidden="true" />
              <span>3-Way Loops ({cycles.length})</span>
            </button>
          </div>
        </div>

        {/* Quick sub-listing switcher when matching a general listing */}
        {queryItem?.listingScope === 'general' && queryItem.subListings && queryItem.subListings.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 text-xs pt-1">
            <span className="text-[11px] font-semibold text-[var(--text-muted)]">
              Explore sub-listings:
            </span>
            {queryItem.subListings.map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => setSelectedItemId(sub.id)}
                className="bv-btn bv-btn-secondary text-[11px] py-1 px-2.5 rounded-full"
              >
                ↳ {sub.name}
              </button>
            ))}
          </div>
        ) : null}

        {/* Collapsible Advanced Matcher Options */}
        {advancedVisible ? (
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3.5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label
                  htmlFor="match-strategy-select"
                  className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1"
                >
                  Matcher Strategy
                </label>
                <select
                  id="match-strategy-select"
                  value={strategyId}
                  onChange={(e) => setStrategyId(e.target.value)}
                  className="bv-select text-xs"
                >
                  {strategies.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label} ({s.id})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="match-mode-select"
                  className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1"
                >
                  Execution Mode
                </label>
                <select
                  id="match-mode-select"
                  value={mode}
                  onChange={(e) => setMode(e.target.value as MatcherExecutionMode)}
                  className="bv-select text-xs"
                >
                  <option value="single">Single Strategy</option>
                  <option value="interleave">Team-Draft Interleaved</option>
                  <option value="compare">Side-by-Side Compare</option>
                </select>
              </div>

              {mode === 'compare' ? (
                <div>
                  <label
                    htmlFor="compare-strategy-select"
                    className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1"
                  >
                    Compare Against
                  </label>
                  <select
                    id="compare-strategy-select"
                    value={compareStrategyId}
                    onChange={(e) => setCompareStrategyId(e.target.value)}
                    className="bv-select text-xs"
                  >
                    {strategies
                      .filter((s) => s.id !== 'auto')
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                  </select>
                </div>
              ) : null}

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={onOpenConnectAi}
                  className="bv-btn bv-btn-secondary w-full text-xs"
                >
                  <Brain className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{byoConnection ? `BYO-AI: ${byoConnection.label}` : 'Use Your AI'}</span>
                </button>
              </div>
            </div>

            {typeof matchesQuery.data?.latencyMs === 'number' ? (
              <p className="text-[11px] font-mono text-[var(--text-muted)]">
                Scored in {matchesQuery.data.latencyMs} ms · {matchesQuery.data.strategyId}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Contextual Prompt: add standalone Want listings to create matches */}
      {(myOfferCount > 0 && myWantCount === 0) ||
      (!matchesQuery.isLoading &&
        queryItem?.intent === 'offer_trade' &&
        visibleMatches.length === 0 &&
        cycles.length === 0) ? (
        <div
          data-testid="matches-add-want-prompt"
          className="bv-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--accent-indigo-soft) 40%, var(--bg-surface))',
            borderColor: 'color-mix(in srgb, var(--accent-indigo) 30%, var(--border-default))',
          }}
        >
          <div className="space-y-1 min-w-0">
            <h2 className="text-sm font-extrabold text-[var(--text-primary)] inline-flex items-center gap-1.5 m-0">
              <ArrowLeftRight className="w-4 h-4 text-[var(--accent-indigo)] shrink-0" aria-hidden="true" />
              <span>What would you take in return?</span>
            </h2>
            <p className="text-xs text-[var(--text-secondary)] m-0">
              {myWantCount === 0
                ? 'You have active offers, but no Want listings yet. Adding standalone Want listings helps BarterVerse find direct swaps and 3-way trade loops.'
                : "Add another Want listing for what you'd take in return to unlock more direct swaps and 3-way trade loops."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenAddWant ? (
              <button
                type="button"
                data-testid="matches-add-want-btn"
                onClick={onOpenAddWant}
                className="bv-btn bv-btn-primary text-xs"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Want Listing</span>
              </button>
            ) : null}
            {onOpenQuickList ? (
              <button
                type="button"
                onClick={onOpenQuickList}
                className="bv-btn bv-btn-secondary text-xs"
              >
                <Zap className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                <span>Add Wants with AI</span>
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Results */}
      {!effectiveItemId ? (
        <div className="bv-card p-8 text-center space-y-3">
          <Sparkles className="w-7 h-7 text-[var(--brand-primary)] mx-auto" aria-hidden="true" />
          <div className="space-y-1">
            <p className="text-sm font-bold text-[var(--text-primary)]">
              Create a listing to see your matches
            </p>
            <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
              Post what you have to offer or what you&apos;re looking for, and we&apos;ll find
              direct swaps and 3-way trade loops automatically.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {onOpenQuickList ? (
              <button
                type="button"
                onClick={onOpenQuickList}
                className="bv-btn bv-btn-primary text-xs"
              >
                <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Quick-List with AI</span>
              </button>
            ) : null}
            {onOpenCreateItem ? (
              <button
                type="button"
                onClick={onOpenCreateItem}
                className="bv-btn bv-btn-secondary text-xs"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>List an Item</span>
              </button>
            ) : null}
          </div>
        </div>
      ) : matchesQuery.isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="bv-card h-64 animate-pulse bg-[var(--bg-subtle)]" />
          ))}
        </div>
      ) : activeSubTab === 'direct' ? (
        visibleMatches.length === 0 ? (
          <div className="bv-card p-8 text-center space-y-3">
            <p className="text-sm font-bold text-[var(--text-primary)]">
              No direct swaps found for this listing yet
            </p>
            <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
              Check the 3-Way Loops tab, try another listing above, or widen your match radius.
            </p>
            {draftDistanceKm !== null ? (
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {draftDistanceKm < 100 ? (
                  <button
                    type="button"
                    disabled={savingDistance}
                    onClick={() => void commitMatchDistance(100)}
                    className="bv-btn bv-btn-secondary text-xs"
                  >
                    <MapPin className="w-3.5 h-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                    <span>Widen to 100 km</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={savingDistance}
                  onClick={() => void commitMatchDistance(null)}
                  className="bv-btn bv-btn-primary text-xs"
                >
                  <span>Try Any distance</span>
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visibleMatches.map((card) => {
              const cand = card.candidateItem;
              const isExpanded = expandedCardId === cand.id;
              const explainData = rationales[cand.id];
              const pct = Math.round(card.finalScore * 100);
              const quality = getMatchQualityBadge(pct);
              const swap = getSwapSummary(queryItem, card);

              return (
                <article
                  key={cand.id}
                  className="bv-card p-4 sm:p-5 space-y-3.5 flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    {/* Top Row: Match quality + status pills + dismiss */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums"
                          style={{ backgroundColor: quality.bg, color: quality.fg }}
                        >
                          {quality.label}
                        </span>

                        {card.isTwoWayReciprocal ? (
                          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold bg-[var(--bg-subtle)] text-[var(--brand-primary)]">
                            <ArrowLeftRight className="w-3 h-3" aria-hidden="true" />
                            <span>Mutual Match</span>
                          </span>
                        ) : null}

                        {card.matchScope === 'partial' ? (
                          <span
                            className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold"
                            style={{
                              backgroundColor: 'var(--accent-indigo-soft)',
                              color: 'var(--accent-indigo)',
                            }}
                          >
                            Partial Match
                          </span>
                        ) : card.matchScope === 'sub_listing' ? (
                          <span className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                            Sub-Listing
                          </span>
                        ) : null}

                        {card.badge === 'byo_ai' ? (
                          <span
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold"
                            style={{
                              backgroundColor: 'var(--accent-indigo-soft)',
                              color: 'var(--accent-indigo)',
                            }}
                          >
                            <Brain className="w-3 h-3" aria-hidden="true" />
                            <span>BYO-AI</span>
                          </span>
                        ) : card.badge === 'ai_verified' ? (
                          <span
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold"
                            style={{
                              backgroundColor: 'var(--brand-soft)',
                              color: 'var(--brand-soft-fg)',
                            }}
                          >
                            <Sparkles className="w-3 h-3" aria-hidden="true" />
                            <span>AI-Verified</span>
                          </span>
                        ) : null}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setDismissMenuFor((cur) => (cur === cand.id ? null : cand.id))
                        }
                        aria-label={`Hide ${cand.name}`}
                        className="bv-btn bv-btn-ghost p-1 rounded-lg shrink-0"
                        title="Hide this match"
                      >
                        <X className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>

                    {/* Friendly Dismiss Prompt */}
                    {dismissMenuFor === cand.id ? (
                      <div className="rounded-xl p-2.5 bg-[var(--bg-subtle)] space-y-1.5">
                        <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
                          Hide this match — why isn&apos;t it a fit?
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {DISMISS_OPTIONS.map((opt) => (
                            <button
                              key={opt.code}
                              type="button"
                              onClick={() => void handleDismiss(card, opt.code)}
                              className="bv-btn bv-btn-secondary text-[11px] py-1 px-2.5"
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    {/* Visual Swap Summary Box */}
                    {swap.isGift ? (
                      <div
                        className="rounded-xl p-3 flex items-center gap-2.5 text-xs"
                        style={{
                          backgroundColor: 'var(--accent-emerald-soft)',
                          color: 'var(--accent-emerald)',
                        }}
                      >
                        <Gift className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <div className="min-w-0">
                          <span className="font-bold">Free Gift</span>
                          <span className="text-[var(--text-primary)] ml-1.5">
                            — Claim from {cand.ownerName} with no swap needed
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="min-w-0">
                          <span className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                            You give
                          </span>
                          <span className="block text-xs font-semibold text-[var(--text-primary)] truncate mt-0.5">
                            {swap.giveLabel}
                          </span>
                        </div>
                        <div className="min-w-0 sm:border-l sm:border-[var(--border-default)] sm:pl-3">
                          <span className="block text-[10px] font-bold uppercase tracking-wider text-[var(--brand-primary)]">
                            You get
                          </span>
                          <span className="block text-xs font-bold text-[var(--text-primary)] truncate mt-0.5">
                            {swap.getLabel}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Candidate Item Details */}
                    <div className="flex items-start gap-3">
                      {cand.imageUrls?.[0] ? (
                        <img
                          src={cand.imageUrls[0]}
                          alt={cand.name}
                          className="w-16 h-16 rounded-xl object-cover shrink-0 border border-[var(--border-default)] bg-[var(--bg-subtle)]"
                          loading="lazy"
                        />
                      ) : null}
                      <div className="min-w-0 flex-1">
                        <h2 className="text-base font-bold text-[var(--text-primary)]">{cand.name}</h2>
                        <p className="text-xs text-[var(--text-secondary)] mt-1 line-clamp-2">
                          {cand.description}
                        </p>
                        {card.matchScopeNote ? (
                          <p className="text-[11px] text-[var(--accent-indigo)] mt-1 font-medium">
                            {card.matchScopeNote}
                          </p>
                        ) : null}
                        <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px] text-[var(--text-muted)]">
                          {onSelectTrader ? (
                            <button
                              type="button"
                              data-testid="match-trader-button"
                              onClick={() =>
                                onSelectTrader({
                                  id: cand.ownerId,
                                  name: cand.ownerName,
                                  ratingAvg: cand.ownerRatingAvg,
                                  tradesCompleted: cand.ownerTradesCompleted,
                                })
                              }
                              className="font-semibold text-[var(--text-primary)] hover:text-[var(--brand-primary)] hover:underline bg-transparent border-0 p-0 cursor-pointer"
                            >
                              {cand.ownerName}
                            </button>
                          ) : (
                            <span className="font-semibold text-[var(--text-primary)]">
                              {cand.ownerName}
                            </span>
                          )}
                          <TrustBadge
                            tradesCompleted={cand.ownerTradesCompleted}
                            ratingAvg={cand.ownerRatingAvg}
                            compact
                          />
                          {typeof cand.distanceKm === 'number' ? (
                            <span>· {cand.distanceKm.toFixed(1)} km away</span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    {/* Dealbreakers */}
                    {card.signals.dealbreakers.length > 0 ? (
                      <div
                        className="rounded-xl px-3 py-2 text-xs flex items-start gap-2"
                        style={{
                          backgroundColor: 'var(--accent-amber-soft)',
                          color: 'var(--accent-amber)',
                        }}
                      >
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <div>
                          <span className="font-bold">Heads up: </span>
                          <span>{card.signals.dealbreakers.join('; ')}</span>
                        </div>
                      </div>
                    ) : null}

                    {card.matchScope === 'partial' && !card.isGiftOverride ? (
                      <div>
                        <label
                          htmlFor={`match-partial-scope-${cand.id}`}
                          className="sr-only"
                        >
                          Partial offer scope (optional)
                        </label>
                        <input
                          id={`match-partial-scope-${cand.id}`}
                          type="text"
                          value={partialScopes[cand.id] ?? ''}
                          onChange={(e) =>
                            setPartialScopes((p) => ({ ...p, [cand.id]: e.target.value }))
                          }
                          placeholder="Partial offer scope (optional, e.g. softbox only)"
                          className="bv-input text-xs"
                        />
                      </div>
                    ) : null}

                    {/* Bundle Suggestion */}
                    {card.signals.bundleAdjustment ? (
                      <div
                        className="rounded-xl px-3 py-2 text-xs flex items-start gap-2"
                        style={{
                          backgroundColor: 'var(--accent-indigo-soft)',
                          color: 'var(--accent-indigo)',
                        }}
                      >
                        <Lightbulb className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <div>
                          <span className="font-bold">Suggestion: </span>
                          <span>{card.signals.bundleAdjustment.note}</span>
                        </div>
                      </div>
                    ) : null}

                    {/* Expandable "Why this match?" Drawer */}
                    {isExpanded ? (
                      <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/70 p-3.5 text-xs space-y-3">
                        <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                          <ScoreBar label="Match fit" value={card.signals.p_fulfill} tone="brand" />
                          <ScoreBar label="Fairness" value={card.signals.p_fairness} tone="emerald" />
                          <ScoreBar
                            label="Meetup & logistics"
                            value={card.signals.p_logistics}
                            tone="indigo"
                          />
                          <ScoreBar label="Bonus synergy" value={card.signals.p_synergy} tone="amber" />
                        </div>

                        {card.compareSignals ? (
                          <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] flex items-center justify-between">
                            <span className="text-[var(--text-secondary)]">
                              Compare ({card.compareSignals.strategyId}):
                            </span>
                            <span className="font-bold tabular-nums text-[var(--text-primary)]">
                              {Math.round(card.compareSignals.finalScore * 100)}% (Fit{' '}
                              {Math.round(card.compareSignals.signals.p_fulfill * 100)}%, Fair{' '}
                              {Math.round(card.compareSignals.signals.p_fairness * 100)}%)
                            </span>
                          </div>
                        ) : null}

                        {loadingExplainId === cand.id ? (
                          <p className="text-[var(--text-muted)]">Generating match explanation…</p>
                        ) : (
                          <div className="space-y-1.5 border-t border-[var(--border-default)] pt-2">
                            <p className="text-[var(--text-primary)] leading-relaxed">
                              {explainData?.text ||
                                card.signals.rationale ||
                                'Score reflects item fit, swap fairness, and meetup compatibility.'}
                            </p>
                            {explainData?.tips.length ? (
                              <ul className="list-disc pl-4 text-[var(--text-secondary)] space-y-0.5">
                                {explainData.tips.map((t, i) => (
                                  <li key={i}>{t}</li>
                                ))}
                              </ul>
                            ) : null}
                          </div>
                        )}
                      </div>
                    ) : null}

                    {qaMode ? (
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] pt-1">
                        <span className="font-mono truncate">
                          {card.strategyId} · {pct}%
                          {typeof matchesQuery.data?.latencyMs === 'number'
                            ? ` · ${matchesQuery.data.latencyMs}ms`
                            : ''}
                        </span>
                        {onSuggestTestCase && queryItem ? (
                          <button
                            type="button"
                            onClick={() =>
                              onSuggestTestCase({
                                queryTitle: queryItem.name,
                                candidateTitle: cand.name,
                                expectedOutcome:
                                  card.signals.dealbreakers.length > 0
                                    ? 'dealbreaker'
                                    : 'should_match',
                                strategyId: card.strategyId,
                                observedScore: card.finalScore,
                                notes: `Observed ${pct}% via ${card.strategyId}`,
                              })
                            }
                            className="bv-btn bv-btn-ghost px-2 py-0.5 text-[11px] text-[var(--brand-primary)]"
                          >
                            <FlaskConical className="w-3 h-3" aria-hidden="true" />
                            <span>Suggest test</span>
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  {/* Card Footer */}
                  <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[var(--border-default)]">
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => void handleExplain(card)}
                      className="bv-btn bv-btn-ghost text-xs py-1.5 px-2.5"
                    >
                      <MessageSquareText className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Why this match?</span>
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>

                    <div className="flex items-center gap-1.5">
                      {experimentsMode && onMessageTrader ? (
                        <button
                          type="button"
                          onClick={() => onMessageTrader(cand.ownerId, cand.id)}
                          className="bv-btn bv-btn-secondary text-xs py-1.5 px-2.5"
                        >
                          <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Message</span>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={proposingKey === cand.id}
                        onClick={() => void handleProposeSwap(card)}
                        className="bv-btn bv-btn-primary text-xs py-1.5 px-3.5"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {proposingKey === cand.id
                            ? 'Sending…'
                            : card.isGiftOverride
                              ? 'Claim Gift'
                              : card.matchScope === 'partial'
                                ? 'Propose Partial Swap'
                                : 'Propose Swap'}
                        </span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : cycles.length === 0 ? (
        <div className="bv-card p-8 text-center text-xs text-[var(--text-muted)] space-y-1.5">
          <p className="font-bold text-sm text-[var(--text-primary)]">No 3-way loops found yet</p>
          <p className="max-w-md mx-auto">
            Make sure &ldquo;Open to 3-way swaps&rdquo; is enabled in your Profile and add what
            you want in return on your listings so we can connect 3-person chains.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {cycles.map((cycle) => {
            const myOutHop = cycle.hops.find((h) => h.fromUserId === user.id);
            const myInHop = cycle.hops.find((h) => h.toUserId === user.id);
            const matchPct = Math.round(cycle.combinedProbability * 100);
            const fairPct = Math.round(cycle.minHopFairness * 100);

            return (
              <article key={cycle.cycleId} className="bv-card p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold"
                      style={{
                        backgroundColor: 'var(--accent-indigo-soft)',
                        color: 'var(--accent-indigo)',
                      }}
                    >
                      <Repeat className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{cycle.depth}-Person Loop</span>
                    </span>
                    <span className="text-xs text-[var(--text-secondary)]">
                      <strong className="text-[var(--text-primary)]">{matchPct}% match</strong> ·{' '}
                      <strong className="text-[var(--accent-emerald)]">{fairPct}% fair</strong> for
                      all {cycle.depth}
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={proposingKey === cycle.cycleId}
                    onClick={() => void handleProposeCycle(cycle)}
                    className="bv-btn bv-btn-primary text-xs"
                  >
                    <Repeat className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {proposingKey === cycle.cycleId ? 'Proposing…' : 'Propose 3-Way Swap'}
                    </span>
                  </button>
                </div>

                {myOutHop || myInHop ? (
                  <div className="rounded-xl border border-[var(--brand-primary)]/30 bg-[var(--brand-soft)]/35 p-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    {myOutHop ? (
                      <div className="min-w-0">
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                          You give → {myOutHop.toUserName}
                        </span>
                        <span className="block font-bold text-[var(--text-primary)] truncate mt-0.5">
                          {myOutHop.item.name}
                        </span>
                      </div>
                    ) : null}
                    {myInHop ? (
                      <div className="min-w-0 sm:border-l sm:border-[var(--border-default)] sm:pl-3">
                        <span className="block text-[10px] font-bold uppercase tracking-wider text-[var(--brand-primary)]">
                          You get ← {myInHop.fromUserName}
                        </span>
                        <span className="block font-bold text-[var(--text-primary)] truncate mt-0.5">
                          {myInHop.item.name}
                        </span>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {cycle.hops.map((hop, idx) => {
                    const isFromMe = hop.fromUserId === user.id;
                    const isToMe = hop.toUserId === user.id;
                    return (
                      <div
                        key={`${cycle.cycleId}-${idx}`}
                        className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between text-[11px] font-bold text-[var(--text-muted)]">
                          <span>Step {idx + 1}</span>
                          <span>{Math.round(hop.pFairness * 100)}% fair</span>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
                          {onSelectTrader && !isFromMe ? (
                            <button
                              type="button"
                              onClick={() =>
                                onSelectTrader({
                                  id: hop.fromUserId,
                                  name: hop.fromUserName,
                                })
                              }
                              className="truncate font-bold text-[var(--text-primary)] hover:text-[var(--brand-primary)] hover:underline bg-transparent border-0 p-0 cursor-pointer"
                            >
                              {hop.fromUserName}
                            </button>
                          ) : (
                            <span className={`truncate ${isFromMe ? 'text-[var(--brand-primary)]' : ''}`}>
                              {hop.fromUserName}
                              {isFromMe ? ' (You)' : ''}
                            </span>
                          )}
                          <ArrowRight
                            className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0"
                            aria-hidden="true"
                          />
                          {onSelectTrader && !isToMe ? (
                            <button
                              type="button"
                              onClick={() =>
                                onSelectTrader({
                                  id: hop.toUserId,
                                  name: hop.toUserName,
                                })
                              }
                              className="truncate font-bold text-[var(--text-primary)] hover:text-[var(--brand-primary)] hover:underline bg-transparent border-0 p-0 cursor-pointer"
                            >
                              {hop.toUserName}
                            </button>
                          ) : (
                            <span className={`truncate ${isToMe ? 'text-[var(--brand-primary)]' : ''}`}>
                              {hop.toUserName}
                              {isToMe ? ' (You)' : ''}
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-semibold text-[var(--brand-primary)] truncate">
                          {hop.item.name}
                        </p>
                        {hop.wantItem ? (
                          <p className="text-[11px] text-[var(--text-muted)] truncate">
                            Matches want: {hop.wantItem.name}
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
