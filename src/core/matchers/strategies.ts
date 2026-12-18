import { buildItemEmbeddingText, cosineSimilarity, embedTextDeterministic } from '../ai/embeddings';
import type {
  BundleAdjustment,
  CalibrationPoint,
  EdgeSignals,
  Motivation,
  RawEdgeFeatures,
  StrategyWeights,
} from '../domain/types';
import type { PlatformAIPort } from '../ports';
import type { CandidateItemRecord } from './stage1-2';

export interface ScorePairInput {
  supplyItem: CandidateItemRecord;
  demandItem: CandidateItemRecord;
  distanceKm: number | null;
  vecCosHint?: number;
  ftsRankHint?: number;
  trgmSimHint?: number;
}

export interface ScoredPairOutput {
  fromItemId: string;
  toItemId: string;
  signals: EdgeSignals;
}

export interface ScoreBatchContext {
  pairs: ScorePairInput[];
  ai?: PlatformAIPort;
  weightsOverride?: StrategyWeights;
  calibrationOverride?: CalibrationPoint[];
  counterpartyInventoryByUserId?: Map<string, CandidateItemRecord[]>;
}

export interface MatcherStrategy {
  id: string;
  version: string;
  label: string;
  kind: 'server' | 'client_byo';
  costTier: 'free' | 'platform_quota' | 'user_byo';
  defaultWeights: StrategyWeights;
  defaultCalibration: CalibrationPoint[];
  scoreBatch(ctx: ScoreBatchContext): Promise<ScoredPairOutput[]>;
  calibrate(
    rawScore: number,
    signals: Omit<EdgeSignals, 'calibrated_score'>,
    calibration?: CalibrationPoint[]
  ): number;
}

const RELATED_CATEGORIES: ReadonlyArray<ReadonlySet<string>> = [
  new Set(['electronics', 'photography', 'cameras', 'audio', 'music', 'computing', 'gaming']),
  new Set(['furniture', 'home', 'home & garden', 'appliances', 'kitchen', 'decor']),
  new Set(['tools', 'diy', 'services', 'home improvement', 'electrical']),
  new Set(['sports', 'outdoors', 'fitness', 'cycling', 'camping']),
  new Set(['music', 'instruments', 'audio', 'studio']),
];

const NEGATION_RULES: ReadonlyArray<{
  demandPattern: RegExp;
  supplyViolationPattern: RegExp;
  label: string;
}> = [
  {
    demandPattern: /\b(no\s+cracked|not\s+cracked|without\s+cracks?|intact\s+screen|clean\s+screen)\b/i,
    supplyViolationPattern: /\b(cracked|shattered|broken\s+screen|hairline\s+crack)\b/i,
    label: 'Violates "no cracked/broken screen" requirement',
  },
  {
    demandPattern: /\b(no\s+broken|not\s+broken|working\s+only|must\s+work|fully\s+functional|no\s+parts)\b/i,
    supplyViolationPattern: /\b(broken|not\s+working|for\s*parts|non-working|dead\s+battery|won't\s+turn\s+on|faulty)\b/i,
    label: 'Violates working/functional requirement (for-parts or broken item)',
  },
  {
    demandPattern: /\b(smoke[-\s]?free|no\s+pets?|pet[-\s]?free)\b/i,
    supplyViolationPattern: /\b(pet\s+home|cat\s+hair|dog\s+hair|smoker|smoke\s+smell)\b/i,
    label: 'Violates smoke-free / pet-free requirement',
  },
  {
    demandPattern: /\b(no\s+scratches?|scratch[-\s]?free|mint\s+only)\b/i,
    supplyViolationPattern: /\b(scratched|deep\s+scratches|scuffed|dented|heavy\s+wear)\b/i,
    label: 'Violates scratch-free / mint condition requirement',
  },
  {
    demandPattern: /\b(no\s+clones?|no\s+replicas?|authentic\s+only|genuine\s+only|oem\s+only)\b/i,
    supplyViolationPattern: /\b(clone|replica|knockoff|aftermarket\s+copy|third[-\s]?party\s+copy)\b/i,
    label: 'Violates authentic/OEM-only requirement',
  },
  {
    demandPattern: /\b(no\s+rust|rust[-\s]?free)\b/i,
    supplyViolationPattern: /\b(rusty|rusted|corrosion|corroded)\b/i,
    label: 'Violates rust-free requirement',
  },
];

const INCOMPATIBLE_SPEC_GROUPS: ReadonlyArray<
  Array<{ label: string; pattern: RegExp }>
> = [
  [
    { label: 'Sony E-mount', pattern: /\b(sony\s*e[-\s]?mount|e[-\s]?mount|fe\s+\d+mm)\b/i },
    { label: 'Nikon Z-mount', pattern: /\b(nikon\s*z[-\s]?mount|z[-\s]?mount|nikkor\s*z)\b/i },
    { label: 'Canon RF/EF-mount', pattern: /\b(canon\s*(rf|ef)[-\s]?mount|(rf|ef)[-\s]?mount)\b/i },
    { label: 'Fujifilm X-mount', pattern: /\b(fuji(film)?\s*x[-\s]?mount|x[-\s]?mount)\b/i },
    { label: 'Micro Four Thirds', pattern: /\b(micro\s*four\s*thirds|mft|m4\/3)\b/i },
  ],
  [
    { label: '110V/120V US voltage', pattern: /\b(110v|120v|us\s*plug|nema\s*5)\b/i },
    { label: '220V/240V EU/UK voltage', pattern: /\b(220v|230v|240v|eu\s*plug|uk\s*plug)\b/i },
  ],
  [
    { label: 'USB-C', pattern: /\b(usb[-\s]?c|type[-\s]?c)\b/i },
    { label: 'Lightning', pattern: /\b(lightning\s*(port|cable|connector)?)\b/i },
  ],
  [
    { label: 'DDR5', pattern: /\bddr5\b/i },
    { label: 'DDR4', pattern: /\bddr4\b/i },
    { label: 'DDR3', pattern: /\bddr3\b/i },
  ],
  [
    { label: 'PS5', pattern: /\b(ps5|playstation\s*5)\b/i },
    { label: 'Xbox Series', pattern: /\b(xbox\s*(series|one))\b/i },
    { label: 'Nintendo Switch', pattern: /\b(nintendo\s*switch)\b/i },
  ],
];

export function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(1, val));
}

