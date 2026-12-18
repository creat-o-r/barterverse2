import { and, eq, inArray, or } from 'drizzle-orm';
import {
  items,
  matchEdges,
  matcherStrategies,
  matchImpressions,
  user,
  userMatchOverrides,
} from '../../db/schema';
import {
  DEFAULT_USER_PREFERENCES,
  type CalibrationPoint,
  type CycleProposal,
  type EdgeSignals,
  type MatcherExecutionMode,
  type MatchItemSummary,
  type MatchResultCard,
  type MatchScope,
  type StrategyWeights,
  type UserPreferences,
} from '../domain/types';
import { selectBanditStrategy, teamDraftInterleave } from '../learning/interleave';
import type { AppPorts } from '../ports';
import { findCyclesForItem } from './cycles';
import {
  checkStage1Eligibility,
  loadCandidateItemById,
  stage1And2Recall,
  toMatchItemSummary,
  type CandidateItemRecord,
  type RecallCandidate,
} from './stage1-2';
import {
  applyPostScoringModifiers,
  BUILTIN_SERVER_STRATEGIES,
  computeRawFeaturesAndDealbreakers,
  type MatcherStrategy,
  type ScorePairInput,
} from './strategies';

export class MatcherRegistry {
  private strategies = new Map<string, MatcherStrategy>();

  constructor(initial: MatcherStrategy[] = BUILTIN_SERVER_STRATEGIES) {
    for (const s of initial) {
      this.register(s);
    }
  }

  register(strategy: MatcherStrategy): void {
    this.strategies.set(strategy.id, strategy);
  }

  get(strategyId: string): MatcherStrategy | undefined {
    return this.strategies.get(strategyId);
  }

  listServerStrategies(): MatcherStrategy[] {
    return Array.from(this.strategies.values()).filter((s) => s.kind === 'server');
  }
}

export const matcherRegistry = new MatcherRegistry();

export function classifyMatchScope(
  queryItem: CandidateItemRecord,
  candidateItem: CandidateItemRecord
): { matchScope: MatchScope; matchScopeNote?: string } {
  if (queryItem.listingScope === 'general' && candidateItem.listingScope === 'general') {
    return {
      matchScope: 'partial',
      matchScopeNote: 'Both are general listings — propose a specific sub-offer or slice',
    };
  }
  if (candidateItem.listingScope === 'general') {
    return {
      matchScope: 'partial',
      matchScopeNote: 'General listing — propose a partial offer or pick one of its sub-listings',
    };
  }
  if (queryItem.listingScope === 'general') {
    return {
      matchScope: 'partial',
      matchScopeNote: candidateItem.parentItemName
        ? `Sub-listing of ${candidateItem.parentItemName} — partial match for your general listing`
        : 'Specific item matches part of your general listing',
    };
  }
  if (candidateItem.parentItemId) {
    return {
      matchScope: 'sub_listing',
      matchScopeNote: candidateItem.parentItemName
        ? `Specified sub-listing under ${candidateItem.parentItemName}`
        : 'Specified sub-listing',
    };
  }
  return { matchScope: 'exact' };
}

function canonicalEdgeDirection(
  queryItem: CandidateItemRecord,
  candidateItem: CandidateItemRecord
): { supplyItem: CandidateItemRecord; demandItem: CandidateItemRecord } {
  if (queryItem.intent === 'want') {
    return { supplyItem: candidateItem, demandItem: queryItem };
  }
  if (candidateItem.intent === 'want') {
    return { supplyItem: queryItem, demandItem: candidateItem };
  }
  if (queryItem.intent === 'offer_gift') {
    return { supplyItem: queryItem, demandItem: candidateItem };
  }
  if (candidateItem.intent === 'offer_gift') {
    return { supplyItem: candidateItem, demandItem: queryItem };
  }
  // Both offer_trade with flexibility='any'
  return { supplyItem: candidateItem, demandItem: queryItem };
}

