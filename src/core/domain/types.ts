import { z } from 'zod';

export const ITEM_INTENTS = ['offer_trade', 'offer_gift', 'want'] as const;
export type ItemIntent = (typeof ITEM_INTENTS)[number];

export const ITEM_KINDS = ['physical', 'service', 'digital'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export const FLEXIBILITIES = ['strict', 'category', 'any'] as const;
export type Flexibility = (typeof FLEXIBILITIES)[number];

export const ITEM_CONDITIONS = [
  'new',
  'like_new',
  'good',
  'fair',
  'for_parts',
  'not_applicable',
] as const;
export type ItemCondition = (typeof ITEM_CONDITIONS)[number];

export const ITEM_STATUSES = ['available', 'pending', 'traded', 'archived'] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const DELIVERY_METHODS = [
  'pickup',
  'ship',
  'local_delivery',
  'public_meetup',
  'digital',
] as const;
export type DeliveryMethod = (typeof DELIVERY_METHODS)[number];

export const MOTIVATIONS = [
  'help_others',
  'maximize_trades',
  'convenience',
  'community',
  'unique_finds',
] as const;
export type Motivation = (typeof MOTIVATIONS)[number];

export const TRADE_TIMINGS = ['simultaneous', 'staged', 'flexible'] as const;
export type TradeTiming = (typeof TRADE_TIMINGS)[number];

export const TRADE_STATUSES = [
  'pending',
  'accepted',
  'completed',
  'rejected',
  'cancelled',
  'expired',
] as const;
export type TradeStatus = (typeof TRADE_STATUSES)[number];

export const DISMISS_REASONS = [
  'wrong_specs',
  'unfair_value',
  'bad_logistics',
  'not_interested',
] as const;
export type DismissReason = (typeof DISMISS_REASONS)[number];

export const USER_PRIVACIES = ['public', 'members_only', 'private'] as const;
export type UserPrivacy = (typeof USER_PRIVACIES)[number];

export const MATCHER_STRATEGY_IDS = [
  'auto',
  'det_fts_rules@v1',
  'det_hybrid_rrf@v1',
  'fast_llm_edge@v1',
  'frontier_bundle@v1',
  'client_local_nano@v1',
  'user_byo_oauth@v1',
  'learned_ltr@v1',
] as const;
export type MatcherStrategyId = (typeof MATCHER_STRATEGY_IDS)[number] | (string & {});

export const MATCHER_EXECUTION_MODES = ['single', 'interleave', 'compare', 'shadow'] as const;
export type MatcherExecutionMode = (typeof MATCHER_EXECUTION_MODES)[number];

export const OUTCOME_EVENT_TYPES = [
  'expand',
  'explain',
  'open_chat',
  'propose_trade',
  'offer_accepted',
  'trade_completed',
  'dismiss',
  'offer_rejected',
  'frontier_judge',
] as const;
export type OutcomeEventType = (typeof OUTCOME_EVENT_TYPES)[number];

export const JOB_TYPES = ['materialize_edges', 'frontier_judge_sample', 'fit_weights'] as const;
export type JobType = (typeof JOB_TYPES)[number];

export interface UserPreferences {
  motivations: Motivation[];
  tradeTiming: TradeTiming;
  openToThirdParty: boolean;
  openToChainDelivery: boolean;
  minMatchScore: number;
  autoInferPreferences: boolean;
}

export interface LogisticsPreferences {
  locationSensitive: boolean;
  maxDistanceKm: number;
  locationNotes: string;
  defaultDeliveryMethods: DeliveryMethod[];
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  motivations: ['maximize_trades', 'community'],
  tradeTiming: 'flexible',
  openToThirdParty: true,
  openToChainDelivery: false,
  minMatchScore: 0.4,
  autoInferPreferences: false,
};

export const DEFAULT_LOGISTICS_PREFERENCES: LogisticsPreferences = {
  locationSensitive: true,
  maxDistanceKm: 25,
  locationNotes: '',
  defaultDeliveryMethods: ['public_meetup', 'pickup'],
};

export const returnWantDraftSchema = z.object({
  name: z.string().min(2).max(160),
  category: z.string().min(1).max(80).default('General'),
  description: z.string().max(2000).optional(),
  flexibility: z.enum(FLEXIBILITIES).default('category'),
  estimatedValueTier: z.number().int().min(1).max(5).optional(),
});
export type ReturnWantDraft = z.infer<typeof returnWantDraftSchema>;

export const createItemSchema = z.object({
  intent: z.enum(ITEM_INTENTS),
  itemKind: z.enum(ITEM_KINDS).default('physical'),
  flexibility: z.enum(FLEXIBILITIES).default('category'),
  condition: z.enum(ITEM_CONDITIONS).default('good'),
  category: z.string().min(1).max(80),
  name: z.string().min(2).max(180),
  description: z.string().min(3).max(4000),
  imageUrls: z.array(z.string().max(500)).max(5).default([]),
  specifications: z.record(z.string(), z.string()).default({}),
  estimatedValueTier: z.number().int().min(1).max(5).default(3),
  locationId: z.string().optional().nullable(),
  lat: z.number().min(-90).max(90).optional().nullable(),
  lng: z.number().min(-180).max(180).optional().nullable(),
  displayArea: z.string().max(120).optional().nullable(),
  deliveryMethods: z.array(z.enum(DELIVERY_METHODS)).min(1).default(['public_meetup']),
  availableFrom: z.string().datetime().optional().nullable(),
  availableUntil: z.string().datetime().optional().nullable(),
  fixedDate: z.string().datetime().optional().nullable(),
  logisticsNotes: z.string().max(1000).optional().nullable(),
  desiredCategories: z.array(z.string().max(80)).max(10).default([]),
  desiredSummary: z.string().max(1000).optional().nullable(),
  returnWants: z.array(returnWantDraftSchema).max(5).default([]),
  projectId: z.string().optional().nullable(),
});
export type CreateItemInput = z.infer<typeof createItemSchema>;

export interface RawEdgeFeatures {
  vecCos: number;
  ftsRank: number;
  trgmSim: number;
  categoryOverlap: number;
  specOverlap: number;
  conditionScore: number;
  valueTierDelta: number;
  distanceKm: number | null;
  deliveryOverlap: number;
  negationPenalty: number;
  mountMismatchPenalty: number;
}

export interface BundleAdjustment {
  addItemIds: string[];
  note: string;
}

export interface EdgeSignals {
  p_fulfill: number;
  p_logistics: number;
  p_fairness: number;
  p_synergy: number;
  calibrated_score: number;
  dealbreakers: string[];
  rationale?: string;
  bundleAdjustment?: BundleAdjustment | null;
  rawFeatures?: RawEdgeFeatures;
}

export interface StrategyWeights {
  bias: number;
  w_vec: number;
  w_fts: number;
  w_fulfill: number;
  w_logistics: number;
  w_fairness: number;
  w_synergy: number;
  w_negation_penalty: number;
}

export interface CalibrationPoint {
  x: number;
  y: number;
}

export interface MatchItemSummary {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerRatingAvg: number;
  ownerTradesCompleted: number;
  intent: ItemIntent;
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
  displayArea: string | null;
  deliveryMethods: DeliveryMethod[];
  distanceKm: number | null;
}

export interface MatchResultCard {
  impressionId?: string;
  candidateItem: MatchItemSummary;
  reciprocalItem: MatchItemSummary | null;
  strategyId: string;
  strategyVersion: string;
  source: 'cached_edge' | 'live_strategy' | 'user_override';
  badge: 'instant' | 'ai_verified' | 'byo_ai';
  signals: EdgeSignals;
  finalScore: number;
  isGiftOverride: boolean;
  isTwoWayReciprocal: boolean;
  compareSignals?: {
    strategyId: string;
    finalScore: number;
    signals: EdgeSignals;
  };
}

export interface CycleHop {
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  item: MatchItemSummary;
  wantItem: MatchItemSummary | null;
  pFulfill: number;
  pFairness: number;
  pLogistics: number;
  calibratedScore: number;
}

export interface CycleProposal {
  cycleId: string;
  impressionId?: string;
  depth: 2 | 3;
  hops: CycleHop[];
  combinedProbability: number;
  geometricMeanScore: number;
  minHopFairness: number;
  strategyId: string;
}

export interface GoldenFixtureItemSpec {
  id: string;
  ownerId: string;
  intent: ItemIntent;
  itemKind: ItemKind;
  flexibility: Flexibility;
  condition: ItemCondition;
  category: string;
  name: string;
  description: string;
  specifications?: Record<string, string>;
  estimatedValueTier: number;
  lat?: number | null;
  lng?: number | null;
  deliveryMethods: DeliveryMethod[];
  availableFrom?: string | null;
  availableUntil?: string | null;
  fixedDate?: string | null;
  locationSensitive?: boolean;
  maxDistanceKm?: number;
  openToThirdParty?: boolean;
  blockedOwnerIds?: string[];
  desiredSummary?: string;
  desiredCategories?: string[];
}

export interface GoldenFixture {
  id: string;
  name: string;
  category:
    | 'literal'
    | 'synonym'
    | 'gift_override'
    | 'digital_bypass'
    | 'distance_reject'
    | 'block_guard'
    | 'temporal_guard'
    | 'negation_trap'
    | 'spec_mismatch'
    | 'value_parity'
    | 'cycle_valid'
    | 'cycle_drift_reject';
  queryItem: GoldenFixtureItemSpec;
  candidates: GoldenFixtureItemSpec[];
  extraItems?: GoldenFixtureItemSpec[];
  expectedTopId?: string | null;
  expectedExcludedIds?: string[];
  expectedMinScore?: number;
  expectedMaxScoreForId?: Record<string, number>;
  expectedCycleValid?: boolean;
}

export interface StrategyBenchmarkMetrics {
  strategyId: string;
  ndcgAt10: number;
  top1Accuracy: number;
  cyclePrecision: number;
  dealbreakerFalsePositiveRate: number;
  avgLatencyMs: number;
  totalFixtures: number;
  passedFixtures: number;
}

export interface GoldenBenchmarkReport {
  runAt: string;
  strategies: StrategyBenchmarkMetrics[];
  fixtureDetails: Array<{
    fixtureId: string;
    name: string;
    category: string;
    resultsByStrategy: Record<
      string,
      {
        passed: boolean;
        topId: string | null;
        topScore: number;
        notes: string;
      }
    >;
  }>;
}

export interface WeightFitProposal {
  id: string;
  targetStrategyId: string;
  proposedWeightsJson: StrategyWeights;
  proposedCalibrationJson: CalibrationPoint[];
  goldenReportJson: GoldenBenchmarkReport;
  replayLiftPct: number;
  goldenRegressions: number;
  status: 'pending' | 'approved' | 'rejected' | 'rolled_back';
  createdAt: string;
}

export interface ChatMessageDTO {
  id: string;
  tradeOfferId: string;
  senderUserId: string | null;
  senderName: string;
  senderKind: 'user' | 'ai_negotiator' | 'system';
  body: string;
  metadataJson?: Record<string, unknown> | null;
  createdAt: string;
}

export type RealtimeEvent =
  | { type: 'chat_message'; message: ChatMessageDTO }
  | { type: 'typing'; userId: string; userName: string; isTyping: boolean }
  | { type: 'trade_updated'; tradeOfferId: string; status: TradeStatus };

export const VALUE_TIER_NUMBERS = [1, 2, 3, 4, 5] as const;
export type ValueTierNumber = (typeof VALUE_TIER_NUMBERS)[number];
export type ValueTierTone = 'slate' | 'emerald' | 'teal' | 'indigo' | 'amber';

export interface ValueTierInfo {
  tier: ValueTierNumber;
  label: string;
  shortLabel: string;
  priceRange: string;
  examples: string;
  tone: ValueTierTone;
}

export const VALUE_TIERS: readonly ValueTierInfo[] = [
  {
    tier: 1,
    label: 'Starter',
    shortLabel: 'T1',
    priceRange: 'Under $25',
    examples: 'Cables, books, foam tiles, small favors',
    tone: 'slate',
  },
  {
    tier: 2,
    label: 'Casual',
    shortLabel: 'T2',
    priceRange: '$25–$100',
    examples: 'Cookware, yoga gear, board games, 1–2h help',
    tone: 'emerald',
  },
  {
    tier: 3,
    label: 'Mid-Range',
    shortLabel: 'T3',
    priceRange: '$100–$400',
    examples: 'Prime lenses, keyboards, studio panels, half-day service',
    tone: 'teal',
  },
  {
    tier: 4,
    label: 'Premium',
    shortLabel: 'T4',
    priceRange: '$400–$1,200',
    examples: 'Tablets, cameras, guitars, espresso machines',
    tone: 'indigo',
  },
  {
    tier: 5,
    label: 'Flagship',
    shortLabel: 'T5',
    priceRange: '$1,200+',
    examples: 'Pro laptops, studio rigs, bikes, major projects',
    tone: 'amber',
  },
] as const;

export function getValueTierInfo(tier: number): ValueTierInfo {
  const safeTier = Number.isFinite(tier) ? Math.min(5, Math.max(1, Math.round(tier))) : 3;
  return VALUE_TIERS[safeTier - 1]!;
}

export function formatValueTierOption(tier: number): string {
  const info = getValueTierInfo(tier);
  return `Tier ${info.tier} · ${info.label} (${info.priceRange})`;
}

export function formatValueTierCompact(tier: number): string {
  const info = getValueTierInfo(tier);
  return `${info.shortLabel} · ${info.label} (${info.priceRange})`;
}

export interface TierParityInfo {
  delta: number;
  status: 'gift' | 'even' | 'close' | 'gap' | 'lopsided';
  shortLabel: string;
  detail: string;
}

export function getTierParityInfo(
  tierA: number,
  tierB: number,
  isGift = false
): TierParityInfo {
  if (isGift) {
    return {
      delta: 0,
      status: 'gift',
      shortLabel: 'Free Gift',
      detail: 'Gifts always count as 100% fair — no equal-value return expected.',
    };
  }
  const a = getValueTierInfo(tierA);
  const b = getValueTierInfo(tierB);
  const delta = Math.abs(a.tier - b.tier);
  if (delta === 0) {
    return {
      delta,
      status: 'even',
      shortLabel: 'Even Tier',
      detail: `Both are Tier ${a.tier} (${a.label}, ${a.priceRange}) — 100% value parity.`,
    };
  }
  if (delta === 1) {
    return {
      delta,
      status: 'close',
      shortLabel: '±1 Close Tier',
      detail: `One tier apart (${a.shortLabel} vs ${b.shortLabel}) — strong ~84% fairness parity.`,
    };
  }
  if (delta === 2) {
    return {
      delta,
      status: 'gap',
      shortLabel: '2-Tier Gap',
      detail: `Two tiers apart (${a.shortLabel} vs ${b.shortLabel}) — consider bundling an extra item to balance value.`,
    };
  }
  return {
    delta,
    status: 'lopsided',
    shortLabel: 'Large Value Gap',
    detail: `Three+ tiers apart (${a.shortLabel} vs ${b.shortLabel}) — penalized in fairness scoring and 3-way cycles.`,
  };
}
