import { buildItemEmbeddingText, embedTextDeterministic } from '../ai/embeddings';
import {
  DEFAULT_LOGISTICS_PREFERENCES,
  DEFAULT_USER_PREFERENCES,
  type DeliveryMethod,
  type Flexibility,
  type ItemCondition,
  type ItemIntent,
  type ItemKind,
  type ItemLocationEntry,
  type ItemStatus,
  type ListingScope,
  type LogisticsPreferences,
  type MatchItemSummary,
  type UserPreferences,
} from '../domain/types';
import type { DbPort } from '../ports';

export interface CandidateItemRecord {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerRatingAvg: number;
  ownerTradesCompleted: number;
  ownerPreferences: UserPreferences;
  ownerLogistics: LogisticsPreferences;
  intent: ItemIntent;
  listingScope: ListingScope;
  parentItemId: string | null;
  parentItemName?: string | null;
  subListingCount?: number;
  itemKind: ItemKind;
  flexibility: Flexibility;
  condition: ItemCondition;
  status: ItemStatus;
  category: string;
  name: string;
  description: string;
  imageUrls: string[];
  specifications: Record<string, string>;
  estimatedValueTier: number;
  lat: number | null;
  lng: number | null;
  displayArea: string | null;
  locations?: ItemLocationEntry[];
  deliveryMethods: DeliveryMethod[];
  availableFrom: string | null;
  availableUntil: string | null;
  fixedDate: string | null;
  logisticsNotes: string | null;
  desiredCategories: string[];
  desiredSummary: string | null;
  linkedOfferId: string | null;
  embedding: number[] | null;
  desiredEmbedding: number[] | null;
  blockedOwnerIds?: string[];
  locationSensitiveOverride?: boolean;
  maxDistanceKmOverride?: number;
  openToThirdPartyOverride?: boolean;
}

export interface RecallCandidate {
  item: CandidateItemRecord;
  vecCos: number;
  ftsRank: number;
  trgmSim: number;
  rrfScore: number;
  distanceKm: number | null;
}

export function parseVector(val: unknown): number[] | null {
  if (!val) return null;
  if (Array.isArray(val)) return val.map(Number);
  if (ArrayBuffer.isView(val)) return Array.from(val as Float32Array).map(Number);
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return null;
    const inner = trimmed.slice(1, -1).trim();
    if (!inner) return null;
    return inner.split(',').map((s) => Number(s.trim()));
  }
  return null;
}