export function sigmoid(x: number): number {
  if (x >= 20) return 1;
  if (x <= -20) return 0;
  return 1 / (1 + Math.exp(-x));
}

export function applyCalibrationCurve(
  rawScore: number,
  calibration?: CalibrationPoint[]
): number {
  const s = clamp01(rawScore);
  if (!calibration || calibration.length < 2) {
    return s;
  }
  const pts = [...calibration].sort((a, b) => a.x - b.x);
  if (s <= pts[0].x) return clamp01(pts[0].y);
  if (s >= pts[pts.length - 1].x) return clamp01(pts[pts.length - 1].y);

  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    if (s >= p0.x && s <= p1.x) {
      const span = p1.x - p0.x;
      if (span <= 1e-9) return clamp01(p1.y);
      const t = (s - p0.x) / span;
      return clamp01(p0.y + t * (p1.y - p0.y));
    }
  }
  return s;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
}

function charTrigrams(text: string): Set<string> {
  const cleaned = ` ${text.toLowerCase().replace(/\s+/g, ' ').trim()} `;
  const set = new Set<string>();
  for (let i = 0; i <= cleaned.length - 3; i++) {
    set.add(cleaned.slice(i, i + 3));
  }
  return set;
}

function jaccardTrigram(a: string, b: string): number {
  const sa = charTrigrams(a);
  const sb = charTrigrams(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let inter = 0;
  for (const g of sa) {
    if (sb.has(g)) inter++;
  }
  return inter / (sa.size + sb.size - inter);
}

function lexicalOverlap(supplyText: string, demandText: string): number {
  const sTokens = new Set(tokenize(supplyText));
  const dTokens = new Set(tokenize(demandText));
  if (sTokens.size === 0 || dTokens.size === 0) return 0;
  let hits = 0;
  for (const t of dTokens) {
    if (sTokens.has(t)) hits++;
  }
  // Recall-oriented F1 weighting towards demand coverage
  const recall = hits / dTokens.size;
  const precision = hits / sTokens.size;
  if (recall + precision === 0) return 0;
  return clamp01((2 * recall * precision) / (recall + precision));
}

function computeCategoryOverlap(supply: CandidateItemRecord, demand: CandidateItemRecord): number {
  const sCat = supply.category.trim().toLowerCase();
  const dCat = demand.category.trim().toLowerCase();
  if (sCat === dCat) return 1.0;

  if (
    demand.desiredCategories.some((c) => c.trim().toLowerCase() === sCat) ||
    supply.desiredCategories.some((c) => c.trim().toLowerCase() === dCat)
  ) {
    return 0.9;
  }

  for (const group of RELATED_CATEGORIES) {
    if (group.has(sCat) && group.has(dCat)) {
      return 0.45;
    }
  }
  return 0;
}

function analyzeSpecsAndMounts(
  supply: CandidateItemRecord,
  demand: CandidateItemRecord
): { specOverlap: number; mountMismatchPenalty: number; dealbreakers: string[] } {
  const dealbreakers: string[] = [];
  let mountMismatchPenalty = 0;

  const supplyAll = `${supply.name} ${supply.description} ${Object.entries(supply.specifications).map(([k, v]) => `${k} ${v}`).join(' ')}`;
  const demandAll = `${demand.name} ${demand.description} ${demand.desiredSummary ?? ''} ${Object.entries(demand.specifications).map(([k, v]) => `${k} ${v}`).join(' ')}`;

  // Explicit spec key-value check
  const sEntries = Object.entries(supply.specifications);
  const dEntries = Object.entries(demand.specifications);
  let matchedSpecs = 0;
  let totalChecked = 0;
  for (const [dk, dv] of dEntries) {
    const keyLower = dk.toLowerCase();
    const matchEntry = sEntries.find(([sk]) => sk.toLowerCase() === keyLower);
    if (matchEntry) {
      totalChecked++;
      const svNorm = matchEntry[1].trim().toLowerCase();
      const dvNorm = dv.trim().toLowerCase();
      const PRESENCE_REQUIRED = new Set(['required', 'yes', 'true', 'any', 'included']);
      const NEGATIVE_SPEC_VALUES = new Set(['none', 'no', 'false', 'missing', 'unlicensed', 'n/a', '']);
      const isPresenceSatisfied =
        PRESENCE_REQUIRED.has(dvNorm) && !NEGATIVE_SPEC_VALUES.has(svNorm);
      if (
        isPresenceSatisfied ||
        svNorm === dvNorm ||
        svNorm.includes(dvNorm) ||
        dvNorm.includes(svNorm)
      ) {
        matchedSpecs++;
      } else {
        mountMismatchPenalty = Math.max(mountMismatchPenalty, 0.85);
        dealbreakers.push(`Spec mismatch on "${dk}": expected "${dv}", got "${matchEntry[1]}"`);
      }
    }
  }

  // Technical mount / standard / voltage conflict check
  for (const group of INCOMPATIBLE_SPEC_GROUPS) {
    const demandMatches = group.filter((g) => g.pattern.test(demandAll));
    const supplyMatches = group.filter((g) => g.pattern.test(supplyAll));
    if (demandMatches.length > 0 && supplyMatches.length > 0) {
      const hasShared = demandMatches.some((dm) =>
        supplyMatches.some((sm) => sm.label === dm.label)
      );
      if (!hasShared) {
        mountMismatchPenalty = Math.max(mountMismatchPenalty, 0.95);
        dealbreakers.push(
          `Incompatible standard: requires ${demandMatches.map((m) => m.label).join('/')}, offered ${supplyMatches.map((m) => m.label).join('/')}`
        );
      }
    }
  }

  const specOverlap =
    totalChecked > 0
      ? matchedSpecs / totalChecked
      : mountMismatchPenalty > 0
      ? 0
      : 0.5;

  return { specOverlap, mountMismatchPenalty, dealbreakers };
}

function analyzeNegations(
  supply: CandidateItemRecord,
  demand: CandidateItemRecord
): { negationPenalty: number; dealbreakers: string[] } {
  const dealbreakers: string[] = [];
  let negationPenalty = 0;

  const supplyText = `${supply.name} ${supply.description} condition ${supply.condition}`;
  const demandText = `${demand.name} ${demand.description} ${demand.desiredSummary ?? ''}`;

  for (const rule of NEGATION_RULES) {
    if (rule.demandPattern.test(demandText)) {
      if (
        rule.supplyViolationPattern.test(supplyText) ||
        (rule.label.includes('for-parts') && supply.condition === 'for_parts')
      ) {
        negationPenalty = Math.max(negationPenalty, 0.95);
        dealbreakers.push(rule.label);
      }
    }
  }

  return { negationPenalty, dealbreakers };
}

function getConditionScore(condition: CandidateItemRecord['condition']): number {
  switch (condition) {
    case 'new':
    case 'not_applicable':
      return 1.0;
    case 'like_new':
      return 0.92;
    case 'good':
      return 0.8;
    case 'fair':
      return 0.62;
    case 'for_parts':
      return 0.25;
  }
}

export function computeRawFeaturesAndDealbreakers(input: ScorePairInput): {
  rawFeatures: RawEdgeFeatures;
  dealbreakers: string[];
} {
  const { supplyItem, demandItem, distanceKm } = input;

  const supplyText = buildItemEmbeddingText({
    name: supplyItem.name,
    category: supplyItem.category,
    description: supplyItem.description,
    specifications: supplyItem.specifications,
    condition: supplyItem.condition,
  });

  const demandText =
    demandItem.intent === 'offer_trade' && (demandItem.desiredSummary || demandItem.desiredCategories.length > 0)
      ? `${demandItem.desiredSummary ?? ''} ${demandItem.desiredCategories.join(' ')} ${demandItem.name}`
      : buildItemEmbeddingText({
          name: demandItem.name,
          category: demandItem.category,
          description: demandItem.description,
          specifications: demandItem.specifications,
        });

  const supplyVec = supplyItem.embedding ?? embedTextDeterministic(supplyText);
  const demandVec =
    demandItem.intent === 'offer_trade' && demandItem.desiredEmbedding
      ? demandItem.desiredEmbedding
      : demandItem.embedding ?? embedTextDeterministic(demandText);

  const vecCos =
    input.vecCosHint !== undefined
      ? clamp01(input.vecCosHint)
      : clamp01(cosineSimilarity(supplyVec, demandVec));

  const ftsRank =
    input.ftsRankHint !== undefined
      ? clamp01(Math.max(input.ftsRankHint, lexicalOverlap(supplyText, demandText)))
      : lexicalOverlap(supplyText, demandText);

  const trgmSim =
    input.trgmSimHint !== undefined
      ? clamp01(Math.max(input.trgmSimHint, jaccardTrigram(supplyItem.name, demandItem.name)))
      : jaccardTrigram(supplyItem.name, demandItem.name);

  const categoryOverlap = computeCategoryOverlap(supplyItem, demandItem);
  const specAnalysis = analyzeSpecsAndMounts(supplyItem, demandItem);
  const negAnalysis = analyzeNegations(supplyItem, demandItem);
  const conditionScore = getConditionScore(supplyItem.condition);
  const valueTierDelta = Math.abs(supplyItem.estimatedValueTier - demandItem.estimatedValueTier);

  const overlapMethods = supplyItem.deliveryMethods.filter((m) =>
    demandItem.deliveryMethods.includes(m)
  );
  const deliveryOverlap =
    supplyItem.itemKind === 'digital' || demandItem.itemKind === 'digital'
      ? 1.0
      : overlapMethods.length /
        Math.max(1, Math.min(supplyItem.deliveryMethods.length, demandItem.deliveryMethods.length));

  const dealbreakers = [...specAnalysis.dealbreakers, ...negAnalysis.dealbreakers];

  return {
    rawFeatures: {
      vecCos,
      ftsRank,
      trgmSim,
      categoryOverlap,
      specOverlap: specAnalysis.specOverlap,
      conditionScore,
      valueTierDelta,
      distanceKm,
      deliveryOverlap: clamp01(deliveryOverlap),
      negationPenalty: negAnalysis.negationPenalty,
      mountMismatchPenalty: specAnalysis.mountMismatchPenalty,
    },
    dealbreakers,
  };
}

function buildLogisticsSignal(raw: RawEdgeFeatures, supply: CandidateItemRecord, demand: CandidateItemRecord): number {
  if (supply.itemKind === 'digital' || demand.itemKind === 'digital') {
    return 0.98;
  }
  if (
    (supply.itemKind === 'service' && supply.deliveryMethods.includes('digital')) ||
    (demand.itemKind === 'service' && demand.deliveryMethods.includes('digital'))
  ) {
    return 0.96;
  }
  let score = 0.55 + 0.35 * raw.deliveryOverlap;
  if (raw.distanceKm !== null) {
    const distFactor = Math.exp(-raw.distanceKm / 40);
    score = 0.45 * raw.deliveryOverlap + 0.55 * distFactor;
  }
  if (
    supply.deliveryMethods.includes('ship') &&
    demand.deliveryMethods.includes('ship')
  ) {
    score = Math.max(score, 0.82);
  }
  return clamp01(score);
}

function buildFairnessSignal(
  raw: RawEdgeFeatures,
  supply: CandidateItemRecord,
  demand: CandidateItemRecord
): number {
  if (supply.intent === 'offer_gift' || demand.intent === 'offer_gift') {
    return 1.0;
  }
  const delta = raw.valueTierDelta;
  // General listings can accept/offer partial portions scoped to equitable value
  if (supply.listingScope === 'general' || demand.listingScope === 'general') {
    return delta <= 2 ? 0.9 : 0.85;
  }
  // 0 delta => 1.0, 1 => 0.85, 2 => 0.48, 3 => 0.22, 4 => 0.10
  if (delta === 0) return 1.0;
  if (delta === 1) return 0.84;
  if (delta === 2) return 0.46;
  if (delta === 3) return 0.22;
  return 0.1;
}

function buildSynergySignal(
  raw: RawEdgeFeatures,
  supply: CandidateItemRecord,
  demand: CandidateItemRecord
): number {
  const flexBoost =
    demand.flexibility === 'any' || supply.flexibility === 'any'
      ? 0.28
      : demand.flexibility === 'category' || supply.flexibility === 'category'
      ? 0.14
      : 0.0;
  const generalBoost =
    (supply.listingScope === 'general' || demand.listingScope === 'general') &&
    (raw.categoryOverlap > 0 || raw.vecCos >= 0.3)
      ? 0.12
      : 0;
  return clamp01(0.45 * raw.vecCos + 0.35 * raw.categoryOverlap + flexBoost + generalBoost);
}

function combineWeightedSignals(
  weights: StrategyWeights,
  raw: RawEdgeFeatures,
  pFulfill: number,
  pLogistics: number,
  pFairness: number,
  pSynergy: number
): number {
  const totalPenalty = Math.max(raw.negationPenalty, raw.mountMismatchPenalty);
  const z =
    weights.bias +
    weights.w_vec * raw.vecCos +
    weights.w_fts * Math.max(raw.ftsRank, raw.trgmSim) +
    weights.w_fulfill * pFulfill +
    weights.w_logistics * pLogistics +
    weights.w_fairness * pFairness +
    weights.w_synergy * pSynergy -
    weights.w_negation_penalty * totalPenalty;
  return sigmoid(z);
}

function applyRelevanceAndParityGates(
  calibrated: number,
  rawFeatures: RawEdgeFeatures,
  pFulfill: number,
  pFairness: number,
  supplyItem: CandidateItemRecord,
  demandItem: CandidateItemRecord
): number {
  let out = calibrated;
  // Unrelated categories with weak functional fit must not clear edge thresholds on logistics/fairness alone
  if (
    demandItem.flexibility !== 'any' &&
    supplyItem.flexibility !== 'any' &&
    rawFeatures.categoryOverlap === 0 &&
    pFulfill < 0.34
  ) {
    out = Math.min(out, pFulfill * 0.85);
  }
  // Severe value-tier mismatch (e.g., Tier 5 vs Tier 1 lowball) on non-gift specific swaps
  if (
    supplyItem.intent !== 'offer_gift' &&
    demandItem.intent !== 'offer_gift' &&
    supplyItem.listingScope !== 'general' &&
    demandItem.listingScope !== 'general' &&
    rawFeatures.valueTierDelta >= 3
  ) {
    out = Math.min(out * (0.45 + 0.55 * pFairness), 0.52);
  }
  return clamp01(out);
}

export const DEFAULT_CALIBRATION_CURVE: CalibrationPoint[] = [
  { x: 0.0, y: 0.02 },
  { x: 0.25, y: 0.18 },
  { x: 0.45, y: 0.42 },
  { x: 0.65, y: 0.68 },
  { x: 0.85, y: 0.88 },
  { x: 1.0, y: 0.98 },
];

export const detFtsRulesStrategy: MatcherStrategy = {
  id: 'det_fts_rules@v1',
  version: '1.0.0',
  label: 'Deterministic FTS + Rules',
  kind: 'server',
  costTier: 'free',
  defaultWeights: {
    bias: -2.1,
    w_vec: 0.0,
    w_fts: 1.45,
    w_fulfill: 1.9,
    w_logistics: 0.85,
    w_fairness: 0.9,
    w_synergy: 0.45,
    w_negation_penalty: 4.5,
  },
  defaultCalibration: DEFAULT_CALIBRATION_CURVE,
  calibrate(rawScore, _signals, calibration) {
    return applyCalibrationCurve(rawScore, calibration ?? this.defaultCalibration);
  },
  async scoreBatch(ctx) {
    const weights = ctx.weightsOverride ?? this.defaultWeights;
    return ctx.pairs.map((pair) => {
      const { rawFeatures, dealbreakers } = computeRawFeaturesAndDealbreakers(pair);
      const lexicalBase = Math.max(rawFeatures.ftsRank, rawFeatures.trgmSim * 0.9);
      let pFulfill = clamp01(
        0.48 * lexicalBase +
          0.24 * rawFeatures.categoryOverlap +
          0.16 * rawFeatures.specOverlap +
          0.12 * rawFeatures.conditionScore
      );
      if (dealbreakers.length > 0) {
        pFulfill = Math.min(pFulfill, 0.15);
      }
      const pLogistics = buildLogisticsSignal(rawFeatures, pair.supplyItem, pair.demandItem);
      const pFairness = buildFairnessSignal(rawFeatures, pair.supplyItem, pair.demandItem);
      const pSynergy = clamp01(0.6 * rawFeatures.categoryOverlap + 0.4 * lexicalBase);

      const rawCombined = combineWeightedSignals(
        weights,
        rawFeatures,
        pFulfill,
        pLogistics,
        pFairness,
        pSynergy
      );
      let calibrated = this.calibrate(
        rawCombined,
        { p_fulfill: pFulfill, p_logistics: pLogistics, p_fairness: pFairness, p_synergy: pSynergy, dealbreakers },
        ctx.calibrationOverride
      );
      if (dealbreakers.length > 0) {
        calibrated = Math.min(calibrated, 0.22);
      }
      calibrated = applyRelevanceAndParityGates(
        calibrated,
        rawFeatures,
        pFulfill,
        pFairness,
        pair.supplyItem,
        pair.demandItem
      );

      return {
        fromItemId: pair.supplyItem.id,
        toItemId: pair.demandItem.id,
        signals: {
          p_fulfill: pFulfill,
          p_logistics: pLogistics,
          p_fairness: pFairness,
          p_synergy: pSynergy,
          calibrated_score: calibrated,
          dealbreakers,
          rawFeatures,
          rationale:
            dealbreakers.length > 0
              ? `Flagged: ${dealbreakers[0]}`
              : `Lexical & rule match (${Math.round(pFulfill * 100)}% fit, ${Math.round(pFairness * 100)}% value parity)`,
        },
      };
    });
  },
};

export const detHybridRrfStrategy: MatcherStrategy = {
  id: 'det_hybrid_rrf@v1',
  version: '1.0.0',
  label: 'Hybrid Vector + RRF',
  kind: 'server',
  costTier: 'free',
  defaultWeights: {
    bias: -2.4,
    w_vec: 1.45,
    w_fts: 0.75,
    w_fulfill: 1.85,
    w_logistics: 0.85,
    w_fairness: 1.05,
    w_synergy: 0.55,
    w_negation_penalty: 5.0,
  },
  defaultCalibration: DEFAULT_CALIBRATION_CURVE,
  calibrate(rawScore, _signals, calibration) {
    return applyCalibrationCurve(rawScore, calibration ?? this.defaultCalibration);
  },
  async scoreBatch(ctx) {
    const weights = ctx.weightsOverride ?? this.defaultWeights;
    return ctx.pairs.map((pair) => {
      const { rawFeatures, dealbreakers } = computeRawFeaturesAndDealbreakers(pair);
      const semanticCore = Math.max(rawFeatures.vecCos, rawFeatures.ftsRank * 0.92);
      let pFulfill = clamp01(
        0.5 * semanticCore +
          0.2 * rawFeatures.ftsRank +
          0.14 * rawFeatures.categoryOverlap +
          0.1 * rawFeatures.specOverlap +
          0.06 * rawFeatures.conditionScore
      );
      if (dealbreakers.length > 0) {
        pFulfill = Math.min(pFulfill, 0.14);
      }
      const pLogistics = buildLogisticsSignal(rawFeatures, pair.supplyItem, pair.demandItem);
      const pFairness = buildFairnessSignal(rawFeatures, pair.supplyItem, pair.demandItem);
      const pSynergy = buildSynergySignal(rawFeatures, pair.supplyItem, pair.demandItem);

      const rawCombined = combineWeightedSignals(
        weights,
        rawFeatures,
        pFulfill,
        pLogistics,
        pFairness,
        pSynergy
      );
      let calibrated = this.calibrate(
        rawCombined,
        { p_fulfill: pFulfill, p_logistics: pLogistics, p_fairness: pFairness, p_synergy: pSynergy, dealbreakers },
        ctx.calibrationOverride
      );
      if (dealbreakers.length > 0) {
        calibrated = Math.min(calibrated, 0.2);
      }
      calibrated = applyRelevanceAndParityGates(
        calibrated,
        rawFeatures,
        pFulfill,
        pFairness,
        pair.supplyItem,
        pair.demandItem
      );

      return {
        fromItemId: pair.supplyItem.id,
        toItemId: pair.demandItem.id,
        signals: {
          p_fulfill: pFulfill,
          p_logistics: pLogistics,
          p_fairness: pFairness,
          p_synergy: pSynergy,
          calibrated_score: calibrated,
          dealbreakers,
          rawFeatures,
          rationale:
            dealbreakers.length > 0
              ? `Dealbreaker: ${dealbreakers[0]}`
              : `Hybrid semantic (${Math.round(rawFeatures.vecCos * 100)}%) + parity (${Math.round(pFairness * 100)}%)`,
        },
      };
    });
  },
};

interface LLMBatchAuditResponse {
  evaluations: Array<{
    pairIndex: number;
    p_fulfill: number;
    p_logistics: number;
    p_fairness: number;
    p_synergy: number;
    dealbreakers?: string[];
    rationale?: string;
    bundleAddItemIds?: string[];
    bundleNote?: string;
  }>;
}

export const fastLlmEdgeStrategy: MatcherStrategy = {
  id: 'fast_llm_edge@v1',
  version: '1.0.0',
  label: 'Fast AI Edge Verifier',
  kind: 'server',
  costTier: 'platform_quota',
  defaultWeights: { ...detHybridRrfStrategy.defaultWeights },
  defaultCalibration: DEFAULT_CALIBRATION_CURVE,
  calibrate(rawScore, _signals, calibration) {
    return applyCalibrationCurve(rawScore, calibration ?? this.defaultCalibration);
  },
  async scoreBatch(ctx) {
    const baseline = await detHybridRrfStrategy.scoreBatch(ctx);
    if (!ctx.ai || !ctx.ai.isAvailable() || ctx.pairs.length === 0) {
      return baseline;
    }

    const cappedPairs = ctx.pairs.slice(0, 25);
    const promptPayload = cappedPairs.map((p, idx) => ({
      pairIndex: idx,
      supply: {
        name: p.supplyItem.name,
        category: p.supplyItem.category,
        condition: p.supplyItem.condition,
        valueTier: p.supplyItem.estimatedValueTier,
        specs: p.supplyItem.specifications,
        description: p.supplyItem.description.slice(0, 240),
      },
      demand: {
        name: p.demandItem.name,
        category: p.demandItem.category,
        valueTier: p.demandItem.estimatedValueTier,
        specs: p.demandItem.specifications,
        description: p.demandItem.description.slice(0, 240),
        desiredSummary: p.demandItem.desiredSummary,
      },
    }));

    const aiRes = await ctx.ai.completeJSON<LLMBatchAuditResponse>({
      tier: 'fast',
      system:
        'You are a BarterVerse match auditor. Score each (supply -> demand) pair in [0,1] for p_fulfill, p_logistics, p_fairness, p_synergy, and flag any negation or spec dealbreakers.',
      prompt: JSON.stringify(promptPayload),
      jsonSchema: {
        type: 'object',
        properties: {
          evaluations: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                pairIndex: { type: 'number' },
                p_fulfill: { type: 'number' },
                p_logistics: { type: 'number' },
                p_fairness: { type: 'number' },
                p_synergy: { type: 'number' },
                dealbreakers: { type: 'array', items: { type: 'string' } },
                rationale: { type: 'string' },
              },
              required: ['pairIndex', 'p_fulfill', 'p_logistics', 'p_fairness', 'p_synergy'],
            },
          },
        },
        required: ['evaluations'],
      },
      maxOutputTokens: 1200,
    });

    if (!aiRes?.evaluations) return baseline;

    const weights = ctx.weightsOverride ?? this.defaultWeights;
    const byIndex = new Map(aiRes.evaluations.map((e) => [e.pairIndex, e]));

    return baseline.map((item, idx) => {
      const llm = byIndex.get(idx);
      if (!llm || !item.signals.rawFeatures) return item;
      const dealbreakers = Array.from(
        new Set([...item.signals.dealbreakers, ...(llm.dealbreakers ?? [])])
      );
      const pFulfill = dealbreakers.length > 0 ? Math.min(clamp01(llm.p_fulfill), 0.15) : clamp01(0.35 * item.signals.p_fulfill + 0.65 * llm.p_fulfill);
      const pLogistics = clamp01(0.4 * item.signals.p_logistics + 0.6 * llm.p_logistics);
      const pFairness = clamp01(0.4 * item.signals.p_fairness + 0.6 * llm.p_fairness);
      const pSynergy = clamp01(0.4 * item.signals.p_synergy + 0.6 * llm.p_synergy);
      const rawCombined = combineWeightedSignals(
        weights,
        item.signals.rawFeatures,
        pFulfill,
        pLogistics,
        pFairness,
        pSynergy
      );
      let calibrated = this.calibrate(
        rawCombined,
        { p_fulfill: pFulfill, p_logistics: pLogistics, p_fairness: pFairness, p_synergy: pSynergy, dealbreakers },
        ctx.calibrationOverride
      );
      if (dealbreakers.length > 0) calibrated = Math.min(calibrated, 0.2);
      calibrated = applyRelevanceAndParityGates(
        calibrated,
        item.signals.rawFeatures,
        pFulfill,
        pFairness,
        ctx.pairs[idx].supplyItem,
        ctx.pairs[idx].demandItem
      );

      return {
        ...item,
        signals: {
          ...item.signals,
          p_fulfill: pFulfill,
          p_logistics: pLogistics,
          p_fairness: pFairness,
          p_synergy: pSynergy,
          calibrated_score: calibrated,
          dealbreakers,
          rationale: llm.rationale ?? item.signals.rationale,
        },
      };
    });
  },
};

