import { zValidator } from '@hono/zod-validator';
import { and, asc, count, countDistinct, desc, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import {
  chatMessages,
  collabEntries,
  collabVotes,
  goldenFixtures,
  items,
  matcherStrategies,
  matchImpressions,
  matchOutcomes,
  moderationReports,
  networkPeers,
  projectItems,
  projectMembers,
  projects,
  ratings,
  tradeLegs,
  tradeOffers,
  tradeParticipants,
  user,
  userBlocks,
  userLocations,
  userMatchOverrides,
  weightProposals,
} from '../db/schema';
import { buildItemEmbeddingText, embedTextDeterministic } from './ai/embeddings';
import { createAuth } from './auth';
import {
  canAddProjectItem,
  canRemoveProjectItem,
  canViewProject,
  createItemWithReturnWants,
  deleteProjectWithGuard,
  resolveItemLocations,
  validateAndNormalizeItemInput,
} from './domain/guards';
import {
  acceptTrade,
  cancelOrRejectTrade,
  confirmTradeCompletion,
  proposeTrade,
  submitTradeRating,
} from './domain/trades';
import {
  createItemSchema,
  DEFAULT_LOGISTICS_PREFERENCES,
  DEFAULT_USER_PREFERENCES,
  DELIVERY_METHODS,
  DISMISS_REASONS,
  FLEXIBILITIES,
  ITEM_CONDITIONS,
  ITEM_INTENTS,
  ITEM_KINDS,
  itemLocationSchema,
  ITEM_STATUSES,
  MATCHER_EXECUTION_MODES,
  MOTIVATIONS,
  OUTCOME_EVENT_TYPES,
  TRADE_TIMINGS,
  USER_PRIVACIES,
  type CreateItemInput,
  type DeliveryMethod,
  type DismissReason,
  type EdgeSignals,
  type Flexibility,
  type GoldenBenchmarkReport,
  type ItemCondition,
  type ItemIntent,
  type ItemKind,
  type ItemLocationEntry,
  type OutcomeEventType,
} from './domain/types';
import { fitWeightsAndCalibration, approveWeightProposal, rollbackWeightProposal } from './learning/fitter';
import { BUILTIN_GOLDEN_FIXTURE_COUNT, runGoldenBenchmark } from './learning/golden';
import { updateBanditPosterior } from './learning/interleave';
import { promoteDisagreementToGolden, runFrontierJudgeSample } from './learning/judge';
import { evaluateOpenLabGate } from './learning/open-lab-gate';
import {
  explainMatch,
  findMatchesForItem,
  matcherRegistry,
  rerankItemMatches,
} from './matchers/registry';
import { injectItemOgTags } from './og';
import {
  QUICK_LIST_JSON_SCHEMA,
  QUICK_LIST_SYSTEM_PROMPT,
  buildQuickListUserPrompt,
  normalizeQuickListDraft,
  parseOrRefineQuickListHeuristic,
  reconcileQuickListResult,
  type RawQuickListAiResponse,
} from './quick-list';
import {
  BARTERVERSE_PROTOCOL_VERSION,
  buildNodeId,
  buildNodeManifest,
  COLLAB_ENTRY_KINDS,
  COLLAB_ENTRY_STATUSES,
  createCollabEntrySchema,
  OPEN_SOURCE_REPO_URL,
  probePeerManifest,
  PRODUCTION_DEPLOY_URL,
  proposePeerSchema,
  STAGING_DEPLOY_URL,
  toPortableItemEnvelope,
  updateCollabEntrySchema,
  updatePeerSchema,
  validateSafePeerOrigin,
  type CollabEntryKind,
  type CollabEntryStatus,
} from './network/protocol';
import type { AppPorts, MultimodalImageInput } from './ports';

const ALLOWED_BYO_AI_HOSTS = new Set([
  'api.openai.com',
  'api.anthropic.com',
  'generativelanguage.googleapis.com',
  'openrouter.ai',
  'api.groq.com',
  'router.huggingface.co',
]);

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_VISION_BYTES = 4 * 1024 * 1024;

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function extractUploadKeyFromAttachment(att: { url: string; key?: string }): string | null {
  const candidate = att.key?.trim();
  if (candidate && !candidate.includes('/') && !candidate.includes('..')) {
    return candidate;
  }
  const match = att.url.trim().match(/^\/api\/uploads\/([^/?#]+)$/);
  if (!match?.[1]) return null;
  try {
    const decoded = decodeURIComponent(match[1]);
    if (!decoded || decoded.includes('/') || decoded.includes('..')) return null;
    return decoded;
  } catch {
    return null;
  }
}

type UserRow = typeof user.$inferSelect;

function detectImageType(bytes: Uint8Array): { mime: string; ext: string } | null {
  if (bytes.byteLength < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' };
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  // GIF: GIF8
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return { mime: 'image/gif', ext: 'gif' };
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  return null;
}

function parseJsonField<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    try {
      return JSON.parse(val) as T;
    } catch {
      return fallback;
    }
  }
  return val as T;
}

function toIsoString(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

function normalizeSerializedLocations(
  rawLocations: unknown,
  primary: {
    locationId: string | null;
    lat: number | null;
    lng: number | null;
    displayArea: string | null;
  }
): ItemLocationEntry[] {
  const parsed = parseJsonField<ItemLocationEntry[]>(rawLocations, []);
  if (Array.isArray(parsed) && parsed.length > 0) {
    return parsed;
  }
  if (primary.displayArea && primary.displayArea.trim()) {
    return [
      {
        locationId: primary.locationId ?? null,
        label: null,
        displayArea: primary.displayArea.trim(),
        lat: primary.lat ?? null,
        lng: primary.lng ?? null,
      },
    ];
  }
  return [];
}

function serializeItemRow(
  row: typeof items.$inferSelect,
  owner?: { name: string; ratingAvg: number; tradesCompleted: number } | null,
  extras?: { distanceKm?: number | null; linkedReturnWants?: unknown[] }
) {
  return {
    id: row.id,
    ownerId: row.ownerId,
    ownerName: owner?.name ?? 'Trader',
    ownerRatingAvg: owner?.ratingAvg ?? 0,
    ownerTradesCompleted: owner?.tradesCompleted ?? 0,
    intent: row.intent,
    itemKind: row.itemKind,
    flexibility: row.flexibility,
    condition: row.condition,
    status: row.status,
    category: row.category,
    name: row.name,
    description: row.description,
    imageUrls: row.imageUrls ?? [],
    specifications: row.specifications ?? {},
    estimatedValueTier: row.estimatedValueTier,
    locationId: row.locationId,
    lat: row.lat,
    lng: row.lng,
    displayArea: row.displayArea,
    locations: normalizeSerializedLocations(row.locations, {
      locationId: row.locationId,
      lat: row.lat,
      lng: row.lng,
      displayArea: row.displayArea,
    }),
    deliveryMethods: row.deliveryMethods ?? ['public_meetup'],
    availableFrom: toIsoString(row.availableFrom),
    availableUntil: toIsoString(row.availableUntil),
    fixedDate: toIsoString(row.fixedDate),
    logisticsNotes: row.logisticsNotes,
    desiredCategories: row.desiredCategories ?? [],
    desiredSummary: row.desiredSummary,
    linkedOfferId: row.linkedOfferId,
    distanceKm: extras?.distanceKm ?? null,
    ...(extras?.linkedReturnWants ? { linkedReturnWants: extras.linkedReturnWants } : {}),
    createdAt: toIsoString(row.createdAt)!,
    updatedAt: toIsoString(row.updatedAt)!,
  };
}

function computeOutcomeReward(eventType: OutcomeEventType, reasonCode?: DismissReason): number {
  switch (eventType) {
    case 'expand':
      return 0.1;
    case 'explain':
    case 'open_chat':
      return 0.3;
    case 'propose_trade':
      return 0.7;
    case 'offer_accepted':
      return 1.0;
    case 'trade_completed':
      return 1.2;
    case 'offer_rejected':
      return -0.5;
    case 'dismiss': {
      if (reasonCode === 'wrong_specs') return -0.9;
      if (reasonCode === 'unfair_value') return -0.8;
      if (reasonCode === 'bad_logistics') return -0.7;
      if (reasonCode === 'not_interested') return -0.4;
      return -0.6;
    }
    case 'frontier_judge':
      return 0;
  }
}

function validateAllowedByoUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    if (!ALLOWED_BYO_AI_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function createApp(ports: AppPorts) {
  const auth = createAuth(ports);
  const db = ports.db.drizzle;
  let latestGoldenReportCache: GoldenBenchmarkReport | null = null;

  async function getSessionUser(c: Context): Promise<UserRow | null> {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session?.user?.id) return null;
    const [row] = await db
      .select()
      .from(user)
      .where(eq(user.id, session.user.id))
      .limit(1);
    return row ?? null;
  }

  async function serializeUserProfile(u: UserRow) {
    const locations = await db
      .select()
      .from(userLocations)
      .where(eq(userLocations.userId, u.id));
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      emailVerified: u.emailVerified,
      image: u.image,
      bio: u.bio,
      role: u.role,
      privacy: u.privacy,
      ratingAvg: u.ratingAvg,
      ratingsCount: u.ratingsCount,
      tradesCompleted: u.tradesCompleted,
      preferences: { ...DEFAULT_USER_PREFERENCES, ...(u.preferences ?? {}) },
      logisticsPreferences: {
        ...DEFAULT_LOGISTICS_PREFERENCES,
        ...(u.logisticsPreferences ?? {}),
      },
      preferredMatcherStrategy: u.preferredMatcherStrategy,
      locations: locations.map((l) => ({
        ...l,
        createdAt: toIsoString(l.createdAt)!,
      })),
    };
  }

  async function hydrateTradeOffers(offerIds: string[], viewerUserId: string) {
    if (offerIds.length === 0) return [];
    const [offers, legs, participants, myRatings] = await Promise.all([
      db
        .select()
        .from(tradeOffers)
        .where(inArray(tradeOffers.id, offerIds))
        .orderBy(desc(tradeOffers.createdAt)),
      db.select().from(tradeLegs).where(inArray(tradeLegs.tradeOfferId, offerIds)),
      db
        .select()
        .from(tradeParticipants)
        .where(inArray(tradeParticipants.tradeOfferId, offerIds)),
      db
        .select({ tradeOfferId: ratings.tradeOfferId })
        .from(ratings)
        .where(and(inArray(ratings.tradeOfferId, offerIds), eq(ratings.raterUserId, viewerUserId))),
    ]);

    const userIds = Array.from(
      new Set([
        ...legs.flatMap((l) => [l.fromUserId, l.toUserId]),
        ...participants.map((p) => p.userId),
      ])
    );
    const itemIds = Array.from(
      new Set(
        legs.flatMap((l) => (l.wantItemId ? [l.itemId, l.wantItemId] : [l.itemId]))
      )
    );

    const [userRows, itemRows] = await Promise.all([
      userIds.length > 0
        ? db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, userIds))
        : Promise.resolve([]),
      itemIds.length > 0
        ? db
            .select({
              id: items.id,
              name: items.name,
              imageUrls: items.imageUrls,
              intent: items.intent,
            })
            .from(items)
            .where(inArray(items.id, itemIds))
        : Promise.resolve([]),
    ]);

    const userNameById = new Map(userRows.map((u) => [u.id, u.name]));
    const itemById = new Map(itemRows.map((it) => [it.id, it]));
    const ratedOfferSet = new Set(myRatings.map((r) => r.tradeOfferId));

    return offers.map((o) => ({
      id: o.id,
      initiatorUserId: o.initiatorUserId,
      title: o.title,
      notes: o.notes,
      status: o.status,
      cycleDepth: o.cycleDepth,
      expiresAt: toIsoString(o.expiresAt)!,
      createdAt: toIsoString(o.createdAt)!,
      updatedAt: toIsoString(o.updatedAt)!,
      hasRatedByMe: ratedOfferSet.has(o.id),
      legs: legs
        .filter((l) => l.tradeOfferId === o.id)
        .map((l) => {
          const item = itemById.get(l.itemId);
          const want = l.wantItemId ? itemById.get(l.wantItemId) : undefined;
          return {
            id: l.id,
            tradeOfferId: l.tradeOfferId,
            fromUserId: l.fromUserId,
            fromUserName: userNameById.get(l.fromUserId) ?? 'Trader',
            toUserId: l.toUserId,
            toUserName: userNameById.get(l.toUserId) ?? 'Trader',
            itemId: l.itemId,
            itemName: item?.name ?? 'Item',
            itemImageUrl: item?.imageUrls?.[0] ?? null,
            itemIntent: item?.intent,
            wantItemId: l.wantItemId,
            wantItemName: want?.name ?? null,
          };
        }),
      participants: participants
        .filter((p) => p.tradeOfferId === o.id)
        .map((p) => ({
          id: p.id,
          tradeOfferId: p.tradeOfferId,
          userId: p.userId,
          userName: userNameById.get(p.userId) ?? 'Trader',
          acceptedAt: toIsoString(p.acceptedAt),
          completedAt: toIsoString(p.completedAt),
          rejectedAt: toIsoString(p.rejectedAt),
        })),
    }));
  }

  async function listStrategyDtos() {
    const rows = await db.select().from(matcherStrategies);
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const s of matcherRegistry.listServerStrategies()) {
      if (!byId.has(s.id)) {
        const [inserted] = await db
          .insert(matcherStrategies)
          .values({
            id: s.id,
            version: s.version,
            label: s.label,
            kind: s.kind,
            costTier: s.costTier,
            status: 'active',
            weightsJson: s.defaultWeights,
            calibrationJson: s.defaultCalibration,
            metricsJson: {},
            alphaSuccess: 1,
            betaFailure: 1,
          })
          .onConflictDoNothing()
          .returning();
        if (inserted) byId.set(inserted.id, inserted);
      }
    }
    return Array.from(byId.values()).map((r) => ({
      ...r,
      updatedAt: toIsoString(r.updatedAt)!,
    }));
  }

  const root = new Hono();

  root.onError((err, c) => {
    const maybeStatus = (err as unknown as { status?: unknown }).status;
    const status =
      typeof maybeStatus === 'number'
        ? (maybeStatus as 400 | 401 | 403 | 404 | 409 | 500)
        : 500;
    return c.json({ error: err.message || 'Internal server error' }, status);
  });

  // Better Auth handler
  root.all('/api/auth/*', (c) => auth.handler(c.req.raw));

  const itemsQuerySchema = z.object({
    q: z.string().optional(),
    intent: z.enum(ITEM_INTENTS).optional(),
    category: z.string().optional(),
    itemKind: z.enum(ITEM_KINDS).optional(),
    condition: z.enum(ITEM_CONDITIONS).optional(),
    valueTier: z.coerce.number().int().min(1).max(5).optional(),
    delivery: z.enum(DELIVERY_METHODS).optional(),
    deliveryMethod: z.enum(DELIVERY_METHODS).optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    maxDistanceKm: z.coerce.number().positive().max(20000).optional(),
    minScore: z.coerce.number().min(0).max(1).optional(),
    sort: z
      .enum(['newest', 'closest', 'rating', 'highest_rated', 'best_match'])
      .optional(),
    hasImages: z
      .enum(['true', 'false', '1', '0'])
      .optional()
      .transform((v) =>
        v === 'true' || v === '1' ? true : v === 'false' || v === '0' ? false : undefined
      ),
    photosFirst: z
      .enum(['true', 'false', '1', '0'])
      .optional()
      .transform((v) =>
        v === 'true' || v === '1' ? true : v === 'false' || v === '0' ? false : undefined
      ),
    ownerId: z.string().optional(),
    status: z.enum(ITEM_STATUSES).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  });

  const updateMeSchema = z.object({
    name: z.string().min(1).max(100).optional(),
    bio: z.string().max(1000).optional(),
    privacy: z.enum(USER_PRIVACIES).optional(),
    preferredMatcherStrategy: z.string().max(80).optional(),
    preferences: z
      .object({
        motivations: z.array(z.enum(MOTIVATIONS)).optional(),
        tradeTiming: z.enum(TRADE_TIMINGS).optional(),
        openToThirdParty: z.boolean().optional(),
        openToChainDelivery: z.boolean().optional(),
        minMatchScore: z.number().min(0).max(1).optional(),
        autoInferPreferences: z.boolean().optional(),
      })
      .optional(),
    logisticsPreferences: z
      .object({
        locationSensitive: z.boolean().optional(),
        maxDistanceKm: z.number().positive().max(10000).optional(),
        locationNotes: z.string().max(500).optional(),
        defaultDeliveryMethods: z.array(z.enum(DELIVERY_METHODS)).min(1).optional(),
      })
      .optional(),
  });

  const createLocationSchema = z
    .object({
      label: z.string().min(1).max(80),
      lat: z.number().min(-90).max(90).nullable().optional(),
      lng: z.number().min(-180).max(180).nullable().optional(),
      displayArea: z.string().min(1).max(120),
      isDefault: z.boolean().optional().default(false),
    })
    .refine((d) => (d.lat == null && d.lng == null) || (d.lat != null && d.lng != null), {
      message: 'Provide both lat and lng, or leave both empty',
    });

  const updateLocationSchema = z
    .object({
      label: z.string().min(1).max(80).optional(),
      lat: z.number().min(-90).max(90).nullable().optional(),
      lng: z.number().min(-180).max(180).nullable().optional(),
      displayArea: z.string().min(1).max(120).optional(),
      isDefault: z.boolean().optional(),
    })
    .refine(
      (d) =>
        (d.lat === undefined && d.lng === undefined) ||
        (d.lat == null && d.lng == null) ||
        (d.lat != null && d.lng != null),
      {
        message: 'Provide both lat and lng, or leave both empty',
      }
    );

  const createBlockSchema = z.object({
    blockedUserId: z.string().min(1),
    reason: z.string().max(500).optional().default(''),
  });

  const patchItemSchema = createItemSchema.partial().extend({
    status: z.enum(ITEM_STATUSES).optional(),
  });

  const bulkLocationsSchema = z.object({
    itemIds: z.array(z.string().min(1)).min(1).max(50),
    mode: z.enum(['replace', 'add']),
    locations: z.array(itemLocationSchema).max(5),
  });

  const quickListDraftSchema = z.object({
    clientId: z.string().optional(),
    existingItemId: z.string().optional().nullable(),
    intent: z.enum(ITEM_INTENTS),
    itemKind: z.enum(ITEM_KINDS).default('physical'),
    flexibility: z.enum(FLEXIBILITIES).default('category'),
    condition: z.enum(ITEM_CONDITIONS).default('good'),
    category: z.string().min(1).max(80),
    name: z.string().min(2).max(180),
    description: z.string().min(3).max(4000),
    imageUrls: z.array(z.string().max(500)).max(5).optional(),
    locations: z.array(itemLocationSchema).max(5).optional(),
    estimatedValueTier: z.number().int().min(1).max(5).default(3),
    deliveryMethods: z.array(z.enum(DELIVERY_METHODS)).min(1).default(['public_meetup']),
    specifications: z.record(z.string(), z.string()).default({}),
    desiredCategories: z.array(z.string().max(80)).default([]),
    desiredSummary: z.string().max(1000).optional().nullable(),
    returnWants: z
      .array(
        z.object({
          name: z.string().min(2).max(160),
          category: z.string().min(1).max(80).default('General'),
          description: z.string().max(2000).optional(),
          flexibility: z.enum(FLEXIBILITIES).default('category'),
          estimatedValueTier: z.number().int().min(1).max(5).optional(),
        })
      )
      .default([]),
  });

  const quickListParseSchema = z
    .object({
      text: z.string().max(4000).optional().default(''),
      images: z
        .array(
          z.object({
            url: z.string().min(1).max(2000),
            key: z.string().max(300).optional(),
            name: z.string().max(260).optional(),
            mimeType: z.string().max(100).optional(),
          })
        )
        .max(5)
        .optional(),
      history: z
        .array(
          z.object({
            role: z.enum(['user', 'assistant']),
            content: z.string().max(4000),
          })
        )
        .optional(),
      currentDrafts: z.array(quickListDraftSchema).max(10).optional(),
      projectName: z.string().max(120).optional(),
      projectVisibility: z.enum(['private', 'shared']).optional(),
    })
    .refine((d) => d.text.trim().length > 0 || (d.images && d.images.length > 0), {
      message: 'Provide text or at least one image',
    });

  const quickListCommitSchema = z.object({
    items: z.array(quickListDraftSchema).min(1).max(10),
    saveAsProject: z.boolean().optional().default(false),
    projectName: z.string().max(120).optional(),
    projectVisibility: z.enum(['private', 'shared']).optional().default('private'),
  });

  const matchQuerySchema = z.object({
    strategyId: z.string().optional(),
    mode: z.enum(MATCHER_EXECUTION_MODES).optional(),
    compareStrategyId: z.string().optional(),
    limit: z.coerce.number().int().min(1).max(50).optional(),
    offset: z.coerce.number().int().min(0).optional(),
    minScore: z.coerce.number().min(0).max(1).optional(),
  });

  const userOverrideSchema = z.object({
    fromItemId: z.string().min(1),
    toItemId: z.string().min(1),
    strategyId: z.string().min(1),
    signals: z.object({
      p_fulfill: z.number().min(0).max(1),
      p_logistics: z.number().min(0).max(1),
      p_fairness: z.number().min(0).max(1),
      p_synergy: z.number().min(0).max(1),
      calibrated_score: z.number().min(0).max(1),
      dealbreakers: z.array(z.string()).default([]),
      rationale: z.string().optional(),
      bundleAdjustment: z
        .object({
          addItemIds: z.array(z.string()),
          note: z.string(),
        })
        .nullable()
        .optional(),
    }),
  });

  const matchOutcomeSchema = z.object({
    impressionId: z.string().min(1),
    eventType: z.enum(OUTCOME_EVENT_TYPES),
    reasonCode: z.enum(DISMISS_REASONS).optional(),
  });

  const explainMatchSchema = z.object({
    queryItemId: z.string().optional(),
    candidateItemId: z.string().optional(),
    fromItemId: z.string().optional(),
    toItemId: z.string().optional(),
  });

  const createProjectSchema = z.object({
    name: z.string().min(1).max(120),
    description: z.string().max(2000).optional().default(''),
    visibility: z.enum(['private', 'shared']).default('private'),
  });

  const patchProjectSchema = z.object({
    name: z.string().min(1).max(120).optional(),
    description: z.string().max(2000).optional(),
    visibility: z.enum(['private', 'shared']).optional(),
  });

  const projectItemBodySchema = z.object({
    itemId: z.string().min(1),
  });

  const proposeTradeSchema = z.object({
    title: z.string().min(1).max(160),
    notes: z.string().max(2000).optional(),
    cycleDepth: z.number().int().min(2).max(5).optional(),
    expiresInHours: z.number().int().min(1).max(720).optional(),
    legs: z
      .array(
        z.object({
          fromUserId: z.string().min(1),
          toUserId: z.string().min(1),
          itemId: z.string().min(1),
          wantItemId: z.string().nullable().optional(),
        })
      )
      .min(1)
      .max(10),
  });

  const cancelTradeSchema = z.object({
    action: z.enum(['cancel', 'reject']).optional(),
    reason: z.string().max(500).optional(),
  });

  const rateTradeSchema = z.object({
    rateeUserId: z.string().min(1),
    overall: z.number().int().min(1).max(5),
    responsiveness: z.number().int().min(1).max(5),
    accuracy: z.number().int().min(1).max(5),
    communication: z.number().int().min(1).max(5),
    comment: z.string().max(1000).optional().default(''),
  });

  const chatMessageSchema = z.object({
    body: z.string().min(1).max(4000),
  });

  const negotiateSchema = z.object({
    prompt: z.string().max(2000).optional().default(''),
  });

  const reportSchema = z.object({
    targetType: z.enum(['item', 'user', 'message']),
    targetId: z.string().min(1),
    reason: z.string().min(2).max(2000),
    severity: z.enum(['low', 'medium', 'high']).optional().default('medium'),
  });

  const strategyStatusSchema = z.object({
    status: z.enum(['active', 'candidate', 'shadow', 'retired']),
  });

  const moderationResolveSchema = z.object({
    status: z.enum(['resolved', 'dismissed']),
    resolutionNotes: z.string().max(2000).optional().default(''),
  });

  const app = root
    // Health
    .get('/api/health', (c) => {
      const envName = ports.environment ?? (ports.isDev ? 'development' : 'production');
      return c.json({
        ok: true,
        environment: envName,
        gitSha: ports.gitSha ?? null,
        aiProvider: ports.ai.providerName,
        googleOAuthEnabled: Boolean(
          ports.googleClientId?.trim() && ports.googleClientSecret?.trim()
        ),
        demoLoginEnabled: envName !== 'production',
        emailDeliveryConfigured: Boolean(ports.emailDeliveryConfigured),
        ts: new Date().toISOString(),
      });
    })

    // Profile & Me
    .get('/api/me', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      return c.json({ user: await serializeUserProfile(me) });
    })
    .patch('/api/me', zValidator('json', updateMeSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const body = c.req.valid('json');
      const nextPrefs = body.preferences
        ? { ...DEFAULT_USER_PREFERENCES, ...(me.preferences ?? {}), ...body.preferences }
        : me.preferences;
      const nextLogistics = body.logisticsPreferences
        ? {
            ...DEFAULT_LOGISTICS_PREFERENCES,
            ...(me.logisticsPreferences ?? {}),
            ...body.logisticsPreferences,
          }
        : me.logisticsPreferences;

      const [updated] = await db
        .update(user)
        .set({
          ...(body.name !== undefined ? { name: body.name.trim() } : {}),
          ...(body.bio !== undefined ? { bio: body.bio.trim() } : {}),
          ...(body.privacy !== undefined ? { privacy: body.privacy } : {}),
          ...(body.preferredMatcherStrategy !== undefined
            ? { preferredMatcherStrategy: body.preferredMatcherStrategy }
            : {}),
          preferences: nextPrefs,
          logisticsPreferences: nextLogistics,
          updatedAt: new Date(),
        })
        .where(eq(user.id, me.id))
        .returning();

      return c.json({ user: await serializeUserProfile(updated) });
    })
    .post('/api/me/verify-dev', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const envName = ports.environment ?? (ports.isDev ? 'development' : 'production');
      if (envName === 'production' && ports.emailDeliveryConfigured) {
        if (ports.sendEmail) {
          await auth.api.sendVerificationEmail({
            body: { email: me.email, callbackURL: ports.baseUrl ?? '/' },
            headers: c.req.raw.headers,
          });
          return c.json({
            ok: true,
            verificationEmailSent: true,
            emailVerified: me.emailVerified,
          });
        }
        return c.json({ error: 'Email verification requires the link sent to your inbox' }, 403);
      }
      const [updated] = await db
        .update(user)
        .set({ emailVerified: true, updatedAt: new Date() })
        .where(eq(user.id, me.id))
        .returning();
      return c.json({
        ok: true,
        emailVerified: true,
        user: await serializeUserProfile(updated),
      });
    })
    .get('/api/me/locations', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const locations = await db
        .select()
        .from(userLocations)
        .where(eq(userLocations.userId, me.id))
        .orderBy(desc(userLocations.isDefault), desc(userLocations.createdAt));
      return c.json({
        locations: locations.map((l) => ({ ...l, createdAt: toIsoString(l.createdAt)! })),
      });
    })
    .post('/api/me/locations', zValidator('json', createLocationSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const body = c.req.valid('json');
      if (body.isDefault) {
        await db
          .update(userLocations)
          .set({ isDefault: false })
          .where(eq(userLocations.userId, me.id));
      }
      const [inserted] = await db
        .insert(userLocations)
        .values({
          userId: me.id,
          label: body.label.trim(),
          lat: body.lat ?? null,
          lng: body.lng ?? null,
          displayArea: body.displayArea.trim(),
          isDefault: body.isDefault,
        })
        .returning();
      return c.json(
        { location: { ...inserted, createdAt: toIsoString(inserted.createdAt)! } },
        201
      );
    })
    .patch('/api/me/locations/:id', zValidator('json', updateLocationSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const id = c.req.param('id');
      const body = c.req.valid('json');
      const [existing] = await db
        .select()
        .from(userLocations)
        .where(and(eq(userLocations.id, id), eq(userLocations.userId, me.id)))
        .limit(1);
      if (!existing) return c.json({ error: 'Location not found' }, 404);

      if (body.isDefault) {
        await db
          .update(userLocations)
          .set({ isDefault: false })
          .where(eq(userLocations.userId, me.id));
      }

      const [updated] = await db
        .update(userLocations)
        .set({
          ...(body.label !== undefined ? { label: body.label.trim() } : {}),
          ...(body.displayArea !== undefined ? { displayArea: body.displayArea.trim() } : {}),
          ...(body.lat !== undefined ? { lat: body.lat ?? null } : {}),
          ...(body.lng !== undefined ? { lng: body.lng ?? null } : {}),
          ...(body.isDefault !== undefined ? { isDefault: body.isDefault } : {}),
        })
        .where(and(eq(userLocations.id, id), eq(userLocations.userId, me.id)))
        .returning();

      return c.json({ location: { ...updated, createdAt: toIsoString(updated.createdAt)! } });
    })
    .delete('/api/me/locations/:id', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const id = c.req.param('id');
      await db
        .delete(userLocations)
        .where(and(eq(userLocations.id, id), eq(userLocations.userId, me.id)));
      return c.json({ ok: true });
    })
    .get('/api/me/blocks', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const rows = await db
        .select({
          id: userBlocks.id,
          blockerUserId: userBlocks.blockerUserId,
          blockedUserId: userBlocks.blockedUserId,
          reason: userBlocks.reason,
          createdAt: userBlocks.createdAt,
          blockedUserName: user.name,
        })
        .from(userBlocks)
        .leftJoin(user, eq(userBlocks.blockedUserId, user.id))
        .where(eq(userBlocks.blockerUserId, me.id))
        .orderBy(desc(userBlocks.createdAt));

      return c.json({
        blocks: rows.map((b) => ({
          ...b,
          blockedUserName: b.blockedUserName ?? 'User',
          createdAt: toIsoString(b.createdAt)!,
        })),
      });
    })
    .post('/api/me/blocks', zValidator('json', createBlockSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const body = c.req.valid('json');
      if (body.blockedUserId === me.id) {
        return c.json({ error: 'You cannot block yourself' }, 400);
      }
      const [inserted] = await db
        .insert(userBlocks)
        .values({
          blockerUserId: me.id,
          blockedUserId: body.blockedUserId,
          reason: body.reason.trim(),
        })
        .onConflictDoUpdate({
          target: [userBlocks.blockerUserId, userBlocks.blockedUserId],
          set: { reason: body.reason.trim() },
        })
        .returning();

      return c.json(
        { block: { ...inserted, createdAt: toIsoString(inserted.createdAt)! } },
        201
      );
    })
    .delete('/api/me/blocks/:blockedUserId', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const blockedUserId = c.req.param('blockedUserId');
      await db
        .delete(userBlocks)
        .where(
          and(
            eq(userBlocks.blockerUserId, me.id),
            eq(userBlocks.blockedUserId, blockedUserId)
          )
        );
      return c.json({ ok: true });
    })

    // Public Trader Profile (privacy- and block-aware)
    .get('/api/users/:id', async (c) => {
      const targetId = c.req.param('id');
      const [target] = await db
        .select({
          id: user.id,
          name: user.name,
          image: user.image,
          bio: user.bio,
          privacy: user.privacy,
          ratingAvg: user.ratingAvg,
          ratingsCount: user.ratingsCount,
          tradesCompleted: user.tradesCompleted,
        })
        .from(user)
        .where(eq(user.id, targetId))
        .limit(1);

      if (!target) {
        return c.json({ error: 'Trader not found' }, 404);
      }

      const me = await getSessionUser(c);
      if (me && me.id !== target.id) {
        const [blocked] = await db
          .select({ id: userBlocks.id })
          .from(userBlocks)
          .where(
            or(
              and(
                eq(userBlocks.blockerUserId, me.id),
                eq(userBlocks.blockedUserId, target.id)
              ),
              and(
                eq(userBlocks.blockerUserId, target.id),
                eq(userBlocks.blockedUserId, me.id)
              )
            )
          )
          .limit(1);
        if (blocked) {
          return c.json({ error: 'Trader not found' }, 404);
        }
      }

      const traderItems = await db
        .select({
          intent: items.intent,
          displayArea: items.displayArea,
          locations: items.locations,
        })
        .from(items)
        .where(and(eq(items.ownerId, target.id), eq(items.status, 'available')));

      let offerTrade = 0;
      let want = 0;
      let offerGift = 0;
      const areaSet = new Set<string>();

      for (const row of traderItems) {
        if (row.intent === 'offer_trade') offerTrade += 1;
        else if (row.intent === 'want') want += 1;
        else if (row.intent === 'offer_gift') offerGift += 1;

        const locs = parseJsonField<ItemLocationEntry[]>(row.locations, []);
        for (const loc of locs) {
          const area = loc?.displayArea?.trim();
          if (area) areaSet.add(area);
        }
        const primaryArea = row.displayArea?.trim();
        if (primaryArea) areaSet.add(primaryArea);
      }

      const canSeeBio =
        me?.id === target.id ||
        target.privacy === 'public' ||
        (target.privacy === 'members_only' && Boolean(me));

      return c.json({
        trader: {
          id: target.id,
          name: target.name,
          image: target.image ?? null,
          bio: canSeeBio ? target.bio : '',
          privacy: target.privacy,
          ratingAvg: Number(target.ratingAvg ?? 0),
          ratingsCount: Number(target.ratingsCount ?? 0),
          tradesCompleted: Number(target.tradesCompleted ?? 0),
          areas: Array.from(areaSet).slice(0, 3),
          listingCounts: {
            total: traderItems.length,
            offerTrade,
            want,
            offerGift,
          },
        },
      });
    })

    // Items Catalog
    .get('/api/items', zValidator('query', itemsQuerySchema), async (c) => {
      const query = c.req.valid('query');
      const me = await getSessionUser(c);

      let refLat = query.lat ?? null;
      let refLng = query.lng ?? null;
      if ((refLat === null || refLng === null) && me && (query.sort === 'closest' || query.maxDistanceKm !== undefined)) {
        const [defaultLoc] = await db
          .select({ lat: userLocations.lat, lng: userLocations.lng })
          .from(userLocations)
          .where(
            and(
              eq(userLocations.userId, me.id),
              isNotNull(userLocations.lat),
              isNotNull(userLocations.lng)
            )
          )
          .orderBy(desc(userLocations.isDefault))
          .limit(1);
        if (defaultLoc) {
          refLat = defaultLoc.lat;
          refLng = defaultLoc.lng;
        }
      }

      const params: unknown[] = [];
      const addParam = (val: unknown): string => {
        params.push(val);
        return `$${params.length}`;
      };

      const whereClauses: string[] = [];
      const targetStatus =
        query.status ?? (query.ownerId && me?.id === query.ownerId ? undefined : 'available');
      if (targetStatus) {
        whereClauses.push(`i.status = ${addParam(targetStatus)}`);
      }
      if (query.ownerId) {
        whereClauses.push(`i.owner_id = ${addParam(query.ownerId)}`);
      }
      if (query.intent) {
        whereClauses.push(`i.intent = ${addParam(query.intent)}`);
      }
      if (query.category) {
        whereClauses.push(`lower(i.category) = lower(${addParam(query.category.trim())})`);
      }
      if (query.itemKind) {
        whereClauses.push(`i.item_kind = ${addParam(query.itemKind)}`);
      }
      if (query.condition) {
        whereClauses.push(`i.condition = ${addParam(query.condition)}`);
      }
      if (query.valueTier !== undefined) {
        whereClauses.push(`i.estimated_value_tier = ${addParam(query.valueTier)}`);
      }
      const delivery = query.deliveryMethod ?? query.delivery;
      if (delivery) {
        whereClauses.push(`jsonb_exists(i.delivery_methods, ${addParam(delivery)})`);
      }

      const hasImagesSql =
        "(jsonb_typeof(i.image_urls) = 'array' AND jsonb_array_length(i.image_urls) > 0)";
      if (query.hasImages === true) {
        whereClauses.push(hasImagesSql);
      } else if (query.hasImages === false) {
        whereClauses.push(`NOT ${hasImagesSql}`);
      }

      if (me) {
        const viewerParam = addParam(me.id);
        whereClauses.push(
          `NOT EXISTS (
            SELECT 1 FROM user_blocks ub
            WHERE (ub.blocker_user_id = ${viewerParam} AND ub.blocked_user_id = i.owner_id)
               OR (ub.blocker_user_id = i.owner_id AND ub.blocked_user_id = ${viewerParam})
          )`
        );
      }

      let distanceExpr = 'NULL::double precision';
      if (refLat !== null && refLng !== null) {
        const latP = addParam(refLat);
        const lngP = addParam(refLng);
        distanceExpr = `LEAST(
          CASE WHEN i.lat IS NOT NULL AND i.lng IS NOT NULL
            THEN earth_distance(ll_to_earth(i.lat, i.lng), ll_to_earth(${latP}, ${lngP})) / 1000.0
            ELSE NULL::double precision END,
          (SELECT MIN(
            earth_distance(
              ll_to_earth((loc->>'lat')::double precision, (loc->>'lng')::double precision),
              ll_to_earth(${latP}, ${lngP})
            ) / 1000.0
          )
          FROM jsonb_array_elements(coalesce(i.locations, '[]'::jsonb)) AS loc
          WHERE nullif(loc->>'lat', '') IS NOT NULL AND nullif(loc->>'lng', '') IS NOT NULL)
        )`;

        if (query.maxDistanceKm !== undefined) {
          const maxKmP = addParam(query.maxDistanceKm);
          whereClauses.push(
            `(i.item_kind IN ('digital', 'service') OR ((${distanceExpr}) IS NOT NULL AND (${distanceExpr}) <= ${maxKmP}))`
          );
        }
      }

      let rankExpr = '0::double precision';
      if (query.q && query.q.trim().length > 0) {
        const qTrim = query.q.trim();
        const qP = addParam(qTrim);
        const likeP = addParam(`%${qTrim}%`);
        whereClauses.push(
          `(i.search_tsv @@ websearch_to_tsquery('english', ${qP})
            OR i.name ILIKE ${likeP}
            OR i.category ILIKE ${likeP}
            OR i.description ILIKE ${likeP}
            OR coalesce(i.desired_summary, '') ILIKE ${likeP})`
        );
        rankExpr = `(ts_rank_cd(i.search_tsv, websearch_to_tsquery('english', ${qP})) + similarity(i.name, ${qP}))`;
      }

      const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

      let orderBySql = 'i.created_at DESC';
      if (query.sort === 'closest' && refLat !== null && refLng !== null) {
        orderBySql = 'distance_km ASC NULLS LAST, i.created_at DESC';
      } else if (query.sort === 'rating' || query.sort === 'highest_rated') {
        orderBySql = 'u.rating_avg DESC, u.trades_completed DESC, i.created_at DESC';
      } else if (query.sort === 'best_match' && query.q && query.q.trim().length > 0) {
        orderBySql = 'text_rank DESC, i.created_at DESC';
      }
      if (query.photosFirst === true) {
        orderBySql = `(CASE WHEN ${hasImagesSql} THEN 1 ELSE 0 END) DESC, ${orderBySql}`;
      }

      const offset = (query.page - 1) * query.limit;
      const limitP = addParam(query.limit);
      const offsetP = addParam(offset);

      interface ItemRawRow extends Record<string, unknown> {
        id: string;
        owner_id: string;
        owner_name: string;
        owner_rating_avg: number;
        owner_trades_completed: number;
        intent: ItemIntent;
        item_kind: ItemKind;
        flexibility: Flexibility;
        condition: ItemCondition;
        status: (typeof ITEM_STATUSES)[number];
        category: string;
        name: string;
        description: string;
        image_urls: unknown;
        specifications: unknown;
        estimated_value_tier: number;
        location_id: string | null;
        lat: number | null;
        lng: number | null;
        display_area: string | null;
        locations: unknown;
        delivery_methods: unknown;
        available_from: Date | string | null;
        available_until: Date | string | null;
        fixed_date: Date | string | null;
        logistics_notes: string | null;
        desired_categories: unknown;
        desired_summary: string | null;
        linked_offer_id: string | null;
        created_at: Date | string;
        updated_at: Date | string;
        distance_km: number | null;
        total_count: number | string;
      }

      const rows = await ports.db.rawQuery<ItemRawRow>(
        `SELECT
           i.id, i.owner_id, i.intent, i.item_kind, i.flexibility, i.condition, i.status,
           i.category, i.name, i.description, i.image_urls, i.specifications,
           i.estimated_value_tier, i.location_id, i.lat, i.lng, i.display_area, i.locations,
           i.delivery_methods, i.available_from, i.available_until, i.fixed_date,
           i.logistics_notes, i.desired_categories, i.desired_summary, i.linked_offer_id,
           i.created_at, i.updated_at,
           u.name AS owner_name,
           u.rating_avg AS owner_rating_avg,
           u.trades_completed AS owner_trades_completed,
           ${distanceExpr} AS distance_km,
           ${rankExpr} AS text_rank,
           COUNT(*) OVER() AS total_count
         FROM items i
         INNER JOIN "user" u ON u.id = i.owner_id
         ${whereSql}
         ORDER BY ${orderBySql}
         LIMIT ${limitP} OFFSET ${offsetP}`,
        params
      );

      const total = rows.length > 0 ? Number(rows[0].total_count ?? 0) : 0;
      const mapped = rows.map((r) => ({
        id: r.id,
        ownerId: r.owner_id,
        ownerName: r.owner_name,
        ownerRatingAvg: Number(r.owner_rating_avg ?? 0),
        ownerTradesCompleted: Number(r.owner_trades_completed ?? 0),
        intent: r.intent,
        itemKind: r.item_kind,
        flexibility: r.flexibility,
        condition: r.condition,
        status: r.status,
        category: r.category,
        name: r.name,
        description: r.description,
        imageUrls: parseJsonField<string[]>(r.image_urls, []),
        specifications: parseJsonField<Record<string, string>>(r.specifications, {}),
        estimatedValueTier: Number(r.estimated_value_tier ?? 3),
        locationId: r.location_id,
        lat: r.lat !== null ? Number(r.lat) : null,
        lng: r.lng !== null ? Number(r.lng) : null,
        displayArea: r.display_area,
        locations: normalizeSerializedLocations(r.locations, {
          locationId: r.location_id,
          lat: r.lat !== null ? Number(r.lat) : null,
          lng: r.lng !== null ? Number(r.lng) : null,
          displayArea: r.display_area,
        }),
        deliveryMethods: parseJsonField<DeliveryMethod[]>(r.delivery_methods, ['public_meetup']),
        availableFrom: toIsoString(r.available_from),
        availableUntil: toIsoString(r.available_until),
        fixedDate: toIsoString(r.fixed_date),
        logisticsNotes: r.logistics_notes,
        desiredCategories: parseJsonField<string[]>(r.desired_categories, []),
        desiredSummary: r.desired_summary,
        linkedOfferId: r.linked_offer_id,
        distanceKm: r.distance_km !== null ? Number(Number(r.distance_km).toFixed(2)) : null,
        createdAt: toIsoString(r.created_at)!,
        updatedAt: toIsoString(r.updated_at)!,
      }));

      return c.json({
        items: mapped,
        total,
        page: query.page,
        limit: query.limit,
        hasMore: offset + mapped.length < total,
      });
    })
    .post('/api/items/bulk-locations', zValidator('json', bulkLocationsSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const body = c.req.valid('json');

      const uniqueIds = Array.from(new Set(body.itemIds));
      const rows = await db.select().from(items).where(inArray(items.id, uniqueIds));
      const rowMap = new Map(rows.map((r) => [r.id, r]));

      for (const id of uniqueIds) {
        const found = rowMap.get(id);
        if (!found) return c.json({ error: `Item ${id} not found` }, 404);
        if (found.ownerId !== me.id && me.role !== 'admin') {
          return c.json({ error: 'Forbidden' }, 403);
        }
      }

      const ownerInfo = {
        name: me.name,
        ratingAvg: me.ratingAvg,
        tradesCompleted: me.tradesCompleted,
      };
      const updatedSerialized = [];

      for (const id of uniqueIds) {
        const existing = rowMap.get(id)!;
        const resolvedIncoming = await resolveItemLocations(db, existing.ownerId, {
          locations: body.locations,
        });

        let finalResolved = resolvedIncoming;
        if (body.mode === 'add') {
          const existingList = normalizeSerializedLocations(existing.locations, {
            locationId: existing.locationId,
            lat: existing.lat,
            lng: existing.lng,
            displayArea: existing.displayArea,
          });
          finalResolved = await resolveItemLocations(db, existing.ownerId, {
            locations: [...existingList, ...resolvedIncoming.locations],
          });
        }

        const [updated] = await db
          .update(items)
          .set({
            locationId: finalResolved.locationId,
            lat: finalResolved.lat,
            lng: finalResolved.lng,
            displayArea: finalResolved.displayArea,
            locations: finalResolved.locations,
            updatedAt: new Date(),
          })
          .where(eq(items.id, existing.id))
          .returning();

        await db
          .update(items)
          .set({
            locationId: finalResolved.locationId,
            lat: finalResolved.lat,
            lng: finalResolved.lng,
            displayArea: finalResolved.displayArea,
            locations: finalResolved.locations,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(items.linkedOfferId, existing.id),
              eq(items.ownerId, existing.ownerId),
              eq(items.status, 'available')
            )
          );

        await ports.jobs.enqueue('materialize_edges', { itemId: updated.id });
        updatedSerialized.push(serializeItemRow(updated, ownerInfo));
      }

      ports.jobs.kick();
      return c.json({
        updatedCount: updatedSerialized.length,
        items: updatedSerialized,
      });
    })
    .get('/api/items/:id', async (c) => {
      const id = c.req.param('id');
      const [row] = await db
        .select({
          item: items,
          ownerName: user.name,
          ownerRatingAvg: user.ratingAvg,
          ownerTradesCompleted: user.tradesCompleted,
        })
        .from(items)
        .innerJoin(user, eq(items.ownerId, user.id))
        .where(eq(items.id, id))
        .limit(1);

      if (!row) return c.json({ error: 'Item not found' }, 404);

      const linkedWants = await db
        .select()
        .from(items)
        .where(eq(items.linkedOfferId, id));

      const ownerInfo = {
        name: row.ownerName,
        ratingAvg: row.ownerRatingAvg,
        tradesCompleted: row.ownerTradesCompleted,
      };

      return c.json({
        item: serializeItemRow(row.item, ownerInfo, {
          linkedReturnWants: linkedWants.map((w) => serializeItemRow(w, ownerInfo)),
        }),
      });
    })
    .post('/api/items', zValidator('json', createItemSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const body = c.req.valid('json');
      try {
        const { item, spawnedWants } = await createItemWithReturnWants(ports, me.id, body);
        const ownerInfo = {
          name: me.name,
          ratingAvg: me.ratingAvg,
          tradesCompleted: me.tradesCompleted,
        };
        return c.json(
          {
            item: serializeItemRow(item, ownerInfo),
            createdReturnWants: spawnedWants.map((w) => serializeItemRow(w, ownerInfo)),
          },
          201
        );
      } catch (err) {
        return c.json(
          { error: err instanceof Error ? err.message : 'Invalid item payload' },
          400
        );
      }
    })
    .patch('/api/items/:id', zValidator('json', patchItemSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const id = c.req.param('id');
      const patch = c.req.valid('json');

      const [existing] = await db.select().from(items).where(eq(items.id, id)).limit(1);
      if (!existing) return c.json({ error: 'Item not found' }, 404);
      if (existing.ownerId !== me.id && me.role !== 'admin') {
        return c.json({ error: 'Forbidden' }, 403);
      }
      if (existing.status === 'pending' && patch.status !== undefined && patch.status !== 'pending') {
        return c.json({ error: 'Cannot change status of an item locked in an accepted trade' }, 409);
      }

      const nextAvailableFrom =
        patch.availableFrom !== undefined
          ? patch.availableFrom
            ? new Date(patch.availableFrom)
            : null
          : existing.availableFrom;
      const nextAvailableUntil =
        patch.availableUntil !== undefined
          ? patch.availableUntil
            ? new Date(patch.availableUntil)
            : null
          : existing.availableUntil;
      if (
        nextAvailableFrom &&
        nextAvailableUntil &&
        nextAvailableFrom.getTime() > nextAvailableUntil.getTime()
      ) {
        return c.json({ error: 'availableFrom must be before or equal to availableUntil' }, 400);
      }

      const nextIntent = patch.intent ?? existing.intent;
      const nextItemKind = patch.itemKind ?? existing.itemKind;
      const nextFlexibility = nextIntent === 'offer_gift' ? 'any' : (patch.flexibility ?? existing.flexibility);
      const nextName = patch.name?.trim() ?? existing.name;
      const nextCategory = patch.category?.trim() ?? existing.category;
      const nextDescription = patch.description?.trim() ?? existing.description;
      const nextSpecs = patch.specifications ?? existing.specifications;
      const nextCondition =
        nextItemKind !== 'physical' && patch.itemKind !== undefined && patch.condition === undefined
          ? 'not_applicable'
          : (patch.condition ?? existing.condition);
      const nextDesiredSummary =
        nextIntent === 'offer_gift'
          ? null
          : patch.desiredSummary !== undefined
            ? patch.desiredSummary
            : existing.desiredSummary;
      const nextDesiredCategories =
        nextIntent === 'offer_gift'
          ? []
          : patch.desiredCategories !== undefined
            ? patch.desiredCategories
            : existing.desiredCategories;

      const textChanged =
        patch.name !== undefined ||
        patch.category !== undefined ||
        patch.description !== undefined ||
        patch.specifications !== undefined ||
        patch.condition !== undefined ||
        patch.intent !== undefined ||
        patch.desiredSummary !== undefined ||
        patch.desiredCategories !== undefined;

      let nextEmbedding = existing.embedding;
      let nextDesiredEmbedding = existing.desiredEmbedding;
      if (textChanged) {
        const embText = buildItemEmbeddingText({
          name: nextName,
          category: nextCategory,
          description: nextDescription,
          specifications: nextSpecs,
          condition: nextCondition,
        });
        const vecs = await ports.ai.embed([embText]).catch(() => []);
        nextEmbedding =
          Array.isArray(vecs[0]) && vecs[0].length === 384
            ? vecs[0]
            : embedTextDeterministic(embText);

        const desiredText = [nextDesiredSummary ?? '', ...(nextDesiredCategories ?? [])]
          .map((s) => s.trim())
          .filter(Boolean)
          .join(' | ');
        if (desiredText) {
          const dVecs = await ports.ai.embed([desiredText]).catch(() => []);
          nextDesiredEmbedding =
            Array.isArray(dVecs[0]) && dVecs[0].length === 384
              ? dVecs[0]
              : embedTextDeterministic(desiredText);
        } else if (nextIntent === 'offer_gift') {
          nextDesiredEmbedding = null;
        }
      }

      const locationFieldsTouched =
        patch.locations !== undefined ||
        patch.locationId !== undefined ||
        patch.lat !== undefined ||
        patch.lng !== undefined ||
        patch.displayArea !== undefined;

      const resolvedLocs = locationFieldsTouched
        ? await resolveItemLocations(db, existing.ownerId, {
            locations: patch.locations,
            locationId: patch.locationId !== undefined ? patch.locationId : existing.locationId,
            lat: patch.lat !== undefined ? patch.lat : existing.lat,
            lng: patch.lng !== undefined ? patch.lng : existing.lng,
            displayArea: patch.displayArea !== undefined ? patch.displayArea : existing.displayArea,
          })
        : null;

      const [updated] = await db
        .update(items)
        .set({
          intent: nextIntent,
          itemKind: nextItemKind,
          flexibility: nextFlexibility,
          condition: nextCondition,
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          category: nextCategory,
          name: nextName,
          description: nextDescription,
          ...(patch.imageUrls !== undefined ? { imageUrls: patch.imageUrls } : {}),
          specifications: nextSpecs,
          ...(patch.estimatedValueTier !== undefined
            ? { estimatedValueTier: patch.estimatedValueTier }
            : {}),
          ...(resolvedLocs
            ? {
                locationId: resolvedLocs.locationId,
                lat: resolvedLocs.lat,
                lng: resolvedLocs.lng,
                displayArea: resolvedLocs.displayArea,
                locations: resolvedLocs.locations,
              }
            : {}),
          ...(patch.deliveryMethods !== undefined
            ? { deliveryMethods: patch.deliveryMethods }
            : {}),
          ...(patch.availableFrom !== undefined ? { availableFrom: nextAvailableFrom } : {}),
          ...(patch.availableUntil !== undefined ? { availableUntil: nextAvailableUntil } : {}),
          ...(patch.fixedDate !== undefined
            ? { fixedDate: patch.fixedDate ? new Date(patch.fixedDate) : null }
            : {}),
          ...(patch.logisticsNotes !== undefined
            ? { logisticsNotes: patch.logisticsNotes }
            : {}),
          desiredCategories: nextDesiredCategories,
          desiredSummary: nextDesiredSummary,
          embedding: nextEmbedding,
          desiredEmbedding: nextDesiredEmbedding,
          updatedAt: new Date(),
        })
        .where(eq(items.id, id))
        .returning();

      if (resolvedLocs) {
        await db
          .update(items)
          .set({
            locationId: resolvedLocs.locationId,
            lat: resolvedLocs.lat,
            lng: resolvedLocs.lng,
            displayArea: resolvedLocs.displayArea,
            locations: resolvedLocs.locations,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(items.linkedOfferId, existing.id),
              eq(items.ownerId, existing.ownerId),
              eq(items.status, 'available')
            )
          );
      }

      await ports.jobs.enqueue('materialize_edges', { itemId: updated.id });
      ports.jobs.kick();

      return c.json({
        item: serializeItemRow(updated, {
          name: me.name,
          ratingAvg: me.ratingAvg,
          tradesCompleted: me.tradesCompleted,
        }),
      });
    })
    .delete('/api/items/:id', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const id = c.req.param('id');
      const [existing] = await db.select().from(items).where(eq(items.id, id)).limit(1);
      if (!existing) return c.json({ error: 'Item not found' }, 404);
      if (existing.ownerId !== me.id && me.role !== 'admin') {
        return c.json({ error: 'Forbidden' }, 403);
      }
      if (existing.status === 'pending') {
        return c.json({ error: 'Cannot delete an item locked in an accepted trade' }, 409);
      }
      await db.delete(items).where(eq(items.id, id));
      return c.json({ ok: true });
    })

    // Quick-List
    .post('/api/quick-list/parse', zValidator('json', quickListParseSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const body = c.req.valid('json');
      const currentDrafts = (body.currentDrafts ?? []).map((d) =>
        normalizeQuickListDraft(d as unknown as Record<string, unknown>, '')
      );

      if (ports.ai.isAvailable()) {
        const visionImages: MultimodalImageInput[] = [];
        if (body.images?.length && ports.storage.get) {
          for (const att of body.images) {
            const key = extractUploadKeyFromAttachment(att);
            if (!key) continue;
            try {
              const obj = await ports.storage.get(key);
              if (!obj || obj.data.byteLength === 0 || obj.data.byteLength > MAX_VISION_BYTES) {
                continue;
              }
              visionImages.push({
                mimeType: att.mimeType || obj.contentType || 'image/png',
                base64: uint8ArrayToBase64(obj.data),
                name: att.name,
              });
            } catch {
              // Skip unreadable attachment gracefully
            }
          }
        }

        const aiRes = await ports.ai.completeJSON<RawQuickListAiResponse>({
          tier: 'fast',
          system: QUICK_LIST_SYSTEM_PROMPT,
          prompt: buildQuickListUserPrompt({
            text: body.text,
            history: (body.history ?? []).slice(-10),
            currentDrafts,
            images: body.images,
            projectName: body.projectName,
            projectVisibility: body.projectVisibility,
          }),
          jsonSchema: QUICK_LIST_JSON_SCHEMA,
          maxOutputTokens: 1600,
          ...(visionImages.length > 0 ? { images: visionImages } : {}),
        });
        const reconciled = reconcileQuickListResult(currentDrafts, aiRes, body.text, body.images);
        if (reconciled) {
          return c.json(reconciled);
        }
      }

      return c.json(
        parseOrRefineQuickListHeuristic(body.text, currentDrafts, {
          projectName: body.projectName,
          projectVisibility: body.projectVisibility,
          attachedImages: body.images,
        })
      );
    })
    .post('/api/quick-list/commit', zValidator('json', quickListCommitSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const body = c.req.valid('json');

      const existingIds = Array.from(
        new Set(
          body.items
            .map((d) => d.existingItemId?.trim())
            .filter((id): id is string => Boolean(id))
        )
      );
      const existingRowsMap = new Map<string, typeof items.$inferSelect>();
      if (existingIds.length > 0) {
        const rows = await db.select().from(items).where(inArray(items.id, existingIds));
        for (const r of rows) existingRowsMap.set(r.id, r);
        for (const id of existingIds) {
          const found = existingRowsMap.get(id);
          if (!found) {
            return c.json({ error: `Existing item ${id} not found` }, 404);
          }
          if (found.ownerId !== me.id && me.role !== 'admin') {
            return c.json({ error: 'Forbidden: cannot edit another user listing' }, 403);
          }
        }
      }

      const [defaultLoc] = await db
        .select()
        .from(userLocations)
        .where(eq(userLocations.userId, me.id))
        .orderBy(desc(userLocations.isDefault))
        .limit(1);

      const prepared = [];
      for (const rawDraft of body.items) {
        const draft = normalizeQuickListDraft(rawDraft as unknown as Record<string, unknown>, '');
        const existing = draft.existingItemId ? existingRowsMap.get(draft.existingItemId) : undefined;
        const input: CreateItemInput = {
          intent: draft.intent,
          itemKind: draft.itemKind,
          flexibility: draft.flexibility,
          condition: draft.condition,
          category: draft.category,
          name: draft.name,
          description: draft.description,
          imageUrls:
            rawDraft.imageUrls !== undefined ? rawDraft.imageUrls : (existing?.imageUrls ?? []),
          specifications: draft.specifications,
          estimatedValueTier: draft.estimatedValueTier,
          locationId: existing ? existing.locationId : (defaultLoc?.id ?? null),
          lat: existing ? existing.lat : (defaultLoc?.lat ?? null),
          lng: existing ? existing.lng : (defaultLoc?.lng ?? null),
          displayArea: existing ? existing.displayArea : (defaultLoc?.displayArea ?? null),
          ...(rawDraft.locations !== undefined
            ? { locations: rawDraft.locations }
            : existing && existing.locations?.length
              ? { locations: existing.locations }
              : {}),
          deliveryMethods: draft.deliveryMethods,
          desiredCategories: draft.desiredCategories,
          desiredSummary: draft.desiredSummary ?? null,
          returnWants: draft.returnWants.map((w) => ({
            name: w.name,
            category: w.category,
            description: w.description,
            flexibility: w.flexibility ?? 'category',
            estimatedValueTier: w.estimatedValueTier,
          })),
          projectId: null,
        };
        try {
          const { normalized } = validateAndNormalizeItemInput(input);
          prepared.push({ existing, input: normalized });
        } catch (err) {
          return c.json(
            { error: err instanceof Error ? err.message : 'Invalid Quick-List item payload' },
            400
          );
        }
      }

      let createdProject: (typeof projects.$inferSelect) | null = null;
      if (body.saveAsProject) {
        const [proj] = await db
          .insert(projects)
          .values({
            ownerId: me.id,
            name: body.projectName?.trim() || 'Quick-List Bundle',
            description: 'Created from BarterVerse Quick-List',
            visibility: body.projectVisibility,
          })
          .returning();
        await db.insert(projectMembers).values({
          projectId: proj.id,
          userId: me.id,
          role: 'owner',
        });
        createdProject = proj;
      }

      const ownerInfo = {
        name: me.name,
        ratingAvg: me.ratingAvg,
        tradesCompleted: me.tradesCompleted,
      };
      const createdItems = [];
      const updatedItems = [];

      for (const entry of prepared) {
        if (!entry.existing) {
          const { item } = await createItemWithReturnWants(ports, me.id, {
            ...entry.input,
            projectId: createdProject?.id ?? null,
          });
          createdItems.push(serializeItemRow(item, ownerInfo));
          continue;
        }

        const existing = entry.existing;
        const normalized = entry.input;
        const resolvedExistingLocs =
          normalized.locations !== undefined
            ? await resolveItemLocations(db, existing.ownerId, {
                locations: normalized.locations,
              })
            : null;
        const embText = buildItemEmbeddingText({
          name: normalized.name,
          category: normalized.category,
          description: normalized.description,
          specifications: normalized.specifications,
          condition: normalized.condition,
        });
        const vecs = await ports.ai.embed([embText]).catch(() => []);
        const nextEmbedding =
          Array.isArray(vecs[0]) && vecs[0].length === 384
            ? vecs[0]
            : embedTextDeterministic(embText);

        let nextDesiredEmbedding: number[] | null = null;
        if (
          normalized.intent === 'offer_trade' &&
          (normalized.desiredSummary ||
            normalized.desiredCategories.length > 0 ||
            normalized.returnWants.length > 0)
        ) {
          const desiredParts = [
            normalized.desiredSummary ?? '',
            normalized.desiredCategories.join(' '),
            ...normalized.returnWants.map((w) => `${w.name} ${w.category} ${w.description ?? ''}`),
          ]
            .map((s) => s.trim())
            .filter(Boolean);
          if (desiredParts.length > 0) {
            const dVecs = await ports.ai.embed([desiredParts.join(' | ')]).catch(() => []);
            nextDesiredEmbedding =
              Array.isArray(dVecs[0]) && dVecs[0].length === 384
                ? dVecs[0]
                : embedTextDeterministic(desiredParts.join(' | '));
          }
        }

        const [updated] = await db
          .update(items)
          .set({
            intent: normalized.intent,
            itemKind: normalized.itemKind,
            flexibility: normalized.flexibility,
            condition: normalized.condition,
            category: normalized.category,
            name: normalized.name,
            description: normalized.description,
            imageUrls: normalized.imageUrls,
            specifications: normalized.specifications,
            estimatedValueTier: normalized.estimatedValueTier,
            ...(resolvedExistingLocs
              ? {
                  locationId: resolvedExistingLocs.locationId,
                  lat: resolvedExistingLocs.lat,
                  lng: resolvedExistingLocs.lng,
                  displayArea: resolvedExistingLocs.displayArea,
                  locations: resolvedExistingLocs.locations,
                }
              : {}),
            deliveryMethods: normalized.deliveryMethods,
            desiredCategories: normalized.desiredCategories,
            desiredSummary: normalized.desiredSummary ?? null,
            embedding: nextEmbedding,
            desiredEmbedding: nextDesiredEmbedding,
            updatedAt: new Date(),
          })
          .where(eq(items.id, existing.id))
          .returning();

        await ports.jobs.enqueue('materialize_edges', { itemId: updated.id });

        if (normalized.intent === 'offer_trade' && normalized.returnWants.length > 0) {
          const existingWants = await db
            .select({ name: items.name })
            .from(items)
            .where(eq(items.linkedOfferId, existing.id));
          const existingWantNames = new Set(
            existingWants.map((w) => w.name.trim().toLowerCase())
          );

          for (const wantDraft of normalized.returnWants) {
            const wantKey = wantDraft.name.trim().toLowerCase();
            if (existingWantNames.has(wantKey)) continue;
            existingWantNames.add(wantKey);
            const wantText = buildItemEmbeddingText({
              name: wantDraft.name,
              category: wantDraft.category,
              description: wantDraft.description ?? wantDraft.name,
            });
            const wVecs = await ports.ai.embed([wantText]).catch(() => []);
            const wantEmbedding =
              Array.isArray(wVecs[0]) && wVecs[0].length === 384
                ? wVecs[0]
                : embedTextDeterministic(wantText);
            const [spawned] = await db
              .insert(items)
              .values({
                ownerId: me.id,
                intent: 'want',
                itemKind: normalized.itemKind,
                flexibility: wantDraft.flexibility,
                condition: 'not_applicable',
                status: 'available',
                category: wantDraft.category,
                name: wantDraft.name.trim(),
                description: (wantDraft.description ?? `Looking for ${wantDraft.name}`).trim(),
                imageUrls: [],
                specifications: {},
                estimatedValueTier: wantDraft.estimatedValueTier ?? normalized.estimatedValueTier,
                locationId: resolvedExistingLocs ? resolvedExistingLocs.locationId : existing.locationId,
                lat: resolvedExistingLocs ? resolvedExistingLocs.lat : existing.lat,
                lng: resolvedExistingLocs ? resolvedExistingLocs.lng : existing.lng,
                displayArea: resolvedExistingLocs ? resolvedExistingLocs.displayArea : existing.displayArea,
                locations: resolvedExistingLocs
                  ? resolvedExistingLocs.locations
                  : normalizeSerializedLocations(existing.locations, {
                      locationId: existing.locationId,
                      lat: existing.lat,
                      lng: existing.lng,
                      displayArea: existing.displayArea,
                    }),
                deliveryMethods: normalized.deliveryMethods,
                desiredCategories: [],
                desiredSummary: null,
                linkedOfferId: existing.id,
                embedding: wantEmbedding,
                desiredEmbedding: null,
              })
              .returning();
            await ports.jobs.enqueue('materialize_edges', { itemId: spawned.id });
          }
        }

        ports.jobs.kick();

        if (createdProject) {
          await db
            .insert(projectItems)
            .values({
              projectId: createdProject.id,
              itemId: updated.id,
              addedByUserId: me.id,
            })
            .onConflictDoNothing();
        }

        updatedItems.push(serializeItemRow(updated, ownerInfo));
      }

      const totalCount = createdItems.length + updatedItems.length;
      return c.json(
        {
          createdItems,
          updatedItems,
          project: createdProject
            ? {
                ...createdProject,
                ownerName: me.name,
                itemCount: totalCount,
                uniqueOwnerCount: 1,
                createdAt: toIsoString(createdProject.createdAt)!,
                updatedAt: toIsoString(createdProject.updatedAt)!,
              }
            : null,
        },
        createdItems.length > 0 ? 201 : 200
      );
    })

    // Uploads
    .post('/api/uploads', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);

      let bytes: Uint8Array;
      const contentType = c.req.header('content-type') ?? '';
      if (contentType.includes('multipart/form-data')) {
        const form = await c.req.formData();
        const fileEntry = form.get('file');
        if (!fileEntry || typeof fileEntry === 'string') {
          return c.json({ error: 'Missing file field in multipart payload' }, 400);
        }
        if (fileEntry.size > MAX_UPLOAD_BYTES) {
          return c.json({ error: 'File exceeds 5 MB upload limit' }, 413);
        }
        bytes = new Uint8Array(await fileEntry.arrayBuffer());
      } else {
        const buf = await c.req.arrayBuffer();
        if (buf.byteLength > MAX_UPLOAD_BYTES) {
          return c.json({ error: 'File exceeds 5 MB upload limit' }, 413);
        }
        bytes = new Uint8Array(buf);
      }

      if (bytes.byteLength === 0) {
        return c.json({ error: 'Empty upload payload' }, 400);
      }

      const detected = detectImageType(bytes);
      if (!detected) {
        return c.json(
          { error: 'Unsupported file format; only PNG, JPEG, WebP, and GIF images are allowed' },
          400
        );
      }

      const key = `${crypto.randomUUID()}.${detected.ext}`;
      const stored = await ports.storage.put(key, bytes, detected.mime);
      return c.json(stored, 201);
    })
    .get('/api/uploads/:key', async (c) => {
      if (!ports.storage.get) {
        return c.json({ error: 'Direct upload reading is disabled' }, 404);
      }
      const key = c.req.param('key');
      const obj = await ports.storage.get(key);
      if (!obj) return c.json({ error: 'Upload not found' }, 404);
      return new Response(Buffer.from(obj.data), {
        status: 200,
        headers: {
          'Content-Type': obj.contentType,
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
      });
    })

    // Matching & Learning Feedback
    .get('/api/matches/:itemId', zValidator('query', matchQuerySchema), async (c) => {
      const itemId = c.req.param('itemId');
      const query = c.req.valid('query');
      const me = await getSessionUser(c);
      const t0 = Date.now();

      const [itemRow] = await db
        .select({
          item: items,
          ownerName: user.name,
          ownerRatingAvg: user.ratingAvg,
          ownerTradesCompleted: user.tradesCompleted,
        })
        .from(items)
        .innerJoin(user, eq(items.ownerId, user.id))
        .where(eq(items.id, itemId))
        .limit(1);

      if (!itemRow) return c.json({ error: 'Item not found' }, 404);

      const res = await findMatchesForItem(ports, itemId, {
        viewerUserId: me?.id ?? null,
        strategyId: query.strategyId,
        compareWithStrategyId: query.compareStrategyId,
        mode: query.mode,
        limit: query.limit,
        offset: query.offset,
        minScore: query.minScore,
      });

      return c.json({
        queryItem: serializeItemRow(itemRow.item, {
          name: itemRow.ownerName,
          ratingAvg: itemRow.ownerRatingAvg,
          tradesCompleted: itemRow.ownerTradesCompleted,
        }),
        strategyId: res.strategyUsed,
        compareStrategyId: res.compareStrategyId ?? null,
        mode: query.mode ?? 'single',
        matches: res.matches,
        cycles: res.cycles,
        latencyMs: Date.now() - t0,
      });
    })
    .post(
      '/api/matches/:itemId/rerank',
      zValidator('json', z.object({ strategyId: z.string().default('frontier_bundle@v1') })),
      async (c) => {
        const me = await getSessionUser(c);
        if (!me) return c.json({ error: 'Unauthorized' }, 401);
        const itemId = c.req.param('itemId');
        const { strategyId } = c.req.valid('json');
        const t0 = Date.now();

        const [itemRow] = await db
          .select({
            item: items,
            ownerName: user.name,
            ownerRatingAvg: user.ratingAvg,
            ownerTradesCompleted: user.tradesCompleted,
          })
          .from(items)
          .innerJoin(user, eq(items.ownerId, user.id))
          .where(eq(items.id, itemId))
          .limit(1);

        if (!itemRow) return c.json({ error: 'Item not found' }, 404);

        const res = await rerankItemMatches(ports, itemId, me.id, strategyId);
        return c.json({
          queryItem: serializeItemRow(itemRow.item, {
            name: itemRow.ownerName,
            ratingAvg: itemRow.ownerRatingAvg,
            tradesCompleted: itemRow.ownerTradesCompleted,
          }),
          strategyId: res.strategyUsed,
          mode: 'single' as const,
          matches: res.matches,
          cycles: [],
          latencyMs: Date.now() - t0,
        });
      }
    )
    .post('/api/matches/user-override', zValidator('json', userOverrideSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const body = c.req.valid('json');
      const sig: EdgeSignals = body.signals;

      await db
        .insert(userMatchOverrides)
        .values({
          userId: me.id,
          fromItemId: body.fromItemId,
          toItemId: body.toItemId,
          strategyId: body.strategyId,
          pFulfill: sig.p_fulfill,
          pLogistics: sig.p_logistics,
          pFairness: sig.p_fairness,
          pSynergy: sig.p_synergy,
          calibratedScore: sig.calibrated_score,
          dealbreakers: sig.dealbreakers ?? [],
          bundleAdjustment: sig.bundleAdjustment ?? null,
          rationale: sig.rationale ?? null,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [
            userMatchOverrides.userId,
            userMatchOverrides.fromItemId,
            userMatchOverrides.toItemId,
          ],
          set: {
            strategyId: body.strategyId,
            pFulfill: sig.p_fulfill,
            pLogistics: sig.p_logistics,
            pFairness: sig.p_fairness,
            pSynergy: sig.p_synergy,
            calibratedScore: sig.calibrated_score,
            dealbreakers: sig.dealbreakers ?? [],
            bundleAdjustment: sig.bundleAdjustment ?? null,
            rationale: sig.rationale ?? null,
            updatedAt: new Date(),
          },
        });

      return c.json({ ok: true });
    })
    .post('/api/matches/outcomes', zValidator('json', matchOutcomeSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const body = c.req.valid('json');

      const [imp] = await db
        .select()
        .from(matchImpressions)
        .where(eq(matchImpressions.id, body.impressionId))
        .limit(1);
      if (!imp) return c.json({ error: 'Match impression not found' }, 404);

      const rewardWeight = computeOutcomeReward(body.eventType, body.reasonCode);
      await db.insert(matchOutcomes).values({
        impressionId: imp.id,
        actorUserId: me.id,
        eventType: body.eventType,
        reasonCode: body.reasonCode ?? null,
        rewardWeight,
      });

      await updateBanditPosterior(db, imp.strategyId, rewardWeight);
      return c.json({ ok: true, rewardWeight });
    })
    .post('/api/matches/explain', zValidator('json', explainMatchSchema), async (c) => {
      const me = await getSessionUser(c);
      const body = c.req.valid('json');
      const fromItemId = body.fromItemId ?? body.queryItemId;
      const toItemId = body.toItemId ?? body.candidateItemId;

      if (!fromItemId || !toItemId) {
        return c.json({ error: 'Both query/fromItemId and candidate/toItemId are required' }, 400);
      }

      try {
        const explanation = await explainMatch(ports, {
          fromItemId,
          toItemId,
          viewerUserId: me?.id ?? null,
        });
        const negotiationTips: string[] = [];
        if (explanation.dealbreakers.length > 0) {
          negotiationTips.push(`Clarify dealbreaker first: ${explanation.dealbreakers[0]}`);
        } else {
          negotiationTips.push(
            'Confirm condition photos and preferred handoff method before proposing.'
          );
        }
        if (explanation.signals.p_fairness < 0.75) {
          negotiationTips.push(
            'Consider adding a secondary accessory or bundled item to balance value parity.'
          );
        }
        return c.json({
          ...explanation,
          negotiationTips,
        });
      } catch (err) {
        return c.json(
          { error: err instanceof Error ? err.message : 'Unable to explain match' },
          404
        );
      }
    })

    // Zero-Vault Stateless BYO-AI Proxy (never logs or persists keys)
    .post('/api/byo-ai/proxy', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);

      const byoUrlHeader = c.req.header('X-BYO-Url');
      if (byoUrlHeader) {
        const parsedUrl = validateAllowedByoUrl(byoUrlHeader);
        if (!parsedUrl) {
          return c.json({ error: 'Target AI host is not allowlisted' }, 403);
        }
        const headers = new Headers();
        headers.set('Content-Type', c.req.header('Content-Type') ?? 'application/json');
        const byoAuth = c.req.header('X-BYO-Auth');
        if (byoAuth) headers.set('Authorization', byoAuth);

        const rawBody = await c.req.arrayBuffer();
        const upstream = await fetch(parsedUrl.toString(), {
          method: 'POST',
          headers,
          body: rawBody,
        });
        const respHeaders = new Headers();
        const upType = upstream.headers.get('Content-Type');
        if (upType) respHeaders.set('Content-Type', upType);
        return new Response(upstream.body, {
          status: upstream.status,
          headers: respHeaders,
        });
      }

      const payload = (await c.req.json().catch(() => null)) as {
        url?: string;
        method?: 'GET' | 'POST';
        headers?: Record<string, string>;
        body?: unknown;
      } | null;

      if (!payload?.url) {
        return c.json({ error: 'Missing url or X-BYO-Url header' }, 400);
      }
      const parsedUrl = validateAllowedByoUrl(payload.url);
      if (!parsedUrl) {
        return c.json({ error: 'Target AI host is not allowlisted' }, 403);
      }

      const forwardHeaders = new Headers();
      for (const [k, v] of Object.entries(payload.headers ?? {})) {
        const lower = k.toLowerCase();
        if (
          lower === 'content-type' ||
          lower === 'authorization' ||
          lower === 'x-api-key' ||
          lower === 'x-goog-api-key' ||
          lower === 'anthropic-version' ||
          lower === 'anthropic-dangerous-direct-browser-access' ||
          lower === 'http-referer' ||
          lower === 'x-title'
        ) {
          forwardHeaders.set(k, v);
        }
      }
      if (payload.method !== 'GET' && !forwardHeaders.has('Content-Type')) {
        forwardHeaders.set('Content-Type', 'application/json');
      }

      const upstream = await fetch(parsedUrl.toString(), {
        method: payload.method === 'GET' ? 'GET' : 'POST',
        headers: forwardHeaders,
        body: payload.method === 'GET' ? undefined : JSON.stringify(payload.body ?? {}),
      });
      const text = await upstream.text();
      let data: unknown = text;
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text };
      }
      return c.json({ status: upstream.status, data });
    })

    // Projects
    .get('/api/projects', async (c) => {
      const me = await getSessionUser(c);
      const visibleRows = await db
        .select({
          project: projects,
          ownerName: user.name,
        })
        .from(projects)
        .innerJoin(user, eq(projects.ownerId, user.id))
        .where(
          me
            ? or(eq(projects.visibility, 'shared'), eq(projects.ownerId, me.id))
            : eq(projects.visibility, 'shared')
        )
        .orderBy(desc(projects.updatedAt));

      const projectIds = visibleRows.map((r) => r.project.id);
      const statsMap = new Map<
        string,
        {
          itemCount: number;
          owners: Set<string>;
          offerCount: number;
          wantCount: number;
          giftCount: number;
          previewImageUrls: string[];
        }
      >();
      if (projectIds.length > 0) {
        const piRows = await db
          .select({
            projectId: projectItems.projectId,
            ownerId: items.ownerId,
            intent: items.intent,
            imageUrls: items.imageUrls,
          })
          .from(projectItems)
          .innerJoin(items, eq(projectItems.itemId, items.id))
          .where(inArray(projectItems.projectId, projectIds));

        for (const r of piRows) {
          let entry = statsMap.get(r.projectId);
          if (!entry) {
            entry = {
              itemCount: 0,
              owners: new Set(),
              offerCount: 0,
              wantCount: 0,
              giftCount: 0,
              previewImageUrls: [],
            };
            statsMap.set(r.projectId, entry);
          }
          entry.itemCount++;
          entry.owners.add(r.ownerId);
          if (r.intent === 'offer_trade') entry.offerCount++;
          else if (r.intent === 'want') entry.wantCount++;
          else if (r.intent === 'offer_gift') entry.giftCount++;

          const coverUrl = Array.isArray(r.imageUrls)
            ? r.imageUrls.find((u) => typeof u === 'string' && u.trim().length > 0)
            : undefined;
          if (
            coverUrl &&
            entry.previewImageUrls.length < 3 &&
            !entry.previewImageUrls.includes(coverUrl)
          ) {
            entry.previewImageUrls.push(coverUrl);
          }
        }
      }

      return c.json({
        projects: visibleRows.map(({ project, ownerName }) => {
          const stats = statsMap.get(project.id);
          return {
            ...project,
            ownerName,
            itemCount: stats?.itemCount ?? 0,
            uniqueOwnerCount: stats?.owners.size ?? 0,
            offerCount: stats?.offerCount ?? 0,
            wantCount: stats?.wantCount ?? 0,
            giftCount: stats?.giftCount ?? 0,
            previewImageUrls: stats?.previewImageUrls ?? [],
            contributedByMe: Boolean(me && stats?.owners.has(me.id)),
            createdAt: toIsoString(project.createdAt)!,
            updatedAt: toIsoString(project.updatedAt)!,
          };
        }),
      });
    })
    .post('/api/projects', zValidator('json', createProjectSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const body = c.req.valid('json');
      const [created] = await db
        .insert(projects)
        .values({
          ownerId: me.id,
          name: body.name.trim(),
          description: body.description.trim(),
          visibility: body.visibility,
        })
        .returning();

      await db.insert(projectMembers).values({
        projectId: created.id,
        userId: me.id,
        role: 'owner',
      });

      return c.json(
        {
          project: {
            ...created,
            ownerName: me.name,
            itemCount: 0,
            uniqueOwnerCount: 0,
            offerCount: 0,
            wantCount: 0,
            giftCount: 0,
            previewImageUrls: [],
            contributedByMe: false,
            createdAt: toIsoString(created.createdAt)!,
            updatedAt: toIsoString(created.updatedAt)!,
          },
        },
        201
      );
    })
    .get('/api/projects/:id', async (c) => {
      const me = await getSessionUser(c);
      const id = c.req.param('id');
      const [projRow] = await db
        .select({ project: projects, ownerName: user.name })
        .from(projects)
        .innerJoin(user, eq(projects.ownerId, user.id))
        .where(eq(projects.id, id))
        .limit(1);

      if (!projRow) return c.json({ error: 'Project not found' }, 404);
      const allowed = await canViewProject(db, id, me?.id ?? null);
      if (!allowed) return c.json({ error: 'Forbidden' }, 403);

      const linked = await db
        .select({
          item: items,
          addedByUserId: projectItems.addedByUserId,
          ownerName: user.name,
          ownerRatingAvg: user.ratingAvg,
          ownerTradesCompleted: user.tradesCompleted,
        })
        .from(projectItems)
        .innerJoin(items, eq(projectItems.itemId, items.id))
        .innerJoin(user, eq(items.ownerId, user.id))
        .where(eq(projectItems.projectId, id))
        .orderBy(desc(projectItems.createdAt));

      const uniqueOwners = new Set(linked.map((r) => r.item.ownerId));
      const offerCount = linked.filter((r) => r.item.intent === 'offer_trade').length;
      const wantCount = linked.filter((r) => r.item.intent === 'want').length;
      const giftCount = linked.filter((r) => r.item.intent === 'offer_gift').length;

      return c.json({
        project: {
          ...projRow.project,
          ownerName: projRow.ownerName,
          itemCount: linked.length,
          uniqueOwnerCount: uniqueOwners.size,
          offerCount,
          wantCount,
          giftCount,
          contributedByMe: Boolean(me && uniqueOwners.has(me.id)),
          items: linked.map((r) => ({
            ...serializeItemRow(r.item, {
              name: r.ownerName,
              ratingAvg: r.ownerRatingAvg,
              tradesCompleted: r.ownerTradesCompleted,
            }),
            addedByUserId: r.addedByUserId,
          })),
          createdAt: toIsoString(projRow.project.createdAt)!,
          updatedAt: toIsoString(projRow.project.updatedAt)!,
        },
      });
    })
    .patch('/api/projects/:id', zValidator('json', patchProjectSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const id = c.req.param('id');
      const body = c.req.valid('json');
      const [existing] = await db.select().from(projects).where(eq(projects.id, id)).limit(1);
      if (!existing) return c.json({ error: 'Project not found' }, 404);
      if (existing.ownerId !== me.id) return c.json({ error: 'Forbidden' }, 403);

      const [countsRow] = await db
        .select({
          itemCount: count(projectItems.id),
          uniqueOwners: countDistinct(items.ownerId),
        })
        .from(projectItems)
        .innerJoin(items, eq(projectItems.itemId, items.id))
        .where(eq(projectItems.projectId, id));

      const itemCount = Number(countsRow?.itemCount ?? 0);
      const uniqueOwnerCount = Number(countsRow?.uniqueOwners ?? 0);

      if (existing.visibility === 'shared' && body.visibility === 'private' && uniqueOwnerCount > 1) {
        return c.json(
          {
            error:
              'Cannot switch a shared project to private while it contains items from multiple owners',
          },
          409
        );
      }

      const [updated] = await db
        .update(projects)
        .set({
          ...(body.name !== undefined ? { name: body.name.trim() } : {}),
          ...(body.description !== undefined ? { description: body.description.trim() } : {}),
          ...(body.visibility !== undefined ? { visibility: body.visibility } : {}),
          updatedAt: new Date(),
        })
        .where(eq(projects.id, id))
        .returning();

      return c.json({
        project: {
          ...updated,
          ownerName: me.name,
          itemCount,
          uniqueOwnerCount,
          createdAt: toIsoString(updated.createdAt)!,
          updatedAt: toIsoString(updated.updatedAt)!,
        },
      });
    })
    .delete('/api/projects/:id', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const id = c.req.param('id');
      const res = await deleteProjectWithGuard(db, id, me.id);
      if (!res.ok) {
        return c.json(
          { error: res.error ?? 'Unable to delete project' },
          res.status as 403 | 404 | 409
        );
      }
      return c.json({ ok: true });
    })
    .post('/api/projects/:id/items', zValidator('json', projectItemBodySchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const projectId = c.req.param('id');
      const { itemId } = c.req.valid('json');

      const check = await canAddProjectItem(db, projectId, me.id, itemId);
      if (!check.ok) {
        return c.json({ error: check.reason ?? 'Forbidden' }, 403);
      }

      await db
        .insert(projectItems)
        .values({ projectId, itemId, addedByUserId: me.id })
        .onConflictDoNothing();

      await db
        .insert(projectMembers)
        .values({ projectId, userId: me.id, role: 'contributor' })
        .onConflictDoNothing();

      await db
        .update(projects)
        .set({ updatedAt: new Date() })
        .where(eq(projects.id, projectId));

      return c.json({ ok: true }, 201);
    })
    .delete('/api/projects/:id/items/:itemId', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const projectId = c.req.param('id');
      const itemId = c.req.param('itemId');

      const check = await canRemoveProjectItem(db, projectId, me.id, itemId);
      if (!check.ok) {
        return c.json({ error: check.reason ?? 'Forbidden' }, 403);
      }

      await db
        .delete(projectItems)
        .where(and(eq(projectItems.projectId, projectId), eq(projectItems.itemId, itemId)));

      await db
        .update(projects)
        .set({ updatedAt: new Date() })
        .where(eq(projects.id, projectId));
      return c.json({ ok: true });
    })
    .delete('/api/projects/:id/items', zValidator('json', projectItemBodySchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const projectId = c.req.param('id');
      const { itemId } = c.req.valid('json');

      const check = await canRemoveProjectItem(db, projectId, me.id, itemId);
      if (!check.ok) {
        return c.json({ error: check.reason ?? 'Forbidden' }, 403);
      }

      await db
        .delete(projectItems)
        .where(and(eq(projectItems.projectId, projectId), eq(projectItems.itemId, itemId)));

      await db
        .update(projects)
        .set({ updatedAt: new Date() })
        .where(eq(projects.id, projectId));
      return c.json({ ok: true });
    })

    // Trades & Realtime Chat
    .get('/api/trades', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);

      const participations = await db
        .select({ tradeOfferId: tradeParticipants.tradeOfferId })
        .from(tradeParticipants)
        .where(eq(tradeParticipants.userId, me.id));

      const offerIds = Array.from(new Set(participations.map((p) => p.tradeOfferId)));
      const trades = await hydrateTradeOffers(offerIds, me.id);
      return c.json({ trades });
    })
    .post('/api/trades', zValidator('json', proposeTradeSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const body = c.req.valid('json');
      const res = await proposeTrade(ports, me.id, body);
      if (!res.ok || !res.trade) {
        return c.json(
          { error: res.error ?? 'Unable to propose trade' },
          res.status as 400 | 403 | 404 | 409
        );
      }
      const [hydrated] = await hydrateTradeOffers([res.trade.id], me.id);
      return c.json({ trade: hydrated }, 201);
    })
    .get('/api/trades/:id', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const id = c.req.param('id');
      const [participant] = await db
        .select({ id: tradeParticipants.id })
        .from(tradeParticipants)
        .where(and(eq(tradeParticipants.tradeOfferId, id), eq(tradeParticipants.userId, me.id)))
        .limit(1);
      if (!participant) return c.json({ error: 'Forbidden' }, 403);
      const [hydrated] = await hydrateTradeOffers([id], me.id);
      if (!hydrated) return c.json({ error: 'Trade not found' }, 404);
      return c.json({ trade: hydrated });
    })
    .post('/api/trades/:id/accept', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const id = c.req.param('id');
      const res = await acceptTrade(ports, id, me.id);
      if (!res.ok) {
        return c.json(
          { error: res.error ?? 'Unable to accept trade' },
          res.status as 403 | 404 | 409
        );
      }
      const [hydrated] = await hydrateTradeOffers([id], me.id);
      return c.json({ trade: hydrated, ...res });
    })
    .post('/api/trades/:id/complete', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const id = c.req.param('id');
      const res = await confirmTradeCompletion(ports, id, me.id);
      if (!res.ok) {
        return c.json(
          { error: res.error ?? 'Unable to complete trade' },
          res.status as 403 | 404 | 409
        );
      }
      const [hydrated] = await hydrateTradeOffers([id], me.id);
      return c.json({ trade: hydrated, ...res });
    })
    .post('/api/trades/:id/cancel', zValidator('json', cancelTradeSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const id = c.req.param('id');
      const body = c.req.valid('json');
      const res = await cancelOrRejectTrade(ports, id, me.id, body.action ?? 'cancel');
      if (!res.ok) {
        return c.json(
          { error: res.error ?? 'Unable to cancel trade' },
          res.status as 403 | 404 | 409
        );
      }
      const [hydrated] = await hydrateTradeOffers([id], me.id);
      return c.json({ trade: hydrated, ok: true });
    })
    .post('/api/trades/:id/rate', zValidator('json', rateTradeSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const id = c.req.param('id');
      const body = c.req.valid('json');
      const res = await submitTradeRating(ports, id, me.id, body);
      if (!res.ok) {
        return c.json(
          { error: res.error ?? 'Unable to submit rating' },
          res.status as 400 | 403 | 404 | 409
        );
      }
      return c.json({ ok: true }, 201);
    })
    .get('/api/trades/:id/messages', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const id = c.req.param('id');
      const [participant] = await db
        .select({ id: tradeParticipants.id })
        .from(tradeParticipants)
        .where(and(eq(tradeParticipants.tradeOfferId, id), eq(tradeParticipants.userId, me.id)))
        .limit(1);
      if (!participant) return c.json({ error: 'Forbidden' }, 403);
      const messages = await ports.realtime.getMessages(id, 100);
      return c.json({ messages });
    })
    .post('/api/trades/:id/messages', zValidator('json', chatMessageSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const id = c.req.param('id');
      const [participant] = await db
        .select({ id: tradeParticipants.id })
        .from(tradeParticipants)
        .where(and(eq(tradeParticipants.tradeOfferId, id), eq(tradeParticipants.userId, me.id)))
        .limit(1);
      if (!participant) return c.json({ error: 'Forbidden' }, 403);
      const { body } = c.req.valid('json');
      const message = await ports.realtime.appendMessage({
        tradeOfferId: id,
        senderUserId: me.id,
        senderName: me.name,
        senderKind: 'user',
        body: body.trim(),
      });
      return c.json({ message }, 201);
    })
    .post('/api/trades/:id/negotiate', zValidator('json', negotiateSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const id = c.req.param('id');
      const { prompt } = c.req.valid('json');

      const [participant] = await db
        .select({ id: tradeParticipants.id })
        .from(tradeParticipants)
        .where(and(eq(tradeParticipants.tradeOfferId, id), eq(tradeParticipants.userId, me.id)))
        .limit(1);
      if (!participant) return c.json({ error: 'Forbidden' }, 403);

      const [hydrated] = await hydrateTradeOffers([id], me.id);
      if (!hydrated) return c.json({ error: 'Trade not found' }, 404);

      const participantIds = hydrated.participants.map((p) => p.userId);
      const tradeItemIds = new Set(hydrated.legs.map((l) => l.itemId));
      const availableExtras =
        participantIds.length > 0
          ? await db
              .select({
                id: items.id,
                ownerId: items.ownerId,
                name: items.name,
                category: items.category,
                estimatedValueTier: items.estimatedValueTier,
                intent: items.intent,
              })
              .from(items)
              .where(
                and(
                  inArray(items.ownerId, participantIds),
                  eq(items.status, 'available'),
                  eq(items.intent, 'offer_trade')
                )
              )
              .limit(20)
          : [];

      const realExtras = availableExtras.filter((it) => !tradeItemIds.has(it.id));
      const recentMsgs = await ports.realtime.getMessages(id, 12);

      let replyBody = '';
      let suggestions: string[] = [];

      if (ports.ai.isAvailable()) {
        const aiOut = await ports.ai.completeJSON<{
          reply: string;
          suggestions: string[];
        }>({
          tier: 'fast',
          system:
            'You are the BarterVerse AI Trade Negotiator. Help participants agree on fair value parity, handoff logistics, and timing. Only reference items from the provided real database inventory—never invent item IDs.',
          prompt: JSON.stringify({
            trade: {
              title: hydrated.title,
              status: hydrated.status,
              cycleDepth: hydrated.cycleDepth,
              legs: hydrated.legs,
            },
            availableParticipantInventory: realExtras,
            recentChat: recentMsgs.slice(-6).map((m) => `${m.senderName}: ${m.body}`),
            userQuestion: prompt || 'Suggest fair terms and logistics to close this trade.',
          }),
          jsonSchema: {
            type: 'object',
            properties: {
              reply: { type: 'string' },
              suggestions: { type: 'array', items: { type: 'string' } },
            },
            required: ['reply', 'suggestions'],
          },
          maxOutputTokens: 600,
        });
        if (aiOut?.reply) {
          replyBody = aiOut.reply;
          suggestions = Array.isArray(aiOut.suggestions) ? aiOut.suggestions : [];
        }
      }

      if (!replyBody) {
        const extraHint =
          realExtras.length > 0
            ? `Available bundle add-ons in participants' inventory: ${realExtras
                .slice(0, 3)
                .map((e) => `${e.name} (tier ${e.estimatedValueTier})`)
                .join(', ')}.`
            : 'All listed legs look self-contained.';
        const pendingCount = hydrated.participants.filter((p) => !p.acceptedAt).length;
        replyBody =
          pendingCount > 0
            ? `Mediation note for "${hydrated.title}": ${pendingCount} participant signature(s) still pending. Confirm inspection expectations, meetup/shipping timing, and value parity before locking. ${extraHint}`
            : `All ${hydrated.participants.length} participants have accepted "${hydrated.title}". Coordinate handoff window and confirm completion once every leg is delivered.`;

        suggestions = [
          'Propose a daylight public meetup or tracked shipping window',
          ...(realExtras[0]
            ? [`Balance parity with "${realExtras[0].name}" (ID: ${realExtras[0].id})`]
            : []),
          'Verify condition photos match listing specs before handoff',
        ];
      }

      const message = await ports.realtime.appendMessage({
        tradeOfferId: id,
        senderUserId: null,
        senderName: 'AI Trade Negotiator',
        senderKind: 'ai_negotiator',
        body: replyBody,
        metadataJson: {
          suggestions,
          referencedItemIds: realExtras.slice(0, 3).map((e) => e.id),
        },
      });

      return c.json({ message, suggestions });
    })

    // Reports
    .post('/api/reports', zValidator('json', reportSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      const body = c.req.valid('json');
      const [inserted] = await db
        .insert(moderationReports)
        .values({
          reporterUserId: me.id,
          targetType: body.targetType,
          targetId: body.targetId,
          reason: body.reason.trim(),
          severity: body.severity,
          status: 'open',
        })
        .returning();

      return c.json(
        {
          report: {
            ...inserted,
            reporterName: me.name,
            createdAt: toIsoString(inserted.createdAt)!,
            resolvedAt: toIsoString(inserted.resolvedAt),
          },
        },
        201
      );
    })

    // Learning Strategies (public/auth read for UI selector)
    .get('/api/learning/strategies', async (c) => {
      const strategies = await listStrategyDtos();
      return c.json({ strategies });
    })

    // Admin & Learning Console
    .get('/api/admin/overview', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      if (me.role !== 'admin') return c.json({ error: 'Forbidden' }, 403);

      const [
        strategies,
        proposalsRows,
        reportsRows,
        auditOutcomeRows,
        [userCnt],
        [itemCnt],
        [tradeCnt],
        [impCnt],
        [outCnt],
      ] = await Promise.all([
        listStrategyDtos(),
        db.select().from(weightProposals).orderBy(desc(weightProposals.createdAt)).limit(20),
        db
          .select({
            report: moderationReports,
            reporterName: user.name,
          })
          .from(moderationReports)
          .leftJoin(user, eq(moderationReports.reporterUserId, user.id))
          .orderBy(desc(moderationReports.createdAt))
          .limit(50),
        db
          .select({
            outcomeId: matchOutcomes.id,
            impressionId: matchImpressions.id,
            queryItemId: matchImpressions.queryItemId,
            candidateItemId: matchImpressions.candidateItemId,
            strategyId: matchImpressions.strategyId,
            strategyScore: matchImpressions.calibratedScore,
            judgeScore: matchOutcomes.judgeScore,
            judgeNotes: matchOutcomes.judgeNotes,
            promotedToGolden: matchOutcomes.promotedToGolden,
            createdAt: matchOutcomes.createdAt,
          })
          .from(matchOutcomes)
          .innerJoin(matchImpressions, eq(matchOutcomes.impressionId, matchImpressions.id))
          .where(eq(matchOutcomes.eventType, 'frontier_judge'))
          .orderBy(desc(matchOutcomes.createdAt))
          .limit(30),
        db.select({ n: count() }).from(user),
        db.select({ n: count() }).from(items),
        db.select({ n: count() }).from(tradeOffers),
        db.select({ n: count() }).from(matchImpressions),
        db.select({ n: count() }).from(matchOutcomes),
      ]);

      const auditItemIds = Array.from(
        new Set(
          auditOutcomeRows.flatMap((a) =>
            a.candidateItemId ? [a.queryItemId, a.candidateItemId] : [a.queryItemId]
          )
        )
      );
      const auditItems =
        auditItemIds.length > 0
          ? await db
              .select({ id: items.id, name: items.name })
              .from(items)
              .where(inArray(items.id, auditItemIds))
          : [];
      const auditNameMap = new Map(auditItems.map((i) => [i.id, i.name]));

      const flaggedAudits = auditOutcomeRows.map((a) => ({
        outcomeId: a.outcomeId,
        impressionId: a.impressionId,
        queryItemId: a.queryItemId,
        queryItemName: auditNameMap.get(a.queryItemId) ?? a.queryItemId,
        candidateItemId: a.candidateItemId,
        candidateItemName: a.candidateItemId
          ? auditNameMap.get(a.candidateItemId) ?? a.candidateItemId
          : undefined,
        strategyId: a.strategyId,
        strategyScore: a.strategyScore,
        judgeScore: a.judgeScore ?? 0,
        judgeNotes: a.judgeNotes ?? '',
        promotedToGolden: a.promotedToGolden,
        createdAt: toIsoString(a.createdAt)!,
      }));

      return c.json({
        strategies,
        latestGoldenReport: latestGoldenReportCache,
        flaggedAudits,
        weightProposals: proposalsRows.map((p) => ({
          id: p.id,
          targetStrategyId: p.targetStrategyId,
          proposedWeightsJson: p.proposedWeightsJson,
          proposedCalibrationJson: p.proposedCalibrationJson,
          goldenReportJson: p.goldenReportJson as unknown as GoldenBenchmarkReport,
          replayLiftPct: p.replayLiftPct,
          goldenRegressions: p.goldenRegressions,
          status: p.status,
          createdAt: toIsoString(p.createdAt)!,
        })),
        moderationReports: reportsRows.map(({ report, reporterName }) => ({
          ...report,
          reporterName: reporterName ?? null,
          createdAt: toIsoString(report.createdAt)!,
          resolvedAt: toIsoString(report.resolvedAt),
        })),
        totals: {
          users: Number(userCnt?.n ?? 0),
          items: Number(itemCnt?.n ?? 0),
          trades: Number(tradeCnt?.n ?? 0),
          impressions: Number(impCnt?.n ?? 0),
          outcomes: Number(outCnt?.n ?? 0),
        },
      });
    })
    .post('/api/admin/learning/benchmark', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      if (me.role !== 'admin') return c.json({ error: 'Forbidden' }, 403);

      const report = await runGoldenBenchmark({ db: ports.db });
      latestGoldenReportCache = report;
      for (const m of report.strategies) {
        await db
          .update(matcherStrategies)
          .set({
            metricsJson: {
              ndcgAt10: m.ndcgAt10,
              top1Accuracy: m.top1Accuracy,
              cyclePrecision: m.cyclePrecision,
              dealbreakerFalsePositiveRate: m.dealbreakerFalsePositiveRate,
              avgLatencyMs: m.avgLatencyMs,
              passedFixtures: m.passedFixtures,
              totalFixtures: m.totalFixtures,
            },
            updatedAt: new Date(),
          })
          .where(eq(matcherStrategies.id, m.strategyId));
      }
      return c.json({ report });
    })
    .post('/api/admin/learning/run-golden', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      if (me.role !== 'admin') return c.json({ error: 'Forbidden' }, 403);

      const report = await runGoldenBenchmark({ db: ports.db });
      latestGoldenReportCache = report;
      for (const m of report.strategies) {
        await db
          .update(matcherStrategies)
          .set({
            metricsJson: {
              ndcgAt10: m.ndcgAt10,
              top1Accuracy: m.top1Accuracy,
              cyclePrecision: m.cyclePrecision,
              dealbreakerFalsePositiveRate: m.dealbreakerFalsePositiveRate,
              avgLatencyMs: m.avgLatencyMs,
              passedFixtures: m.passedFixtures,
              totalFixtures: m.totalFixtures,
            },
            updatedAt: new Date(),
          })
          .where(eq(matcherStrategies.id, m.strategyId));
      }
      return c.json({ report });
    })
    .post(
      '/api/admin/learning/judge-sample',
      zValidator('json', z.object({ limit: z.number().int().min(1).max(30).optional().default(5) })),
      async (c) => {
        const me = await getSessionUser(c);
        if (!me) return c.json({ error: 'Unauthorized' }, 401);
        if (me.role !== 'admin') return c.json({ error: 'Forbidden' }, 403);
        const { limit } = c.req.valid('json');
        const res = await runFrontierJudgeSample(ports, { sampleSize: limit });
        return c.json({
          ...res,
          audited: res.results.map((r) => ({
            outcomeId: r.outcomeId,
            impressionId: r.impressionId,
            queryItemId: '',
            candidateItemId: null,
            strategyId: '',
            strategyScore: r.strategyScore,
            judgeScore: r.judgeScore,
            judgeNotes: r.notes,
            promotedToGolden: false,
            createdAt: new Date().toISOString(),
          })),
        });
      }
    )
    .post(
      '/api/admin/learning/audit-sample',
      zValidator('json', z.object({ limit: z.number().int().min(1).max(30).optional().default(5) })),
      async (c) => {
        const me = await getSessionUser(c);
        if (!me) return c.json({ error: 'Unauthorized' }, 401);
        if (me.role !== 'admin') return c.json({ error: 'Forbidden' }, 403);
        const { limit } = c.req.valid('json');
        const res = await runFrontierJudgeSample(ports, { sampleSize: limit });
        return c.json({
          ...res,
          audited: res.results.map((r) => ({
            outcomeId: r.outcomeId,
            impressionId: r.impressionId,
            queryItemId: '',
            candidateItemId: null,
            strategyId: '',
            strategyScore: r.strategyScore,
            judgeScore: r.judgeScore,
            judgeNotes: r.notes,
            promotedToGolden: false,
            createdAt: new Date().toISOString(),
          })),
        });
      }
    )
    .post(
      '/api/admin/learning/promote-golden',
      zValidator('json', z.object({ outcomeId: z.string().min(1) })),
      async (c) => {
        const me = await getSessionUser(c);
        if (!me) return c.json({ error: 'Unauthorized' }, 401);
        if (me.role !== 'admin') return c.json({ error: 'Forbidden' }, 403);
        const { outcomeId } = c.req.valid('json');
        const res = await promoteDisagreementToGolden(db, outcomeId);
        if (!res.ok) return c.json({ error: res.error ?? 'Promotion failed' }, 404);
        return c.json(res);
      }
    )
    .post(
      '/api/admin/learning/fit',
      zValidator('json', z.object({ targetStrategyId: z.string().optional().default('learned_ltr@v1') })),
      async (c) => {
        const me = await getSessionUser(c);
        if (!me) return c.json({ error: 'Unauthorized' }, 401);
        if (me.role !== 'admin') return c.json({ error: 'Forbidden' }, 403);
        const { targetStrategyId } = c.req.valid('json');
        const proposal = await fitWeightsAndCalibration(ports, targetStrategyId);
        return c.json({ proposal });
      }
    )
    .post(
      '/api/admin/learning/fit-weights',
      zValidator('json', z.object({ targetStrategyId: z.string().optional().default('learned_ltr@v1') })),
      async (c) => {
        const me = await getSessionUser(c);
        if (!me) return c.json({ error: 'Unauthorized' }, 401);
        if (me.role !== 'admin') return c.json({ error: 'Forbidden' }, 403);
        const { targetStrategyId } = c.req.valid('json');
        const proposal = await fitWeightsAndCalibration(ports, targetStrategyId);
        return c.json({ proposal });
      }
    )
    .post('/api/admin/learning/proposals/:id/approve', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      if (me.role !== 'admin') return c.json({ error: 'Forbidden' }, 403);
      const id = c.req.param('id');
      const res = await approveWeightProposal(db, id);
      if (!res.ok) return c.json({ error: res.error ?? 'Approve failed' }, 400);
      return c.json(res);
    })
    .post(
      '/api/admin/learning/approve-proposal',
      zValidator('json', z.object({ proposalId: z.string().min(1) })),
      async (c) => {
        const me = await getSessionUser(c);
        if (!me) return c.json({ error: 'Unauthorized' }, 401);
        if (me.role !== 'admin') return c.json({ error: 'Forbidden' }, 403);
        const { proposalId } = c.req.valid('json');
        const res = await approveWeightProposal(db, proposalId);
        if (!res.ok) return c.json({ error: res.error ?? 'Approve failed' }, 400);
        return c.json(res);
      }
    )
    .post('/api/admin/learning/proposals/:id/rollback', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      if (me.role !== 'admin') return c.json({ error: 'Forbidden' }, 403);
      const id = c.req.param('id');
      const res = await rollbackWeightProposal(db, id);
      if (!res.ok) return c.json({ error: res.error ?? 'Rollback failed' }, 400);
      return c.json(res);
    })
    .post(
      '/api/admin/learning/rollback-proposal',
      zValidator('json', z.object({ proposalId: z.string().min(1) })),
      async (c) => {
        const me = await getSessionUser(c);
        if (!me) return c.json({ error: 'Unauthorized' }, 401);
        if (me.role !== 'admin') return c.json({ error: 'Forbidden' }, 403);
        const { proposalId } = c.req.valid('json');
        const res = await rollbackWeightProposal(db, proposalId);
        if (!res.ok) return c.json({ error: res.error ?? 'Rollback failed' }, 400);
        return c.json(res);
      }
    )
    .patch('/api/admin/strategies/:id', zValidator('json', strategyStatusSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      if (me.role !== 'admin') return c.json({ error: 'Forbidden' }, 403);
      const id = c.req.param('id');
      const { status } = c.req.valid('json');
      const [updated] = await db
        .update(matcherStrategies)
        .set({ status, updatedAt: new Date() })
        .where(eq(matcherStrategies.id, id))
        .returning();
      if (!updated) return c.json({ error: 'Strategy not found' }, 404);
      return c.json({ strategy: { ...updated, updatedAt: toIsoString(updated.updatedAt)! } });
    })
    .patch('/api/admin/moderation/:id', zValidator('json', moderationResolveSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      if (me.role !== 'admin') return c.json({ error: 'Forbidden' }, 403);
      const id = c.req.param('id');
      const body = c.req.valid('json');
      const [updated] = await db
        .update(moderationReports)
        .set({
          status: body.status,
          resolutionNotes: body.resolutionNotes.trim(),
          resolvedAt: new Date(),
        })
        .where(eq(moderationReports.id, id))
        .returning();
      if (!updated) return c.json({ error: 'Moderation report not found' }, 404);
      return c.json({
        report: {
          ...updated,
          createdAt: toIsoString(updated.createdAt)!,
          resolvedAt: toIsoString(updated.resolvedAt),
        },
      });
    })
    .post('/api/admin/moderation/:id', zValidator('json', moderationResolveSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      if (me.role !== 'admin') return c.json({ error: 'Forbidden' }, 403);
      const id = c.req.param('id');
      const body = c.req.valid('json');
      const [updated] = await db
        .update(moderationReports)
        .set({
          status: body.status,
          resolutionNotes: body.resolutionNotes.trim(),
          resolvedAt: new Date(),
        })
        .where(eq(moderationReports.id, id))
        .returning();
      if (!updated) return c.json({ error: 'Moderation report not found' }, 404);
      return c.json({
        report: {
          ...updated,
          createdAt: toIsoString(updated.createdAt)!,
          resolvedAt: toIsoString(updated.resolvedAt),
        },
      });
    })

    // -------------------------------------------------------------------------
    // Open-Source Decentralized Network & Node Discovery (barterverse/0.1)
    // -------------------------------------------------------------------------
    .get('/.well-known/barterverse-node.json', async (c) => {
      const origin = ports.baseUrl?.replace(/\/+$/, '') || new URL(c.req.url).origin;
      const [publicItemsRow, activePeersRow, openProposalsRow] = await Promise.all([
        db
          .select({ value: count() })
          .from(items)
          .innerJoin(user, eq(items.ownerId, user.id))
          .where(and(eq(items.status, 'available'), eq(user.privacy, 'public'))),
        db
          .select({ value: count() })
          .from(networkPeers)
          .where(eq(networkPeers.status, 'active')),
        db
          .select({ value: count() })
          .from(collabEntries)
          .where(eq(collabEntries.status, 'open')),
      ]);

      const manifest = buildNodeManifest({
        origin,
        name: ports.nodeName,
        region: ports.nodeRegion,
        mode: ports.nodeMode,
        environment: ports.environment,
        gitSha: ports.gitSha ?? null,
        openSourceRepo: ports.openSourceRepo,
        stats: {
          publicItems: Number(publicItemsRow[0]?.value ?? 0),
          activePeers: Number(activePeersRow[0]?.value ?? 0),
          openProposals: Number(openProposalsRow[0]?.value ?? 0),
        },
      });

      c.header('Access-Control-Allow-Origin', '*');
      c.header('Cache-Control', 'public, max-age=60');
      return c.json(manifest);
    })
    .get('/api/network/node', async (c) => {
      const origin = ports.baseUrl?.replace(/\/+$/, '') || new URL(c.req.url).origin;
      const [publicItemsRow, activePeersRow, openProposalsRow] = await Promise.all([
        db
          .select({ value: count() })
          .from(items)
          .innerJoin(user, eq(items.ownerId, user.id))
          .where(and(eq(items.status, 'available'), eq(user.privacy, 'public'))),
        db
          .select({ value: count() })
          .from(networkPeers)
          .where(eq(networkPeers.status, 'active')),
        db
          .select({ value: count() })
          .from(collabEntries)
          .where(eq(collabEntries.status, 'open')),
      ]);

      const manifest = buildNodeManifest({
        origin,
        name: ports.nodeName,
        region: ports.nodeRegion,
        mode: ports.nodeMode,
        environment: ports.environment,
        gitSha: ports.gitSha ?? null,
        openSourceRepo: ports.openSourceRepo,
        stats: {
          publicItems: Number(publicItemsRow[0]?.value ?? 0),
          activePeers: Number(activePeersRow[0]?.value ?? 0),
          openProposals: Number(openProposalsRow[0]?.value ?? 0),
        },
      });

      c.header('Access-Control-Allow-Origin', '*');
      c.header('Cache-Control', 'public, max-age=60');
      return c.json(manifest);
    })
    .get('/api/network/feed', async (c) => {
      const origin = ports.baseUrl?.replace(/\/+$/, '') || new URL(c.req.url).origin;
      const page = Math.max(1, Number(c.req.query('page') ?? 1) || 1);
      const limit = Math.min(50, Math.max(1, Number(c.req.query('limit') ?? 20) || 20));
      const offset = (page - 1) * limit;

      const [totalRow, rows] = await Promise.all([
        db
          .select({ value: count() })
          .from(items)
          .innerJoin(user, eq(items.ownerId, user.id))
          .where(and(eq(items.status, 'available'), eq(user.privacy, 'public'))),
        db
          .select({
            item: items,
            ownerName: user.name,
            ownerRatingAvg: user.ratingAvg,
            ownerTradesCompleted: user.tradesCompleted,
          })
          .from(items)
          .innerJoin(user, eq(items.ownerId, user.id))
          .where(and(eq(items.status, 'available'), eq(user.privacy, 'public')))
          .orderBy(desc(items.updatedAt))
          .limit(limit)
          .offset(offset),
      ]);

      c.header('Access-Control-Allow-Origin', '*');
      return c.json({
        protocolVersion: BARTERVERSE_PROTOCOL_VERSION,
        originNode: origin,
        page,
        limit,
        total: Number(totalRow[0]?.value ?? 0),
        items: rows.map((r) =>
          toPortableItemEnvelope(
            r.item,
            {
              name: r.ownerName,
              ratingAvg: r.ownerRatingAvg,
              tradesCompleted: r.ownerTradesCompleted,
            },
            origin
          )
        ),
      });
    })
    .get('/api/network/peers', async (c) => {
      const rows = await db
        .select({
          peer: networkPeers,
          addedByName: user.name,
        })
        .from(networkPeers)
        .leftJoin(user, eq(networkPeers.addedByUserId, user.id))
        .orderBy(asc(networkPeers.status), desc(networkPeers.createdAt))
        .limit(50);

      return c.json({
        peers: rows.map((r) => ({
          id: r.peer.id,
          origin: r.peer.origin,
          nodeId: r.peer.nodeId,
          name: r.peer.name,
          protocolVersion: r.peer.protocolVersion,
          region: r.peer.region,
          status: r.peer.status,
          capabilities: r.peer.capabilitiesJson ?? [],
          lastSeenAt: toIsoString(r.peer.lastSeenAt),
          addedByUserId: r.peer.addedByUserId,
          addedByName: r.addedByName ?? null,
          createdAt: toIsoString(r.peer.createdAt)!,
        })),
      });
    })
    .post('/api/network/peers', zValidator('json', proposePeerSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);

      const body = c.req.valid('json');
      const originCheck = validateSafePeerOrigin(body.origin);
      if (!originCheck.ok) {
        return c.json({ error: originCheck.error }, 400);
      }

      const [existing] = await db
        .select({ id: networkPeers.id })
        .from(networkPeers)
        .where(eq(networkPeers.origin, originCheck.origin))
        .limit(1);
      if (existing) {
        return c.json({ error: 'Peer node origin is already registered' }, 409);
      }

      const probe = await probePeerManifest(originCheck.origin);
      const status = me.role === 'admin' && probe.reachable ? 'active' : 'proposed';
      const now = new Date();

      const [created] = await db
        .insert(networkPeers)
        .values({
          origin: originCheck.origin,
          nodeId: probe.nodeId ?? buildNodeId(originCheck.origin),
          name: body.name?.trim() || probe.name || originCheck.hostname,
          protocolVersion: probe.protocolVersion ?? BARTERVERSE_PROTOCOL_VERSION,
          region: body.region?.trim() || probe.region || null,
          status,
          capabilitiesJson: probe.capabilities ?? [],
          lastSeenAt: probe.reachable ? now : null,
          addedByUserId: me.id,
          createdAt: now,
        })
        .returning();

      return c.json(
        {
          peer: {
            id: created.id,
            origin: created.origin,
            nodeId: created.nodeId,
            name: created.name,
            protocolVersion: created.protocolVersion,
            region: created.region,
            status: created.status,
            capabilities: created.capabilitiesJson ?? [],
            lastSeenAt: toIsoString(created.lastSeenAt),
            addedByUserId: created.addedByUserId,
            addedByName: me.name,
            createdAt: toIsoString(created.createdAt)!,
          },
          reachable: probe.reachable,
        },
        201
      );
    })
    .patch('/api/network/peers/:id', zValidator('json', updatePeerSchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      if (me.role !== 'admin') return c.json({ error: 'Forbidden' }, 403);

      const id = c.req.param('id');
      const body = c.req.valid('json');
      const updates: Partial<typeof networkPeers.$inferInsert> = {
        status: body.status,
      };
      if (body.name !== undefined) updates.name = body.name.trim();
      if (body.region !== undefined) updates.region = body.region.trim() || null;

      const [updated] = await db
        .update(networkPeers)
        .set(updates)
        .where(eq(networkPeers.id, id))
        .returning();
      if (!updated) return c.json({ error: 'Peer node not found' }, 404);

      return c.json({
        peer: {
          id: updated.id,
          origin: updated.origin,
          nodeId: updated.nodeId,
          name: updated.name,
          protocolVersion: updated.protocolVersion,
          region: updated.region,
          status: updated.status,
          capabilities: updated.capabilitiesJson ?? [],
          lastSeenAt: toIsoString(updated.lastSeenAt),
          addedByUserId: updated.addedByUserId,
          createdAt: toIsoString(updated.createdAt)!,
        },
      });
    })
    .delete('/api/network/peers/:id', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);
      if (me.role !== 'admin') return c.json({ error: 'Forbidden' }, 403);

      const id = c.req.param('id');
      const [deleted] = await db
        .delete(networkPeers)
        .where(eq(networkPeers.id, id))
        .returning({ id: networkPeers.id });
      if (!deleted) return c.json({ error: 'Peer node not found' }, 404);
      return c.json({ ok: true, id: deleted.id });
    })
    .get('/api/network/export/me', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);

      const origin = ports.baseUrl?.replace(/\/+$/, '') || new URL(c.req.url).origin;
      const [locations, myItems, myProjects] = await Promise.all([
        db.select().from(userLocations).where(eq(userLocations.userId, me.id)),
        db.select().from(items).where(eq(items.ownerId, me.id)).orderBy(desc(items.createdAt)),
        db.select().from(projects).where(eq(projects.ownerId, me.id)).orderBy(desc(projects.createdAt)),
      ]);

      const exportBundle = {
        protocolVersion: BARTERVERSE_PROTOCOL_VERSION,
        exportedAt: new Date().toISOString(),
        sourceNode: {
          origin,
          nodeId: buildNodeId(origin),
          name: ports.nodeName?.trim() || 'BarterVerse Community Node',
        },
        profile: {
          id: me.id,
          name: me.name,
          bio: me.bio,
          privacy: me.privacy,
          preferences: { ...DEFAULT_USER_PREFERENCES, ...(me.preferences ?? {}) },
          logisticsPreferences: {
            ...DEFAULT_LOGISTICS_PREFERENCES,
            ...(me.logisticsPreferences ?? {}),
          },
          preferredMatcherStrategy: me.preferredMatcherStrategy,
          createdAt: toIsoString(me.createdAt)!,
        },
        stats: {
          tradesCompleted: me.tradesCompleted,
          ratingAvg: me.ratingAvg,
          ratingsCount: me.ratingsCount,
        },
        locations: locations.map((l) => ({
          id: l.id,
          label: l.label,
          displayArea: l.displayArea,
          lat: l.lat,
          lng: l.lng,
          isDefault: l.isDefault,
        })),
        items: myItems.map((row) => serializeItemRow(row, me)),
        projects: myProjects.map((p) => ({
          id: p.id,
          name: p.name,
          description: p.description,
          visibility: p.visibility,
          createdAt: toIsoString(p.createdAt)!,
        })),
      };

      c.header('Content-Disposition', 'attachment; filename="barterverse-portable-export.json"');
      return c.json(exportBundle);
    })

    // -------------------------------------------------------------------------
    // Subtle, Optional Collaborative Design, Testing & Development
    // -------------------------------------------------------------------------
    .get('/api/collab/summary', async (c) => {
      const runCheck =
        c.req.query('runCheck') === '1' ||
        c.req.query('runCheck') === 'true' ||
        c.req.query('runBenchmark') === '1' ||
        c.req.query('runBenchmark') === 'true';

      const [entryRows, fixtureRow, peerRow] = await Promise.all([
        db.select({ kind: collabEntries.kind, status: collabEntries.status }).from(collabEntries),
        db.select({ value: count() }).from(goldenFixtures),
        db
          .select({ value: count() })
          .from(networkPeers)
          .where(eq(networkPeers.status, 'active')),
      ]);

      if (runCheck) {
        latestGoldenReportCache = await runGoldenBenchmark({ db: ports.db });
      }

      const byKind: Record<CollabEntryKind, number> = {
        design: 0,
        test: 0,
        dev: 0,
        network: 0,
      };
      const byStatus: Record<CollabEntryStatus, number> = {
        open: 0,
        exploring: 0,
        shipped: 0,
      };
      for (const row of entryRows) {
        if (row.kind in byKind) byKind[row.kind]++;
        if (row.status in byStatus) byStatus[row.status]++;
      }

      const goldenFixtureCount = Math.max(
        Number(fixtureRow[0]?.value ?? 0),
        BUILTIN_GOLDEN_FIXTURE_COUNT
      );
      const gateEvaluation = latestGoldenReportCache
        ? evaluateOpenLabGate(latestGoldenReportCache)
        : null;
      const repoUrl = (ports.openSourceRepo?.trim() || OPEN_SOURCE_REPO_URL).replace(/\/+$/, '');
      const envName = ports.environment ?? (ports.isDev ? 'development' : 'production');
      const gitSha = ports.gitSha ?? null;
      const cicd = {
        environment: envName,
        gitSha,
        repoUrl,
        workflowUrl: `${repoUrl}/actions/workflows/ci.yml`,
        commitUrl: gitSha ? `${repoUrl}/commit/${gitSha}` : null,
        pullsUrl: `${repoUrl}/pulls`,
        stagingUrl: STAGING_DEPLOY_URL,
        productionUrl: PRODUCTION_DEPLOY_URL,
        stages: [
          { id: 'fast-gate', label: 'Fast Gate + Open Lab', command: 'npm run lab:check' },
          { id: 'postgres-e2e', label: 'Postgres 17 + Smoke + E2E', command: 'npm run test:e2e' },
          { id: 'verify-deploy-targets', label: 'Docker + CF Dry-Run', command: 'npm run check:cloudflare' },
          { id: 'deploy-staging', label: 'Staging + Lab Smoke', url: STAGING_DEPLOY_URL },
          { id: 'deploy-production', label: 'Production + Lab Smoke', url: PRODUCTION_DEPLOY_URL },
        ],
      };

      return c.json({
        totalEntries: entryRows.length,
        byKind,
        byStatus,
        goldenFixtureCount,
        activePeerCount: Number(peerRow[0]?.value ?? 0),
        latestGoldenReport: latestGoldenReportCache,
        gateEvaluation,
        cicd,
      });
    })
    .get('/api/collab/entries', async (c) => {
      const me = await getSessionUser(c);
      const kindParam = c.req.query('kind')?.trim();
      const statusParam = c.req.query('status')?.trim();

      const conditions = [];
      if (kindParam && (COLLAB_ENTRY_KINDS as readonly string[]).includes(kindParam)) {
        conditions.push(eq(collabEntries.kind, kindParam as CollabEntryKind));
      }
      if (statusParam && (COLLAB_ENTRY_STATUSES as readonly string[]).includes(statusParam)) {
        conditions.push(eq(collabEntries.status, statusParam as CollabEntryStatus));
      }

      const rows = await db
        .select({
          entry: collabEntries,
          authorName: user.name,
        })
        .from(collabEntries)
        .leftJoin(user, eq(collabEntries.authorUserId, user.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(collabEntries.votesCount), desc(collabEntries.createdAt))
        .limit(50);

      let myVotedIds = new Set<string>();
      if (me && rows.length > 0) {
        const voteRows = await db
          .select({ entryId: collabVotes.entryId })
          .from(collabVotes)
          .where(
            and(
              eq(collabVotes.userId, me.id),
              inArray(
                collabVotes.entryId,
                rows.map((r) => r.entry.id)
              )
            )
          );
        myVotedIds = new Set(voteRows.map((v) => v.entryId));
      }

      return c.json({
        entries: rows.map((r) => ({
          id: r.entry.id,
          authorUserId: r.entry.authorUserId,
          authorName: r.authorName ?? 'Contributor',
          kind: r.entry.kind,
          title: r.entry.title,
          summary: r.entry.summary,
          externalUrl: r.entry.externalUrl,
          payloadJson: r.entry.payloadJson ?? null,
          status: r.entry.status,
          votesCount: r.entry.votesCount,
          votedByMe: myVotedIds.has(r.entry.id),
          createdAt: toIsoString(r.entry.createdAt)!,
          updatedAt: toIsoString(r.entry.updatedAt)!,
        })),
      });
    })
    .post('/api/collab/entries', zValidator('json', createCollabEntrySchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);

      const body = c.req.valid('json');
      const now = new Date();
      const [created] = await db
        .insert(collabEntries)
        .values({
          authorUserId: me.id,
          kind: body.kind,
          title: body.title,
          summary: body.summary,
          externalUrl: body.externalUrl ?? null,
          payloadJson: body.payloadJson ?? null,
          status: 'open',
          votesCount: 1,
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      await db
        .insert(collabVotes)
        .values({
          entryId: created.id,
          userId: me.id,
          createdAt: now,
        })
        .onConflictDoNothing();

      return c.json(
        {
          entry: {
            id: created.id,
            authorUserId: created.authorUserId,
            authorName: me.name,
            kind: created.kind,
            title: created.title,
            summary: created.summary,
            externalUrl: created.externalUrl,
            payloadJson: created.payloadJson ?? null,
            status: created.status,
            votesCount: created.votesCount,
            votedByMe: true,
            createdAt: toIsoString(created.createdAt)!,
            updatedAt: toIsoString(created.updatedAt)!,
          },
        },
        201
      );
    })
    .post('/api/collab/entries/:id/vote', async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);

      const id = c.req.param('id');
      const [entry] = await db
        .select()
        .from(collabEntries)
        .where(eq(collabEntries.id, id))
        .limit(1);
      if (!entry) return c.json({ error: 'Entry not found' }, 404);

      const [existingVote] = await db
        .select({ id: collabVotes.id })
        .from(collabVotes)
        .where(and(eq(collabVotes.entryId, id), eq(collabVotes.userId, me.id)))
        .limit(1);

      let votedByMe: boolean;
      if (existingVote) {
        await db.delete(collabVotes).where(eq(collabVotes.id, existingVote.id));
        votedByMe = false;
      } else {
        await db.insert(collabVotes).values({
          entryId: id,
          userId: me.id,
        });
        votedByMe = true;
      }

      const [voteTotal] = await db
        .select({ value: count() })
        .from(collabVotes)
        .where(eq(collabVotes.entryId, id));
      const votesCount = Number(voteTotal?.value ?? 0);

      await db
        .update(collabEntries)
        .set({ votesCount, updatedAt: new Date() })
        .where(eq(collabEntries.id, id));

      return c.json({ id, votedByMe, votesCount });
    })
    .patch('/api/collab/entries/:id', zValidator('json', updateCollabEntrySchema), async (c) => {
      const me = await getSessionUser(c);
      if (!me) return c.json({ error: 'Unauthorized' }, 401);

      const id = c.req.param('id');
      const [entry] = await db
        .select()
        .from(collabEntries)
        .where(eq(collabEntries.id, id))
        .limit(1);
      if (!entry) return c.json({ error: 'Entry not found' }, 404);

      const body = c.req.valid('json');
      const isAuthor = entry.authorUserId === me.id;
      const isAdmin = me.role === 'admin';
      if (!isAuthor && !isAdmin) {
        return c.json({ error: 'Forbidden' }, 403);
      }
      if (body.status !== undefined && !isAdmin) {
        return c.json({ error: 'Only admins can change entry status' }, 403);
      }

      const updates: Partial<typeof collabEntries.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (body.status !== undefined) updates.status = body.status;
      if (body.title !== undefined) updates.title = body.title;
      if (body.summary !== undefined) updates.summary = body.summary;

      const [updated] = await db
        .update(collabEntries)
        .set(updates)
        .where(eq(collabEntries.id, id))
        .returning();

      return c.json({
        entry: {
          id: updated.id,
          authorUserId: updated.authorUserId,
          kind: updated.kind,
          title: updated.title,
          summary: updated.summary,
          externalUrl: updated.externalUrl,
          payloadJson: updated.payloadJson ?? null,
          status: updated.status,
          votesCount: updated.votesCount,
          createdAt: toIsoString(updated.createdAt)!,
          updatedAt: toIsoString(updated.updatedAt)!,
        },
      });
    })

    // Dynamic OpenGraph / Twitter Card HTML Injector for shared item links
    .get('/items/:id', async (c) => {
      const accept = c.req.header('Accept') ?? '';
      if (!accept.includes('text/html') && ports.indexHtmlTemplate === undefined) {
        return c.notFound();
      }
      if (!accept.includes('text/html')) {
        return c.notFound();
      }

      const id = c.req.param('id');
      const template = ports.indexHtmlTemplate
        ? await ports.indexHtmlTemplate()
        : `<!doctype html><html><head><!--OG_TAGS--></head><body><div id="root"></div></body></html>`;

      const [item] = await db.select().from(items).where(eq(items.id, id)).limit(1);
      if (!item) {
        return c.html(template, 404);
      }

      const baseUrl = ports.baseUrl ?? new URL(c.req.url).origin;
      const html = injectItemOgTags(
        template,
        {
          id: item.id,
          name: item.name,
          description: item.description,
          intent: item.intent,
          category: item.category,
          displayArea: item.displayArea,
          imageUrls: item.imageUrls,
        },
        baseUrl
      );
      return c.html(html);
    });

  return { app, auth };
}

export type AppType = ReturnType<typeof createApp>['app'];
