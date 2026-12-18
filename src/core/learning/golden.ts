import { GOLDEN_FIXTURES } from '../../../tests/golden/fixtures';
import { buildItemEmbeddingText, embedTextDeterministic } from '../ai/embeddings';
import {
  DEFAULT_LOGISTICS_PREFERENCES,
  DEFAULT_USER_PREFERENCES,
  type GoldenBenchmarkReport,
  type GoldenFixture,
  type GoldenFixtureItemSpec,
  type StrategyBenchmarkMetrics,
} from '../domain/types';
import {
  candidateToCycleNodeItem,
  solveCyclesFromGraph,
  type CycleNodeItem,
  type GraphEdge,
} from '../matchers/cycles';
import { matcherRegistry } from '../matchers/registry';
import {
  checkStage1Eligibility,
  runStage1FilterInMemory,
  type CandidateItemRecord,
} from '../matchers/stage1-2';
import { applyPostScoringModifiers, type MatcherStrategy } from '../matchers/strategies';
import type { DbPort } from '../ports';

export const BUILTIN_GOLDEN_FIXTURE_COUNT = GOLDEN_FIXTURES.length;

function fixtureSpecToCandidate(spec: GoldenFixtureItemSpec): CandidateItemRecord {
  const embText = buildItemEmbeddingText({
    name: spec.name,
    category: spec.category,
    description: spec.description,
    specifications: spec.specifications,
    condition: spec.condition,
  });
  const desiredText = [spec.desiredSummary ?? '', ...(spec.desiredCategories ?? [])]
    .filter(Boolean)
    .join(' ');

  return {
    id: spec.id,
    ownerId: spec.ownerId,
    ownerName: spec.ownerId,
    ownerRatingAvg: 4.8,
    ownerTradesCompleted: 5,
    ownerPreferences: {
      ...DEFAULT_USER_PREFERENCES,
      openToThirdParty: spec.openToThirdParty ?? true,
    },
    ownerLogistics: {
      ...DEFAULT_LOGISTICS_PREFERENCES,
      locationSensitive: spec.locationSensitive ?? true,
      maxDistanceKm: spec.maxDistanceKm ?? 25,
    },
    intent: spec.intent,
    listingScope: spec.listingScope ?? 'specific',
    parentItemId: spec.parentItemId ?? null,
    itemKind: spec.itemKind,
    flexibility: spec.flexibility,
    condition: spec.condition,
    status: 'available',
    category: spec.category,
    name: spec.name,
    description: spec.description,
    imageUrls: [],
    specifications: spec.specifications ?? {},
    estimatedValueTier: spec.estimatedValueTier,
    lat: spec.lat ?? null,
    lng: spec.lng ?? null,
    displayArea: null,
    deliveryMethods: spec.deliveryMethods,
    availableFrom: spec.availableFrom ?? null,
    availableUntil: spec.availableUntil ?? null,
    fixedDate: spec.fixedDate ?? null,
    logisticsNotes: null,
    desiredCategories: spec.desiredCategories ?? [],
    desiredSummary: spec.desiredSummary ?? null,
    // In cycle fixtures, desiredSummary may hold the linked offer ID for want items
    linkedOfferId:
      spec.intent === 'want' && spec.desiredSummary ? spec.desiredSummary : null,
    embedding: embedTextDeterministic(embText),
    desiredEmbedding: desiredText ? embedTextDeterministic(desiredText) : null,
    blockedOwnerIds: spec.blockedOwnerIds,
    locationSensitiveOverride: spec.locationSensitive,
    maxDistanceKmOverride: spec.maxDistanceKm,
    openToThirdPartyOverride: spec.openToThirdParty,
  };
}

function computeNdcgAt10(rankedIds: string[], expectedTopId: string | null | undefined): number {
  if (!expectedTopId) {
    return rankedIds.length === 0 ? 1 : 0;
  }
  const idx = rankedIds.slice(0, 10).indexOf(expectedTopId);
  if (idx === -1) return 0;
  // DCG / IDCG where ideal is rank 0 (1 / log2(2) = 1)
  return 1 / Math.log2(idx + 2);
}

