import {
  DEFAULT_USER_PREFERENCES,
  type CycleHop,
  type CycleProposal,
  type ItemIntent,
  type ListingScope,
  type MatchItemSummary,
} from '../domain/types';
import type { DbPort } from '../ports';
import { toMatchItemSummary, type CandidateItemRecord } from './stage1-2';

export interface GraphEdge {
  fromItemId: string;
  toItemId: string;
  fromUserId: string;
  toUserId: string;
  pFulfill: number;
  pLogistics: number;
  pFairness: number;
  pSynergy: number;
  calibratedScore: number;
  dealbreakers: string[];
  strategyId?: string;
}

export interface CycleNodeItem {
  summary: MatchItemSummary;
  intent: ItemIntent;
  listingScope: ListingScope;
  parentItemId: string | null;
  estimatedValueTier: number;
  linkedOfferId: string | null;
  openToThirdParty: boolean;
}

export interface SolveCyclesOptions {
  maxDepth?: 2 | 3;
  minEdgeScore?: number;
  minFairness?: number;
  cycleThreshold?: number;
  blockedPairs?: Set<string>;
  strategyId?: string;
}

function pairKey(u1: string, u2: string): string {
  return u1 < u2 ? `${u1}::${u2}` : `${u2}::${u1}`;
}

export function candidateToCycleNodeItem(
  rec: CandidateItemRecord,
  distanceKm: number | null = null
): CycleNodeItem {
  return {
    summary: toMatchItemSummary(rec, distanceKm),
    intent: rec.intent,
    listingScope: rec.listingScope ?? 'specific',
    parentItemId: rec.parentItemId ?? null,
    estimatedValueTier: rec.estimatedValueTier,
    linkedOfferId: rec.linkedOfferId,
    openToThirdParty: rec.openToThirdPartyOverride ?? rec.ownerPreferences.openToThirdParty,
  };
}

