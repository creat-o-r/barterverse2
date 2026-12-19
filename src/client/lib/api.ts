import type {
  CommsMessageDTO,
  CommsPresenceDTO,
  CommsRoomScope,
  CommsRoomSummaryDTO,
  ProjectBridgeDTO,
  ProjectBridgeEvent,
  ProjectBridgeKind,
} from '../../core/comms/types';
import type {
  CalibrationPoint,
  ChatMessageDTO,
  CreateItemInput,
  CycleProposal,
  DeliveryMethod,
  DismissReason,
  EdgeSignals,
  Flexibility,
  GeneratedImageCandidateDTO,
  GenerateListingImagesInput,
  GoldenBenchmarkReport,
  ItemCondition,
  ItemIntent,
  ItemKind,
  ItemLocationEntry,
  ItemStatus,
  ListingScope,
  LogisticsPreferences,
  MatcherExecutionMode,
  MatchResultCard,
  NotificationDTO,
  NotificationPreferences,
  OutcomeEventType,
  ProposalKind,
  PushSubscriptionSummaryDTO,
  StrategyWeights,
  SubListingDraft,
  TradeStatus,
  UserPreferences,
  UserPrivacy,
  WeightFitProposal,
} from '../../core/domain/types';
import type { OpenLabGateEvaluation } from '../../core/learning/open-lab-gate';
import type {
  CollabEntryKind,
  CollabEntryStatus,
  GrowthRoleClaimStatus,
  GrowthRoleDefinition,
  GrowthRoleKey,
  NodeManifest,
  NodeProfile,
  PeerStatus,
  PortableItemEnvelope,
  ProtocolConformanceReport,
} from '../../core/network/protocol';
import type { QuickListImageAttachment } from '../../core/quick-list';
import {
  formatPlatformProviderName,
  getPlatformAiProvider,
  setPlatformAiProvider,
  trackAiActivity,
} from './ai-activity';

export type { QuickListImageAttachment };

export interface UserLocationDTO {
  id: string;
  userId: string;
  label: string;
  lat: number | null;
  lng: number | null;
  displayArea: string;
  isDefault: boolean;
  createdAt: string;
}

export interface UserBlockDTO {
  id: string;
  blockerUserId: string;
  blockedUserId: string;
  blockedUserName?: string;
  reason: string;
  createdAt: string;
}

export interface UserProfileDTO {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image?: string | null;
  bio: string;
  role: 'user' | 'admin';
  privacy: UserPrivacy;
  ratingAvg: number;
  ratingsCount: number;
  tradesCompleted: number;
  preferences: UserPreferences;
  logisticsPreferences: LogisticsPreferences;
  preferredMatcherStrategy: string;
  locations?: UserLocationDTO[];
}

export interface TraderFilterRef {
  id: string;
  name?: string;
  ratingAvg?: number;
  tradesCompleted?: number;
}

export interface PublicTraderProfileDTO {
  id: string;
  name: string;
  image?: string | null;
  bio: string;
  privacy: UserPrivacy;
  ratingAvg: number;
  ratingsCount: number;
  tradesCompleted: number;
  areas: string[];
  listingCounts: {
    total: number;
    offerTrade: number;
    want: number;
    offerGift: number;
  };
}

export interface ItemDTO {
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
  parentItem?: ItemDTO | null;
  subListings?: ItemDTO[];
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
  locationId: string | null;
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
  distanceKm?: number | null;
  linkedReturnWants?: ItemDTO[];
  createdAt: string;
  updatedAt: string;
}