export async function scoreStrategyOnFixture(
  strategy: MatcherStrategy,
  fixture: GoldenFixture
): Promise<{
  passed: boolean;
  topId: string | null;
  topScore: number;
  ndcg: number;
  dealbreakerFP: boolean;
  cycleValidResult?: boolean;
  notes: string;
}> {
  if (fixture.category === 'cycle_valid' || fixture.category === 'cycle_drift_reject') {
    const allSpecs = [fixture.queryItem, ...fixture.candidates, ...(fixture.extraItems ?? [])];
    const allRecs = allSpecs.map(fixtureSpecToCandidate);
    const itemsById = new Map<string, CycleNodeItem>();
    const blockedPairs = new Set<string>();

    for (const r of allRecs) {
      itemsById.set(r.id, candidateToCycleNodeItem(r));
      for (const b of r.blockedOwnerIds ?? []) {
        const key = r.ownerId < b ? `${r.ownerId}::${b}` : `${b}::${r.ownerId}`;
        blockedPairs.add(key);
      }
    }

    const offerItems = allRecs.filter(
      (r) => r.intent === 'offer_trade' || r.intent === 'offer_gift'
    );
    const wantItems = allRecs.filter((r) => r.intent === 'want');

    const pairInputs = [];
    for (const offer of offerItems) {
      for (const want of wantItems) {
        if (offer.ownerId === want.ownerId) continue;
        const elig = checkStage1Eligibility(offer, want);
        if (!elig.eligible) continue;
        pairInputs.push({
          supplyItem: offer,
          demandItem: want,
          distanceKm: elig.distanceKm,
        });
      }
    }

    const scored = await strategy.scoreBatch({ pairs: pairInputs });
    const recMap = new Map(allRecs.map((r) => [r.id, r]));
    const graphEdges: GraphEdge[] = scored.map((s) => ({
      fromItemId: s.fromItemId,
      toItemId: s.toItemId,
      fromUserId: recMap.get(s.fromItemId)!.ownerId,
      toUserId: recMap.get(s.toItemId)!.ownerId,
      pFulfill: s.signals.p_fulfill,
      pLogistics: s.signals.p_logistics,
      pFairness: s.signals.p_fairness,
      pSynergy: s.signals.p_synergy,
      calibratedScore: s.signals.calibrated_score,
      dealbreakers: s.signals.dealbreakers,
      strategyId: strategy.id,
    }));

    const cycles = solveCyclesFromGraph(graphEdges, itemsById, fixture.queryItem.id, {
      maxDepth: 3,
      minEdgeScore: 0.35,
      minFairness: 0.55,
      cycleThreshold: 0.2,
      blockedPairs,
      strategyId: strategy.id,
    });

    const hasValidCycle = cycles.length > 0;
    const expected = Boolean(fixture.expectedCycleValid);
    const passed = hasValidCycle === expected;
    const topScore = cycles[0]?.combinedProbability ?? 0;

    return {
      passed,
      topId: cycles[0]?.cycleId ?? null,
      topScore,
      ndcg: passed ? 1 : 0,
      dealbreakerFP: !expected && hasValidCycle,
      cycleValidResult: hasValidCycle,
      notes: passed
        ? `Cycle check OK (${cycles.length} valid cycles)`
        : `Expected cycleValid=${expected}, got ${hasValidCycle} (${cycles.length} cycles)`,
    };
  }

  // Standard item-matching fixture
  const queryRec = fixtureSpecToCandidate(fixture.queryItem);
  const candRecs = fixture.candidates.map(fixtureSpecToCandidate);
  const eligible = runStage1FilterInMemory(queryRec, candRecs);

  const pairs = eligible.map(({ item, distanceKm }) => {
    const supplyItem =
      queryRec.intent === 'want' || item.intent === 'offer_trade' || item.intent === 'offer_gift'
        ? queryRec.intent === 'want'
          ? item
          : queryRec
        : item;
    const demandItem = supplyItem.id === item.id ? queryRec : item;
    return {
      supplyItem,
      demandItem,
      distanceKm,
    };
  });

  const scored = pairs.length > 0 ? await strategy.scoreBatch({ pairs }) : [];
  const ranked = eligible
    .map(({ item }, idx) => {
      const s = scored[idx];
      const supply = pairs[idx].supplyItem;
      const demand = pairs[idx].demandItem;
      const { finalScore } = applyPostScoringModifiers({
        baseScore: s.signals.calibrated_score,
        signals: s.signals,
        supply,
        demand,
        isTwoWayReciprocal: false,
      });
      return { id: item.id, score: finalScore, dealbreakers: s.signals.dealbreakers };
    })
    .sort((a, b) => b.score - a.score);

  const rankedIds = ranked.map((r) => r.id);
  const topId = ranked[0]?.id ?? null;
  const topScore = ranked[0]?.score ?? 0;

  const issues: string[] = [];
  if (fixture.expectedTopId !== undefined && topId !== fixture.expectedTopId) {
    issues.push(`expected top=${fixture.expectedTopId}, got ${topId}`);
  }
  if (fixture.expectedExcludedIds) {
    for (const exId of fixture.expectedExcludedIds) {
      if (rankedIds.includes(exId)) {
        issues.push(`excluded item ${exId} leaked past Stage 1`);
      }
    }
  }
  if (fixture.expectedMinScore !== undefined && topScore < fixture.expectedMinScore) {
    issues.push(`topScore ${topScore.toFixed(3)} < min ${fixture.expectedMinScore}`);
  }

  let dealbreakerFP = false;
  if (fixture.expectedMaxScoreForId) {
    for (const [id, maxAllowed] of Object.entries(fixture.expectedMaxScoreForId)) {
      const found = ranked.find((r) => r.id === id);
      if (found && found.score > maxAllowed) {
        dealbreakerFP = true;
        issues.push(`item ${id} scored ${found.score.toFixed(3)} > max ${maxAllowed}`);
      }
    }
  }

  const ndcg = computeNdcgAt10(rankedIds, fixture.expectedTopId);

  return {
    passed: issues.length === 0,
    topId,
    topScore: Number(topScore.toFixed(4)),
    ndcg,
    dealbreakerFP,
    notes: issues.length === 0 ? 'Passed' : issues.join('; '),
  };
}

