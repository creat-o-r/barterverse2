import { z } from 'zod';
import type {
  DeliveryMethod,
  Flexibility,
  ItemCondition,
  ItemIntent,
  ItemKind,
  ListingScope,
} from '../domain/types';

export const BARTERVERSE_PROTOCOL_VERSION = 'barterverse/0.1';
export const OPEN_SOURCE_REPO_URL = 'https://github.com/creat-o-r/barterverse2';
export const OPEN_SOURCE_LICENSE = 'all rights reserved';
export const STAGING_DEPLOY_URL = 'https://barterverse2-staging.tlayenplatform.workers.dev';
export const PRODUCTION_DEPLOY_URL = 'https://barterverse2.tlayenplatform.workers.dev';

export const COLLAB_ENTRY_KINDS = ['design', 'growth', 'test', 'dev', 'network'] as const;
export type CollabEntryKind = (typeof COLLAB_ENTRY_KINDS)[number];

export const COLLAB_ENTRY_STATUSES = ['open', 'exploring', 'shipped'] as const;
export type CollabEntryStatus = (typeof COLLAB_ENTRY_STATUSES)[number];

export const GROWTH_ROLE_KEYS = [
  'pool_captain',
  'cycle_scout',
  'gift_catalyst',
  'story_chronicler',
  'campus_host',
  'community_ambassador',
] as const;
export type GrowthRoleKey = (typeof GROWTH_ROLE_KEYS)[number];

export const GROWTH_ROLE_CLAIM_STATUSES = ['active', 'completed'] as const;
export type GrowthRoleClaimStatus = (typeof GROWTH_ROLE_CLAIM_STATUSES)[number];

export interface GrowthRoleDefinition {
  key: GrowthRoleKey;
  title: string;
  loopLabel: string;
  summary: string;
  suggestedAction: string;
  targetMetric: string;
  shareTemplate: string;
}

export const GROWTH_ROLE_CATALOG: readonly GrowthRoleDefinition[] = [
  {
    key: 'pool_captain',
    title: 'Pool Organizer',
    loopLabel: 'Shared Pools',
    summary:
      'Start and look after a shared project pool around one topic (such as camera gear, music equipment, or web skills) so members have enough listings to find matches.',
    suggestedAction:
      'Create or pick a shared project pool, add a few clear offers with what you want in return, and invite others interested in that topic.',
    targetMetric: '15+ listings & 5 swaps in a pool',
    shareTemplate:
      'I set up a shared swap pool on BarterVerse. Post something you can offer and what you would take in return to find direct or 3-way trades without cash.',
  },
  {
    key: 'cycle_scout',
    title: '3-Way Match Helper',
    loopLabel: '3-Way Swaps',
    summary:
      'Look for 2-person trade chains that just need one more item or skill to complete a 3-way swap, and help invite someone who fits.',
    suggestedAction:
      'Check Matches & 3-Way Swaps for open chains and share a short note in a relevant group asking if anyone has the missing item.',
    targetMetric: 'Help complete 3 three-way swaps',
    shareTemplate:
      'We have two sides of a 3-way trade lined up on BarterVerse and just need one more person to complete it. Take a look if you have what we are looking for.',
  },
  {
    key: 'gift_catalyst',
    title: 'Gift Host',
    loopLabel: 'Gift It Forward',
    summary:
      'Post useful free items or small favors to help newcomers get started, and encourage recipients to list something spare of their own when they can.',
    suggestedAction:
      'List 2 or 3 helpful Gift It Forward items in a shared pool and remind recipients they can add an item in one sentence with Quick-List.',
    targetMetric: '10 gifts shared with the community',
    shareTemplate:
      'Sharing a few free Gift It Forward items on BarterVerse. Feel free to claim one if you can use it, and list something spare of your own if you want to pass it on.',
  },
  {
    key: 'story_chronicler',
    title: 'Swap Story Writer',
    loopLabel: 'Completed Swaps',
    summary:
      'Share short, honest recaps of completed trades and 3-way swaps so people can see how non-cash trading works in practice.',
    suggestedAction:
      'Follow up on a completed trade (with everyone’s permission) and post a brief recap with a link to the pool.',
    targetMetric: '3 completed swap recaps shared',
    shareTemplate:
      'Here is how a recent multi-person trade came together on BarterVerse without any cash changing hands. Feel free to browse the pool or add what you have.',
  },
  {
    key: 'campus_host',
    title: 'Local Swap Host',
    loopLabel: 'Local Meetups',
    summary:
      'Organize a weekend swap for a neighborhood, campus, makerspace, or club where members list items ahead of time and meet locally to exchange.',
    suggestedAction:
      'Pick a weekend and a public meetup spot, ask participants to list items by Friday, and review matches together on Saturday.',
    targetMetric: '20 neighbors or members participating',
    shareTemplate:
      'Organizing a local swap this weekend on BarterVerse. List a few items or skills by Friday so we can match trades on Saturday and hand off in person on Sunday.',
  },
  {
    key: 'community_ambassador',
    title: 'Community Connector',
    loopLabel: 'Partner Groups',
    summary:
      'Connect hobby clubs, repair cafes, neighborhood groups, or other BarterVerse community hubs so members have more people to trade with.',
    suggestedAction:
      'Introduce a local group organizer to Shared Pools, or connect another community hub in the Network tab.',
    targetMetric: '2 partner groups or connected hubs',
    shareTemplate:
      'Our group is using BarterVerse to organize member trades and shared pools while keeping everyone’s data exportable. Happy to connect our communities if yours wants to join.',
  },
] as const;

