import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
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
  MessageSquareText,
  RefreshCw,
  Repeat,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import {
  formatValueTierCompact,
  type CycleProposal,
  type DismissReason,
  type MatcherExecutionMode,
  type MatchResultCard,
} from '../../core/domain/types';
import { ScoreBar } from '../components/ScoreBar';
import { TrustBadge } from '../components/TrustBadge';
import {
  ValueTierBadge,
  ValueTierGuideButton,
  ValueTierParityPill,
} from '../components/ValueTier';
import { api, type ItemDTO, type UserProfileDTO } from '../lib/api';
import { runClientDeepRerank } from '../lib/byo-ai/reranker';
import type { ByoAiConnection } from '../lib/byo-ai/types';
import type { TestCaseDraft } from './OpenCollabModal';

interface MatchesViewProps {
  user: UserProfileDTO | null;
  initialItemId: string | null;
  byoConnection: ByoAiConnection | null;
  qaMode?: boolean;
  onSuggestTestCase?: (draft: TestCaseDraft) => void;
  onOpenConnectAi: () => void;
  onRequireAuth: () => void;
  onTradeCreated: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}

const DISMISS_OPTIONS: Array<{ code: DismissReason; label: string }> = [
  { code: 'wrong_specs', label: 'Wrong specs' },
  { code: 'unfair_value', label: 'Unfair value' },
  { code: 'bad_logistics', label: 'Bad logistics' },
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

export function MatchesView({
  user,
  initialItemId,
  byoConnection,
  qaMode = false,
  onSuggestTestCase,
  onOpenConnectAi,
  onRequireAuth,
  onTradeCreated,
  onNotify,
}: MatchesViewProps) {
  const [selectedItemId, setSelectedItemId] = useState<string>(initialItemId ?? '');
  const [strategyId, setStrategyId] = useState<string>(
    user?.preferredMatcherStrategy || 'auto'
  );
  const [compareStrategyId, setCompareStrategyId] = useState<string>('det_fts_rules@v1');
  const [mode, setMode] = useState<MatcherExecutionMode>('single');
  const [activeSubTab, setActiveSubTab] = useState<'direct' | 'cycles'>('direct');

  const [overrideCards, setOverrideCards] = useState<MatchResultCard[] | null>(null);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  const [dismissMenuFor, setDismissMenuFor] = useState<string | null>(null);
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);
  const [rationales, setRationales] = useState<Record<string, { text: string; tips: string[] }>>({});
  const [loadingExplainId, setLoadingExplainId] = useState<string | null>(null);
  const [deepMatching, setDeepMatching] = useState(false);
  const [proposingKey, setProposingKey] = useState<string | null>(null);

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
        <Sparkles className="w-8 h-8 text-[var(--brand-primary)] mx-auto" />
        <h1 className="text-xl font-extrabold text-[var(--text-primary)]">
          Sign in to explore AI Matches &amp; 3-Way Cycles
        </h1>
        <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
          Select one of your available offers or wants to run instant hybrid scoring, BYO-AI deep
          audits, strategy comparisons, and zero-drift 3-way trade cycles.
        </p>
        <button type="button" onClick={onRequireAuth} className="bv-btn bv-btn-primary">
          Sign In / Quick-Login
        </button>
      </section>
    );
  }

  const myItems: ItemDTO[] = myItemsQuery.data?.items ?? [];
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
          `BYO-AI Deep Match complete (${byoConnection.label})`,
          'Saved personal overrides to user_match_overrides.'
        );
      } else {
        const res = await api.rerankMatches(queryItem.id, 'frontier_bundle@v1');
        setOverrideCards(res.matches);
        onNotify(
          'success',
          'Server Frontier Deep Match complete',
          `Re-scored top candidates with frontier_bundle@v1`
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
    if (expandedCardId === cid && rationales[cid]) {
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
    onNotify('info', 'Feedback recorded', `Dismissed (${reasonCode.replace('_', ' ')})`);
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
      const legs: Array<{
        fromUserId: string;
        toUserId: string;
        itemId: string;
        wantItemId?: string | null;
      }> = [];

      if (card.isGiftOverride || cand.intent === 'offer_gift') {
        legs.push({
          fromUserId: cand.ownerId,
          toUserId: user.id,
          itemId: cand.id,
        });
      } else if (queryItem.intent === 'want') {
        // User A wants Candidate (offered by B). If reciprocalItem exists, A gives reciprocalItem -> B
        legs.push({
          fromUserId: cand.ownerId,
          toUserId: user.id,
          itemId: cand.id,
          wantItemId: queryItem.id,
        });
        if (card.reciprocalItem) {
          legs.push({
            fromUserId: user.id,
            toUserId: cand.ownerId,
            itemId: card.reciprocalItem.id,
          });
        }
      } else {
        // User A offers queryItem -> B; B gives cand (if offer) or reciprocalItem -> A
        legs.push({
          fromUserId: user.id,
          toUserId: cand.ownerId,
          itemId: queryItem.id,
          wantItemId: cand.id,
        });
        const returnItem = cand.intent === 'want' ? card.reciprocalItem : cand;
        if (returnItem) {
          legs.push({
            fromUserId: cand.ownerId,
            toUserId: user.id,
            itemId: returnItem.id,
            wantItemId: queryItem.id,
          });
        }
      }

      await api.createTrade({
        title: card.isGiftOverride
          ? `Gift: ${cand.name}`
          : `Swap: ${queryItem.name} ↔ ${cand.name}`,
        notes: card.signals.bundleAdjustment?.note ?? '',
        cycleDepth: 2,
        legs,
      });

      onNotify('success', 'Swap proposed!', 'Opening Trades & Chat room.');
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
        title: `3-Way Cycle: ${cycle.hops.map((h) => h.item.name).join(' → ')}`,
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
        '3-Way Cycle proposed!',
        'Items remain available until all 3 participants accept.'
      );
      onTradeCreated();
    } catch (err) {
      onNotify('error', 'Cycle proposal failed', err instanceof Error ? err.message : undefined);
    } finally {
      setProposingKey(null);
    }
  }

  return (
    <section className="space-y-5">
      {/* Control Bar */}
      <div className="bv-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-extrabold text-[var(--text-primary)]">
              Match Explorer &amp; 3-Way Cycles
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Instant &lt;20ms calibrated matches with progressive AI Deep Match, interleaving, and
              multi-party cycles.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ValueTierGuideButton
              highlightTier={queryItem?.estimatedValueTier}
              itemKind={queryItem?.itemKind}
            />
            <button
              type="button"
              onClick={onOpenConnectAi}
              className="bv-btn bv-btn-secondary text-xs"
            >
              <Brain className="w-3.5 h-3.5" />
              <span>{byoConnection ? `BYO-AI: ${byoConnection.label}` : 'Use Your AI'}</span>
            </button>
            <button
              type="button"
              disabled={deepMatching || !queryItem || visibleMatches.length === 0}
              onClick={handleDeepMatch}
              className="bv-btn bv-btn-primary text-xs"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {deepMatching
                  ? 'Auditing…'
                  : byoConnection
                    ? '✨ AI Deep Match (BYO-AI)'
                    : '✨ AI Deep Match'}
              </span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label htmlFor="match-item-select" className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
              Your Listing
            </label>
            <select
              id="match-item-select"
              value={effectiveItemId}
              onChange={(e) => setSelectedItemId(e.target.value)}
              className="bv-select text-xs"
            >
              {myItems.length === 0 ? (
                <option value="">Create an available listing first</option>
              ) : (
                myItems.map((item) => (
                  <option key={item.id} value={item.id}>
                    [{item.intent.replace('_', ' ')}] {item.name} —{' '}
                    {formatValueTierCompact(item.estimatedValueTier, item.itemKind)}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label htmlFor="match-strategy-select" className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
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
            <label htmlFor="match-mode-select" className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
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
              <label htmlFor="compare-strategy-select" className="block text-[11px] font-semibold text-[var(--text-muted)] mb-1">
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
          ) : (
            <div className="flex items-end">
              <button
                type="button"
                onClick={() => void matchesQuery.refetch()}
                disabled={!effectiveItemId || matchesQuery.isFetching}
                className="bv-btn bv-btn-secondary w-full text-xs"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${matchesQuery.isFetching ? 'animate-spin' : ''}`} />
                <span>Refresh Matches</span>
              </button>
            </div>
          )}
        </div>

        {queryItem ? (
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
            <span>Your listing&apos;s scale:</span>
            <ValueTierBadge
              tier={queryItem.estimatedValueTier}
              itemKind={queryItem.itemKind}
              variant="default"
              interactive
              isGift={queryItem.intent === 'offer_gift'}
            />
            <span className="text-[11px] text-[var(--text-muted)]">
              (Fairness compares each match against this level)
            </span>
          </div>
        ) : null}

        {/* Sub-tabs: Direct & Reciprocal vs 3-Way Cycles */}
        <div className="flex items-center gap-2 border-t border-[var(--border-default)] pt-3">
          <button
            type="button"
            onClick={() => setActiveSubTab('direct')}
            className={`bv-btn text-xs py-1.5 px-3 ${
              activeSubTab === 'direct'
                ? 'bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]'
                : 'bv-btn-secondary'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>Direct &amp; 2-Way Matches ({visibleMatches.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('cycles')}
            className={`bv-btn text-xs py-1.5 px-3 ${
              activeSubTab === 'cycles'
                ? 'bg-[var(--accent-indigo)] text-white'
                : 'bv-btn-secondary'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
            <span>3-Way Cycles ({cycles.length})</span>
          </button>
          {typeof matchesQuery.data?.latencyMs === 'number' ? (
            <span className="ml-auto text-[11px] font-mono text-[var(--text-muted)]">
              {matchesQuery.data.latencyMs} ms · {matchesQuery.data.strategyId}
            </span>
          ) : null}
        </div>
      </div>

      {/* Results */}
      {!effectiveItemId ? (
        <div className="bv-card p-8 text-center text-xs text-[var(--text-muted)]">
          Publish an available offer, gift, or want listing first to run the MatcherRegistry.
        </div>
      ) : matchesQuery.isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="bv-card h-64 animate-pulse bg-[var(--bg-subtle)]" />
          ))}
        </div>
      ) : activeSubTab === 'direct' ? (
        visibleMatches.length === 0 ? (
          <div className="bv-card p-8 text-center text-xs text-[var(--text-muted)]">
            No eligible matches cleared Stage 1/2/3 filters for your minimum score threshold.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visibleMatches.map((card) => {
              const cand = card.candidateItem;
              const isExpanded = expandedCardId === cand.id;
              const explainData = rationales[cand.id];
              const pct = Math.round(card.finalScore * 100);

              return (
                <article key={cand.id} className="bv-card p-4 space-y-3.5 flex flex-col justify-between">
                  <div className="space-y-3">
                    {/* Badges & Score */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {card.badge === 'byo_ai' ? (
                          <span
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold"
                            style={{
                              backgroundColor: 'var(--accent-indigo-soft)',
                              color: 'var(--accent-indigo)',
                            }}
                          >
                            <Brain className="w-3 h-3" /> 🧠 BYO-AI
                          </span>
                        ) : card.badge === 'ai_verified' ? (
                          <span
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold"
                            style={{
                              backgroundColor: 'var(--brand-soft)',
                              color: 'var(--brand-soft-fg)',
                            }}
                          >
                            <Sparkles className="w-3 h-3" /> ✨ AI-Verified
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                            <Zap className="w-3 h-3 text-[var(--accent-amber)]" /> ⚡ Instant
                          </span>
                        )}

                        {card.isGiftOverride ? (
                          <span
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold"
                            style={{
                              backgroundColor: 'var(--accent-emerald-soft)',
                              color: 'var(--accent-emerald)',
                            }}
                          >
                            <Gift className="w-3 h-3" /> Gift Boost
                          </span>
                        ) : null}

                        {card.isTwoWayReciprocal ? (
                          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold bg-[var(--bg-subtle)] text-[var(--brand-primary)]">
                            <ArrowLeftRight className="w-3 h-3" /> 2-Way Reciprocal
                          </span>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-lg font-extrabold tabular-nums text-[var(--brand-primary)]">
                          {pct}%
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setDismissMenuFor((cur) => (cur === cand.id ? null : cand.id))
                          }
                          aria-label={`Dismiss ${cand.name}`}
                          className="bv-btn bv-btn-ghost p-1 rounded-lg"
                          title="Dismiss with feedback"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* 1-tap Diagnostic Dismiss pills */}
                    {dismissMenuFor === cand.id ? (
                      <div className="rounded-xl p-2.5 bg-[var(--bg-subtle)] space-y-1.5">
                        <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
                          Why dismiss? (trains Loop B/C fitter)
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

                    {/* Item summary */}
                    <div>
                      <h2 className="text-base font-bold text-[var(--text-primary)]">{cand.name}</h2>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        <ValueTierBadge
                          tier={cand.estimatedValueTier}
                          itemKind={cand.itemKind}
                          variant="default"
                          interactive
                          isGift={card.isGiftOverride}
                        />
                        {queryItem ? (
                          <ValueTierParityPill
                            myTier={queryItem.estimatedValueTier}
                            otherTier={cand.estimatedValueTier}
                            isGift={card.isGiftOverride}
                          />
                        ) : null}
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] mt-1.5 line-clamp-2">
                        {cand.description}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[11px] text-[var(--text-muted)]">
                        <span className="font-semibold text-[var(--text-primary)]">
                          {cand.ownerName}
                        </span>
                        <TrustBadge
                          tradesCompleted={cand.ownerTradesCompleted}
                          ratingAvg={cand.ownerRatingAvg}
                          compact
                        />
                        {typeof cand.distanceKm === 'number' ? (
                          <span>· {cand.distanceKm.toFixed(1)} km</span>
                        ) : null}
                      </div>
                    </div>

                    {/* Decomposed Signals */}
                    <div className="grid grid-cols-2 gap-x-4 gap-y-2 pt-1">
                      <ScoreBar label="Fulfillment" value={card.signals.p_fulfill} tone="brand" />
                      <ScoreBar label="Fairness" value={card.signals.p_fairness} tone="emerald" />
                      <ScoreBar label="Logistics" value={card.signals.p_logistics} tone="indigo" />
                      <ScoreBar label="Synergy" value={card.signals.p_synergy} tone="amber" />
                    </div>

                    {/* Compare mode side-by-side */}
                    {card.compareSignals ? (
                      <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 p-2.5 text-xs flex items-center justify-between">
                        <span className="text-[var(--text-secondary)]">
                          Compare ({card.compareSignals.strategyId}):
                        </span>
                        <span className="font-bold tabular-nums text-[var(--text-primary)]">
                          {Math.round(card.compareSignals.finalScore * 100)}% (Fulfill{' '}
                          {Math.round(card.compareSignals.signals.p_fulfill * 100)}%, Fair{' '}
                          {Math.round(card.compareSignals.signals.p_fairness * 100)}%)
                        </span>
                      </div>
                    ) : null}

                    {/* Reciprocal item */}
                    {card.reciprocalItem ? (
                      <div className="rounded-lg bg-[var(--bg-subtle)] px-3 py-2 text-xs">
                        <span className="text-[var(--text-muted)]">Reciprocal match: </span>
                        <strong className="text-[var(--text-primary)]">
                          {card.reciprocalItem.name}
                        </strong>
                      </div>
                    ) : null}

                    {/* Dealbreakers */}
                    {card.signals.dealbreakers.length > 0 ? (
                      <div
                        className="rounded-lg px-3 py-2 text-xs flex items-start gap-2"
                        style={{
                          backgroundColor: 'var(--accent-amber-soft)',
                          color: 'var(--accent-amber)',
                        }}
                      >
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                        <div>
                          <span className="font-bold">⚠️ Dealbreaker: </span>
                          <span>{card.signals.dealbreakers.join('; ')}</span>
                        </div>
                      </div>
                    ) : null}

                    {/* Bundle Adjustment */}
                    {card.signals.bundleAdjustment ? (
                      <div
                        className="rounded-lg px-3 py-2 text-xs flex items-start gap-2"
                        style={{
                          backgroundColor: 'var(--accent-indigo-soft)',
                          color: 'var(--accent-indigo)',
                        }}
                      >
                        <Lightbulb className="w-4 h-4 shrink-0 mt-0.5" />
                        <div>
                          <span className="font-bold">💡 Bundle Adjustment: </span>
                          <span>{card.signals.bundleAdjustment.note}</span>
                        </div>
                      </div>
                    ) : null}

                    {/* Explain Drawer */}
                    {isExpanded ? (
                      <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/70 p-3 text-xs space-y-1.5">
                        {loadingExplainId === cand.id ? (
                          <p className="text-[var(--text-muted)]">Generating match rationale…</p>
                        ) : (
                          <>
                            <p className="text-[var(--text-primary)] leading-relaxed">
                              {explainData?.text || card.signals.rationale || 'Score reflects spec, value tier, and logistics compatibility.'}
                            </p>
                            {explainData?.tips.length ? (
                              <ul className="list-disc pl-4 text-[var(--text-secondary)] space-y-0.5">
                                {explainData.tips.map((t, i) => (
                                  <li key={i}>{t}</li>
                                ))}
                              </ul>
                            ) : null}
                          </>
                        )}
                      </div>
                    ) : null}

                    {qaMode ? (
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] pt-1">
                        <span className="font-mono truncate">
                          {card.strategyId} · {Math.round(card.finalScore * 100)}%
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
                                notes: `Observed ${Math.round(card.finalScore * 100)}% via ${card.strategyId}`,
                              })
                            }
                            className="bv-btn bv-btn-ghost px-2 py-0.5 text-[11px] text-[var(--brand-primary)]"
                          >
                            <FlaskConical className="w-3 h-3" />
                            <span>Suggest test</span>
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  {/* Card Footer */}
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-default)]">
                    <button
                      type="button"
                      onClick={() => void handleExplain(card)}
                      className="bv-btn bv-btn-secondary text-xs py-1.5"
                    >
                      <MessageSquareText className="w-3.5 h-3.5" />
                      <span>Explain Rationale</span>
                      {isExpanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={proposingKey === cand.id}
                      onClick={() => void handleProposeSwap(card)}
                      className="bv-btn bv-btn-primary text-xs py-1.5"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                      <span>
                        {proposingKey === cand.id
                          ? 'Sending…'
                          : card.isGiftOverride
                            ? 'Claim Gift'
                            : 'Propose Swap'}
                      </span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : cycles.length === 0 ? (
        <div className="bv-card p-8 text-center text-xs text-[var(--text-muted)] space-y-1">
          <p className="font-bold text-sm text-[var(--text-primary)]">No 3-Way Cycles found yet</p>
          <p>
            Ensure <code>openToThirdParty</code> is enabled in your Profile and add linked
            return-wants on your offers to close A → B → C → A loops.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {cycles.map((cycle) => (
            <article key={cycle.cycleId} className="bv-card p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold"
                    style={{
                      backgroundColor: 'var(--accent-indigo-soft)',
                      color: 'var(--accent-indigo)',
                    }}
                  >
                    <Repeat className="w-3.5 h-3.5" />
                    {cycle.depth}-Way Cycle
                  </span>
                  <span className="text-xs text-[var(--text-secondary)]">
                    Combined Prob:{' '}
                    <strong className="text-[var(--text-primary)]">
                      {Math.round(cycle.combinedProbability * 100)}%
                    </strong>{' '}
                    · Min Hop Fairness:{' '}
                    <strong className="text-[var(--accent-emerald)]">
                      {Math.round(cycle.minHopFairness * 100)}%
                    </strong>
                  </span>
                </div>

                <button
                  type="button"
                  disabled={proposingKey === cycle.cycleId}
                  onClick={() => void handleProposeCycle(cycle)}
                  className="bv-btn bv-btn-primary text-xs"
                >
                  <Repeat className="w-3.5 h-3.5" />
                  <span>
                    {proposingKey === cycle.cycleId ? 'Proposing…' : 'Propose 3-Way Cycle'}
                  </span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {cycle.hops.map((hop, idx) => (
                  <div
                    key={`${cycle.cycleId}-${idx}`}
                    className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)]/50 p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between text-xs font-bold text-[var(--text-primary)]">
                      <span className="truncate">{hop.fromUserName}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0" />
                      <span className="truncate">{hop.toUserName}</span>
                    </div>
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-semibold text-[var(--brand-primary)] truncate">
                        Gives: {hop.item.name}
                      </p>
                      <ValueTierBadge
                        tier={hop.item.estimatedValueTier}
                        itemKind={hop.item.itemKind}
                        variant="compact"
                        interactive
                      />
                    </div>
                    {hop.wantItem ? (
                      <p className="text-[11px] text-[var(--text-muted)] truncate">
                        Satisfies: {hop.wantItem.name}
                      </p>
                    ) : null}
                    <div className="grid grid-cols-3 gap-1 text-[10px] text-[var(--text-secondary)] pt-1 border-t border-[var(--border-default)]">
                      <span>Fulfill {Math.round(hop.pFulfill * 100)}%</span>
                      <span>Fair {Math.round(hop.pFairness * 100)}%</span>
                      <span>Log {Math.round(hop.pLogistics * 100)}%</span>
                    </div>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
