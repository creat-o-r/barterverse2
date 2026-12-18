import { and, eq, notInArray } from 'drizzle-orm';
import { networkPeers, remoteItems } from '../../db/schema';
import type { AppPorts } from '../ports';
import { verifyPortableEnvelope } from './crypto';
import {
  BARTERVERSE_PROTOCOL_VERSION,
  buildNodeId,
  probePeerManifest,
  validateSafePeerOrigin,
  type PeerProbeResult,
  type PortableItemEnvelope,
  type ProtocolCheckItem,
  type ProtocolConformanceReport,
} from './protocol';

const PRIVACY_LEAK_KEYS = new Set([
  'email',
  'password',
  'passwordhash',
  'token',
  'lat',
  'lng',
  'latitude',
  'longitude',
]);

function hasPrivacyLeak(obj: unknown): boolean {
  if (!obj || typeof obj !== 'object') return false;
  for (const [key, val] of Object.entries(obj as Record<string, unknown>)) {
    const lower = key.toLowerCase();
    if (PRIVACY_LEAK_KEYS.has(lower) && val !== null && val !== undefined) {
      return true;
    }
  }
  return false;
}

/**
 * Probes an external node against the barterverse/0.1 protocol specification
 * and verifies CORS, schema, privacy boundaries, and optional Ed25519 signatures.
 */
