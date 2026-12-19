import { z } from 'zod';
import type { CommsMessageDTO, CommsRoomScope } from '../comms/types';

export const ITEM_INTENTS = ['offer_trade', 'offer_gift', 'want'] as const;
export type ItemIntent = (typeof ITEM_INTENTS)[number];

export const LISTING_SCOPES = ['specific', 'general'] as const;
export type ListingScope = (typeof LISTING_SCOPES)[number];

export const MATCH_SCOPES = ['exact', 'sub_listing', 'partial'] as const;
export type MatchScope = (typeof MATCH_SCOPES)[number];

export const PROPOSAL_KINDS = ['full', 'partial'] as const;
export type ProposalKind = (typeof PROPOSAL_KINDS)[number];

export const GENERAL_IMAGE_STYLES = [
  'studio_photo',
  'flat_lay',
  'lifestyle',
  'minimal_graphic',
] as const;
export type GeneralImageStyle = (typeof GENERAL_IMAGE_STYLES)[number];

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

export const ITEM_STATUSES = ['draft', 'available', 'pending', 'traded', 'archived'] as const;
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

export const JOB_TYPES = [
  'materialize_edges',
  'frontier_judge_sample',
  'fit_weights',
  'sync_peer_feeds',
] as const;
export type JobType = (typeof JOB_TYPES)[number];

