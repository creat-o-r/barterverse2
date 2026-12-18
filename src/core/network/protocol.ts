import { z } from 'zod';
import type {
  DeliveryMethod,
  Flexibility,
  ItemCondition,
  ItemIntent,
  ItemKind,
} from '../domain/types';

export const BARTERVERSE_PROTOCOL_VERSION = 'barterverse/0.1';
export const OPEN_SOURCE_REPO_URL = 'https://github.com/creat-o-r/barterverse2';
export const OPEN_SOURCE_LICENSE = 'all rights reserved';
export const STAGING_DEPLOY_URL = 'https://barterverse2-staging.tlayenplatform.workers.dev';
export const PRODUCTION_DEPLOY_URL = 'https://barterverse2.tlayenplatform.workers.dev';

export const COLLAB_ENTRY_KINDS = ['design', 'test', 'dev', 'network'] as const;
export type CollabEntryKind = (typeof COLLAB_ENTRY_KINDS)[number];

export const COLLAB_ENTRY_STATUSES = ['open', 'exploring', 'shipped'] as const;
export type CollabEntryStatus = (typeof COLLAB_ENTRY_STATUSES)[number];

export const PEER_STATUSES = ['proposed', 'active', 'offline'] as const;
export type PeerStatus = (typeof PEER_STATUSES)[number];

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

export interface NodeManifest {
  protocolVersion: string;
  nodeId: string;
  name: string;
  origin: string;
  region: string | null;
  mode: 'standalone' | 'federated';
  environment: string;
  gitSha: string | null;
  openSourceRepo: string;
  license: string;
  capabilities: string[];
  endpoints: {
    manifest: string;
    feed: string;
    peers: string;
    health: string;
    collabSummary: string;
  };
  stats: {
    publicItems: number;
    activePeers: number;
    openProposals: number;
  };
  generatedAt: string;
}

export interface PortableItemEnvelope {
  protocolVersion: string;
  canonicalUri: string;
  originNode: string;
  itemId: string;
  intent: ItemIntent;
  itemKind: ItemKind;
  flexibility: Flexibility;
  condition: ItemCondition;
  category: string;
  name: string;
  description: string;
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
  raw: string
): { ok: true; origin: string; hostname: string } | { ok: false; error: string } {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    return { ok: false, error: 'Peer origin must be a valid URL (e.g. https://node.example.org)' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Peer origin must use https://' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Peer origin must not include embedded credentials' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    isPrivateOrDisallowedIpv4(host) ||
    isPrivateOrDisallowedIpv6(host)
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
  environment?: string;
  gitSha?: string | null;
  openSourceRepo?: string;
  stats: {
    publicItems: number;
    activePeers: number;
    openProposals: number;
  };
}): NodeManifest {
  const cleanOrigin = opts.origin.replace(/\/+$/, '');
  return {
    protocolVersion: BARTERVERSE_PROTOCOL_VERSION,
    nodeId: buildNodeId(cleanOrigin),
    name: opts.name?.trim() || 'BarterVerse Community Node',
    origin: cleanOrigin,
    region: opts.region?.trim() || null,
    mode: opts.mode ?? (opts.stats.activePeers > 0 ? 'federated' : 'standalone'),
    environment: opts.environment ?? 'production',
    gitSha: opts.gitSha ?? null,
    openSourceRepo: opts.openSourceRepo?.trim() || OPEN_SOURCE_REPO_URL,
    license: OPEN_SOURCE_LICENSE,
    capabilities: [
      'multi-party-cycles',
      'byo-ai-zero-vault',
      'portable-export',
      'open-feed',
      'collaborative-qa',
      'open-lab-cicd',
    ],
    endpoints: {
      manifest: '/.well-known/barterverse-node.json',
      feed: '/api/network/feed',
      peers: '/api/network/peers',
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
    itemKind: ItemKind;
    flexibility: Flexibility;
    condition: ItemCondition;
    category: string;
    name: string;
    description: string;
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
    itemKind: item.itemKind,
    flexibility: item.flexibility,
    condition: item.condition,
    category: item.category,
    name: item.name,
    description: item.description,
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
  capabilities?: string[];
}

export async function probePeerManifest(
  origin: string,
  fetchImpl: typeof fetch = fetch
): Promise<PeerProbeResult> {
  const check = validateSafePeerOrigin(origin);
  if (!check.ok) {
    return { reachable: false };
  }

  try {
    const res = await fetchImpl(`${check.origin}/.well-known/barterverse-node.json`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) {
      return { reachable: false };
    }
    const json = (await res.json()) as Record<string, unknown>;
    if (!json || typeof json !== 'object') {
      return { reachable: false };
    }
    return {
      reachable: typeof json.protocolVersion === 'string',
      name: typeof json.name === 'string' ? json.name : undefined,
      nodeId: typeof json.nodeId === 'string' ? json.nodeId : undefined,
      protocolVersion: typeof json.protocolVersion === 'string' ? json.protocolVersion : undefined,
      region: typeof json.region === 'string' ? json.region : undefined,
      capabilities: Array.isArray(json.capabilities)
        ? json.capabilities.filter((c): c is string => typeof c === 'string')
        : undefined,
    };
  } catch {
    return { reachable: false };
  }
}
