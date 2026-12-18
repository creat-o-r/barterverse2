import {
  pgTable,
  text,
  boolean,
  integer,
  doublePrecision,
  timestamp,
  jsonb,
  vector,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';
import {
  DEFAULT_LOGISTICS_PREFERENCES,
  DEFAULT_USER_PREFERENCES,
  type BundleAdjustment,
  type CalibrationPoint,
  type DeliveryMethod,
  type Flexibility,
  type GoldenFixture,
  type ItemCondition,
  type ItemIntent,
  type ItemKind,
  type ItemLocationEntry,
  type ItemStatus,
  type ListingScope,
  type LogisticsPreferences,
  type NotificationKind,
  type OutcomeEventType,
  type ProposalKind,
  type RawEdgeFeatures,
  type StrategyWeights,
  type TradeStatus,
  type UserPreferences,
  type UserPrivacy,
  type JobType,
} from '../core/domain/types';
import type {
  CollabEntryKind,
  CollabEntryStatus,
  GrowthRoleClaimStatus,
  GrowthRoleKey,
  NodeProfile,
  PeerStatus,
} from '../core/network/protocol';
import type {
  CommsCardType,
  CommsRoomScope,
  CommsSenderKind,
  ProjectBridgeEvent,
  ProjectBridgeKind,
} from '../core/comms/types';

export const user = pgTable('user', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  // BarterVerse domain extensions (all nullable or defaulted for Better Auth compatibility)
  bio: text('bio').notNull().default(''),
  role: text('role').$type<'user' | 'admin'>().notNull().default('user'),
  privacy: text('privacy').$type<UserPrivacy>().notNull().default('public'),
  ratingAvg: doublePrecision('rating_avg').notNull().default(0),
  ratingsCount: integer('ratings_count').notNull().default(0),
  tradesCompleted: integer('trades_completed').notNull().default(0),
  preferences: jsonb('preferences').$type<UserPreferences>().notNull().default(DEFAULT_USER_PREFERENCES),
  logisticsPreferences: jsonb('logistics_preferences')
    .$type<LogisticsPreferences>()
    .notNull()
    .default(DEFAULT_LOGISTICS_PREFERENCES),
  preferredMatcherStrategy: text('preferred_matcher_strategy').notNull().default('auto'),
});

export const session = pgTable('session', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  token: text('token').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const account = pgTable('account', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const verification = pgTable('verification', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow(),
});

export const userLocations = pgTable(
  'user_locations',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    displayArea: text('display_area').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('user_locations_user_idx').on(t.userId)]
);