export const PEER_STATUSES = ['proposed', 'active', 'offline'] as const;
export type PeerStatus = (typeof PEER_STATUSES)[number];

export const NODE_PROFILES = ['full', 'protocol_only'] as const;
export type NodeProfile = (typeof NODE_PROFILES)[number];

export const TEST_CASE_OUTCOMES = [
  'should_match',
  'dealbreaker',
  'unfair_value',
  'cycle',
] as const;
export type TestCaseOutcome = (typeof TEST_CASE_OUTCOMES)[number];

export const createCollabEntrySchema = z.object({
  kind: z.enum(COLLAB_ENTRY_KINDS),
  title: z.string().trim().min(3).max(140),
  summary: z.string().trim().min(8).max(1200),
  externalUrl: z
    .string()
    .trim()
    .url()
    .refine((u) => u.startsWith('https://') || u.startsWith('http://'), {
      message: 'External URL must use http:// or https://',
    })
    .optional()
    .nullable(),
  payloadJson: z.record(z.string(), z.unknown()).optional().nullable(),
});

export const updateCollabEntrySchema = z.object({
  status: z.enum(COLLAB_ENTRY_STATUSES).optional(),
  title: z.string().trim().min(3).max(140).optional(),
  summary: z.string().trim().min(8).max(1200).optional(),
});

export const upsertRoleClaimSchema = z.object({
  roleKey: z.enum(GROWTH_ROLE_KEYS),
  focusArea: z.string().trim().min(3).max(120),
  commitmentNote: z.string().trim().max(280).optional().default(''),
  projectId: z.string().trim().min(1).max(120).optional().nullable(),
  status: z.enum(GROWTH_ROLE_CLAIM_STATUSES).optional().default('active'),
});

export const updateRoleClaimSchema = z.object({
  focusArea: z.string().trim().min(3).max(120).optional(),
  commitmentNote: z.string().trim().max(280).optional(),
  projectId: z.string().trim().min(1).max(120).optional().nullable(),
  status: z.enum(GROWTH_ROLE_CLAIM_STATUSES).optional(),
});

export const proposePeerSchema = z.object({
  origin: z.string().trim().min(8).max(300),
  name: z.string().trim().min(2).max(100).optional(),
  region: z.string().trim().max(80).optional(),
});

export const updatePeerSchema = z.object({
  status: z.enum(PEER_STATUSES),
  name: z.string().trim().min(2).max(100).optional(),
  region: z.string().trim().max(80).optional(),
});

export const verifyPeerOriginSchema = z.object({
  origin: z.string().trim().min(8).max(300),
});