export const frontierBundleStrategy: MatcherStrategy = {
  id: 'frontier_bundle@v1',
  version: '1.0.0',
  label: 'Frontier AI Deep Bundle Auditor',
  kind: 'server',
  costTier: 'platform_quota',
  defaultWeights: { ...detHybridRrfStrategy.defaultWeights },
  defaultCalibration: DEFAULT_CALIBRATION_CURVE,
  calibrate(rawScore, _signals, calibration) {
    return applyCalibrationCurve(rawScore, calibration ?? this.defaultCalibration);
  },
  async scoreBatch(ctx) {
    const baseline = await detHybridRrfStrategy.scoreBatch(ctx);
    if (!ctx.ai || !ctx.ai.isAvailable() || ctx.pairs.length === 0) {
      // Deterministic bundle adjustment hint if value tier gap >= 2 and inventory provided
      return baseline.map((res, idx) => {
        const pair = ctx.pairs[idx];
        const tierGap = pair.demandItem.estimatedValueTier - pair.supplyItem.estimatedValueTier;
        if (tierGap >= 2 && ctx.counterpartyInventoryByUserId) {
          const extras = (ctx.counterpartyInventoryByUserId.get(pair.supplyItem.ownerId) ?? []).filter(
            (i) => i.id !== pair.supplyItem.id && i.status === 'available'
          );
          if (extras.length > 0) {
            const bundleAdjustment: BundleAdjustment = {
              addItemIds: [extras[0].id],
              note: `Suggested adding "${extras[0].name}" to balance value tier gap`,
            };
            return { ...res, signals: { ...res.signals, bundleAdjustment } };
          }
        }
        return res;
      });
    }

    const topPairs = ctx.pairs.slice(0, 12);
    const promptPayload = topPairs.map((p, idx) => ({
      pairIndex: idx,
      supply: {
        id: p.supplyItem.id,
        name: p.supplyItem.name,
        kind: p.supplyItem.itemKind,
        valueTier: p.supplyItem.estimatedValueTier,
        specs: p.supplyItem.specifications,
        description: p.supplyItem.description.slice(0, 320),
      },
      demand: {
        id: p.demandItem.id,
        name: p.demandItem.name,
        kind: p.demandItem.itemKind,
        valueTier: p.demandItem.estimatedValueTier,
        specs: p.demandItem.specifications,
        description: p.demandItem.description.slice(0, 320),
        desiredSummary: p.demandItem.desiredSummary,
      },
      extraAvailableFromSupplier: (ctx.counterpartyInventoryByUserId?.get(p.supplyItem.ownerId) ?? [])
        .filter((i) => i.id !== p.supplyItem.id)
        .slice(0, 4)
        .map((i) => ({ id: i.id, name: i.name, valueTier: i.estimatedValueTier })),
    }));

    const aiRes = await ctx.ai.completeJSON<LLMBatchAuditResponse>({
      tier: 'frontier',
      system:
        'You are a Frontier Barter Auditor. Detect subtle mount/compatibility traps, judge labor-vs-goods fairness, and optionally pick bundleAddItemIds from extraAvailableFromSupplier to balance value parity.',
      prompt: JSON.stringify(promptPayload),
      jsonSchema: {
        type: 'object',
        properties: {
          evaluations: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                pairIndex: { type: 'number' },
                p_fulfill: { type: 'number' },
                p_logistics: { type: 'number' },
                p_fairness: { type: 'number' },
                p_synergy: { type: 'number' },
                dealbreakers: { type: 'array', items: { type: 'string' } },
                rationale: { type: 'string' },
                bundleAddItemIds: { type: 'array', items: { type: 'string' } },
                bundleNote: { type: 'string' },
              },
              required: ['pairIndex', 'p_fulfill', 'p_logistics', 'p_fairness', 'p_synergy'],
            },
          },
        },
        required: ['evaluations'],
      },
      maxOutputTokens: 1600,
    });

    if (!aiRes?.evaluations) return baseline;
    const byIndex = new Map(aiRes.evaluations.map((e) => [e.pairIndex, e]));
    const weights = ctx.weightsOverride ?? this.defaultWeights;

    return baseline.map((item, idx) => {
      const llm = byIndex.get(idx);
      if (!llm || !item.signals.rawFeatures) return item;
      const pair = ctx.pairs[idx];
      const allowedExtraIds = new Set(
        (ctx.counterpartyInventoryByUserId?.get(pair.supplyItem.ownerId) ?? []).map((i) => i.id)
      );
      const validBundleIds = (llm.bundleAddItemIds ?? []).filter((id) => allowedExtraIds.has(id));
      const bundleAdjustment: BundleAdjustment | null =
        validBundleIds.length > 0
          ? { addItemIds: validBundleIds, note: llm.bundleNote ?? 'Suggested bundle parity adjustment' }
          : null;

      const dealbreakers = Array.from(
        new Set([...item.signals.dealbreakers, ...(llm.dealbreakers ?? [])])
      );
      const pFulfill = dealbreakers.length > 0 ? Math.min(clamp01(llm.p_fulfill), 0.15) : clamp01(llm.p_fulfill);
      const pLogistics = clamp01(llm.p_logistics);
      const pFairness = clamp01(llm.p_fairness);
      const pSynergy = clamp01(llm.p_synergy);
      const rawCombined = combineWeightedSignals(
        weights,
        item.signals.rawFeatures,
        pFulfill,
        pLogistics,
        pFairness,
        pSynergy
      );
      let calibrated = this.calibrate(
        rawCombined,
        { p_fulfill: pFulfill, p_logistics: pLogistics, p_fairness: pFairness, p_synergy: pSynergy, dealbreakers },
        ctx.calibrationOverride
      );
      if (dealbreakers.length > 0) calibrated = Math.min(calibrated, 0.2);
      calibrated = applyRelevanceAndParityGates(
        calibrated,
        item.signals.rawFeatures,
        pFulfill,
        pFairness,
        pair.supplyItem,
        pair.demandItem
      );

      return {
        ...item,
        signals: {
          ...item.signals,
          p_fulfill: pFulfill,
          p_logistics: pLogistics,
          p_fairness: pFairness,
          p_synergy: pSynergy,
          calibrated_score: calibrated,
          dealbreakers,
          bundleAdjustment,
          rationale: llm.rationale ?? item.signals.rationale,
        },
      };
    });
  },
};