export async function verifyProtocolConformance(
  rawOrigin: string,
  opts?: { allowLocalPeers?: boolean; fetchImpl?: typeof fetch }
): Promise<ProtocolConformanceReport> {
  const fetchImpl = opts?.fetchImpl ?? fetch;
  const checks: ProtocolCheckItem[] = [];
  const originCheck = validateSafePeerOrigin(rawOrigin, {
    allowLocalPeers: opts?.allowLocalPeers,
  });

  if (!originCheck.ok) {
    checks.push({
      id: 'origin_safety',
      label: 'Origin & SSRF safety',
      status: 'fail',
      detail: originCheck.error,
    });
    return {
      origin: rawOrigin.trim(),
      passed: false,
      checks,
      sampleItemsCount: 0,
    };
  }

  const origin = originCheck.origin;
  checks.push({
    id: 'origin_safety',
    label: 'Origin & SSRF safety',
    status: 'pass',
    detail: `Allowed origin ${origin}`,
  });

  let manifestJson: Record<string, unknown> | null = null;
  let feedPath = '/api/network/feed';
  let publicKey: string | null = null;

  try {
    const res = await fetchImpl(`${origin}/.well-known/barterverse-node.json`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });

    if (!res.ok) {
      checks.push({
        id: 'manifest_reachable',
        label: 'Node manifest reachable',
        status: 'fail',
        detail: `/.well-known/barterverse-node.json returned HTTP ${res.status}`,
      });
      return { origin, passed: false, checks, sampleItemsCount: 0 };
    }

    checks.push({
      id: 'manifest_reachable',
      label: 'Node manifest reachable',
      status: 'pass',
      detail: 'HTTP 200 on /.well-known/barterverse-node.json',
    });

    const acao = res.headers.get('access-control-allow-origin');
    checks.push({
      id: 'manifest_cors',
      label: 'Public CORS header',
      status: acao ? 'pass' : 'warn',
      detail: acao ? `Access-Control-Allow-Origin: ${acao}` : 'Missing Access-Control-Allow-Origin header',
    });

    const parsed = (await res.json()) as Record<string, unknown>;
    manifestJson = parsed && typeof parsed === 'object' ? parsed : null;

    const endpoints =
      manifestJson?.endpoints && typeof manifestJson.endpoints === 'object'
        ? (manifestJson.endpoints as Record<string, unknown>)
        : null;
    if (typeof endpoints?.feed === 'string' && endpoints.feed.startsWith('/')) {
      feedPath = endpoints.feed;
    }
    if (typeof manifestJson?.publicKey === 'string' && manifestJson.publicKey.trim()) {
      publicKey = manifestJson.publicKey.trim();
    }

    const validSchema = Boolean(
      manifestJson &&
        typeof manifestJson.protocolVersion === 'string' &&
        manifestJson.protocolVersion.startsWith('barterverse/') &&
        typeof manifestJson.nodeId === 'string'
    );

    checks.push({
      id: 'manifest_schema',
      label: 'Manifest schema (barterverse/0.1)',
      status: validSchema ? 'pass' : 'fail',
      detail: validSchema
        ? `${String(manifestJson!.protocolVersion)} · profile=${String(manifestJson!.profile ?? 'full')}`
        : 'Manifest missing protocolVersion or nodeId',
    });

    if (!validSchema) {
      return { origin, passed: false, checks, sampleItemsCount: 0 };
    }
  } catch (err) {
    checks.push({
      id: 'manifest_reachable',
      label: 'Node manifest reachable',
      status: 'fail',
      detail: err instanceof Error ? err.message : 'Failed to fetch manifest',
    });
    return { origin, passed: false, checks, sampleItemsCount: 0 };
  }

  let sampleItems: PortableItemEnvelope[] = [];
  try {
    const feedRes = await fetchImpl(`${origin}${feedPath}?page=1&limit=10`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });

    if (!feedRes.ok) {
      checks.push({
        id: 'feed_reachable',
        label: 'Public feed reachable',
        status: 'fail',
        detail: `${feedPath} returned HTTP ${feedRes.status}`,
      });
      return {
        origin,
        passed: false,
        checks,
        manifest: {
          nodeId: typeof manifestJson?.nodeId === 'string' ? manifestJson.nodeId : undefined,
          name: typeof manifestJson?.name === 'string' ? manifestJson.name : undefined,
          protocolVersion:
            typeof manifestJson?.protocolVersion === 'string'
              ? manifestJson.protocolVersion
              : undefined,
          profile: typeof manifestJson?.profile === 'string' ? manifestJson.profile : 'full',
          publicKey,
        },
        sampleItemsCount: 0,
      };
    }

    const feedData = (await feedRes.json()) as { items?: unknown };
    const itemsArr = Array.isArray(feedData?.items) ? (feedData.items as PortableItemEnvelope[]) : null;
    if (!itemsArr) {
      checks.push({
        id: 'feed_reachable',
        label: 'Public feed reachable',
        status: 'fail',
        detail: `${feedPath} JSON did not return an items array`,
      });
      return { origin, passed: false, checks, sampleItemsCount: 0 };
    }

    sampleItems = itemsArr;
    checks.push({
      id: 'feed_reachable',
      label: 'Public feed reachable',
      status: 'pass',
      detail: `Returned ${sampleItems.length} portable envelope(s)`,
    });

    const leaked = sampleItems.some((item) => hasPrivacyLeak(item));
    checks.push({
      id: 'feed_privacy',
      label: 'Privacy boundary (no email / exact lat-lng)',
      status: leaked ? 'fail' : 'pass',
      detail: leaked
        ? 'Feed exposed restricted fields (email/password/token/lat/lng)'
        : 'All sampled envelopes respect public privacy boundaries',
    });

    if (publicKey && sampleItems.length > 0) {
      let validCount = 0;
      let invalidCount = 0;
      for (const envItem of sampleItems) {
        if (!envItem.signature) {
          invalidCount++;
          continue;
        }
        const ok = await verifyPortableEnvelope(envItem, publicKey);
        if (ok) validCount++;
        else invalidCount++;
      }
      checks.push({
        id: 'envelope_signatures',
        label: 'Ed25519 envelope signatures',
        status: invalidCount === 0 ? 'pass' : 'fail',
        detail:
          invalidCount === 0
            ? `Verified ${validCount}/${sampleItems.length} signed envelopes`
            : `${invalidCount} of ${sampleItems.length} envelopes failed Ed25519 verification`,
      });
    } else if (publicKey) {
      checks.push({
        id: 'envelope_signatures',
        label: 'Ed25519 envelope signatures',
        status: 'pass',
        detail: 'Ed25519 publicKey advertised (0 items currently published)',
      });
    } else {
      checks.push({
        id: 'envelope_signatures',
        label: 'Ed25519 envelope signatures',
        status: 'warn',
        detail: 'Static / unsigned node (no Ed25519 publicKey advertised)',
      });
    }
  } catch (err) {
    checks.push({
      id: 'feed_reachable',
      label: 'Public feed reachable',
      status: 'fail',
      detail: err instanceof Error ? err.message : 'Failed to fetch feed',
    });
  }

  const passed = checks.every((c) => c.status !== 'fail');
  return {
    origin,
    passed,
    checks,
    manifest: manifestJson
      ? {
          nodeId: typeof manifestJson.nodeId === 'string' ? manifestJson.nodeId : undefined,
          name: typeof manifestJson.name === 'string' ? manifestJson.name : undefined,
          protocolVersion:
            typeof manifestJson.protocolVersion === 'string'
              ? manifestJson.protocolVersion
              : undefined,
          profile: typeof manifestJson.profile === 'string' ? manifestJson.profile : 'full',
          publicKey,
          capabilities: Array.isArray(manifestJson.capabilities)
            ? manifestJson.capabilities.filter((x): x is string => typeof x === 'string')
            : undefined,
        }
      : undefined,
    sampleItemsCount: sampleItems.length,
  };
}