async function loadStrategyParamsFromDb(
  ports: AppPorts,
  strategy: MatcherStrategy
): Promise<{ weights: StrategyWeights; calibration: CalibrationPoint[] }> {
  try {
    const [row] = await ports.db.drizzle
      .select({
        weightsJson: matcherStrategies.weightsJson,
        calibrationJson: matcherStrategies.calibrationJson,
      })
      .from(matcherStrategies)
      .where(eq(matcherStrategies.id, strategy.id))
      .limit(1);

    if (row) {
      return {
        weights: row.weightsJson ?? strategy.defaultWeights,
        calibration:
          row.calibrationJson && row.calibrationJson.length >= 2
            ? row.calibrationJson
            : strategy.defaultCalibration,
      };
    }
  } catch {
    // Fallback to strategy defaults
  }
  return {
    weights: strategy.defaultWeights,
    calibration: strategy.defaultCalibration,
  };
}

export async function materializeEdgesForItem(
  ports: AppPorts,
  itemId: string,
  opts?: { strategyId?: string; topK?: number }
): Promise<{ outboundCount: number; inboundCount: number }> {
  const strategyId = opts?.strategyId ?? 'det_hybrid_rrf@v1';
  const strategy = matcherRegistry.get(strategyId) ?? matcherRegistry.get('det_hybrid_rrf@v1')!;
  if (strategy.kind !== 'server') {
    throw new Error('Only trusted server strategies may write to global match_edges');
  }

  const topK = opts?.topK ?? 30;
  const { queryItem, candidates } = await stage1And2Recall(ports.db, itemId, { limit: topK });
  if (!queryItem || queryItem.status !== 'available' || candidates.length === 0) {
    return { outboundCount: 0, inboundCount: 0 };
  }

  const pairs: ScorePairInput[] = candidates.map((c) => {
    const { supplyItem, demandItem } = canonicalEdgeDirection(queryItem, c.item);
    return {
      supplyItem,
      demandItem,
      distanceKm: c.distanceKm,
      vecCosHint: c.vecCos,
      ftsRankHint: c.ftsRank,
      trgmSimHint: c.trgmSim,
    };
  });

  const { weights, calibration } = await loadStrategyParamsFromDb(ports, strategy);
  const scored = await strategy.scoreBatch({
    pairs,
    ai: ports.ai,
    weightsOverride: weights,
    calibrationOverride: calibration,
  });

  const itemById = new Map<string, CandidateItemRecord>([[queryItem.id, queryItem]]);
  for (const c of candidates) {
    itemById.set(c.item.id, c.item);
  }

  let outboundCount = 0;
  let inboundCount = 0;
  const now = new Date();

  for (const edge of scored) {
    const fromIt = itemById.get(edge.fromItemId);
    const toIt = itemById.get(edge.toItemId);
    if (!fromIt || !toIt) continue;

    await ports.db.drizzle
      .insert(matchEdges)
      .values({
        fromItemId: edge.fromItemId,
        toItemId: edge.toItemId,
        fromUserId: fromIt.ownerId,
        toUserId: toIt.ownerId,
        strategyId: strategy.id,
        strategyVersion: strategy.version,
        pFulfill: edge.signals.p_fulfill,
        pLogistics: edge.signals.p_logistics,
        pFairness: edge.signals.p_fairness,
        pSynergy: edge.signals.p_synergy,
        rawFeatures: edge.signals.rawFeatures ?? null,
        calibratedScore: edge.signals.calibrated_score,
        dealbreakers: edge.signals.dealbreakers,
        bundleAdjustment: edge.signals.bundleAdjustment ?? null,
        rationale: edge.signals.rationale ?? null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [matchEdges.fromItemId, matchEdges.toItemId],
        set: {
          strategyId: strategy.id,
          strategyVersion: strategy.version,
          pFulfill: edge.signals.p_fulfill,
          pLogistics: edge.signals.p_logistics,
          pFairness: edge.signals.p_fairness,
          pSynergy: edge.signals.p_synergy,
          rawFeatures: edge.signals.rawFeatures ?? null,
          calibratedScore: edge.signals.calibrated_score,
          dealbreakers: edge.signals.dealbreakers,
          bundleAdjustment: edge.signals.bundleAdjustment ?? null,
          rationale: edge.signals.rationale ?? null,
          updatedAt: now,
        },
      });

    if (edge.fromItemId === queryItem.id) outboundCount++;
    if (edge.toItemId === queryItem.id) inboundCount++;
  }

  return { outboundCount, inboundCount };
}