export const learnedLtrStrategy: MatcherStrategy = {
  id: 'learned_ltr@v1',
  version: '1.0.0',
  label: 'Learned LTR + PAVA Calibrator',
  kind: 'server',
  costTier: 'free',
  defaultWeights: {
    bias: -2.25,
    w_vec: 1.65,
    w_fts: 0.8,
    w_fulfill: 1.95,
    w_logistics: 0.9,
    w_fairness: 1.15,
    w_synergy: 0.6,
    w_negation_penalty: 5.2,
  },
  defaultCalibration: DEFAULT_CALIBRATION_CURVE,
  calibrate(rawScore, _signals, calibration) {
    return applyCalibrationCurve(rawScore, calibration ?? this.defaultCalibration);
  },
  async scoreBatch(ctx) {
    const weights = ctx.weightsOverride ?? this.defaultWeights;
    return ctx.pairs.map((pair) => {
      const { rawFeatures, dealbreakers } = computeRawFeaturesAndDealbreakers(pair);
      const semanticCore = Math.max(rawFeatures.vecCos, rawFeatures.ftsRank * 0.9);
      let pFulfill = clamp01(
        0.52 * semanticCore +
          0.18 * rawFeatures.ftsRank +
          0.15 * rawFeatures.categoryOverlap +
          0.1 * rawFeatures.specOverlap +
          0.05 * rawFeatures.conditionScore
      );
      if (dealbreakers.length > 0) {
        pFulfill = Math.min(pFulfill, 0.12);
      }
      const pLogistics = buildLogisticsSignal(rawFeatures, pair.supplyItem, pair.demandItem);
      const pFairness = buildFairnessSignal(rawFeatures, pair.supplyItem, pair.demandItem);
      const pSynergy = buildSynergySignal(rawFeatures, pair.supplyItem, pair.demandItem);

      const rawCombined = combineWeightedSignals(
        weights,
        rawFeatures,
        pFulfill,
        pLogistics,
        pFairness,
        pSynergy
      );
      let calibrated = this.calibrate(
        rawCombined,
        { p_fulfill: pFulfill, p_logistics: pLogistics, p_fairness: pFairness, p_synergy: pSynergy, dealbreakers },
        ctx.calibrationOverride
      );
      if (dealbreakers.length > 0) {
        calibrated = Math.min(calibrated, 0.18);
      }
      calibrated = applyRelevanceAndParityGates(
        calibrated,
        rawFeatures,
        pFulfill,
        pFairness,
        pair.supplyItem,
        pair.demandItem
      );

      return {
        fromItemId: pair.supplyItem.id,
        toItemId: pair.demandItem.id,
        signals: {
          p_fulfill: pFulfill,
          p_logistics: pLogistics,
          p_fairness: pFairness,
          p_synergy: pSynergy,
          calibrated_score: calibrated,
          dealbreakers,
          rawFeatures,
          rationale:
            dealbreakers.length > 0
              ? `Dealbreaker: ${dealbreakers[0]}`
              : `LTR calibrated probability ${Math.round(calibrated * 100)}%`,
        },
      };
    });
  },
};