export const importPortableUserBundleSchema = z.object({
  protocolVersion: z.string().optional(),
  profile: z
    .object({
      name: z.string().min(1).max(120).optional(),
      bio: z.string().max(2000).optional(),
      privacy: z.enum(['public', 'members_only', 'private']).optional(),
      preferences: z.record(z.string(), z.unknown()).optional(),
      logisticsPreferences: z.record(z.string(), z.unknown()).optional(),
      preferredMatcherStrategy: z.string().optional(),
    })
    .optional(),
  applyProfileSettings: z.boolean().optional().default(false),
  locations: z
    .array(
      z.object({
        label: z.string().min(1).max(80),
        displayArea: z.string().min(1).max(120),
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        isDefault: z.boolean().optional().default(false),
      })
    )
    .max(25)
    .optional()
    .default([]),
  projects: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string().min(1).max(120),
        description: z.string().max(2000).optional().default(''),
        visibility: z.enum(['private', 'shared']).optional().default('private'),
      })
    )
    .max(25)
    .optional()
    .default([]),
  items: z
    .array(
      z.object({
        intent: z.enum(['offer_trade', 'offer_gift', 'want']),
        itemKind: z.enum(['physical', 'service', 'digital']).optional().default('physical'),
        flexibility: z.enum(['strict', 'category', 'any']).optional().default('category'),
        condition: z
          .enum(['new', 'like_new', 'good', 'fair', 'for_parts', 'not_applicable'])
          .optional()
          .default('good'),
        status: z.enum(['available', 'pending', 'traded', 'archived']).optional(),
        category: z.string().min(1).max(80),
        name: z.string().min(2).max(180),
        description: z.string().min(3).max(4000),
        specifications: z.record(z.string(), z.string()).optional().default({}),
        estimatedValueTier: z.number().int().min(1).max(5).optional(),
        displayArea: z.string().max(120).optional().nullable(),
        deliveryMethods: z
          .array(z.enum(['pickup', 'ship', 'local_delivery', 'public_meetup', 'digital']))
          .optional()
          .default(['public_meetup']),
        desiredCategories: z.array(z.string().max(80)).optional().default([]),
        desiredSummary: z.string().max(1000).optional().nullable(),
        linkedOfferId: z.string().optional().nullable(),
      })
    )
    .max(100)
    .optional()
    .default([]),
});

export interface NodeManifest {
  protocolVersion: string;
  nodeId: string;
  name: string;
  origin: string;
  region: string | null;
  mode: 'standalone' | 'federated';
  profile: NodeProfile;
  environment: string;
  gitSha: string | null;
  publicKey: string | null;
  keyAlgorithm: 'Ed25519' | null;
  openSourceRepo: string;
  license: string;
  capabilities: string[];
  endpoints: {
    manifest: string;
    feed: string;
    inbox?: string;
    peers: string;
    remoteItems: string;
    health: string;
    collabSummary: string;
  };
  stats: {
    publicItems: number;
    activePeers: number;
    openProposals: number;
    remoteItems?: number;
  };
  generatedAt: string;
}

export interface PortableItemEnvelope {
  protocolVersion: string;
  canonicalUri: string;
  originNode: string;
  itemId: string;
  intent: ItemIntent;
  listingScope?: ListingScope;
  parentItemId?: string | null;
  itemKind: ItemKind;
  flexibility: Flexibility;
  condition: ItemCondition;
  category: string;
  name: string;
  description: string;
  imageUrls: string[];
  specifications: Record<string, string>;
  estimatedValueTier: number;
  deliveryMethods: DeliveryMethod[];
  displayArea: string | null;
  desiredCategories: string[];
  desiredSummary: string | null;
  ownerHandle: string;
  ownerTrust: {
    ratingAvg: number;
    tradesCompleted: number;
  };
  updatedAt: string;
  signature?: string;
}