async function resolveStrategyId(
  ports: AppPorts,
  requestedStrategyId: string | undefined,
  viewerStrategyPref: string | undefined
): Promise<string> {
  const chosen = requestedStrategyId ?? viewerStrategyPref ?? 'auto';
  if (chosen && chosen !== 'auto' && matcherRegistry.get(chosen)) {
    return chosen;
  }

  try {
    const dbStrategies = await ports.db.drizzle
      .select({
        id: matcherStrategies.id,
        alphaSuccess: matcherStrategies.alphaSuccess,
        betaFailure: matcherStrategies.betaFailure,
        status: matcherStrategies.status,
      })
      .from(matcherStrategies);

    const serverCandidates = dbStrategies.filter((s) => matcherRegistry.get(s.id)?.kind === 'server');
    if (serverCandidates.length > 0) {
      return selectBanditStrategy(serverCandidates);
    }
  } catch {
    // Fallback below
  }
  return 'det_hybrid_rrf@v1';
}

async function findReciprocalItemsByCandidateOwner(
  ports: AppPorts,
  queryItem: CandidateItemRecord,
  candidates: RecallCandidate[]
): Promise<Map<string, MatchItemSummary>> {
  const result = new Map<string, MatchItemSummary>();
  if (candidates.length === 0) return result;

  const db = ports.db.drizzle;
  const queryOwnerId = queryItem.ownerId;
  const candidateOwnerIds = Array.from(new Set(candidates.map((c) => c.item.ownerId)));

  // Find query owner's wants (including linked return-wants for queryItem)
  const queryOwnerWants = await db
    .select({ id: items.id })
    .from(items)
    .where(
      and(
        eq(items.ownerId, queryOwnerId),
        eq(items.intent, 'want'),
        eq(items.status, 'available')
      )
    );
  const targetDemandIds = Array.from(
    new Set([queryItem.id, ...queryOwnerWants.map((w) => w.id)])
  );

  // 1. Check materialized match_edges from candidateOwner items -> queryOwner's wants/item
  const reciprocalEdges = await db
    .select({
      fromItemId: matchEdges.fromItemId,
      fromUserId: matchEdges.fromUserId,
      calibratedScore: matchEdges.calibratedScore,
    })
    .from(matchEdges)
    .where(
      and(
        inArray(matchEdges.fromUserId, candidateOwnerIds),
        inArray(matchEdges.toItemId, targetDemandIds)
      )
    );

  const bestItemIdByOwner = new Map<string, { itemId: string; score: number }>();
  for (const e of reciprocalEdges) {
    if (e.calibratedScore < 0.4) continue;
    const prev = bestItemIdByOwner.get(e.fromUserId);
    if (!prev || e.calibratedScore > prev.score) {
      bestItemIdByOwner.set(e.fromUserId, { itemId: e.fromItemId, score: e.calibratedScore });
    }
  }

  if (bestItemIdByOwner.size > 0) {
    const recIds = Array.from(new Set(Array.from(bestItemIdByOwner.values()).map((v) => v.itemId)));
    for (const [ownerId, entry] of bestItemIdByOwner.entries()) {
      const rec = await loadCandidateItemById(ports.db, entry.itemId);
      if (rec && rec.status === 'available' && recIds.includes(rec.id)) {
        result.set(ownerId, toMatchItemSummary(rec, null));
      }
    }
  }

  // 2. Fallback: if a candidate is a 'want' with linkedOfferId pointing to an available offer, check if that linked offer satisfies queryItem's wants
  for (const cand of candidates) {
    if (result.has(cand.item.ownerId)) continue;
    if (cand.item.intent === 'want' && cand.item.linkedOfferId) {
      const linkedOffer = await loadCandidateItemById(ports.db, cand.item.linkedOfferId);
      if (linkedOffer && linkedOffer.status === 'available') {
        const elig = checkStage1Eligibility(queryItem, linkedOffer);
        if (elig.eligible) {
          result.set(cand.item.ownerId, toMatchItemSummary(linkedOffer, elig.distanceKm));
        }
      }
    }
  }

  return result;
}