export const BUILTIN_SERVER_STRATEGIES: MatcherStrategy[] = [
  detFtsRulesStrategy,
  detHybridRrfStrategy,
  fastLlmEdgeStrategy,
  frontierBundleStrategy,
  learnedLtrStrategy,
];

export function applyPostScoringModifiers(opts: {
  baseScore: number;
  signals: EdgeSignals;
  supply: CandidateItemRecord;
  demand: CandidateItemRecord;
  isTwoWayReciprocal: boolean;
  viewerMotivations?: Motivation[];
}): { finalScore: number; isGiftOverride: boolean } {
  const { baseScore, signals, supply, demand, isTwoWayReciprocal, viewerMotivations = [] } = opts;
  const hasDealbreaker = signals.dealbreakers.length > 0;

  // Gift Override: verified direct want <-> offer_gift without dealbreakers boosts >= 0.90
  const isDirectGift =
    !hasDealbreaker &&
    ((supply.intent === 'offer_gift' && demand.intent === 'want') ||
      (demand.intent === 'offer_gift' && supply.intent === 'want'));

  if (isDirectGift && signals.p_fulfill >= 0.25) {
    const floor = signals.p_fulfill >= 0.4 ? 0.97 : 0.92;
    const helpBoost = viewerMotivations.includes('help_others') ? 0.98 : floor;
    const boosted = Math.min(0.99, Math.max(baseScore + 0.06, helpBoost));
    return { finalScore: clamp01(boosted), isGiftOverride: true };
  }

  let score = baseScore;

  // Flexibility adjustment
  if (demand.flexibility === 'strict' && signals.p_fulfill < 0.55) {
    score *= 0.85;
  } else if (
    (demand.flexibility === 'any' || supply.flexibility === 'any') &&
    !hasDealbreaker
  ) {
    score = Math.min(0.96, score + 0.04 * signals.p_synergy);
  }

  // Motivation modifiers
  if (viewerMotivations.includes('maximize_trades') && isTwoWayReciprocal && !hasDealbreaker) {
    score = Math.min(0.98, score + 0.06);
  }
  if (viewerMotivations.includes('convenience') && signals.p_logistics >= 0.85 && !hasDealbreaker) {
    score = Math.min(0.98, score + 0.04);
  }
  if (viewerMotivations.includes('unique_finds') && signals.p_synergy >= 0.7 && !hasDealbreaker) {
    score = Math.min(0.98, score + 0.03);
  }

  // Trade timing compatibility modifier
  const timingA = supply.ownerPreferences.tradeTiming;
  const timingB = demand.ownerPreferences.tradeTiming;
  if (timingA !== 'flexible' && timingB !== 'flexible' && timingA !== timingB) {
    score *= 0.92;
  }

  return { finalScore: clamp01(score), isGiftOverride: false };
}