/**
 * Idempotently seeds `BOOTSTRAP_PEERS` into `network_peers` on startup/first request.
 */
export async function bootstrapConfiguredPeers(
  ports: AppPorts,
  fetchImpl: typeof fetch = fetch
): Promise<{ added: number }> {
  const candidates = (ports.bootstrapPeers ?? [])
    .map((p) => p.trim())
    .filter(Boolean);
  if (candidates.length === 0) {
    return { added: 0 };
  }

  const selfOrigin = ports.baseUrl?.replace(/\/+$/, '').toLowerCase();
  let added = 0;

  for (const raw of candidates) {
    const check = validateSafePeerOrigin(raw, { allowLocalPeers: ports.allowLocalPeers });
    if (!check.ok) continue;
    if (selfOrigin && check.origin.toLowerCase() === selfOrigin) continue;

    const [existing] = await ports.db.drizzle
      .select({ id: networkPeers.id })
      .from(networkPeers)
      .where(eq(networkPeers.origin, check.origin))
      .limit(1);
    if (existing) continue;

    const probe: PeerProbeResult = await probePeerManifest(check.origin, fetchImpl, {
      allowLocalPeers: ports.allowLocalPeers,
    });
    const now = new Date();

    await ports.db.drizzle
      .insert(networkPeers)
      .values({
        origin: check.origin,
        nodeId: probe.nodeId ?? buildNodeId(check.origin),
        name: probe.name ?? check.hostname,
        protocolVersion: probe.protocolVersion ?? BARTERVERSE_PROTOCOL_VERSION,
        region: probe.region ?? null,
        profile: probe.profile ?? 'full',
        publicKey: probe.publicKey ?? null,
        status: probe.reachable ? 'active' : 'proposed',
        capabilitiesJson: probe.capabilities ?? [],
        lastSeenAt: probe.reachable ? now : null,
        createdAt: now,
      })
      .onConflictDoNothing({ target: networkPeers.origin });

    added++;
  }

  return { added };
}

/**
 * Pulls `/api/network/feed` from an active peer, verifies Ed25519 signatures if published,
 * and reconciles `remote_items` for that peer.
 */