async function scoreCandidatesWithStrategy(
  ports: AppPorts,
  queryItem: CandidateItemRecord,
  candidates: RecallCandidate[],
  strategy: MatcherStrategy,
  opts: {
    viewerUserId?: string | null;
    useCachedEdges: boolean;
    reciprocalByOwner: Map<string, MatchItemSummary>;
    viewerPrefs: UserPreferences;
  }
): Promise<MatchResultCard[]> {
  if (candidates.length === 0) return [];

  const db = ports.db.drizzle;
  const candIds = candidates.map((c) => c.item.id);

  // Load user_match_overrides for viewerUserId if logged in
  const overrideByPair = new Map<string, typeof userMatchOverrides.$inferSelect>();
  if (opts.viewerUserId) {
    const overrides = await db
      .select()
      .from(userMatchOverrides)
      .where(
        and(
          eq(userMatchOverrides.userId, opts.viewerUserId),
          or(
            and(
              eq(userMatchOverrides.toItemId, queryItem.id),
              inArray(userMatchOverrides.fromItemId, candIds)
            ),
            and(
              eq(userMatchOverrides.fromItemId, queryItem.id),
              inArray(userMatchOverrides.toItemId, candIds)
            )
          )
        )
      );
    for (const ov of overrides) {
      overrideByPair.set(`${ov.fromItemId}->${ov.toItemId}`, ov);
    }
  }

  // Load pre-materialized match_edges if applicable
  const edgeByPair = new Map<string, typeof matchEdges.$inferSelect>();
  if (opts.useCachedEdges) {
    const cached = await db
      .select()
      .from(matchEdges)
      .where(
        or(
          and(eq(matchEdges.toItemId, queryItem.id), inArray(matchEdges.fromItemId, candIds)),
          and(eq(matchEdges.fromItemId, queryItem.id), inArray(matchEdges.toItemId, candIds))
        )
      );
    for (const e of cached) {
      if (e.strategyId === strategy.id) {
        edgeByPair.set(`${e.fromItemId}->${e.toItemId}`, e);
      }
    }
  }

  // Determine pairs needing live scoring
  const liveInputs: Array<{ cand: RecallCandidate; supply: CandidateItemRecord; demand: CandidateItemRecord }> = [];
  for (const cand of candidates) {
    const { supplyItem, demandItem } = canonicalEdgeDirection(queryItem, cand.item);
    const key = `${supplyItem.id}->${demandItem.id}`;
    if (!overrideByPair.has(key) && !edgeByPair.has(key)) {
      liveInputs.push({ cand, supply: supplyItem, demand: demandItem });
    }
  }

  const liveScoredByPair = new Map<string, { signals: EdgeSignals }>();
  if (liveInputs.length > 0) {
    const { weights, calibration } = await loadStrategyParamsFromDb(ports, strategy);
    const counterpartyInventoryByUserId = new Map<string, CandidateItemRecord[]>();
    if (strategy.id === 'frontier_bundle@v1') {
      const ownerIds = Array.from(new Set(liveInputs.map((l) => l.supply.ownerId)));
      if (ownerIds.length > 0) {
        const extraRows = await db
          .select({ id: items.id })
          .from(items)
          .where(and(inArray(items.ownerId, ownerIds), eq(items.status, 'available')));
        for (const r of extraRows.slice(0, 40)) {
          const rec = await loadCandidateItemById(ports.db, r.id);
          if (rec) {
            const list = counterpartyInventoryByUserId.get(rec.ownerId) ?? [];
            list.push(rec);
            counterpartyInventoryByUserId.set(rec.ownerId, list);
          }
        }
      }
    }

    const scored = await strategy.scoreBatch({
      pairs: liveInputs.map((l) => ({
        supplyItem: l.supply,
        demandItem: l.demand,
        distanceKm: l.cand.distanceKm,
        vecCosHint: l.cand.vecCos,
        ftsRankHint: l.cand.ftsRank,
        trgmSimHint: l.cand.trgmSim,
      })),
      ai: ports.ai,
      weightsOverride: weights,
      calibrationOverride: calibration,
      counterpartyInventoryByUserId,
    });
    for (const s of scored) {
      liveScoredByPair.set(`${s.fromItemId}->${s.toItemId}`, { signals: s.signals });
    }
  }

  const cards: MatchResultCard[] = [];
  for (const cand of candidates) {
    const { supplyItem, demandItem } = canonicalEdgeDirection(queryItem, cand.item);
    const key = `${supplyItem.id}->${demandItem.id}`;

    let signals: EdgeSignals;
    let source: MatchResultCard['source'] = 'live_strategy';
    let badge: MatchResultCard['badge'] =
      strategy.costTier === 'platform_quota' ? 'ai_verified' : 'instant';
    let effectiveStrategyId = strategy.id;

    const override = overrideByPair.get(key);
    const cached = edgeByPair.get(key);
    const live = liveScoredByPair.get(key);

    if (override) {
      source = 'user_override';
      badge = 'byo_ai';
      effectiveStrategyId = override.strategyId;
      signals = {
        p_fulfill: override.pFulfill,
        p_logistics: override.pLogistics,
        p_fairness: override.pFairness,
        p_synergy: override.pSynergy,
        calibrated_score: override.calibratedScore,
        dealbreakers: override.dealbreakers ?? [],
        bundleAdjustment: override.bundleAdjustment ?? null,
        rationale: override.rationale ?? undefined,
      };
    } else if (cached) {
      source = 'cached_edge';
      signals = {
        p_fulfill: cached.pFulfill,
        p_logistics: cached.pLogistics,
        p_fairness: cached.pFairness,
        p_synergy: cached.pSynergy,
        calibrated_score: cached.calibratedScore,
        dealbreakers: cached.dealbreakers ?? [],
        bundleAdjustment: cached.bundleAdjustment ?? null,
        rationale: cached.rationale ?? undefined,
        rawFeatures: cached.rawFeatures ?? undefined,
      };
    } else if (live) {
      signals = live.signals;
    } else {
      continue;
    }

    const reciprocalItem = opts.reciprocalByOwner.get(cand.item.ownerId) ?? null;
    const isTwoWayReciprocal = reciprocalItem !== null;

    const { finalScore, isGiftOverride } = applyPostScoringModifiers({
      baseScore: signals.calibrated_score,
      signals,
      supply: supplyItem,
      demand: demandItem,
      isTwoWayReciprocal,
      viewerMotivations: opts.viewerPrefs.motivations,
    });

    const scopeInfo = classifyMatchScope(queryItem, cand.item);

    cards.push({
      candidateItem: toMatchItemSummary(cand.item, cand.distanceKm),
      reciprocalItem,
      strategyId: effectiveStrategyId,
      strategyVersion: strategy.version,
      source,
      badge,
      matchScope: scopeInfo.matchScope,
      ...(scopeInfo.matchScopeNote ? { matchScopeNote: scopeInfo.matchScopeNote } : {}),
      signals,
      finalScore: Number(finalScore.toFixed(4)),
      isGiftOverride,
      isTwoWayReciprocal,
    });
  }

  return cards.sort((a, b) => b.finalScore - a.finalScore);
}