export function solveCyclesFromGraph(
  edges: GraphEdge[],
  itemsById: Map<string, CycleNodeItem>,
  queryItemId: string,
  opts: SolveCyclesOptions = {}
): CycleProposal[] {
  const maxDepth = opts.maxDepth ?? 3;
  const minEdgeScore = opts.minEdgeScore ?? 0.35;
  const minFairness = opts.minFairness ?? 0.55;
  const cycleThreshold = opts.cycleThreshold ?? 0.2;
  const blockedPairs = opts.blockedPairs ?? new Set<string>();
  const defaultStrategyId = opts.strategyId ?? 'det_hybrid_rrf@v1';

  const queryItem = itemsById.get(queryItemId);
  if (!queryItem || queryItem.summary.status !== 'available') {
    return [];
  }

  // Filter valid edges
  const validEdges = edges.filter((e) => {
    if (e.fromUserId === e.toUserId) return false;
    if (e.dealbreakers && e.dealbreakers.length > 0) return false;
    if (e.pFairness < minFairness) return false;
    if (e.calibratedScore < minEdgeScore) return false;
    if (blockedPairs.has(pairKey(e.fromUserId, e.toUserId))) return false;

    const fromIt = itemsById.get(e.fromItemId);
    const toIt = itemsById.get(e.toItemId);
    if (!fromIt || !toIt) return false;
    if (fromIt.summary.status !== 'available' || toIt.summary.status !== 'available') return false;
    if (fromIt.intent !== 'offer_trade' && fromIt.intent !== 'offer_gift') return false;

    // Hop-level value tier parity (unless gift or general listing)
    if (
      fromIt.intent !== 'offer_gift' &&
      toIt.intent !== 'offer_gift' &&
      fromIt.listingScope !== 'general' &&
      toIt.listingScope !== 'general'
    ) {
      if (Math.abs(fromIt.estimatedValueTier - toIt.estimatedValueTier) > 1) {
        return false;
      }
    }
    return true;
  });

  // Index outgoing edges by fromUserId
  const edgesByFromUser = new Map<string, GraphEdge[]>();
  for (const e of validEdges) {
    const list = edgesByFromUser.get(e.fromUserId) ?? [];
    list.push(e);
    edgesByFromUser.set(e.fromUserId, list);
  }

  const proposals: CycleProposal[] = [];
  const seenSignatures = new Set<string>();

  const validateAndBuildCycle = (hopsEdges: GraphEdge[]): CycleProposal | null => {
    const depth = hopsEdges.length as 2 | 3;
    const touchesQuery = hopsEdges.some(
      (e) => e.fromItemId === queryItemId || e.toItemId === queryItemId
    );
    if (!touchesQuery) return null;

    // Distinct users check
    const users = hopsEdges.map((e) => e.fromUserId);
    if (new Set(users).size !== depth) return null;

    // Pairwise block + openToThirdParty check
    for (let i = 0; i < depth; i++) {
      const e = hopsEdges[i];
      const next = hopsEdges[(i + 1) % depth];
      if (e.toUserId !== next.fromUserId) return null;

      const fromIt = itemsById.get(e.fromItemId)!;
      const toIt = itemsById.get(e.toItemId)!;
      const nextFromIt = itemsById.get(next.fromItemId)!;

      // If want is linked to a specific offer, ensure that offer (or its sub-listing) is what's being traded out
      if (
        toIt.linkedOfferId &&
        toIt.linkedOfferId !== next.fromItemId &&
        toIt.linkedOfferId !== nextFromIt.parentItemId
      ) {
        return null;
      }

      if (depth === 3 && (!fromIt.openToThirdParty || !toIt.openToThirdParty)) {
        return null;
      }

      // Zero-drift value conservation per participant: |received - given| <= 1 (unless gift or general)
      if (
        fromIt.intent !== 'offer_gift' &&
        nextFromIt.intent !== 'offer_gift' &&
        fromIt.listingScope !== 'general' &&
        nextFromIt.listingScope !== 'general'
      ) {
        if (Math.abs(fromIt.estimatedValueTier - nextFromIt.estimatedValueTier) > 1) {
          return null;
        }
      }

      for (let j = i + 1; j < depth; j++) {
        if (blockedPairs.has(pairKey(users[i], users[j]))) return null;
      }
    }

    const combinedProbability = hopsEdges.reduce((acc, e) => acc * e.calibratedScore, 1);
    const effectiveThreshold = depth === 2 ? Math.max(cycleThreshold, 0.25) : cycleThreshold;
    if (combinedProbability < effectiveThreshold) return null;

    const minHopFairness = Math.min(...hopsEdges.map((e) => e.pFairness));
    if (minHopFairness < minFairness) return null;

    const sig = [...hopsEdges]
      .map((e) => `${e.fromItemId}->${e.toItemId}`)
      .sort()
      .join('|');
    if (seenSignatures.has(sig)) return null;
    seenSignatures.add(sig);

    const hops: CycleHop[] = hopsEdges.map((e) => {
      const fromIt = itemsById.get(e.fromItemId)!;
      const toIt = itemsById.get(e.toItemId)!;
      return {
        fromUserId: e.fromUserId,
        fromUserName: fromIt.summary.ownerName,
        toUserId: e.toUserId,
        toUserName: toIt.summary.ownerName,
        item: fromIt.summary,
        wantItem: toIt.summary,
        pFulfill: e.pFulfill,
        pFairness: e.pFairness,
        pLogistics: e.pLogistics,
        calibratedScore: e.calibratedScore,
      };
    });

    return {
      cycleId: `cycle_${depth}_${hopsEdges.map((e) => e.fromItemId.slice(0, 6)).join('_')}`,
      depth,
      hops,
      combinedProbability: Number(combinedProbability.toFixed(4)),
      geometricMeanScore: Number(Math.pow(combinedProbability, 1 / depth).toFixed(4)),
      minHopFairness: Number(minHopFairness.toFixed(4)),
      strategyId: hopsEdges[0].strategyId ?? defaultStrategyId,
    };
  };

  const queryUserId = queryItem.summary.ownerId;
  // Seed starting edges where queryUserId participates (either outgoing or incoming)
  const startEdges = validEdges.filter(
    (e) =>
      e.fromUserId === queryUserId &&
      (e.fromItemId === queryItemId ||
        queryItem.intent === 'want' ||
        e.toItemId === queryItemId)
  );

  // Also consider edges incoming to queryItemId when queryItem is a 'want'
  const candidateStarts =
    startEdges.length > 0
      ? startEdges
      : validEdges.filter((e) => e.fromUserId === queryUserId);

  for (const e1 of candidateStarts) {
    const secondEdges = edgesByFromUser.get(e1.toUserId) ?? [];
    for (const e2 of secondEdges) {
      if (e2.toUserId === e1.fromUserId) {
        const c2 = validateAndBuildCycle([e1, e2]);
        if (c2) proposals.push(c2);
      } else if (maxDepth >= 3) {
        const thirdEdges = edgesByFromUser.get(e2.toUserId) ?? [];
        for (const e3 of thirdEdges) {
          if (e3.toUserId === e1.fromUserId) {
            const c3 = validateAndBuildCycle([e1, e2, e3]);
            if (c3) proposals.push(c3);
          }
        }
      }
    }
  }

  return proposals.sort((a, b) => b.combinedProbability - a.combinedProbability);
}