export interface ProtocolCheckItem {
  id:
    | 'origin_safety'
    | 'manifest_reachable'
    | 'manifest_cors'
    | 'manifest_schema'
    | 'feed_reachable'
    | 'feed_privacy'
    | 'envelope_signatures';
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface ProtocolConformanceReport {
  origin: string;
  passed: boolean;
  checks: ProtocolCheckItem[];
  manifest?: {
    nodeId?: string;
    name?: string;
    protocolVersion?: string;
    profile?: string;
    publicKey?: string | null;
    capabilities?: string[];
  };
  sampleItemsCount: number;
}

export function buildNodeId(origin: string): string {
  try {
    const parsed = new URL(origin);
    const slug = parsed.hostname
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    if (!slug || slug === 'localhost' || slug === '127-0-0-1') {
      return 'bv-node-local';
    }
    return `bv-node-${slug}`;
  } catch {
    return 'bv-node-local';
  }
}

function isPrivateOrDisallowedIpv4(hostname: string): boolean {
  const parts = hostname.split('.');
  if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/.test(p))) {
    return false;
  }
  const octets = parts.map((p) => Number(p));
  if (octets.some((n) => n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = octets;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isPrivateOrDisallowedIpv6(hostname: string): boolean {
  const clean = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!clean.includes(':')) return false;
  if (clean === '::' || clean === '::1') return true;
  if (clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80')) return true;
  if (clean.startsWith('::ffff:')) {
    const mapped = clean.slice('::ffff:'.length);
    if (isPrivateOrDisallowedIpv4(mapped)) return true;
  }
  return false;
}

export function validateSafePeerOrigin(
  raw: string,
  opts?: { allowLocalPeers?: boolean }
): { ok: true; origin: string; hostname: string } | { ok: false; error: string } {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return { ok: false, error: 'Peer origin must be a valid URL (e.g. https://node.example.org)' };
  }

  const host = parsed.hostname.toLowerCase();
  const isLoopbackHttp =
    opts?.allowLocalPeers === true &&
    parsed.protocol === 'http:' &&
    (host === '127.0.0.1' || host === 'localhost');

  if (parsed.protocol !== 'https:' && !isLoopbackHttp) {
    return { ok: false, error: 'Peer origin must use https://' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Peer origin must not include embedded credentials' };
  }

  if (
    !isLoopbackHttp &&
    (!host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '0.0.0.0' ||
      isPrivateOrDisallowedIpv4(host) ||
      isPrivateOrDisallowedIpv6(host))
  ) {
    return { ok: false, error: 'Localhost, private IP, and internal network hosts are not allowed' };
  }

  return {
    ok: true,
    origin: parsed.origin,
    hostname: host,
  };
}

export function buildNodeManifest(opts: {
  origin: string;
  name?: string;
  region?: string | null;
  mode?: 'standalone' | 'federated';
  profile?: NodeProfile;
  environment?: string;
  gitSha?: string | null;
  publicKey?: string | null;
  keyAlgorithm?: 'Ed25519' | null;
  openSourceRepo?: string;
  stats: {
    publicItems: number;
    activePeers: number;
    openProposals: number;
    remoteItems?: number;
  };
}): NodeManifest {
  const cleanOrigin = opts.origin.replace(/\/+$/, '');
  const profile: NodeProfile = opts.profile ?? 'full';
  const capabilities =
    profile === 'protocol_only'
      ? [
          'protocol-only-profile',
          'open-feed',
          'ed25519-signed-feed',
          'federated-search',
          'federated-inbox',
        ]
      : [
          'multi-party-cycles',
          'byo-ai-zero-vault',
          'portable-export',
          'portable-import',
          'open-feed',
          'ed25519-signed-feed',
          'federated-search',
          'federated-inbox',
          'collaborative-qa',
          'collaborative-growth-roles',
          'open-lab-cicd',
        ];
  return {
    protocolVersion: BARTERVERSE_PROTOCOL_VERSION,
    nodeId: buildNodeId(cleanOrigin),
    name: opts.name?.trim() || 'BarterVerse Community Node',
    origin: cleanOrigin,
    region: opts.region?.trim() || null,
    mode: opts.mode ?? (opts.stats.activePeers > 0 ? 'federated' : 'standalone'),
    profile,
    environment: opts.environment ?? 'production',
    gitSha: opts.gitSha ?? null,
    publicKey: opts.publicKey ?? null,
    keyAlgorithm: opts.keyAlgorithm ?? (opts.publicKey ? 'Ed25519' : null),
    openSourceRepo: opts.openSourceRepo?.trim() || OPEN_SOURCE_REPO_URL,
    license: OPEN_SOURCE_LICENSE,
    capabilities,
    endpoints: {
      manifest: '/.well-known/barterverse-node.json',
      feed: '/api/network/feed',
      inbox: '/api/network/inbox',
      peers: '/api/network/peers',
      remoteItems: '/api/network/remote-items',
      health: '/api/health',
      collabSummary: '/api/collab/summary',
    },
    stats: opts.stats,
    generatedAt: new Date().toISOString(),
  };
}

export function toPortableItemEnvelope(
  item: {
    id: string;
    intent: ItemIntent;
    listingScope?: ListingScope;
    parentItemId?: string | null;
    itemKind: ItemKind;
    flexibility: Flexibility;
    condition: ItemCondition;
    category: string;
    name: string;
    description: string;
    imageUrls?: string[] | null;
    specifications?: Record<string, string> | null;
    estimatedValueTier: number;
    deliveryMethods?: DeliveryMethod[] | null;
    displayArea?: string | null;
    desiredCategories?: string[] | null;
    desiredSummary?: string | null;
    updatedAt: Date | string;
  },
  owner: {
    name: string;
    ratingAvg: number;
    tradesCompleted: number;
  },
  originNode: string
): PortableItemEnvelope {
  const cleanOrigin = originNode.replace(/\/+$/, '');
  const updatedAtIso =
    item.updatedAt instanceof Date ? item.updatedAt.toISOString() : new Date(item.updatedAt).toISOString();

  return {
    protocolVersion: BARTERVERSE_PROTOCOL_VERSION,
    canonicalUri: `${cleanOrigin}/items/${encodeURIComponent(item.id)}`,
    originNode: cleanOrigin,
    itemId: item.id,
    intent: item.intent,
    listingScope: item.listingScope ?? 'specific',
    parentItemId: item.parentItemId ?? null,
    itemKind: item.itemKind,
    flexibility: item.flexibility,
    condition: item.condition,
    category: item.category,
    name: item.name,
    description: item.description,
    imageUrls: Array.isArray(item.imageUrls) ? item.imageUrls : [],
    specifications: item.specifications ?? {},
    estimatedValueTier: item.estimatedValueTier,
    deliveryMethods: item.deliveryMethods ?? ['public_meetup'],
    displayArea: item.displayArea ?? null,
    desiredCategories: item.desiredCategories ?? [],
    desiredSummary: item.desiredSummary ?? null,
    ownerHandle: owner.name,
    ownerTrust: {
      ratingAvg: owner.ratingAvg,
      tradesCompleted: owner.tradesCompleted,
    },
    updatedAt: updatedAtIso,
  };
}

export interface PeerProbeResult {
  reachable: boolean;
  name?: string;
  nodeId?: string;
  protocolVersion?: string;
  region?: string;
  profile?: NodeProfile;
  publicKey?: string | null;
  feedPath?: string;
  capabilities?: string[];
}

export async function probePeerManifest(
  origin: string,
  fetchImpl: typeof fetch = fetch,
  opts?: { allowLocalPeers?: boolean }
): Promise<PeerProbeResult> {
  const check = validateSafePeerOrigin(origin, opts);
  if (!check.ok) {
    return { reachable: false };
  }

  try {
    const res = await fetchImpl(`${check.origin}/.well-known/barterverse-node.json`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) {
      return { reachable: false };
    }
    const json = (await res.json()) as Record<string, unknown>;
    if (!json || typeof json !== 'object') {
      return { reachable: false };
    }
    const endpoints =
      json.endpoints && typeof json.endpoints === 'object'
        ? (json.endpoints as Record<string, unknown>)
        : null;
    return {
      reachable: typeof json.protocolVersion === 'string',
      name: typeof json.name === 'string' ? json.name : undefined,
      nodeId: typeof json.nodeId === 'string' ? json.nodeId : undefined,
      protocolVersion: typeof json.protocolVersion === 'string' ? json.protocolVersion : undefined,
      region: typeof json.region === 'string' ? json.region : undefined,
      profile: json.profile === 'protocol_only' ? 'protocol_only' : 'full',
      publicKey: typeof json.publicKey === 'string' ? json.publicKey : null,
      feedPath: typeof endpoints?.feed === 'string' ? endpoints.feed : '/api/network/feed',
      capabilities: Array.isArray(json.capabilities)
        ? json.capabilities.filter((c): c is string => typeof c === 'string')
        : undefined,
    };
  } catch {
    return { reachable: false };
  }
}

export interface OneClickDeployLinks {
  vercelUrl: string;
  cloudflareUrl: string;
  renderUrl: string;
  dockerCommand: string;
  localCommand: string;
}

/**
 * Generates ready-to-click free-tier deploy URLs for either a full node or a headless protocol_only node.
 */
export function buildOneClickDeployLinks(
  currentOrigin: string,
  opts: {
    profile: NodeProfile;
    linkBootstrapPeer: boolean;
    repoUrl?: string;
  }
): OneClickDeployLinks {
  const repo = (opts.repoUrl?.trim() || OPEN_SOURCE_REPO_URL).replace(/\/+$/, '');
  const cleanOrigin = currentOrigin.replace(/\/+$/, '');
  const bootstrapEnv =
    opts.linkBootstrapPeer && /^https?:\/\//i.test(cleanOrigin) ? cleanOrigin : '';

  const vercelParams = new URLSearchParams({
    'repository-url': repo,
    'project-name':
      opts.profile === 'protocol_only' ? 'barterverse-protocol-node' : 'barterverse-node',
    env: 'BETTER_AUTH_SECRET,NODE_PROFILE,BOOTSTRAP_PEERS,NODE_NAME',
    envDescription:
      'Set BETTER_AUTH_SECRET (>=32 chars), NODE_PROFILE (full or protocol_only), and optional BOOTSTRAP_PEERS.',
    envLink: `${repo}/blob/main/docs/DECENTRALIZED_NETWORK.md`,
    stores: JSON.stringify([{ type: 'neon' }]),
  });

  const vercelUrl = `https://vercel.com/new/clone?${vercelParams.toString()}`;
  const cloudflareUrl = `https://deploy.workers.cloudflare.com/?url=${encodeURIComponent(repo)}`;
  const renderUrl = `https://render.com/deploy?repo=${encodeURIComponent(repo)}`;

  const bootstrapFlag = bootstrapEnv ? ` -e BOOTSTRAP_PEERS="${bootstrapEnv}"` : '';
  const dockerCommand = `docker run -p 3000:3000 -e NODE_PROFILE=${opts.profile} -e BETTER_AUTH_SECRET=$(openssl rand -hex 24) -e DATABASE_URL="<neon-postgres-url>"${bootstrapFlag} ghcr.io/creat-o-r/barterverse2:main`;
  const envPrefix =
    `NODE_PROFILE=${opts.profile}` +
    (bootstrapEnv ? ` BOOTSTRAP_PEERS="${bootstrapEnv}"` : '');
  const localCommand = `${envPrefix} PGLITE_DATA_DIR=.data/node npm start`;

  return {
    vercelUrl,
    cloudflareUrl,
    renderUrl,
    dockerCommand,
    localCommand,
  };
}

export const PROTOCOL_MANIFEST_TEMPLATE = `{
  "protocolVersion": "barterverse/0.1",
  "nodeId": "bv-node-my-community",
  "name": "My Community Barter Node",
  "origin": "https://barter.example.org",
  "mode": "federated",
  "profile": "protocol_only",
  "capabilities": ["protocol-only-profile", "open-feed", "federated-search"],
  "endpoints": {
    "manifest": "/.well-known/barterverse-node.json",
    "feed": "/api/network/feed"
  }
}`;

export const PROTOCOL_FEED_TEMPLATE = `{
  "protocolVersion": "barterverse/0.1",
  "originNode": "https://barter.example.org",
  "page": 1,
  "limit": 20,
  "total": 1,
  "items": [
    {
      "protocolVersion": "barterverse/0.1",
      "canonicalUri": "https://barter.example.org/items/sample-1",
      "originNode": "https://barter.example.org",
      "itemId": "sample-1",
      "intent": "offer_trade",
      "itemKind": "physical",
      "flexibility": "category",
      "condition": "good",
      "category": "Tools & DIY",
      "name": "Makita 18V Drill Kit",
      "description": "Includes charger and 2 batteries",
      "imageUrls": [],
      "specifications": { "brand": "Makita" },
      "estimatedValueTier": 3,
      "deliveryMethods": ["public_meetup", "pickup"],
      "displayArea": "Portland, OR",
      "desiredCategories": ["Photography", "Electronics"],
      "desiredSummary": "Open to camera gear or compact synth",
      "ownerHandle": "Alex",
      "ownerTrust": { "ratingAvg": 5, "tradesCompleted": 4 },
      "updatedAt": "2026-12-18T00:00:00.000Z"
    }
  ]
}`;

export const PROTOCOL_WORKER_SNIPPET = `import { Hono } from 'hono';

const app = new Hono();
const ORIGIN = 'https://barter.example.org';

app.get('/.well-known/barterverse-node.json', (c) => {
  c.header('Access-Control-Allow-Origin', '*');
  return c.json({
    protocolVersion: 'barterverse/0.1',
    nodeId: 'bv-node-custom',
    name: 'Custom Protocol Node',
    origin: ORIGIN,
    mode: 'standalone',
    profile: 'protocol_only',
    capabilities: ['protocol-only-profile', 'open-feed'],
    endpoints: { manifest: '/.well-known/barterverse-node.json', feed: '/api/network/feed' },
  });
});

app.get('/api/network/feed', (c) => {
  c.header('Access-Control-Allow-Origin', '*');
  return c.json({ protocolVersion: 'barterverse/0.1', originNode: ORIGIN, page: 1, limit: 20, total: 0, items: [] });
});

export default app;`;