export async function findMatchesForItem(
  ports: AppPorts,
  queryItemId: string,
  opts: {
    viewerUserId?: string | null;
    strategyId?: string;
    compareWithStrategyId?: string;
    mode?: MatcherExecutionMode;
    limit?: number;
    offset?: number;
    minScore?: number;
  } = {}
): Promise<{
  matches: MatchResultCard[];
  cycles: CycleProposal[];
  strategyUsed: string;
  interleavedStrategies?: string[];
  compareStrategyId?: string;
}> {
  const startMs = Date.now();
  const db = ports.db.drizzle;
  const mode: MatcherExecutionMode = opts.mode ?? 'single';
  const limit = Math.min(50, Math.max(1, opts.limit ?? 20));
  const offset = Math.max(0, opts.offset ?? 0);

  let viewerPrefs: UserPreferences = DEFAULT_USER_PREFERENCES;
  let viewerStrategyPref: string | undefined;
  if (opts.viewerUserId) {
    const [viewer] = await db
      .select({
        preferences: user.preferences,
        preferredMatcherStrategy: user.preferredMatcherStrategy,
      })
      .from(user)
      .where(eq(user.id, opts.viewerUserId))
      .limit(1);
    if (viewer) {
      viewerPrefs = { ...DEFAULT_USER_PREFERENCES, ...(viewer.preferences ?? {}) };
      viewerStrategyPref = viewer.preferredMatcherStrategy;
    }
  }

  const strategyId = await resolveStrategyId(ports, opts.strategyId, viewerStrategyPref);
  const primaryStrategy =
    matcherRegistry.get(strategyId) ?? matcherRegistry.get('det_hybrid_rrf@v1')!;

  const { queryItem, candidates } = await stage1And2Recall(ports.db, queryItemId, {
    viewerUserId: opts.viewerUserId,
    limit: 50,
  });

  if (!queryItem) {
    return { matches: [], cycles: [], strategyUsed: primaryStrategy.id };
  }

  const minScore = opts.minScore ?? viewerPrefs.minMatchScore ?? 0.4;
  const reciprocalByOwner = await findReciprocalItemsByCandidateOwner(ports, queryItem, candidates);

  let finalCards = await scoreCandidatesWithStrategy(ports, queryItem, candidates, primaryStrategy, {
    viewerUserId: opts.viewerUserId,
    useCachedEdges: true,
    reciprocalByOwner,
    viewerPrefs,
  });

  let interleavedStrategies: string[] | undefined;
  let compareStrategyId: string | undefined;

  if (mode === 'interleave') {
    const secondaryId =
      opts.compareWithStrategyId ??
      (primaryStrategy.id === 'det_hybrid_rrf@v1' ? 'det_fts_rules@v1' : 'det_hybrid_rrf@v1');
    const secondaryStrategy = matcherRegistry.get(secondaryId);
    if (secondaryStrategy && secondaryStrategy.id !== primaryStrategy.id) {
      const listB = await scoreCandidatesWithStrategy(
        ports,
        queryItem,
        candidates,
        secondaryStrategy,
        {
          viewerUserId: opts.viewerUserId,
          useCachedEdges: false,
          reciprocalByOwner,
          viewerPrefs,
        }
      );
      const merged = teamDraftInterleave(
        finalCards,
        listB,
        primaryStrategy.id,
        secondaryStrategy.id
      );
      finalCards = merged.map(({ teamOwner, ...card }) => ({
        ...card,
        strategyId: teamOwner,
      }));
      interleavedStrategies = [primaryStrategy.id, secondaryStrategy.id];
    }
  } else if (mode === 'compare') {
    const secondaryId =
      opts.compareWithStrategyId ??
      (primaryStrategy.id === 'det_fts_rules@v1' ? 'det_hybrid_rrf@v1' : 'det_fts_rules@v1');
    const secondaryStrategy = matcherRegistry.get(secondaryId);
    if (secondaryStrategy) {
      compareStrategyId = secondaryStrategy.id;
      const listB = await scoreCandidatesWithStrategy(
        ports,
        queryItem,
        candidates,
        secondaryStrategy,
        {
          viewerUserId: opts.viewerUserId,
          useCachedEdges: false,
          reciprocalByOwner,
          viewerPrefs,
        }
      );
      const bById = new Map(listB.map((c) => [c.candidateItem.id, c]));
      finalCards = finalCards.map((card) => {
        const b = bById.get(card.candidateItem.id);
        return b
          ? {
              ...card,
              compareSignals: {
                strategyId: secondaryStrategy.id,
                finalScore: b.finalScore,
                signals: b.signals,
              },
            }
          : card;
      });
    }
  }

  // Strictly gate by minScore
  const gatedCards = finalCards
    .filter((c) => c.finalScore >= minScore)
    .slice(offset, offset + limit);

  const latencyMs = Math.max(1, Date.now() - startMs);

  // Log match_impressions
  if (gatedCards.length > 0) {
    try {
      const inserted = await db
        .insert(matchImpressions)
        .values(
          gatedCards.map((card, idx) => ({
            viewerUserId: opts.viewerUserId ?? null,
            queryItemId: queryItem.id,
            candidateItemId: card.candidateItem.id,
            cycleJson: null,
            strategyId: card.strategyId,
            strategyVersion: card.strategyVersion,
            executionMode: mode,
            rankPosition: offset + idx,
            rawFeatures: (card.signals.rawFeatures ?? {}) as unknown as Record<string, unknown>,
            calibratedScore: card.finalScore,
            latencyMs,
            costEst: primaryStrategy.costTier === 'platform_quota' ? 0.001 : 0,
          }))
        )
        .returning({ id: matchImpressions.id });

      gatedCards.forEach((card, idx) => {
        if (inserted[idx]) {
          card.impressionId = inserted[idx].id;
        }
      });
    } catch {
      // Non-fatal if impression logging fails
    }
  }

  let cycles: CycleProposal[] = [];
  if (viewerPrefs.openToThirdParty) {
    cycles = await findCyclesForItem(ports.db, queryItemId, {
      viewerUserId: opts.viewerUserId,
      maxDepth: 3,
      strategyId: primaryStrategy.id,
    });
  }

  return {
    matches: gatedCards,
    cycles,
    strategyUsed: primaryStrategy.id,
    ...(interleavedStrategies ? { interleavedStrategies } : {}),
    ...(compareStrategyId ? { compareStrategyId } : {}),
  };
}