export async function syncPeerFeed(
  ports: AppPorts,
  peer: typeof networkPeers.$inferSelect,
  fetchImpl: typeof fetch = fetch
): Promise<{
  peerId: string;
  origin: string;
  upserted: number;
  rejected: number;
  error?: string;
}> {
  const originCheck = validateSafePeerOrigin(peer.origin, {
    allowLocalPeers: ports.allowLocalPeers,
  });
  if (!originCheck.ok) {
    await ports.db.drizzle
      .update(networkPeers)
      .set({ lastSyncedAt: new Date(), lastSyncError: originCheck.error })
      .where(eq(networkPeers.id, peer.id));
    return {
      peerId: peer.id,
      origin: peer.origin,
      upserted: 0,
      rejected: 0,
      error: originCheck.error,
    };
  }

  try {
    const probe = await probePeerManifest(peer.origin, fetchImpl, {
      allowLocalPeers: ports.allowLocalPeers,
    });
    const activePublicKey = probe.publicKey ?? peer.publicKey ?? null;
    const feedPath = probe.feedPath && probe.feedPath.startsWith('/') ? probe.feedPath : '/api/network/feed';

    const res = await fetchImpl(`${originCheck.origin}${feedPath}?page=1&limit=50`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(6000),
    });

    if (!res.ok) {
      throw new Error(`Feed HTTP ${res.status}`);
    }

    const body = (await res.json()) as { items?: PortableItemEnvelope[] };
    const feedItems = Array.isArray(body?.items) ? body.items : [];
    const now = new Date();
    const keptUris: string[] = [];
    let upserted = 0;
    let rejected = 0;

    for (const envItem of feedItems) {
      if (
        !envItem ||
        typeof envItem !== 'object' ||
        typeof envItem.canonicalUri !== 'string' ||
        typeof envItem.name !== 'string' ||
        hasPrivacyLeak(envItem)
      ) {
        rejected++;
        continue;
      }

      let signatureVerified = false;
      if (activePublicKey) {
        if (!envItem.signature) {
          rejected++;
          continue;
        }
        signatureVerified = await verifyPortableEnvelope(envItem, activePublicKey);
        if (!signatureVerified) {
          rejected++;
          continue;
        }
      }

      const remoteUpdatedAt = envItem.updatedAt ? new Date(envItem.updatedAt) : now;
      await ports.db.drizzle
        .insert(remoteItems)
        .values({
          peerId: peer.id,
          originNode: originCheck.origin,
          canonicalUri: envItem.canonicalUri,
          remoteItemId: String(envItem.itemId ?? envItem.canonicalUri),
          intent: envItem.intent,
          itemKind: envItem.itemKind ?? 'physical',
          flexibility: envItem.flexibility ?? 'category',
          condition: envItem.condition ?? 'good',
          category: envItem.category || 'General',
          name: envItem.name.slice(0, 180),
          description: (envItem.description ?? '').slice(0, 4000),
          imageUrls: Array.isArray(envItem.imageUrls) ? envItem.imageUrls.slice(0, 5) : [],
          specifications: envItem.specifications ?? {},
          estimatedValueTier: Math.min(5, Math.max(1, Math.round(envItem.estimatedValueTier ?? 3))),
          deliveryMethods: Array.isArray(envItem.deliveryMethods)
            ? envItem.deliveryMethods
            : ['public_meetup'],
          displayArea: envItem.displayArea ?? null,
          desiredCategories: Array.isArray(envItem.desiredCategories)
            ? envItem.desiredCategories
            : [],
          desiredSummary: envItem.desiredSummary ?? null,
          ownerHandle: envItem.ownerHandle || 'Community Trader',
          ownerRatingAvg: Number(envItem.ownerTrust?.ratingAvg ?? 0),
          ownerTradesCompleted: Number(envItem.ownerTrust?.tradesCompleted ?? 0),
          signatureVerified,
          remoteUpdatedAt: Number.isNaN(remoteUpdatedAt.getTime()) ? now : remoteUpdatedAt,
          syncedAt: now,
        })
        .onConflictDoUpdate({
          target: remoteItems.canonicalUri,
          set: {
            peerId: peer.id,
            originNode: originCheck.origin,
            intent: envItem.intent,
            itemKind: envItem.itemKind ?? 'physical',
            flexibility: envItem.flexibility ?? 'category',
            condition: envItem.condition ?? 'good',
            category: envItem.category || 'General',
            name: envItem.name.slice(0, 180),
            description: (envItem.description ?? '').slice(0, 4000),
            imageUrls: Array.isArray(envItem.imageUrls) ? envItem.imageUrls.slice(0, 5) : [],
            specifications: envItem.specifications ?? {},
            estimatedValueTier: Math.min(5, Math.max(1, Math.round(envItem.estimatedValueTier ?? 3))),
            deliveryMethods: Array.isArray(envItem.deliveryMethods)
              ? envItem.deliveryMethods
              : ['public_meetup'],
            displayArea: envItem.displayArea ?? null,
            desiredCategories: Array.isArray(envItem.desiredCategories)
              ? envItem.desiredCategories
              : [],
            desiredSummary: envItem.desiredSummary ?? null,
            ownerHandle: envItem.ownerHandle || 'Community Trader',
            ownerRatingAvg: Number(envItem.ownerTrust?.ratingAvg ?? 0),
            ownerTradesCompleted: Number(envItem.ownerTrust?.tradesCompleted ?? 0),
            signatureVerified,
            remoteUpdatedAt: Number.isNaN(remoteUpdatedAt.getTime()) ? now : remoteUpdatedAt,
            syncedAt: now,
          },
        });

      keptUris.push(envItem.canonicalUri);
      upserted++;
    }

    if (keptUris.length === 0) {
      await ports.db.drizzle.delete(remoteItems).where(eq(remoteItems.peerId, peer.id));
    } else {
      await ports.db.drizzle
        .delete(remoteItems)
        .where(and(eq(remoteItems.peerId, peer.id), notInArray(remoteItems.canonicalUri, keptUris)));
    }

    await ports.db.drizzle
      .update(networkPeers)
      .set({
        ...(probe.reachable && probe.name ? { name: probe.name } : {}),
        ...(probe.profile ? { profile: probe.profile } : {}),
        ...(activePublicKey ? { publicKey: activePublicKey } : {}),
        ...(probe.capabilities ? { capabilitiesJson: probe.capabilities } : {}),
        lastSeenAt: now,
        lastSyncedAt: now,
        lastSyncError: rejected > 0 ? `Rejected ${rejected} invalid item envelope(s)` : null,
        syncedItemsCount: upserted,
      })
      .where(eq(networkPeers.id, peer.id));

    return { peerId: peer.id, origin: peer.origin, upserted, rejected };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await ports.db.drizzle
      .update(networkPeers)
      .set({
        lastSyncedAt: new Date(),
        lastSyncError: msg.slice(0, 500),
      })
      .where(eq(networkPeers.id, peer.id));
    return { peerId: peer.id, origin: peer.origin, upserted: 0, rejected: 0, error: msg };
  }
}

export async function syncAllActivePeers(
  ports: AppPorts,
  fetchImpl: typeof fetch = fetch
): Promise<{ syncedPeers: number; upsertedItems: number; rejectedItems: number; errors: string[] }> {
  const activePeers = await ports.db.drizzle
    .select()
    .from(networkPeers)
    .where(eq(networkPeers.status, 'active'));

  let upsertedItems = 0;
  let rejectedItems = 0;
  const errors: string[] = [];

  for (const peer of activePeers) {
    const res = await syncPeerFeed(ports, peer, fetchImpl);
    upsertedItems += res.upserted;
    rejectedItems += res.rejected;
    if (res.error) errors.push(`${peer.origin}: ${res.error}`);
  }

  return {
    syncedPeers: activePeers.length,
    upsertedItems,
    rejectedItems,
    errors,
  };
}