export function haversineKm(
  lat1: number | null | undefined,
  lng1: number | null | undefined,
  lat2: number | null | undefined,
  lng2: number | null | undefined
): number | null {
  if (
    lat1 == null ||
    lng1 == null ||
    lat2 == null ||
    lng2 == null ||
    !Number.isFinite(lat1) ||
    !Number.isFinite(lng1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lng2)
  ) {
    return null;
  }
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

function collectCoordinatePairs(item: {
  lat: number | null;
  lng: number | null;
  locations?: ItemLocationEntry[];
}): Array<{ lat: number; lng: number }> {
  const pairs: Array<{ lat: number; lng: number }> = [];
  if (
    item.lat != null &&
    item.lng != null &&
    Number.isFinite(item.lat) &&
    Number.isFinite(item.lng)
  ) {
    pairs.push({ lat: item.lat, lng: item.lng });
  }
  for (const loc of item.locations ?? []) {
    if (
      loc.lat != null &&
      loc.lng != null &&
      Number.isFinite(loc.lat) &&
      Number.isFinite(loc.lng)
    ) {
      pairs.push({ lat: loc.lat, lng: loc.lng });
    }
  }
  return pairs;
}

export function minDistanceBetweenItemsKm(
  a: { lat: number | null; lng: number | null; locations?: ItemLocationEntry[] },
  b: { lat: number | null; lng: number | null; locations?: ItemLocationEntry[] }
): number | null {
  const aPairs = collectCoordinatePairs(a);
  const bPairs = collectCoordinatePairs(b);
  if (aPairs.length === 0 || bPairs.length === 0) return null;

  let minDist: number | null = null;
  for (const pa of aPairs) {
    for (const pb of bPairs) {
      const dist = haversineKm(pa.lat, pa.lng, pb.lat, pb.lng);
      if (dist !== null && (minDist === null || dist < minDist)) {
        minDist = dist;
      }
    }
  }
  return minDist;
}

export function isIntentCompatible(
  a: { intent: ItemIntent; flexibility: Flexibility },
  b: { intent: ItemIntent; flexibility: Flexibility }
): boolean {
  if (a.intent === 'want') {
    return b.intent === 'offer_trade' || b.intent === 'offer_gift';
  }
  if (b.intent === 'want') {
    return a.intent === 'offer_trade' || a.intent === 'offer_gift';
  }
  if (a.intent === 'offer_gift' && b.intent === 'offer_gift') {
    return false;
  }
  if (a.intent === 'offer_gift' || b.intent === 'offer_gift') {
    const giftItem = a.intent === 'offer_gift' ? a : b;
    return giftItem.flexibility === 'any';
  }
  // Both are offer_trade
  return a.flexibility === 'any' || b.flexibility === 'any';
}

function isRemoteCompatible(item: { itemKind: ItemKind; deliveryMethods: DeliveryMethod[] }): boolean {
  if (item.itemKind === 'digital') return true;
  if (item.itemKind === 'service' && item.deliveryMethods.includes('digital')) return true;
  return false;
}

function checkTemporalCompatibility(
  a: { availableFrom: string | null; availableUntil: string | null; fixedDate: string | null },
  b: { availableFrom: string | null; availableUntil: string | null; fixedDate: string | null }
): boolean {
  const parseTs = (s: string | null): number | null => {
    if (!s) return null;
    const ms = Date.parse(s);
    return Number.isFinite(ms) ? ms : null;
  };

  const aFixed = parseTs(a.fixedDate);
  const bFixed = parseTs(b.fixedDate);
  const aFrom = parseTs(a.availableFrom);
  const aUntil = parseTs(a.availableUntil);
  const bFrom = parseTs(b.availableFrom);
  const bUntil = parseTs(b.availableUntil);

  if (aFixed !== null && bFixed !== null) {
    // Fixed dates must be within 24 hours of each other
    return Math.abs(aFixed - bFixed) <= 24 * 3600 * 1000;
  }
  if (aFixed !== null) {
    if (bFrom !== null && aFixed < bFrom) return false;
    if (bUntil !== null && aFixed > bUntil) return false;
  }
  if (bFixed !== null) {
    if (aFrom !== null && bFixed < aFrom) return false;
    if (aUntil !== null && bFixed > aUntil) return false;
  }

  const start = Math.max(aFrom ?? -Infinity, bFrom ?? -Infinity);
  const end = Math.min(aUntil ?? Infinity, bUntil ?? Infinity);
  if (start > end) return false;

  return true;
}

export function checkStage1Eligibility(
  query: CandidateItemRecord,
  candidate: CandidateItemRecord
): { eligible: boolean; distanceKm: number | null; reason?: string } {
  if (query.id === candidate.id) {
    return { eligible: false, distanceKm: null, reason: 'same_item' };
  }
  if (query.ownerId === candidate.ownerId) {
    return { eligible: false, distanceKm: null, reason: 'same_owner' };
  }
  if (query.status !== 'available' || candidate.status !== 'available') {
    return { eligible: false, distanceKm: null, reason: 'not_available' };
  }

  if (
    query.blockedOwnerIds?.includes(candidate.ownerId) ||
    candidate.blockedOwnerIds?.includes(query.ownerId)
  ) {
    return { eligible: false, distanceKm: null, reason: 'blocked_user' };
  }

  if (!isIntentCompatible(query, candidate)) {
    return { eligible: false, distanceKm: null, reason: 'incompatible_intent' };
  }

  if (!checkTemporalCompatibility(query, candidate)) {
    return { eligible: false, distanceKm: null, reason: 'temporal_mismatch' };
  }

  const distanceKm = minDistanceBetweenItemsKm(query, candidate);
  const remoteBypass = isRemoteCompatible(query) || isRemoteCompatible(candidate);

  if (remoteBypass) {
    return { eligible: true, distanceKm };
  }

  const deliveryOverlap = query.deliveryMethods.filter((m) =>
    candidate.deliveryMethods.includes(m)
  );
  if (deliveryOverlap.length === 0) {
    return { eligible: false, distanceKm, reason: 'no_delivery_overlap' };
  }

  if (deliveryOverlap.includes('ship')) {
    return { eligible: true, distanceKm };
  }

  const querySensitive =
    query.locationSensitiveOverride ?? query.ownerLogistics.locationSensitive;
  const candSensitive =
    candidate.locationSensitiveOverride ?? candidate.ownerLogistics.locationSensitive;

  if ((querySensitive || candSensitive) && distanceKm !== null) {
    const queryMax = query.maxDistanceKmOverride ?? query.ownerLogistics.maxDistanceKm ?? 25;
    const candMax = candidate.maxDistanceKmOverride ?? candidate.ownerLogistics.maxDistanceKm ?? 25;
    const effectiveLimit = Math.min(
      querySensitive ? queryMax : Infinity,
      candSensitive ? candMax : Infinity
    );
    if (distanceKm > effectiveLimit) {
      return { eligible: false, distanceKm, reason: 'distance_exceeded' };
    }
  }

  return { eligible: true, distanceKm };
}

export function runStage1FilterInMemory(
  query: CandidateItemRecord,
  candidates: CandidateItemRecord[]
): Array<{ item: CandidateItemRecord; distanceKm: number | null }> {
  const passed: Array<{ item: CandidateItemRecord; distanceKm: number | null }> = [];
  for (const cand of candidates) {
    const check = checkStage1Eligibility(query, cand);
    if (check.eligible) {
      passed.push({ item: cand, distanceKm: check.distanceKm });
    }
  }
  return passed;
}

export function toMatchItemSummary(
  item: CandidateItemRecord,
  distanceKm: number | null
): MatchItemSummary {
  return {
    id: item.id,
    ownerId: item.ownerId,
    ownerName: item.ownerName,
    ownerRatingAvg: item.ownerRatingAvg,
    ownerTradesCompleted: item.ownerTradesCompleted,
    intent: item.intent,
    listingScope: item.listingScope ?? 'specific',
    parentItemId: item.parentItemId ?? null,
    parentItemName: item.parentItemName ?? null,
    subListingCount: item.subListingCount ?? 0,
    itemKind: item.itemKind,
    flexibility: item.flexibility,
    condition: item.condition,
    status: item.status,
    category: item.category,
    name: item.name,
    description: item.description,
    imageUrls: item.imageUrls,
    specifications: item.specifications,
    estimatedValueTier: item.estimatedValueTier,
    displayArea: item.displayArea,
    ...(item.locations && item.locations.length > 0 ? { locations: item.locations } : {}),
    deliveryMethods: item.deliveryMethods,
    distanceKm,
  };
}

function parseJsonSafe<T>(val: unknown, fallback: T): T {
  if (val == null) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
}

function rowToCandidateRecord(row: Record<string, unknown>): CandidateItemRecord {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    ownerName: String(row.owner_name ?? 'Trader'),
    ownerRatingAvg: Number(row.owner_rating_avg ?? 0),
    ownerTradesCompleted: Number(row.owner_trades_completed ?? 0),
    ownerPreferences: {
      ...DEFAULT_USER_PREFERENCES,
      ...parseJsonSafe<Partial<UserPreferences>>(row.owner_preferences, {}),
    },
    ownerLogistics: {
      ...DEFAULT_LOGISTICS_PREFERENCES,
      ...parseJsonSafe<Partial<LogisticsPreferences>>(row.owner_logistics, {}),
    },
    intent: row.intent as ItemIntent,
    listingScope: (row.listing_scope as ListingScope) ?? 'specific',
    parentItemId: row.parent_item_id == null ? null : String(row.parent_item_id),
    parentItemName: row.parent_item_name == null ? null : String(row.parent_item_name),
    subListingCount: row.sub_listing_count == null ? 0 : Number(row.sub_listing_count),
    itemKind: row.item_kind as ItemKind,
    flexibility: row.flexibility as Flexibility,
    condition: row.condition as ItemCondition,
    status: row.status as ItemStatus,
    category: String(row.category),
    name: String(row.name),
    description: String(row.description),
    imageUrls: parseJsonSafe<string[]>(row.image_urls, []),
    specifications: parseJsonSafe<Record<string, string>>(row.specifications, {}),
    estimatedValueTier: Number(row.estimated_value_tier ?? 3),
    lat: row.lat == null ? null : Number(row.lat),
    lng: row.lng == null ? null : Number(row.lng),
    displayArea: row.display_area == null ? null : String(row.display_area),
    locations: parseJsonSafe<ItemLocationEntry[]>(row.locations, []),
    deliveryMethods: parseJsonSafe<DeliveryMethod[]>(row.delivery_methods, ['public_meetup']),
    availableFrom: row.available_from ? new Date(String(row.available_from)).toISOString() : null,
    availableUntil: row.available_until ? new Date(String(row.available_until)).toISOString() : null,
    fixedDate: row.fixed_date ? new Date(String(row.fixed_date)).toISOString() : null,
    logisticsNotes: row.logistics_notes == null ? null : String(row.logistics_notes),
    desiredCategories: parseJsonSafe<string[]>(row.desired_categories, []),
    desiredSummary: row.desired_summary == null ? null : String(row.desired_summary),
    linkedOfferId: row.linked_offer_id == null ? null : String(row.linked_offer_id),
    embedding: parseVector(row.embedding),
    desiredEmbedding: parseVector(row.desired_embedding),
  };
}