export async function rerankItemMatches(
  ports: AppPorts,
  queryItemId: string,
  viewerUserId: string,
  strategyId: string
): Promise<{ matches: MatchResultCard[]; strategyUsed: string }> {
  const strategy = matcherRegistry.get(strategyId) ?? matcherRegistry.get('fast_llm_edge@v1')!;
  const db = ports.db.drizzle;

  let viewerPrefs = DEFAULT_USER_PREFERENCES;
  const [viewer] = await db
    .select({ preferences: user.preferences })
    .from(user)
    .where(eq(user.id, viewerUserId))
    .limit(1);
  if (viewer?.preferences) {
    viewerPrefs = { ...DEFAULT_USER_PREFERENCES, ...viewer.preferences };
  }

  const { queryItem, candidates } = await stage1And2Recall(ports.db, queryItemId, {
    viewerUserId,
    limit: 30,
  });
  if (!queryItem) {
    return { matches: [], strategyUsed: strategy.id };
  }

  const reciprocalByOwner = await findReciprocalItemsByCandidateOwner(ports, queryItem, candidates);
  const scored = await scoreCandidatesWithStrategy(ports, queryItem, candidates, strategy, {
    viewerUserId,
    useCachedEdges: false,
    reciprocalByOwner,
    viewerPrefs,
  });

  const filtered = scored.filter((c) => c.finalScore >= (viewerPrefs.minMatchScore ?? 0.4));
  return {
    matches: filtered,
    strategyUsed: strategy.id,
  };
}