export interface ItemsListResponse {
  items: ItemDTO[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

export interface ItemsFilterParams {
  q?: string;
  intent?: ItemIntent | '';
  listingScope?: ListingScope | '';
  parentItemId?: string;
  topLevelOnly?: boolean;
  category?: string;
  itemKind?: ItemKind | '';
  condition?: ItemCondition | '';
  lat?: number | null;
  lng?: number | null;
  maxDistanceKm?: number | null;
  deliveryMethod?: DeliveryMethod | '';
  minScore?: number | null;
  sort?: 'best_match' | 'newest' | 'closest' | 'highest_rated';
  hasImages?: boolean;
  photosFirst?: boolean;
  page?: number;
  limit?: number;
  ownerId?: string;
  status?: ItemStatus | '';
}

export interface QuickListDraftItem {
  clientId?: string;
  existingItemId?: string | null;
  existingStatus?: ItemStatus;
  intent: ItemIntent;
  listingScope?: ListingScope;
  parentItemId?: string | null;
  itemKind: ItemKind;
  flexibility: Flexibility;
  condition: ItemCondition;
  category: string;
  name: string;
  description: string;
  imageUrls?: string[];
  locations?: ItemLocationEntry[];
  estimatedValueTier: number;
  deliveryMethods: DeliveryMethod[];
  specifications: Record<string, string>;
  desiredCategories: string[];
  desiredSummary?: string;
  returnWants: Array<{
    name: string;
    category: string;
    description?: string;
    flexibility?: Flexibility;
    estimatedValueTier?: number;
  }>;
  subListings?: SubListingDraft[];
}

export interface QuickListChangeDTO {
  kind: 'added' | 'updated' | 'removed';
  clientId?: string;
  itemName: string;
  detail?: string;
}

export interface QuickListParseResponse {
  assistantReply: string;
  extractedItems: QuickListDraftItem[];
  mode?: 'replace' | 'append';
  changes?: QuickListChangeDTO[];
  suggestedProjectName?: string;
  suggestedProjectVisibility?: 'private' | 'shared';
}

export interface QuickListCommitResponse {
  createdItems: ItemDTO[];
  updatedItems?: ItemDTO[];
  savedStatus?: 'draft' | 'available';
  project?: ProjectDTO | null;
}

export interface MatchesQueryResponse {
  queryItem: ItemDTO;
  strategyId: string;
  compareStrategyId?: string | null;
  mode: MatcherExecutionMode;
  matches: MatchResultCard[];
  cycles: CycleProposal[];
  latencyMs?: number;
}

export interface ProjectDTO {
  id: string;
  ownerId: string;
  ownerName?: string;
  name: string;
  description: string;
  visibility: 'private' | 'shared';
  itemCount?: number;
  uniqueOwnerCount?: number;
  offerCount?: number;
  wantCount?: number;
  giftCount?: number;
  previewImageUrls?: string[];
  contributedByMe?: boolean;
  items?: Array<ItemDTO & { addedByUserId?: string }>;
  createdAt: string;
  updatedAt: string;
}

export interface TradeLegDTO {
  id: string;
  tradeOfferId: string;
  fromUserId: string;
  fromUserName?: string;
  toUserId: string;
  toUserName?: string;
  itemId: string;
  itemName?: string;
  itemImageUrl?: string | null;
  itemIntent?: ItemIntent;
  itemListingScope?: ListingScope;
  itemParentItemId?: string | null;
  wantItemId: string | null;
  wantItemName?: string | null;
  isPartial?: boolean;
  specifiedScope?: string | null;
  subItemId?: string | null;
  subItemName?: string | null;
}

export interface TradeParticipantDTO {
  id: string;
  tradeOfferId: string;
  userId: string;
  userName?: string;
  acceptedAt: string | null;
  completedAt: string | null;
  rejectedAt: string | null;
}

export interface TradeOfferDTO {
  id: string;
  initiatorUserId: string;
  title: string;
  notes: string;
  status: TradeStatus;
  proposalKind?: ProposalKind;
  cycleDepth: number;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  legs: TradeLegDTO[];
  participants: TradeParticipantDTO[];
  hasRatedByMe?: boolean;
}

export interface MatcherStrategyDTO {
  id: string;
  version: string;
  label: string;
  kind: 'server' | 'client_byo';
  costTier: 'free' | 'platform_quota' | 'user_byo';
  status: 'active' | 'candidate' | 'shadow' | 'retired';
  weightsJson: StrategyWeights;
  calibrationJson: CalibrationPoint[];
  metricsJson: {
    ndcgAt10?: number;
    cyclePrecision?: number;
    dealbreakerFalsePositiveRate?: number;
    avgReward?: number;
    impressions?: number;
    [key: string]: unknown;
  };
  alphaSuccess: number;
  betaFailure: number;
  updatedAt: string;
}

export interface JudgeAuditItemDTO {
  outcomeId: string;
  impressionId: string;
  queryItemId: string;
  queryItemName?: string;
  candidateItemId: string | null;
  candidateItemName?: string;
  strategyId: string;
  strategyScore: number;
  judgeScore: number;
  judgeNotes: string;
  promotedToGolden: boolean;
  createdAt: string;
}

export interface ModerationReportDTO {
  id: string;
  reporterUserId: string | null;
  reporterName?: string | null;
  targetType: 'item' | 'user' | 'message';
  targetId: string;
  reason: string;
  severity: 'low' | 'medium' | 'high';
  status: 'open' | 'resolved' | 'dismissed';
  resolutionNotes: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface AdminOverviewDTO {
  strategies: MatcherStrategyDTO[];
  latestGoldenReport: GoldenBenchmarkReport | null;
  flaggedAudits: JudgeAuditItemDTO[];
  weightProposals: WeightFitProposal[];
  moderationReports: ModerationReportDTO[];
  totals?: {
    users: number;
    items: number;
    trades: number;
    impressions: number;
    outcomes: number;
  };
}

export interface CollabEntryDTO {
  id: string;
  authorUserId: string | null;
  authorName: string;
  kind: CollabEntryKind;
  title: string;
  summary: string;
  externalUrl: string | null;
  payloadJson: Record<string, unknown> | null;
  status: CollabEntryStatus;
  votesCount: number;
  votedByMe?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CollabCicdStageDTO {
  id: string;
  label: string;
  command?: string;
  url?: string;
}

export interface CollabCicdInfoDTO {
  environment: string;
  gitSha: string | null;
  repoUrl: string;
  workflowUrl: string;
  commitUrl: string | null;
  pullsUrl: string;
  stagingUrl: string;
  productionUrl: string;
  stages: CollabCicdStageDTO[];
}

export interface GrowthPulseDTO {
  availableItems: number;
  giftItems: number;
  linkedWants: number;
  sharedPools: number;
  activeOrCompletedTrades: number;
  activeRoleClaims: number;
  openRoleTypes: number;
}

export interface GrowthRoleClaimDTO {
  id: string;
  roleKey: GrowthRoleKey;
  userId: string;
  userName: string;
  userTradesCompleted: number;
  userRatingAvg: number;
  focusArea: string;
  commitmentNote: string;
  projectId: string | null;
  projectName: string | null;
  status: GrowthRoleClaimStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CollabRolesResponse {
  catalog: GrowthRoleDefinition[];
  claims: GrowthRoleClaimDTO[];
  sharedPools: Array<{ id: string; name: string }>;
}

export interface CollabSummaryDTO {
  totalEntries: number;
  byKind: Record<CollabEntryKind, number>;
  byStatus: Record<CollabEntryStatus, number>;
  goldenFixtureCount: number;
  activePeerCount: number;
  latestGoldenReport: GoldenBenchmarkReport | null;
  gateEvaluation: OpenLabGateEvaluation | null;
  cicd?: CollabCicdInfoDTO;
  growthPulse?: GrowthPulseDTO;
}

export interface NetworkPeerDTO {
  id: string;
  origin: string;
  nodeId: string;
  name: string;
  protocolVersion: string;
  region: string | null;
  profile?: NodeProfile;
  publicKey?: string | null;
  status: PeerStatus;
  capabilities: string[];
  lastSeenAt: string | null;
  lastSyncedAt?: string | null;
  lastSyncError?: string | null;
  syncedItemsCount?: number;
  addedByUserId: string | null;
  addedByName?: string | null;
  createdAt: string;
}

export interface NetworkFeedResponse {
  protocolVersion: string;
  originNode: string;
  publicKey?: string | null;
  keyAlgorithm?: 'Ed25519' | null;
  page: number;
  limit: number;
  total: number;
  items: PortableItemEnvelope[];
}

export interface RemoteItemDTO {
  id: string;
  peerId: string;
  peerName: string;
  peerProfile: NodeProfile;
  originNode: string;
  canonicalUri: string;
  remoteItemId: string;
  intent: ItemIntent;
  itemKind: ItemKind;
  flexibility: Flexibility;
  condition: ItemCondition;
  category: string;
  name: string;
  description: string;
  imageUrls: string[];
  specifications: Record<string, string>;
  deliveryMethods: DeliveryMethod[];
  displayArea: string | null;
  desiredCategories: string[];
  desiredSummary: string | null;
  ownerHandle: string;
  ownerRatingAvg: number;
  ownerTradesCompleted: number;
  signatureVerified: boolean;
  remoteUpdatedAt: string;
  syncedAt: string;
}

export interface RemoteItemsListResponse {
  items: RemoteItemDTO[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

export interface ImportMyDataResponse {
  ok: boolean;
  importedLocations: number;
  importedProjects: number;
  importedItems: number;
  skippedItems: number;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: unknown;

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, {
    credentials: 'include',
    ...init,
    headers,
  });

  const text = await res.text();
  let parsed: unknown = null;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { message: text };
    }
  }

  if (!res.ok) {
    const errObj = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
    const msg =
      (typeof errObj.error === 'string' && errObj.error) ||
      (typeof errObj.message === 'string' && errObj.message) ||
      `Request failed (${res.status})`;
    const code = typeof errObj.code === 'string' ? errObj.code : undefined;
    throw new ApiError(msg, res.status, code, parsed);
  }

  return parsed as T;
}

function buildQuery(params: Record<string, string | number | boolean | null | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      qs.set(k, String(v));
    }
  }
  const str = qs.toString();
  return str ? `?${str}` : '';
}

function platformProviderLabel(): string {
  return formatPlatformProviderName(getPlatformAiProvider()).label;
}

export const api = {
  // Health
  async getHealth() {
    const res = await request<{
      ok: boolean;
      environment?: string;
      gitSha?: string | null;
      aiProvider: string;
      googleOAuthEnabled?: boolean;
      demoLoginEnabled?: boolean;
      emailDeliveryConfigured?: boolean;
      webPushConfigured?: boolean;
      ts: string;
    }>('/api/health');
    setPlatformAiProvider(res.aiProvider);
    return res;
  },

  // Auth & Profile
  signInEmail(email: string, password: string) {
    return request<{ user?: UserProfileDTO; token?: string }>('/api/auth/sign-in/email', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },
  signInGoogle(callbackURL: string) {
    return request<{ url?: string; redirect?: boolean }>('/api/auth/sign-in/social', {
      method: 'POST',
      body: JSON.stringify({ provider: 'google', callbackURL }),
    });
  },
  signUpEmail(alias: string, email: string, password: string) {
    return request<{ user?: UserProfileDTO; token?: string }>('/api/auth/sign-up/email', {
      method: 'POST',
      body: JSON.stringify({ name: alias, email, password }),
    });
  },
  signOut() {
    return request<{ success?: boolean }>('/api/auth/sign-out', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
  async getMe(): Promise<UserProfileDTO | null> {
    try {
      const res = await request<{ user?: UserProfileDTO } | UserProfileDTO>('/api/me');
      if (res && typeof res === 'object' && 'user' in res) {
        return res.user ?? null;
      }
      return (res as UserProfileDTO) ?? null;
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        return null;
      }
      throw err;
    }
  },
  updateMe(payload: {
    alias?: string;
    name?: string;
    bio?: string;
    privacy?: UserPrivacy;
    preferredMatcherStrategy?: string;
    preferences?: Partial<Omit<UserPreferences, 'notifications'>> & {
      notifications?: Partial<NotificationPreferences>;
    };
    logisticsPreferences?: Partial<LogisticsPreferences>;
  }) {
    return request<{ user: UserProfileDTO }>('/api/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  verifyDev() {
    return request<{
      ok?: boolean;
      emailVerified?: boolean;
      verificationEmailSent?: boolean;
      user?: UserProfileDTO;
    }>('/api/me/verify-dev', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
  getLocations() {
    return request<{ locations: UserLocationDTO[] }>('/api/me/locations');
  },
  createLocation(payload: {
    label: string;
    lat?: number | null;
    lng?: number | null;
    displayArea: string;
    isDefault?: boolean;
  }) {
    return request<{ location: UserLocationDTO }>('/api/me/locations', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateLocation(
    id: string,
    payload: {
      label?: string;
      lat?: number | null;
      lng?: number | null;
      displayArea?: string;
      isDefault?: boolean;
    }
  ) {
    return request<{ location: UserLocationDTO }>(`/api/me/locations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  deleteLocation(id: string) {
    return request<{ ok: boolean }>(`/api/me/locations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  searchPlaces(q: string) {
    return request<{
      results: Array<{ displayArea: string; subtitle: string; lat: number; lng: number }>;
    }>(`/api/locations/search?q=${encodeURIComponent(q)}`);
  },
  reverseGeocode(lat: number, lng: number) {
    return request<{ displayArea: string; lat: number; lng: number }>(
      `/api/locations/reverse?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`
    );
  },
  getBlocks() {
    return request<{ blocks: UserBlockDTO[] }>('/api/me/blocks');
  },
  blockUser(blockedUserId: string, reason?: string) {
    return request<{ block: UserBlockDTO }>('/api/me/blocks', {
      method: 'POST',
      body: JSON.stringify({ blockedUserId, reason: reason ?? '' }),
    });
  },
  unblockUser(blockedUserId: string) {
    return request<{ ok: boolean }>(`/api/me/blocks/${encodeURIComponent(blockedUserId)}`, {
      method: 'DELETE',
    });
  },
  getTraderProfile(id: string) {
    return request<{ trader: PublicTraderProfileDTO }>(`/api/users/${encodeURIComponent(id)}`);
  },

  // Items & Uploads
  listItems(filters: ItemsFilterParams = {}) {
    const qs = buildQuery({
      q: filters.q,
      intent: filters.intent,
      listingScope: filters.listingScope,
      parentItemId: filters.parentItemId,
      topLevelOnly: filters.topLevelOnly ? 'true' : undefined,
      category: filters.category,
      itemKind: filters.itemKind,
      condition: filters.condition,
      lat: filters.lat,
      lng: filters.lng,
      maxDistanceKm: filters.maxDistanceKm,
      deliveryMethod: filters.deliveryMethod,
      minScore: filters.minScore,
      sort: filters.sort,
      hasImages: filters.hasImages ? 'true' : undefined,
      photosFirst: filters.photosFirst ? 'true' : undefined,
      page: filters.page,
      limit: filters.limit,
      ownerId: filters.ownerId,
      status: filters.status,
    });
    return request<ItemsListResponse>(`/api/items${qs}`);
  },
  getItem(id: string) {
    return request<{ item: ItemDTO }>(`/api/items/${encodeURIComponent(id)}`);
  },
  createItem(input: CreateItemInput) {
    return request<{
      item: ItemDTO;
      createdReturnWants?: ItemDTO[];
      createdSubListings?: ItemDTO[];
    }>('/api/items', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  createSubListing(parentId: string, payload: SubListingDraft) {
    return request<{ item: ItemDTO; parentItem: ItemDTO }>(
      `/api/items/${encodeURIComponent(parentId)}/sub-listings`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  generateListingImages(input: GenerateListingImagesInput) {
    return trackAiActivity(
      {
        kind: 'image_gen',
        label: 'Generating listing images',
        detail: input.title || input.category || 'General listing',
        source: 'platform',
        provider: getPlatformAiProvider() ?? 'platform',
      },
      () =>
        request<{ candidates: GeneratedImageCandidateDTO[]; provider: string }>(
          '/api/items/generate-images',
          {
            method: 'POST',
            body: JSON.stringify(input),
          }
        )
    );
  },
  updateItem(id: string, patch: Partial<Omit<CreateItemInput, 'status'>> & { status?: ItemStatus }) {
    return request<{ item: ItemDTO }>(`/api/items/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },
  deleteItem(id: string) {
    return request<{ ok: boolean }>(`/api/items/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  bulkUpdateItemLocations(payload: {
    itemIds: string[];
    mode: 'replace' | 'add';
    locations: ItemLocationEntry[];
  }) {
    return request<{ updatedCount: number; items: ItemDTO[] }>('/api/items/bulk-locations', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async uploadImage(file: File): Promise<{ url: string; key: string }> {
    const form = new FormData();
    form.append('file', file);
    return request<{ url: string; key: string }>('/api/uploads', {
      method: 'POST',
      body: form,
    });
  },

  // Quick-List
  parseQuickList(
    text: string,
    history?: Array<{ role: 'user' | 'assistant'; content: string }>,
    opts?: {
      currentDrafts?: QuickListDraftItem[];
      images?: QuickListImageAttachment[];
      projectName?: string;
      projectVisibility?: 'private' | 'shared';
    }
  ) {
    const isRefining = Boolean(opts?.currentDrafts && opts.currentDrafts.length > 0);
    const hasImages = Boolean(opts?.images && opts.images.length > 0);
    return trackAiActivity(
      {
        kind: 'quick_list',
        label: hasImages
          ? 'Auto-List from Photo'
          : isRefining
            ? 'Quick-List Refine'
            : 'Quick-List Extract',
        detail:
          text.slice(0, 48) ||
          (hasImages ? `${opts!.images!.length} photo${opts!.images!.length > 1 ? 's' : ''}` : undefined),
        source: 'platform',
        provider: platformProviderLabel(),
      },
      () =>
        request<QuickListParseResponse>('/api/quick-list/parse', {
          method: 'POST',
          body: JSON.stringify({
            text,
            history,
            currentDrafts: opts?.currentDrafts,
            images: opts?.images,
            projectName: opts?.projectName,
            projectVisibility: opts?.projectVisibility,
          }),
        })
    );
  },
  commitQuickList(payload: {
    items: QuickListDraftItem[];
    publishMode?: 'publish' | 'draft';
    saveAsProject?: boolean;
    projectId?: string;
    projectName?: string;
    projectDescription?: string;
    projectVisibility?: 'private' | 'shared';
  }) {
    return request<QuickListCommitResponse>('/api/quick-list/commit', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Matching & Outcomes
  getMatches(
    itemId: string,
    opts?: { strategyId?: string; mode?: MatcherExecutionMode; compareStrategyId?: string }
  ) {
    const qs = buildQuery({
      strategyId: opts?.strategyId,
      mode: opts?.mode,
      compareStrategyId: opts?.compareStrategyId,
    });
    const run = () => request<MatchesQueryResponse>(`/api/matches/${encodeURIComponent(itemId)}${qs}`);
    if (
      opts?.strategyId === 'fast_llm_edge@v1' ||
      opts?.strategyId === 'frontier_bundle@v1'
    ) {
      return trackAiActivity(
        {
          kind: 'deep_rerank',
          label: 'AI Match Scoring',
          detail: opts.strategyId,
          source: 'platform',
          provider: platformProviderLabel(),
        },
        run
      );
    }
    return run();
  },
  rerankMatches(itemId: string, strategyId = 'frontier_bundle@v1') {
    return trackAiActivity(
      {
        kind: 'deep_rerank',
        label: 'Deep Match Audit',
        detail: strategyId,
        source: 'platform',
        provider: platformProviderLabel(),
      },
      () =>
        request<MatchesQueryResponse>(`/api/matches/${encodeURIComponent(itemId)}/rerank`, {
          method: 'POST',
          body: JSON.stringify({ strategyId }),
        })
    );
  },
  saveUserMatchOverride(payload: {
    fromItemId: string;
    toItemId: string;
    strategyId: string;
    signals: EdgeSignals;
  }) {
    return request<{ ok: boolean }>('/api/matches/user-override', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  recordMatchOutcome(payload: {
    impressionId: string;
    eventType: OutcomeEventType;
    reasonCode?: DismissReason;
  }) {
    return request<{ ok: boolean; rewardWeight?: number }>('/api/matches/outcomes', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  explainMatch(payload: {
    queryItemId: string;
    candidateItemId: string;
    signals?: EdgeSignals;
  }) {
    return trackAiActivity(
      {
        kind: 'explain',
        label: 'Match Rationale',
        source: 'platform',
        provider: platformProviderLabel(),
      },
      () =>
        request<{ rationale: string; negotiationTips?: string[] }>('/api/matches/explain', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
    );
  },

  // Projects
  listProjects() {
    return request<{ projects: ProjectDTO[] }>('/api/projects');
  },
  getProject(id: string) {
    return request<{ project: ProjectDTO }>(`/api/projects/${encodeURIComponent(id)}`);
  },
  createProject(payload: { name: string; description?: string; visibility: 'private' | 'shared' }) {
    return request<{ project: ProjectDTO }>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateProject(
    id: string,
    payload: { name?: string; description?: string; visibility?: 'private' | 'shared' }
  ) {
    return request<{ project: ProjectDTO }>(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  deleteProject(id: string) {
    return request<{ ok: boolean }>(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  addProjectItem(projectId: string, itemId: string) {
    return request<{ ok: boolean }>(`/api/projects/${encodeURIComponent(projectId)}/items`, {
      method: 'POST',
      body: JSON.stringify({ itemId }),
    });
  },
  removeProjectItem(projectId: string, itemId: string) {
    return request<{ ok: boolean }>(
      `/api/projects/${encodeURIComponent(projectId)}/items/${encodeURIComponent(itemId)}`,
      { method: 'DELETE' }
    );
  },

  // Trades & Realtime Chat
  listTrades() {
    return request<{ trades: TradeOfferDTO[] }>('/api/trades');
  },
  createTrade(payload: {
    title: string;
    notes?: string;
    proposalKind?: ProposalKind;
    cycleDepth?: number;
    expiresInHours?: number;
    legs: Array<{
      fromUserId: string;
      toUserId: string;
      itemId: string;
      wantItemId?: string | null;
      isPartial?: boolean;
      specifiedScope?: string | null;
      subItemId?: string | null;
    }>;
  }) {
    return request<{ trade: TradeOfferDTO }>('/api/trades', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  acceptTrade(id: string) {
    return request<{ trade: TradeOfferDTO }>(`/api/trades/${encodeURIComponent(id)}/accept`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
  completeTrade(id: string) {
    return request<{ trade: TradeOfferDTO }>(`/api/trades/${encodeURIComponent(id)}/complete`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
  cancelTrade(id: string, reason?: string) {
    return request<{ trade: TradeOfferDTO }>(`/api/trades/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason: reason ?? '' }),
    });
  },
  rateTrade(
    id: string,
    payload: {
      rateeUserId: string;
      overall: number;
      responsiveness: number;
      accuracy: number;
      communication: number;
      comment: string;
    }
  ) {
    return request<{ ok: boolean }>(`/api/trades/${encodeURIComponent(id)}/rate`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  getTradeMessages(id: string) {
    return request<{ messages: ChatMessageDTO[] }>(`/api/trades/${encodeURIComponent(id)}/messages`);
  },
  sendTradeMessage(id: string, body: string) {
    return request<{ message: ChatMessageDTO }>(`/api/trades/${encodeURIComponent(id)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    });
  },
  askAiNegotiator(id: string, prompt?: string) {
    return trackAiActivity(
      {
        kind: 'negotiate',
        label: 'AI Negotiator',
        source: 'platform',
        provider: platformProviderLabel(),
      },
      () =>
        request<{ message: ChatMessageDTO; suggestions?: string[] }>(
          `/api/trades/${encodeURIComponent(id)}/negotiate`,
          {
            method: 'POST',
            body: JSON.stringify({ prompt: prompt ?? '' }),
          }
        )
    );
  },

  // Reports & BYO-AI Proxy
  createReport(payload: {
    targetType: 'item' | 'user' | 'message';
    targetId: string;
    reason: string;
    severity?: 'low' | 'medium' | 'high';
  }) {
    return request<{ report: ModerationReportDTO }>('/api/reports', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  byoProxy(payload: {
    url: string;
    method?: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: unknown;
  }) {
    return request<{ status: number; data: unknown }>('/api/byo-ai/proxy', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Learning & Admin
  listStrategies() {
    return request<{ strategies: MatcherStrategyDTO[] }>('/api/learning/strategies');
  },
  getAdminOverview() {
    return request<AdminOverviewDTO>('/api/admin/overview');
  },
  runGoldenBenchmark() {
    return request<{ report: GoldenBenchmarkReport }>('/api/admin/learning/run-golden', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
  auditSampleWithJudge(limit = 5) {
    return trackAiActivity(
      {
        kind: 'judge_audit',
        label: 'Frontier Judge Audit',
        detail: `${limit} samples`,
        source: 'platform',
        provider: platformProviderLabel(),
      },
      () =>
        request<{ audited: JudgeAuditItemDTO[] }>('/api/admin/learning/audit-sample', {
          method: 'POST',
          body: JSON.stringify({ limit }),
        })
    );
  },
  promoteAuditToGolden(outcomeId: string) {
    return request<{ ok: boolean; fixtureId?: string }>('/api/admin/learning/promote-golden', {
      method: 'POST',
      body: JSON.stringify({ outcomeId }),
    });
  },
  fitWeights(targetStrategyId = 'learned_ltr@v1') {
    return request<{ proposal: WeightFitProposal }>('/api/admin/learning/fit-weights', {
      method: 'POST',
      body: JSON.stringify({ targetStrategyId }),
    });
  },
  approveWeightProposal(proposalId: string) {
    return request<{ ok: boolean; proposal?: WeightFitProposal }>(
      '/api/admin/learning/approve-proposal',
      {
        method: 'POST',
        body: JSON.stringify({ proposalId }),
      }
    );
  },
  rollbackWeightProposal(proposalId: string) {
    return request<{ ok: boolean; proposal?: WeightFitProposal }>(
      '/api/admin/learning/rollback-proposal',
      {
        method: 'POST',
        body: JSON.stringify({ proposalId }),
      }
    );
  },
  updateStrategyStatus(id: string, status: 'active' | 'candidate' | 'shadow' | 'retired') {
    return request<{ strategy: MatcherStrategyDTO }>(
      `/api/admin/strategies/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }
    );
  },
  resolveModerationReport(
    id: string,
    payload: { status: 'resolved' | 'dismissed'; resolutionNotes?: string }
  ) {
    return request<{ report: ModerationReportDTO }>(
      `/api/admin/moderation/${encodeURIComponent(id)}`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  // Open Collaborative Lab & Decentralized Network
  getNodeManifest() {
    return request<NodeManifest>('/api/network/node');
  },
  getNetworkFeed(page = 1, limit = 20) {
    return request<NetworkFeedResponse>(`/api/network/feed?page=${page}&limit=${limit}`);
  },
  listNetworkPeers() {
    return request<{ peers: NetworkPeerDTO[] }>('/api/network/peers');
  },
  proposeNetworkPeer(payload: { origin: string; name?: string; region?: string }) {
    return request<{ peer: NetworkPeerDTO; reachable: boolean }>('/api/network/peers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateNetworkPeer(id: string, payload: { status: PeerStatus; name?: string; region?: string }) {
    return request<{ peer: NetworkPeerDTO }>(`/api/network/peers/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  deleteNetworkPeer(id: string) {
    return request<{ ok: boolean; id: string }>(`/api/network/peers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  verifyProtocolPeer(origin: string) {
    return request<ProtocolConformanceReport>('/api/network/verify', {
      method: 'POST',
      body: JSON.stringify({ origin }),
    });
  },
  syncNetworkPeers() {
    return request<{
      syncedPeers: number;
      upsertedItems: number;
      rejectedItems: number;
      errors: string[];
    }>('/api/network/sync', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
  listRemoteItems(
    filters: {
      q?: string;
      intent?: ItemIntent | '';
      category?: string;
      itemKind?: ItemKind | '';
      peerOrigin?: string;
      page?: number;
      limit?: number;
    } = {}
  ) {
    const qs = buildQuery({
      q: filters.q,
      intent: filters.intent,
      category: filters.category,
      itemKind: filters.itemKind,
      peerOrigin: filters.peerOrigin,
      page: filters.page,
      limit: filters.limit,
    });
    return request<RemoteItemsListResponse>(`/api/network/remote-items${qs}`);
  },
  getExportMeUrl() {
    return '/api/network/export/me';
  },
  importMyData(bundle: unknown) {
    return request<ImportMyDataResponse>('/api/network/import/me', {
      method: 'POST',
      body: JSON.stringify(bundle),
    });
  },
  getCollabSummary(runCheck = false) {
    return request<CollabSummaryDTO>(`/api/collab/summary${runCheck ? '?runCheck=1' : ''}`);
  },
  listCollabEntries(params?: { kind?: CollabEntryKind | ''; status?: CollabEntryStatus | '' }) {
    const qs = new URLSearchParams();
    if (params?.kind) qs.set('kind', params.kind);
    if (params?.status) qs.set('status', params.status);
    const suffix = qs.toString();
    return request<{ entries: CollabEntryDTO[] }>(
      `/api/collab/entries${suffix ? `?${suffix}` : ''}`
    );
  },
  createCollabEntry(payload: {
    kind: CollabEntryKind;
    title: string;
    summary: string;
    externalUrl?: string | null;
    payloadJson?: Record<string, unknown> | null;
  }) {
    return request<{ entry: CollabEntryDTO }>('/api/collab/entries', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  toggleCollabVote(id: string) {
    return request<{ id: string; votedByMe: boolean; votesCount: number }>(
      `/api/collab/entries/${encodeURIComponent(id)}/vote`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    );
  },
  updateCollabEntry(
    id: string,
    payload: { status?: CollabEntryStatus; title?: string; summary?: string }
  ) {
    return request<{ entry: CollabEntryDTO }>(`/api/collab/entries/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  // Embedded Social Comms
  getCommsInbox() {
    return request<{ rooms: CommsRoomSummaryDTO[]; totalUnread: number }>('/api/comms/inbox');
  },
  startDm(payload: { targetUserId: string; contextItemId?: string | null; initialMessage?: string }) {
    return request<{ room: CommsRoomSummaryDTO }>('/api/comms/dm', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  getCommsRoom(scope: CommsRoomScope, entityId: string) {
    return request<{
      room: {
        id: string;
        roomKey: string;
        scope: CommsRoomScope;
        entityId: string;
        title: string;
        metadataJson: Record<string, unknown>;
        lastMessageAt: string | null;
        lastMessagePreview: string | null;
      };
      messages: CommsMessageDTO[];
      presence: CommsPresenceDTO;
    }>(`/api/comms/rooms/${encodeURIComponent(scope)}/${encodeURIComponent(entityId)}`);
  },
  markCommsRoomRead(scope: CommsRoomScope, entityId: string) {
    return request<{ ok: boolean; readAt: string }>(
      `/api/comms/rooms/${encodeURIComponent(scope)}/${encodeURIComponent(entityId)}/read`,
      { method: 'POST', body: JSON.stringify({}) }
    );
  },
  sendCommsMessage(
    scope: CommsRoomScope,
    entityId: string,
    payload: {
      body?: string;
      card?:
        | {
            cardType: 'counter_offer';
            title?: string;
            offeredItemId: string;
            requestedItemId: string;
            targetUserId: string;
            note?: string;
          }
        | {
            cardType: 'meetup_proposal';
            locationLabel: string;
            deliveryMethod: DeliveryMethod;
            proposedTimeIso: string;
            notes?: string;
          }
        | {
            cardType: 'missing_hop_card';
            offeringItemName: string;
            neededDescription: string;
            neededCategory: string;
          };
    }
  ) {
    return request<{ message: CommsMessageDTO }>(
      `/api/comms/rooms/${encodeURIComponent(scope)}/${encodeURIComponent(entityId)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  actOnCommsCard(
    scope: CommsRoomScope,
    entityId: string,
    messageId: string,
    payload: { action: 'accept' | 'decline' | 'confirm' | 'fill'; itemId?: string; note?: string }
  ) {
    return request<{ ok: boolean; message?: CommsMessageDTO; tradeOfferId?: string }>(
      `/api/comms/rooms/${encodeURIComponent(scope)}/${encodeURIComponent(entityId)}/cards/${encodeURIComponent(messageId)}/action`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  quickListInRoom(scope: CommsRoomScope, entityId: string, text: string) {
    return request<{
      message: CommsMessageDTO;
      createdItems: Array<{ id: string; name: string; category: string; intent: ItemIntent }>;
    }>(`/api/comms/rooms/${encodeURIComponent(scope)}/${encodeURIComponent(entityId)}/quick-list`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
  },
  askRoomAiAssist(scope: CommsRoomScope, entityId: string, prompt?: string) {
    return request<{ message: CommsMessageDTO; suggestions: string[] }>(
      `/api/comms/rooms/${encodeURIComponent(scope)}/${encodeURIComponent(entityId)}/ai-assist`,
      {
        method: 'POST',
        body: JSON.stringify({ prompt: prompt ?? '' }),
      }
    );
  },
  sendFederatedMessage(payload: { remoteItemId?: string; threadId?: string; body: string }) {
    return request<{
      room: CommsRoomSummaryDTO;
      message: CommsMessageDTO;
      delivered: boolean;
      deliveryError?: string | null;
    }>('/api/comms/federated/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  listProjectBridges(projectId: string) {
    return request<{ bridges: ProjectBridgeDTO[] }>(
      `/api/projects/${encodeURIComponent(projectId)}/bridges`
    );
  },
  createProjectBridge(
    projectId: string,
    payload: {
      kind: ProjectBridgeKind;
      label: string;
      webhookUrl: string;
      events: ProjectBridgeEvent[];
    }
  ) {
    return request<{ bridge: ProjectBridgeDTO }>(
      `/api/projects/${encodeURIComponent(projectId)}/bridges`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  deleteProjectBridge(projectId: string, bridgeId: string) {
    return request<{ ok: boolean }>(
      `/api/projects/${encodeURIComponent(projectId)}/bridges/${encodeURIComponent(bridgeId)}`,
      { method: 'DELETE' }
    );
  },
  listCollabRoles() {
    return request<CollabRolesResponse>('/api/collab/roles');
  },
  claimCollabRole(payload: {
    roleKey: GrowthRoleKey;
    focusArea: string;
    commitmentNote?: string;
    projectId?: string | null;
    status?: GrowthRoleClaimStatus;
  }) {
    return request<{ claim: GrowthRoleClaimDTO }>('/api/collab/roles/claim', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateCollabRoleClaim(
    id: string,
    payload: {
      focusArea?: string;
      commitmentNote?: string;
      projectId?: string | null;
      status?: GrowthRoleClaimStatus;
    }
  ) {
    return request<{ claim: GrowthRoleClaimDTO }>(
      `/api/collab/roles/claims/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }
    );
  },
  releaseCollabRoleClaim(id: string) {
    return request<{ ok: boolean; id: string }>(
      `/api/collab/roles/claims/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
      }
    );
  },

  // PWA Notifications & Web Push
  getNotificationConfig() {
    return request<{ pushSupportedOnServer: boolean; vapidPublicKey: string | null }>(
      '/api/notifications/config'
    );
  },
  listNotifications() {
    return request<{ notifications: NotificationDTO[]; unreadCount: number }>('/api/notifications');
  },
  markNotificationRead(id: string) {
    return request<{ ok: boolean; unreadCount: number }>(
      `/api/notifications/${encodeURIComponent(id)}/read`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    );
  },
  markAllNotificationsRead() {
    return request<{ ok: boolean; unreadCount: number }>('/api/notifications/read-all', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
  listPushSubscriptions() {
    return request<{ subscriptions: PushSubscriptionSummaryDTO[] }>(
      '/api/notifications/subscriptions'
    );
  },
  subscribePush(payload: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    deviceLabel?: string | null;
  }) {
    return request<{ subscription: PushSubscriptionSummaryDTO }>(
      '/api/notifications/subscriptions',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },
  unsubscribePush(payload: { id?: string; endpoint?: string }) {
    return request<{ ok: boolean }>('/api/notifications/subscriptions', {
      method: 'DELETE',
      body: JSON.stringify(payload),
    });
  },
  sendTestNotification() {
    return request<{
      notification: NotificationDTO | null;
      pushConfigured: boolean;
      pushAttempted: number;
      pushDelivered: number;
      pushFailed: number;
    }>('/api/notifications/test', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },
};