export async function runGoldenBenchmark(opts?: {
  fixtures?: GoldenFixture[];
  strategyIds?: string[];
  strategies?: MatcherStrategy[];
  db?: DbPort;
}): Promise<GoldenBenchmarkReport> {
  let fixtures = opts?.fixtures ?? GOLDEN_FIXTURES;

  if (!opts?.fixtures && opts?.db) {
    try {
      const rows = await opts.db.rawQuery(`SELECT fixture_json FROM golden_fixtures`);
      if (rows.length > 0) {
        fixtures = rows.map((r) =>
          typeof r.fixture_json === 'string'
            ? (JSON.parse(r.fixture_json) as GoldenFixture)
            : (r.fixture_json as GoldenFixture)
        );
      }
    } catch {
      // Fallback to built-in fixtures
    }
  }

  const strategies: MatcherStrategy[] = opts?.strategies
    ? opts.strategies
    : opts?.strategyIds
    ? opts.strategyIds
        .map((id) => matcherRegistry.get(id))
        .filter((s): s is MatcherStrategy => Boolean(s))
    : matcherRegistry
        .listServerStrategies()
        .filter((s) => s.id === 'det_fts_rules@v1' || s.id === 'det_hybrid_rrf@v1' || s.id === 'learned_ltr@v1');

  const fixtureDetails: GoldenBenchmarkReport['fixtureDetails'] = fixtures.map((f) => ({
    fixtureId: f.id,
    name: f.name,
    category: f.category,
    resultsByStrategy: {},
  }));

  const metricsList: StrategyBenchmarkMetrics[] = [];

  for (const strategy of strategies) {
    let ndcgSum = 0;
    let top1Count = 0;
    let top1Total = 0;
    let cycleCorrect = 0;
    let cycleTotal = 0;
    let fpCount = 0;
    let fpTotal = 0;
    let passedCount = 0;
    const t0 = Date.now();

    for (let i = 0; i < fixtures.length; i++) {
      const fixture = fixtures[i];
      const res = await scoreStrategyOnFixture(strategy, fixture);

      fixtureDetails[i].resultsByStrategy[strategy.id] = {
        passed: res.passed,
        topId: res.topId,
        topScore: res.topScore,
        notes: res.notes,
      };

      ndcgSum += res.ndcg;
      if (res.passed) passedCount++;

      if (fixture.category === 'cycle_valid' || fixture.category === 'cycle_drift_reject') {
        cycleTotal++;
        if (res.passed) cycleCorrect++;
      } else if (fixture.expectedTopId !== undefined) {
        top1Total++;
        if (res.topId === fixture.expectedTopId) top1Count++;
      }

      if (fixture.expectedMaxScoreForId || fixture.category === 'cycle_drift_reject') {
        fpTotal++;
        if (res.dealbreakerFP) fpCount++;
      }
    }

    const elapsedMs = Math.max(1, Date.now() - t0);
    metricsList.push({
      strategyId: strategy.id,
      ndcgAt10: Number((ndcgSum / Math.max(1, fixtures.length)).toFixed(4)),
      top1Accuracy: Number((top1Count / Math.max(1, top1Total)).toFixed(4)),
      cyclePrecision: Number((cycleCorrect / Math.max(1, cycleTotal)).toFixed(4)),
      dealbreakerFalsePositiveRate: Number((fpCount / Math.max(1, fpTotal)).toFixed(4)),
      avgLatencyMs: Number((elapsedMs / Math.max(1, fixtures.length)).toFixed(2)),
      totalFixtures: fixtures.length,
      passedFixtures: passedCount,
    });
  }

  return {
    runAt: new Date().toISOString(),
    strategies: metricsList,
    fixtureDetails,
  };
}