export async function findCyclesForItem(
  db: DbPort,
  itemId: string,
  opts: {
    viewerUserId?: string | null;
    maxDepth?: 2 | 3;
    minEdgeScore?: number;
    minFairness?: number;
    cycleThreshold?: number;
    strategyId?: string;
  } = {}
): Promise<CycleProposal[]> {
  const minEdgeScore = opts.minEdgeScore ?? 0.35;
  const minFairness = opts.minFairness ?? 0.55;

  // Bounded Postgres query over match_edges + available items + user blocks
  const edgeRows = await db.rawQuery(
    `SELECT
       me.from_item_id,
       me.to_item_id,
       me.from_user_id,
       me.to_user_id,
       me.p_fulfill,
       me.p_logistics,
       me.p_fairness,
       me.p_synergy,
       me.calibrated_score,
       me.dealbreakers,
       me.strategy_id
     FROM match_edges me
     JOIN items fi ON fi.id = me.from_item_id
     JOIN items ti ON ti.id = me.to_item_id
     WHERE fi.status = 'available'
       AND ti.status = 'available'
       AND me.calibrated_score >= $1
       AND me.p_fairness >= $2
     ORDER BY me.calibrated_score DESC
     LIMIT 500`,
    [minEdgeScore, minFairness]
  );

  if (edgeRows.length === 0) return [];

  const itemIds = new Set<string>([itemId]);
  const edges: GraphEdge[] = [];
  for (const r of edgeRows) {
    const fromItemId = String(r.from_item_id);
    const toItemId = String(r.to_item_id);
    itemIds.add(fromItemId);
    itemIds.add(toItemId);
    const dealbreakers = Array.isArray(r.dealbreakers)
      ? (r.dealbreakers as string[])
      : typeof r.dealbreakers === 'string'
      ? (JSON.parse(r.dealbreakers) as string[])
      : [];
    edges.push({
      fromItemId,
      toItemId,
      fromUserId: String(r.from_user_id),
      toUserId: String(r.to_user_id),
      pFulfill: Number(r.p_fulfill),
      pLogistics: Number(r.p_logistics),
      pFairness: Number(r.p_fairness),
      pSynergy: Number(r.p_synergy),
      calibratedScore: Number(r.calibrated_score),
      dealbreakers,
      strategyId: String(r.strategy_id),
    });
  }

  const idList = Array.from(itemIds);
  const itemRows = await db.rawQuery(
    `SELECT
       i.*,
       u.name AS owner_name,
       u.rating_avg AS owner_rating_avg,
       u.trades_completed AS owner_trades_completed,
       u.preferences AS owner_preferences
     FROM items i
     JOIN "user" u ON u.id = i.owner_id
     WHERE i.id = ANY($1::text[])`,
    [idList]
  );

  const itemsById = new Map<string, CycleNodeItem>();
  for (const row of itemRows) {
    const prefs =
      typeof row.owner_preferences === 'string'
        ? { ...DEFAULT_USER_PREFERENCES, ...JSON.parse(row.owner_preferences) }
        : { ...DEFAULT_USER_PREFERENCES, ...(row.owner_preferences as Record<string, unknown>) };

    const summary: MatchItemSummary = {
      id: String(row.id),
      ownerId: String(row.owner_id),
      ownerName: String(row.owner_name ?? 'Trader'),
      ownerRatingAvg: Number(row.owner_rating_avg ?? 0),
      ownerTradesCompleted: Number(row.owner_trades_completed ?? 0),
      intent: row.intent as ItemIntent,
      listingScope: (row.listing_scope as ListingScope) ?? 'specific',
      parentItemId: row.parent_item_id == null ? null : String(row.parent_item_id),
      itemKind: row.item_kind as MatchItemSummary['itemKind'],
      flexibility: row.flexibility as MatchItemSummary['flexibility'],
      condition: row.condition as MatchItemSummary['condition'],
      status: row.status as MatchItemSummary['status'],
      category: String(row.category),
      name: String(row.name),
      description: String(row.description),
      imageUrls: Array.isArray(row.image_urls) ? (row.image_urls as string[]) : [],
      specifications:
        typeof row.specifications === 'object' && row.specifications !== null
          ? (row.specifications as Record<string, string>)
          : {},
      estimatedValueTier: Number(row.estimated_value_tier ?? 3),
      displayArea: row.display_area == null ? null : String(row.display_area),
      deliveryMethods: Array.isArray(row.delivery_methods)
        ? (row.delivery_methods as MatchItemSummary['deliveryMethods'])
        : ['public_meetup'],
      distanceKm: null,
    };

    itemsById.set(summary.id, {
      summary,
      intent: summary.intent,
      listingScope: summary.listingScope,
      parentItemId: summary.parentItemId,
      estimatedValueTier: summary.estimatedValueTier,
      linkedOfferId: row.linked_offer_id == null ? null : String(row.linked_offer_id),
      openToThirdParty: Boolean(prefs.openToThirdParty ?? true),
    });
  }

  const blockRows = await db.rawQuery(`SELECT blocker_user_id, blocked_user_id FROM user_blocks`);
  const blockedPairs = new Set<string>();
  for (const b of blockRows) {
    blockedPairs.add(pairKey(String(b.blocker_user_id), String(b.blocked_user_id)));
  }

  return solveCyclesFromGraph(edges, itemsById, itemId, {
    maxDepth: opts.maxDepth ?? 3,
    minEdgeScore,
    minFairness,
    cycleThreshold: opts.cycleThreshold ?? 0.2,
    blockedPairs,
    strategyId: opts.strategyId,
  });
}