export const NOTIFICATION_KINDS = [
  'trade_proposed',
  'trade_accepted',
  'trade_completed',
  'trade_cancelled',
  'trade_message',
  'trade_rated',
  'match_found',
  'system',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export interface NotificationPreferences {
  pushEnabled: boolean;
  tradeOffers: boolean;
  tradeMessages: boolean;
  tradeRatings: boolean;
  matchAlerts: boolean;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  pushEnabled: true,
  tradeOffers: true,
  tradeMessages: true,
  tradeRatings: true,
  matchAlerts: true,
};

export interface UserPreferences {
  motivations: Motivation[];
  tradeTiming: TradeTiming;
  openToThirdParty: boolean;
  openToChainDelivery: boolean;
  minMatchScore: number;
  autoInferPreferences: boolean;
  notifications?: NotificationPreferences;
}

export interface NotificationDTO {
  id: string;
  userId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  url: string;
  entityType: string | null;
  entityId: string | null;
  actorUserId: string | null;
  metadataJson: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
}

export interface PushSubscriptionSummaryDTO {
  id: string;
  endpoint: string;
  deviceLabel: string | null;
  createdAt: string;
  lastSuccessAt: string | null;
  failureCount: number;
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
  notifications: DEFAULT_NOTIFICATION_PREFERENCES,
};

export const DEFAULT_LOGISTICS_PREFERENCES: LogisticsPreferences = {
  locationSensitive: true,
  maxDistanceKm: 25,
  locationNotes: '',
  defaultDeliveryMethods: ['public_meetup', 'pickup'],
};

export const itemLocationSchema = z.object({
  locationId: z.string().optional().nullable(),
  label: z.string().max(80).optional().nullable(),
  displayArea: z.string().min(1).max(120),
  lat: z.number().min(-90).max(90).optional().nullable(),
  lng: z.number().min(-180).max(180).optional().nullable(),
});
export type ItemLocationEntry = z.infer<typeof itemLocationSchema>;

export const returnWantDraftSchema = z.object({
  name: z.string().min(2).max(160),
  category: z.string().min(1).max(80).default('General'),
  description: z.string().max(2000).optional(),
  flexibility: z.enum(FLEXIBILITIES).default('category'),
  estimatedValueTier: z.number().int().min(1).max(5).optional(),
});
export type ReturnWantDraft = z.infer<typeof returnWantDraftSchema>;

export const subListingDraftSchema = z.object({
  name: z.string().min(2).max(180),
  category: z.string().min(1).max(80).optional(),
  description: z.string().max(4000).optional(),
  itemKind: z.enum(ITEM_KINDS).optional(),
  flexibility: z.enum(FLEXIBILITIES).optional(),
  condition: z.enum(ITEM_CONDITIONS).optional(),
  specifications: z.record(z.string(), z.string()).default({}),
  estimatedValueTier: z.number().int().min(1).max(5).optional(),
});
export type SubListingDraft = z.input<typeof subListingDraftSchema>;

export const generateListingImagesSchema = z.object({
  title: z.string().max(180).optional().default(''),
  description: z.string().max(2000).optional().default(''),
  category: z.string().max(80).optional().default('General'),
  intent: z.enum(ITEM_INTENTS).optional().default('offer_trade'),
  itemKind: z.enum(ITEM_KINDS).optional().default('physical'),
  listingScope: z.enum(LISTING_SCOPES).optional().default('general'),
  subListingNames: z.array(z.string().max(120)).max(6).optional().default([]),
  style: z.enum(GENERAL_IMAGE_STYLES).optional().default('studio_photo'),
  customHint: z.string().max(240).optional().default(''),
  count: z.number().int().min(1).max(4).optional().default(3),
});
export type GenerateListingImagesInput = z.input<typeof generateListingImagesSchema>;

export interface GeneratedImageCandidateDTO {
  id: string;
  label: string;
  prompt: string;
  style: GeneralImageStyle;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  dataUrl: string;
  provider: string;
  model: string;
  isFallback: boolean;
}

export const createItemSchema = z.object({
  intent: z.enum(ITEM_INTENTS),
  listingScope: z.enum(LISTING_SCOPES).default('specific'),
  parentItemId: z.string().optional().nullable(),
  itemKind: z.enum(ITEM_KINDS).default('physical'),
  flexibility: z.enum(FLEXIBILITIES).default('category'),
  condition: z.enum(ITEM_CONDITIONS).default('good'),
  status: z.enum(['draft', 'available']).optional().default('available'),
  category: z.string().max(80).default('General'),
  name: z.string().min(1).max(180),
  description: z.string().max(4000).default(''),
  imageUrls: z.array(z.string().max(500)).max(5).default([]),
  specifications: z.record(z.string(), z.string()).default({}),
  estimatedValueTier: z.number().int().min(1).max(5).optional(),
  locationId: z.string().optional().nullable(),
  lat: z.number().min(-90).max(90).optional().nullable(),
  lng: z.number().min(-180).max(180).optional().nullable(),
  displayArea: z.string().max(120).optional().nullable(),
  locations: z.array(itemLocationSchema).max(5).optional(),
  deliveryMethods: z.array(z.enum(DELIVERY_METHODS)).min(1).default(['public_meetup']),
  availableFrom: z.string().datetime().optional().nullable(),
  availableUntil: z.string().datetime().optional().nullable(),
  fixedDate: z.string().datetime().optional().nullable(),
  logisticsNotes: z.string().max(1000).optional().nullable(),
  desiredCategories: z.array(z.string().max(80)).max(10).default([]),
  desiredSummary: z.string().max(1000).optional().nullable(),
  returnWants: z.array(returnWantDraftSchema).max(5).default([]),
  subListings: z.array(subListingDraftSchema).max(10).default([]),
  projectId: z.string().optional().nullable(),
});
export type CreateItemInput = z.input<typeof createItemSchema>;
export type NormalizedCreateItemInput = Omit<z.infer<typeof createItemSchema>, 'estimatedValueTier'> & {
  estimatedValueTier: number;
};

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
  displayArea: string | null;
  locations?: ItemLocationEntry[];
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
  matchScope?: MatchScope;
  matchScopeNote?: string;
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
  listingScope?: ListingScope;
  parentItemId?: string | null;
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
  | { type: 'trade_updated'; tradeOfferId: string; status: TradeStatus }
  | { type: 'comms_message'; roomKey: string; message: CommsMessageDTO }
  | { type: 'comms_message_updated'; roomKey: string; message: CommsMessageDTO }
  | { type: 'presence'; roomKey: string; count: number; users: Array<{ userId: string; userName: string }> }
  | {
      type: 'inbox_event';
      roomKey: string;
      scope: CommsRoomScope;
      entityId: string;
      title: string;
      preview: string;
      senderName: string;
      createdAt: string;
    };

/**
 * Silently infers an internal 1-5 fairness band from listing metadata when the caller
 * does not explicitly supply one. Never exposed in the UI.
 */
export function inferEstimatedValueTier(input: {
  name: string;
  description?: string | null;
  category?: string | null;
  itemKind?: ItemKind;
  condition?: ItemCondition;
  intent?: ItemIntent;
}): number {
  if (input.intent === 'offer_gift') {
    return 1;
  }
  const text = `${input.name} ${input.description ?? ''} ${input.category ?? ''}`.toLowerCase();
  let tier = 3;
  if (
    /\b(macbook pro|leica|hasselblad|cinema camera|e-?bike|gravel bike|carbon bike|server rack|full renovation|multi-day|grand piano|workstation)\b/i.test(
      text
    )
  ) {
    tier = 5;
  } else if (
    /\b(ipad|macbook|laptop|mirrorless|sony a7|fujifilm|guitar|stratocaster|espresso|breville|sofa|couch|synth|monitors|4k|full-day|bicycle|drone|projector)\b/i.test(
      text
    )
  ) {
    tier = 4;
  } else if (
    /\b(cable|cables|adapter|book|paperback|foam|tiles|mug|case|strap|cap|30[- ]?min|quick favor|stickers|patch)\b/i.test(
      text
    )
  ) {
    tier = 1;
  } else if (
    /\b(yoga|skillet|pan|lamp|board game|mouse|headphone|tripod|backpack|kettle|1h|2h|1–2h|tutoring|errand)\b/i.test(
      text
    )
  ) {
    tier = 2;
  }

  if (input.itemKind === 'physical') {
    if (input.condition === 'for_parts') {
      tier = Math.max(1, tier - 1);
    } else if (input.condition === 'fair' && tier >= 4) {
      tier -= 1;
    }
  }
  return Math.min(5, Math.max(1, tier));
}