export const items = pgTable(
  'items',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    ownerId: text('owner_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    intent: text('intent').$type<ItemIntent>().notNull(),
    listingScope: text('listing_scope').$type<ListingScope>().notNull().default('specific'),
    parentItemId: text('parent_item_id'),
    itemKind: text('item_kind').$type<ItemKind>().notNull().default('physical'),
    flexibility: text('flexibility').$type<Flexibility>().notNull().default('category'),
    condition: text('condition').$type<ItemCondition>().notNull().default('good'),
    status: text('status').$type<ItemStatus>().notNull().default('available'),
    category: text('category').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    imageUrls: jsonb('image_urls').$type<string[]>().notNull().default([]),
    specifications: jsonb('specifications').$type<Record<string, string>>().notNull().default({}),
    estimatedValueTier: integer('estimated_value_tier').notNull().default(3),
    locationId: text('location_id').references(() => userLocations.id, { onDelete: 'set null' }),
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    displayArea: text('display_area'),
    locations: jsonb('locations').$type<ItemLocationEntry[]>().notNull().default([]),
    deliveryMethods: jsonb('delivery_methods')
      .$type<DeliveryMethod[]>()
      .notNull()
      .default(['public_meetup']),
    availableFrom: timestamp('available_from', { withTimezone: true }),
    availableUntil: timestamp('available_until', { withTimezone: true }),
    fixedDate: timestamp('fixed_date', { withTimezone: true }),
    logisticsNotes: text('logistics_notes'),
    desiredCategories: jsonb('desired_categories').$type<string[]>().notNull().default([]),
    desiredSummary: text('desired_summary'),
    linkedOfferId: text('linked_offer_id'),
    embedding: vector('embedding', { dimensions: 384 }),
    desiredEmbedding: vector('desired_embedding', { dimensions: 384 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('items_owner_status_idx').on(t.ownerId, t.status),
    index('items_intent_status_idx').on(t.intent, t.status),
    index('items_linked_offer_idx').on(t.linkedOfferId),
    index('items_parent_item_idx').on(t.parentItemId),
    index('items_scope_status_idx').on(t.listingScope, t.status),
  ]
);

export const projects = pgTable(
  'projects',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    ownerId: text('owner_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    visibility: text('visibility').$type<'private' | 'shared'>().notNull().default('private'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('projects_owner_idx').on(t.ownerId)]
);

export const projectItems = pgTable(
  'project_items',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    itemId: text('item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    addedByUserId: text('added_by_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('project_items_proj_item_uniq').on(t.projectId, t.itemId)]
);

export const projectMembers = pgTable(
  'project_members',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text('role').$type<'owner' | 'contributor'>().notNull().default('contributor'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('project_members_proj_user_uniq').on(t.projectId, t.userId)]
);

export const matcherStrategies = pgTable('matcher_strategies', {
  id: text('id').primaryKey(),
  version: text('version').notNull(),
  label: text('label').notNull(),
  kind: text('kind').$type<'server' | 'client_byo'>().notNull().default('server'),
  costTier: text('cost_tier').$type<'free' | 'platform_quota' | 'user_byo'>().notNull().default('free'),
  status: text('status').$type<'active' | 'candidate' | 'shadow' | 'retired'>().notNull().default('active'),
  weightsJson: jsonb('weights_json').$type<StrategyWeights>().notNull(),
  calibrationJson: jsonb('calibration_json').$type<CalibrationPoint[]>().notNull().default([]),
  metricsJson: jsonb('metrics_json').$type<Record<string, unknown>>().notNull().default({}),
  alphaSuccess: doublePrecision('alpha_success').notNull().default(1),
  betaFailure: doublePrecision('beta_failure').notNull().default(1),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const matchEdges = pgTable(
  'match_edges',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    fromItemId: text('from_item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    toItemId: text('to_item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    fromUserId: text('from_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    toUserId: text('to_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    strategyId: text('strategy_id').notNull(),
    strategyVersion: text('strategy_version').notNull(),
    pFulfill: doublePrecision('p_fulfill').notNull(),
    pLogistics: doublePrecision('p_logistics').notNull(),
    pFairness: doublePrecision('p_fairness').notNull(),
    pSynergy: doublePrecision('p_synergy').notNull(),
    rawFeatures: jsonb('raw_features').$type<RawEdgeFeatures>(),
    calibratedScore: doublePrecision('calibrated_score').notNull(),
    dealbreakers: jsonb('dealbreakers').$type<string[]>().notNull().default([]),
    bundleAdjustment: jsonb('bundle_adjustment').$type<BundleAdjustment | null>(),
    rationale: text('rationale'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('match_edges_pair_uniq').on(t.fromItemId, t.toItemId),
    index('match_edges_to_item_idx').on(t.toItemId, t.calibratedScore),
    index('match_edges_from_item_idx').on(t.fromItemId, t.calibratedScore),
    index('match_edges_users_idx').on(t.fromUserId, t.toUserId),
  ]
);

export const userMatchOverrides = pgTable(
  'user_match_overrides',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    fromItemId: text('from_item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    toItemId: text('to_item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    strategyId: text('strategy_id').notNull(),
    pFulfill: doublePrecision('p_fulfill').notNull(),
    pLogistics: doublePrecision('p_logistics').notNull(),
    pFairness: doublePrecision('p_fairness').notNull(),
    pSynergy: doublePrecision('p_synergy').notNull(),
    calibratedScore: doublePrecision('calibrated_score').notNull(),
    dealbreakers: jsonb('dealbreakers').$type<string[]>().notNull().default([]),
    bundleAdjustment: jsonb('bundle_adjustment').$type<BundleAdjustment | null>(),
    rationale: text('rationale'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('user_match_overrides_uniq').on(t.userId, t.fromItemId, t.toItemId)]
);

export const matchImpressions = pgTable(
  'match_impressions',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    viewerUserId: text('viewer_user_id').references(() => user.id, { onDelete: 'set null' }),
    queryItemId: text('query_item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    candidateItemId: text('candidate_item_id').references(() => items.id, { onDelete: 'cascade' }),
    cycleJson: jsonb('cycle_json').$type<Record<string, unknown> | null>(),
    strategyId: text('strategy_id').notNull(),
    strategyVersion: text('strategy_version').notNull(),
    executionMode: text('execution_mode').notNull().default('single'),
    rankPosition: integer('rank_position').notNull().default(0),
    rawFeatures: jsonb('raw_features').$type<Record<string, unknown>>().notNull().default({}),
    calibratedScore: doublePrecision('calibrated_score').notNull(),
    latencyMs: integer('latency_ms').notNull().default(0),
    costEst: doublePrecision('cost_est').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('match_impressions_strategy_idx').on(t.strategyId, t.createdAt)]
);

export const matchOutcomes = pgTable(
  'match_outcomes',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    impressionId: text('impression_id')
      .notNull()
      .references(() => matchImpressions.id, { onDelete: 'cascade' }),
    actorUserId: text('actor_user_id').references(() => user.id, { onDelete: 'set null' }),
    eventType: text('event_type').$type<OutcomeEventType>().notNull(),
    reasonCode: text('reason_code'),
    rewardWeight: doublePrecision('reward_weight').notNull().default(0),
    judgeScore: integer('judge_score'),
    judgeNotes: text('judge_notes'),
    promotedToGolden: boolean('promoted_to_golden').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('match_outcomes_impression_idx').on(t.impressionId)]
);

export const goldenFixtures = pgTable('golden_fixtures', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  fixtureJson: jsonb('fixture_json').$type<GoldenFixture>().notNull(),
  source: text('source').$type<'builtin' | 'promoted_judge'>().notNull().default('builtin'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const weightProposals = pgTable('weight_proposals', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  targetStrategyId: text('target_strategy_id').notNull(),
  proposedWeightsJson: jsonb('proposed_weights_json').$type<StrategyWeights>().notNull(),
  proposedCalibrationJson: jsonb('proposed_calibration_json').$type<CalibrationPoint[]>().notNull(),
  goldenReportJson: jsonb('golden_report_json').$type<Record<string, unknown>>().notNull(),
  replayLiftPct: doublePrecision('replay_lift_pct').notNull().default(0),
  goldenRegressions: integer('golden_regressions').notNull().default(0),
  status: text('status')
    .$type<'pending' | 'approved' | 'rejected' | 'rolled_back'>()
    .notNull()
    .default('pending'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
});

export const tradeOffers = pgTable(
  'trade_offers',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    initiatorUserId: text('initiator_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    notes: text('notes').notNull().default(''),
    status: text('status').$type<TradeStatus>().notNull().default('pending'),
    proposalKind: text('proposal_kind').$type<ProposalKind>().notNull().default('full'),
    cycleDepth: integer('cycle_depth').notNull().default(2),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('trade_offers_status_idx').on(t.status, t.expiresAt)]
);

export const tradeLegs = pgTable(
  'trade_legs',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    tradeOfferId: text('trade_offer_id')
      .notNull()
      .references(() => tradeOffers.id, { onDelete: 'cascade' }),
    fromUserId: text('from_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    toUserId: text('to_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    itemId: text('item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    wantItemId: text('want_item_id').references(() => items.id, { onDelete: 'set null' }),
    isPartial: boolean('is_partial').notNull().default(false),
    specifiedScope: text('specified_scope'),
    subItemId: text('sub_item_id').references(() => items.id, { onDelete: 'set null' }),
  },
  (t) => [
    index('trade_legs_offer_idx').on(t.tradeOfferId),
    index('trade_legs_item_idx').on(t.itemId),
  ]
);

export const tradeParticipants = pgTable(
  'trade_participants',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    tradeOfferId: text('trade_offer_id')
      .notNull()
      .references(() => tradeOffers.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    rejectedAt: timestamp('rejected_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('trade_participants_uniq').on(t.tradeOfferId, t.userId)]
);

export const chatThreads = pgTable('chat_threads', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  tradeOfferId: text('trade_offer_id')
    .notNull()
    .unique()
    .references(() => tradeOffers.id, { onDelete: 'cascade' }),
  lastMessageAt: timestamp('last_message_at', { withTimezone: true }),
  summaryJson: jsonb('summary_json').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const chatMessages = pgTable(
  'chat_messages',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    tradeOfferId: text('trade_offer_id')
      .notNull()
      .references(() => tradeOffers.id, { onDelete: 'cascade' }),
    senderUserId: text('sender_user_id').references(() => user.id, { onDelete: 'set null' }),
    senderKind: text('sender_kind').$type<'user' | 'ai_negotiator' | 'system'>().notNull().default('user'),
    body: text('body').notNull(),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown> | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('chat_messages_offer_idx').on(t.tradeOfferId, t.createdAt)]
);

export const ratings = pgTable(
  'ratings',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    tradeOfferId: text('trade_offer_id')
      .notNull()
      .references(() => tradeOffers.id, { onDelete: 'cascade' }),
    raterUserId: text('rater_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    rateeUserId: text('ratee_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    overall: integer('overall').notNull(),
    responsiveness: integer('responsiveness').notNull(),
    accuracy: integer('accuracy').notNull(),
    communication: integer('communication').notNull(),
    comment: text('comment').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('ratings_uniq').on(t.tradeOfferId, t.raterUserId, t.rateeUserId)]
);

export const userBlocks = pgTable(
  'user_blocks',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    blockerUserId: text('blocker_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    blockedUserId: text('blocked_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    reason: text('reason').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('user_blocks_uniq').on(t.blockerUserId, t.blockedUserId)]
);

export const moderationReports = pgTable('moderation_reports', {
  id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
  reporterUserId: text('reporter_user_id').references(() => user.id, { onDelete: 'set null' }),
  targetType: text('target_type').$type<'item' | 'user' | 'message'>().notNull(),
  targetId: text('target_id').notNull(),
  reason: text('reason').notNull(),
  severity: text('severity').$type<'low' | 'medium' | 'high'>().notNull().default('medium'),
  status: text('status').$type<'open' | 'resolved' | 'dismissed'>().notNull().default('open'),
  resolutionNotes: text('resolution_notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
});

export const backgroundJobs = pgTable(
  'background_jobs',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    jobType: text('job_type').$type<JobType>().notNull(),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull().default({}),
    status: text('status')
      .$type<'pending' | 'processing' | 'completed' | 'failed'>()
      .notNull()
      .default('pending'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => [index('background_jobs_status_idx').on(t.status, t.createdAt)]
);

export const collabEntries = pgTable(
  'collab_entries',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    authorUserId: text('author_user_id').references(() => user.id, { onDelete: 'set null' }),
    kind: text('kind').$type<CollabEntryKind>().notNull(),
    title: text('title').notNull(),
    summary: text('summary').notNull(),
    externalUrl: text('external_url'),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown> | null>(),
    status: text('status').$type<CollabEntryStatus>().notNull().default('open'),
    votesCount: integer('votes_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('collab_entries_kind_status_idx').on(t.kind, t.status, t.createdAt)]
);

export const collabVotes = pgTable(
  'collab_votes',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    entryId: text('entry_id')
      .notNull()
      .references(() => collabEntries.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('collab_votes_entry_user_uniq').on(t.entryId, t.userId)]
);

export const nodeSettings = pgTable('node_settings', {
  key: text('key').primaryKey(),
  valueJson: jsonb('value_json').$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const collabRoleClaims = pgTable(
  'collab_role_claims',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    roleKey: text('role_key').$type<GrowthRoleKey>().notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    focusArea: text('focus_area').notNull(),
    commitmentNote: text('commitment_note').notNull().default(''),
    projectId: text('project_id').references(() => projects.id, { onDelete: 'set null' }),
    status: text('status').$type<GrowthRoleClaimStatus>().notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('collab_role_claims_role_user_uniq').on(t.roleKey, t.userId),
    index('collab_role_claims_role_status_idx').on(t.roleKey, t.status, t.createdAt),
  ]
);

export const networkPeers = pgTable(
  'network_peers',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    origin: text('origin').notNull().unique(),
    nodeId: text('node_id').notNull(),
    name: text('name').notNull(),
    protocolVersion: text('protocol_version').notNull().default('barterverse/0.1'),
    region: text('region'),
    profile: text('profile').$type<NodeProfile>().notNull().default('full'),
    publicKey: text('public_key'),
    status: text('status').$type<PeerStatus>().notNull().default('proposed'),
    capabilitiesJson: jsonb('capabilities_json').$type<string[]>().notNull().default([]),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    lastSyncError: text('last_sync_error'),
    syncedItemsCount: integer('synced_items_count').notNull().default(0),
    addedByUserId: text('added_by_user_id').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('network_peers_status_idx').on(t.status, t.createdAt)]
);

export const remoteItems = pgTable(
  'remote_items',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    peerId: text('peer_id')
      .notNull()
      .references(() => networkPeers.id, { onDelete: 'cascade' }),
    originNode: text('origin_node').notNull(),
    canonicalUri: text('canonical_uri').notNull().unique(),
    remoteItemId: text('remote_item_id').notNull(),
    intent: text('intent').$type<ItemIntent>().notNull(),
    itemKind: text('item_kind').$type<ItemKind>().notNull().default('physical'),
    flexibility: text('flexibility').$type<Flexibility>().notNull().default('category'),
    condition: text('condition').$type<ItemCondition>().notNull().default('good'),
    category: text('category').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    imageUrls: jsonb('image_urls').$type<string[]>().notNull().default([]),
    specifications: jsonb('specifications').$type<Record<string, string>>().notNull().default({}),
    estimatedValueTier: integer('estimated_value_tier').notNull().default(3),
    deliveryMethods: jsonb('delivery_methods')
      .$type<DeliveryMethod[]>()
      .notNull()
      .default(['public_meetup']),
    displayArea: text('display_area'),
    desiredCategories: jsonb('desired_categories').$type<string[]>().notNull().default([]),
    desiredSummary: text('desired_summary'),
    ownerHandle: text('owner_handle').notNull(),
    ownerRatingAvg: doublePrecision('owner_rating_avg').notNull().default(0),
    ownerTradesCompleted: integer('owner_trades_completed').notNull().default(0),
    signatureVerified: boolean('signature_verified').notNull().default(false),
    remoteUpdatedAt: timestamp('remote_updated_at', { withTimezone: true }).notNull().defaultNow(),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('remote_items_peer_updated_idx').on(t.peerId, t.remoteUpdatedAt),
    index('remote_items_intent_cat_idx').on(t.intent, t.category),
  ]
);

export const commsRooms = pgTable(
  'comms_rooms',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    roomKey: text('room_key').notNull().unique(),
    scope: text('scope').$type<CommsRoomScope>().notNull(),
    entityId: text('entity_id').notNull(),
    title: text('title').notNull(),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true }),
    lastMessagePreview: text('last_message_preview'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('comms_rooms_scope_entity_idx').on(t.scope, t.entityId),
    index('comms_rooms_last_msg_idx').on(t.lastMessageAt),
  ]
);

export const commsRoomMembers = pgTable(
  'comms_room_members',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    roomId: text('room_id')
      .notNull()
      .references(() => commsRooms.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text('role').$type<'member' | 'owner' | 'moderator'>().notNull().default('member'),
    lastReadAt: timestamp('last_read_at', { withTimezone: true }),
    muted: boolean('muted').notNull().default(false),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('comms_room_members_uniq').on(t.roomId, t.userId),
    index('comms_room_members_user_idx').on(t.userId, t.lastReadAt),
  ]
);

export const commsMessages = pgTable(
  'comms_messages',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    roomId: text('room_id')
      .notNull()
      .references(() => commsRooms.id, { onDelete: 'cascade' }),
    roomKey: text('room_key').notNull(),
    senderUserId: text('sender_user_id').references(() => user.id, { onDelete: 'set null' }),
    senderName: text('sender_name').notNull(),
    senderKind: text('sender_kind').$type<CommsSenderKind>().notNull().default('user'),
    body: text('body').notNull(),
    cardType: text('card_type').$type<CommsCardType | null>(),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown> | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('comms_messages_room_key_idx').on(t.roomKey, t.createdAt),
    index('comms_messages_room_id_idx').on(t.roomId, t.createdAt),
  ]
);

export const federatedThreads = pgTable(
  'federated_threads',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    roomId: text('room_id')
      .notNull()
      .unique()
      .references(() => commsRooms.id, { onDelete: 'cascade' }),
    peerOrigin: text('peer_origin').notNull(),
    peerNodeId: text('peer_node_id').notNull(),
    peerName: text('peer_name').notNull(),
    remoteThreadId: text('remote_thread_id').notNull(),
    canonicalItemUri: text('canonical_item_uri'),
    localUserId: text('local_user_id').references(() => user.id, { onDelete: 'set null' }),
    remoteUserHandle: text('remote_user_handle').notNull(),
    signatureVerified: boolean('signature_verified').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('federated_threads_peer_thread_uniq').on(t.peerOrigin, t.remoteThreadId)]
);

export const projectBridges = pgTable(
  'project_bridges',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<ProjectBridgeKind>().notNull(),
    label: text('label').notNull(),
    webhookUrl: text('webhook_url').notNull(),
    eventsJson: jsonb('events_json')
      .$type<ProjectBridgeEvent[]>()
      .notNull()
      .default(['item_added', 'missing_hop', 'message']),
    enabled: boolean('enabled').notNull().default(true),
    createdByUserId: text('created_by_user_id').references(() => user.id, { onDelete: 'set null' }),
    lastDeliveredAt: timestamp('last_delivered_at', { withTimezone: true }),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('project_bridges_project_idx').on(t.projectId)]
);

export const notifications = pgTable(
  'notifications',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<NotificationKind>().notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    url: text('url').notNull().default('/'),
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    actorUserId: text('actor_user_id').references(() => user.id, { onDelete: 'set null' }),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().notNull().default({}),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('notifications_user_created_idx').on(t.userId, t.createdAt),
    index('notifications_user_read_idx').on(t.userId, t.readAt),
  ]
);

export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: text('id').primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull().unique(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    userAgent: text('user_agent'),
    deviceLabel: text('device_label'),
    lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
    lastFailureAt: timestamp('last_failure_at', { withTimezone: true }),
    failureCount: integer('failure_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('push_subscriptions_user_idx').on(t.userId)]
);