export async function explainMatch(
  ports: AppPorts,
  opts: { fromItemId: string; toItemId: string; viewerUserId?: string | null }
): Promise<{
  rationale: string;
  signals: EdgeSignals;
  dealbreakers: string[];
  usedAI: boolean;
}> {
  const fromRec = await loadCandidateItemById(ports.db, opts.fromItemId);
  const toRec = await loadCandidateItemById(ports.db, opts.toItemId);

  if (!fromRec || !toRec) {
    throw new Error('One or both items for match explanation could not be found');
  }

  const { supplyItem, demandItem } = canonicalEdgeDirection(fromRec, toRec);
  const elig = checkStage1Eligibility(fromRec, toRec);
  const { rawFeatures, dealbreakers } = computeRawFeaturesAndDealbreakers({
    supplyItem,
    demandItem,
    distanceKm: elig.distanceKm,
  });

  const [scored] = await detHybridRrfStrategyScore(supplyItem, demandItem, elig.distanceKm);
  const signals: EdgeSignals = scored ?? {
    p_fulfill: 0.5,
    p_logistics: 0.7,
    p_fairness: 0.8,
    p_synergy: 0.5,
    calibrated_score: 0.5,
    dealbreakers,
    rawFeatures,
  };

  if (ports.ai.isAvailable()) {
    const aiText = await ports.ai.completeText?.(
      'You are a concise BarterVerse match explainer. In 2-3 clear sentences, explain why these two items match or flag any spec/value/logistics caveats.',
      JSON.stringify({
        supply: {
          name: supplyItem.name,
          category: supplyItem.category,
          condition: supplyItem.condition,
          valueTier: supplyItem.estimatedValueTier,
          specs: supplyItem.specifications,
          description: supplyItem.description.slice(0, 300),
        },
        demand: {
          name: demandItem.name,
          category: demandItem.category,
          valueTier: demandItem.estimatedValueTier,
          specs: demandItem.specifications,
          description: demandItem.description.slice(0, 300),
        },
        signals: {
          p_fulfill: signals.p_fulfill,
          p_fairness: signals.p_fairness,
          p_logistics: signals.p_logistics,
          dealbreakers,
          distanceKm: elig.distanceKm,
        },
      }),
      'fast'
    );
    if (aiText) {
      return {
        rationale: aiText,
        signals: { ...signals, rationale: aiText },
        dealbreakers,
        usedAI: true,
      };
    }
  }

  const parts: string[] = [];
  if (!elig.eligible && elig.reason) {
    parts.push(`Eligibility note: ${elig.reason.replace(/_/g, ' ')}.`);
  }
  if (dealbreakers.length > 0) {
    parts.push(`Potential dealbreaker: ${dealbreakers.join('; ')}.`);
  } else {
    parts.push(
      `"${supplyItem.name}" matches "${demandItem.name}" with ${Math.round(signals.p_fulfill * 100)}% functional fit and ${Math.round(signals.p_fairness * 100)}% estimated swap fairness.`
    );
  }
  if (elig.distanceKm !== null) {
    parts.push(`Estimated distance: ${elig.distanceKm} km.`);
  }

  const rationale = parts.join(' ');
  return {
    rationale,
    signals: { ...signals, rationale },
    dealbreakers,
    usedAI: false,
  };
}

async function detHybridRrfStrategyScore(
  supplyItem: CandidateItemRecord,
  demandItem: CandidateItemRecord,
  distanceKm: number | null
): Promise<EdgeSignals[]> {
  const strat = matcherRegistry.get('det_hybrid_rrf@v1')!;
  const res = await strat.scoreBatch({
    pairs: [{ supplyItem, demandItem, distanceKm }],
  });
  return res.map((r) => r.signals);
}