export async function loadCandidateItemById(
  db: DbPort,
  itemId: string
): Promise<CandidateItemRecord | null> {
  const rows = await db.rawQuery(
    `SELECT
       i.*,
       p.name AS parent_item_name,
       (SELECT COUNT(*)::int FROM items sub WHERE sub.parent_item_id = i.id AND sub.status = 'available') AS sub_listing_count,
       u.name AS owner_name,
       u.rating_avg AS owner_rating_avg,
       u.trades_completed AS owner_trades_completed,
       u.preferences AS owner_preferences,
       u.logistics_preferences AS owner_logistics
     FROM items i
     JOIN "user" u ON u.id = i.owner_id
     LEFT JOIN items p ON p.id = i.parent_item_id
     WHERE i.id = $1
     LIMIT 1`,
    [itemId]
  );
  if (rows.length === 0) return null;
  return rowToCandidateRecord(rows[0]);
}

export async function stage1And2Recall(
  db: DbPort,
  queryItemId: string,
  opts?: { viewerUserId?: string | null; limit?: number }
): Promise<{ queryItem: CandidateItemRecord | null; candidates: RecallCandidate[] }> {
  const queryItem = await loadCandidateItemById(db, queryItemId);
  if (!queryItem) {
    return { queryItem: null, candidates: [] };
  }

  const limit = Math.min(100, Math.max(10, opts?.limit ?? 40));
  const viewerId = opts?.viewerUserId ?? queryItem.ownerId;

  const queryVec =
    queryItem.intent === 'offer_trade' && queryItem.desiredEmbedding
      ? queryItem.desiredEmbedding
      : queryItem.embedding ??
        embedTextDeterministic(
          buildItemEmbeddingText({
            name: queryItem.name,
            category: queryItem.category,
            description: queryItem.description,
            specifications: queryItem.specifications,
            condition: queryItem.condition,
            desiredSummary: queryItem.desiredSummary,
          })
        );

  const vecLiteral = `[${queryVec.join(',')}]`;
  const searchText = [
    queryItem.name,
    queryItem.category,
    queryItem.desiredSummary ?? '',
    queryItem.desiredCategories.join(' '),
    queryItem.description,
  ]
    .join(' ')
    .trim();

  // Stage 1 hard SQL filter + Stage 2 hybrid pgvector + tsvector + pg_trgm RRF
  const sqlText = `
    WITH blocked AS (
      SELECT blocked_user_id AS uid FROM user_blocks WHERE blocker_user_id = $3 OR blocker_user_id = $4
      UNION
      SELECT blocker_user_id AS uid FROM user_blocks WHERE blocked_user_id = $3 OR blocked_user_id = $4
    ),
    eligible AS (
      SELECT
        i.*,
        p.name AS parent_item_name,
        (SELECT COUNT(*)::int FROM items sub WHERE sub.parent_item_id = i.id AND sub.status = 'available') AS sub_listing_count,
        u.name AS owner_name,
        u.rating_avg AS owner_rating_avg,
        u.trades_completed AS owner_trades_completed,
        u.preferences AS owner_preferences,
        u.logistics_preferences AS owner_logistics,
        CASE
          WHEN $5::double precision IS NOT NULL AND $6::double precision IS NOT NULL
               AND i.lat IS NOT NULL AND i.lng IS NOT NULL
          THEN (earth_distance(ll_to_earth($5::double precision, $6::double precision), ll_to_earth(i.lat, i.lng)) / 1000.0)
          ELSE NULL
        END AS dist_km
      FROM items i
      JOIN "user" u ON u.id = i.owner_id
      LEFT JOIN items p ON p.id = i.parent_item_id
      WHERE i.id <> $1
        AND i.owner_id <> $3
        AND i.status = 'available'
        AND i.owner_id NOT IN (SELECT uid FROM blocked)
        AND (
          ($7 = 'want' AND i.intent IN ('offer_trade', 'offer_gift'))
          OR ($7 = 'offer_gift' AND (i.intent = 'want' OR (i.intent = 'offer_trade' AND $8 = 'any')))
          OR ($7 = 'offer_trade' AND (i.intent = 'want' OR (i.intent = 'offer_trade' AND ($8 = 'any' OR i.flexibility = 'any'))))
        )
    ),
    scored AS (
      SELECT
        e.*,
        coalesce(
          1.0 - (
            (CASE WHEN $7 = 'offer_trade' AND e.intent = 'want' AND e.embedding IS NOT NULL THEN e.embedding ELSE coalesce(e.embedding, e.desired_embedding) END)
            <=> $2::vector(384)
          ),
          0.0
        ) AS vec_cos,
        coalesce(ts_rank_cd(e.search_tsv, plainto_tsquery('english', $9)), 0.0) AS fts_rank,
        coalesce(similarity(e.name, $10), 0.0) AS trgm_sim
      FROM eligible e
    ),
    ranked AS (
      SELECT
        s.*,
        row_number() OVER (ORDER BY s.vec_cos DESC) AS r_vec,
        row_number() OVER (ORDER BY s.fts_rank DESC) AS r_fts,
        row_number() OVER (ORDER BY s.trgm_sim DESC) AS r_trgm,
        CASE WHEN lower(s.category) = lower($11) THEN 0.015 ELSE 0.0 END AS cat_bonus
      FROM scored s
    )
    SELECT
      r.*,
      (1.0 / (60.0 + r.r_vec) + 1.0 / (60.0 + r.r_fts) + 1.0 / (60.0 + r.r_trgm) + r.cat_bonus) AS rrf_score
    FROM ranked r
    ORDER BY rrf_score DESC, r.vec_cos DESC
    LIMIT $12
  `;

  const rows = await db.rawQuery(sqlText, [
    queryItem.id, // $1
    vecLiteral, // $2
    queryItem.ownerId, // $3
    viewerId, // $4
    queryItem.lat, // $5
    queryItem.lng, // $6
    queryItem.intent, // $7
    queryItem.flexibility, // $8
    searchText, // $9
    queryItem.name, // $10
    queryItem.category, // $11
    limit * 2, // $12 over-fetch before exact JS temporal/delivery/radius confirmation
  ]);

  const candidates: RecallCandidate[] = [];
  for (const row of rows) {
    const rec = rowToCandidateRecord(row);
    const check = checkStage1Eligibility(queryItem, rec);
    if (!check.eligible) continue;

    candidates.push({
      item: rec,
      vecCos: Math.max(0, Math.min(1, Number(row.vec_cos ?? 0))),
      ftsRank: Math.max(0, Math.min(1, Number(row.fts_rank ?? 0))),
      trgmSim: Math.max(0, Math.min(1, Number(row.trgm_sim ?? 0))),
      rrfScore: Number(row.rrf_score ?? 0),
      distanceKm:
        check.distanceKm ??
        (row.dist_km == null ? null : Math.round(Number(row.dist_km) * 100) / 100),
    });
    if (candidates.length >= limit) break;
  }

  return { queryItem, candidates };
}
