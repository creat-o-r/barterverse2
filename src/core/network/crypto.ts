import { eq } from 'drizzle-orm';
import { nodeSettings } from '../../db/schema';
import type { FederatedMessageEnvelope } from '../comms/types';
import type { DbPort } from '../ports';
import type { PortableItemEnvelope } from './protocol';

const SIGNING_SETTINGS_KEY = 'signing_keypair';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export interface NodeSigningIdentity {
  algorithm: 'Ed25519';
  publicKey: string;
  privateKey: CryptoKey;
}

interface StoredSigningRecord {
  algorithm: 'Ed25519';
  publicKey: string;
  publicJwk: JsonWebKey;
  privateJwk: JsonWebKey;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToBytes(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function sortRecordKeys(record: Record<string, string> | undefined | null): Record<string, string> {
  if (!record || typeof record !== 'object') return {};
  const sorted: Record<string, string> = {};
  for (const k of Object.keys(record).sort()) {
    sorted[k] = String(record[k] ?? '');
  }
  return sorted;
}

/**
 * Produces a deterministic JSON payload for signing/verifying a PortableItemEnvelope
 * regardless of JSONB key ordering across Postgres, Neon, or PGlite.
 */
export function canonicalizeEnvelopePayload(
  envelope: Omit<PortableItemEnvelope, 'signature'> | PortableItemEnvelope
): string {
  return JSON.stringify({
    protocolVersion: envelope.protocolVersion,
    canonicalUri: envelope.canonicalUri,
    originNode: envelope.originNode,
    itemId: envelope.itemId,
    intent: envelope.intent,
    itemKind: envelope.itemKind,
    flexibility: envelope.flexibility,
    condition: envelope.condition,
    category: envelope.category,
    name: envelope.name,
    description: envelope.description,
    imageUrls: Array.isArray(envelope.imageUrls) ? [...envelope.imageUrls] : [],
    specifications: sortRecordKeys(envelope.specifications),
    estimatedValueTier: envelope.estimatedValueTier,
    deliveryMethods: Array.isArray(envelope.deliveryMethods) ? [...envelope.deliveryMethods] : [],
    displayArea: envelope.displayArea ?? null,
    desiredCategories: Array.isArray(envelope.desiredCategories)
      ? [...envelope.desiredCategories]
      : [],
    desiredSummary: envelope.desiredSummary ?? null,
    ownerHandle: envelope.ownerHandle,
    ownerTrust: {
      ratingAvg: Number(envelope.ownerTrust?.ratingAvg ?? 0),
      tradesCompleted: Number(envelope.ownerTrust?.tradesCompleted ?? 0),
    },
    updatedAt: envelope.updatedAt,
  });
}

function parsePrivateJwkFromEnv(rawEnvKey?: string): JsonWebKey | null {
  const trimmed = rawEnvKey?.trim();
  if (!trimmed) return null;
  try {
    if (trimmed.startsWith('{')) {
      return JSON.parse(trimmed) as JsonWebKey;
    }
    const decoded = decoder.decode(base64UrlToBytes(trimmed));
    return JSON.parse(decoded) as JsonWebKey;
  } catch {
    return null;
  }
}

function derivePublicJwk(privateJwk: JsonWebKey): JsonWebKey {
  return {
    kty: privateJwk.kty ?? 'OKP',
    crv: privateJwk.crv ?? 'Ed25519',
    x: privateJwk.x,
    ext: true,
    key_ops: ['verify'],
  };
}

/**
 * Loads or initializes the persistent Ed25519 node signing identity using WebCrypto.
 * Persists generated keys in `node_settings` so serverless cold starts preserve identity.
 */
export async function ensureNodeSigningIdentity(
  db: DbPort,
  envPrivateKey?: string
): Promise<NodeSigningIdentity | null> {
  if (typeof globalThis.crypto?.subtle?.importKey !== 'function') {
    return null;
  }

  try {
    const envJwk = parsePrivateJwkFromEnv(envPrivateKey);
    if (envJwk && envJwk.x && envJwk.d) {
      const privateKey = await crypto.subtle.importKey(
        'jwk',
        envJwk,
        { name: 'Ed25519' },
        false,
        ['sign']
      );
      const pubJwk = derivePublicJwk(envJwk);
      const pubKeyObj = await crypto.subtle.importKey(
        'jwk',
        pubJwk,
        { name: 'Ed25519' },
        true,
        ['verify']
      );
      const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', pubKeyObj));
      return {
        algorithm: 'Ed25519',
        publicKey: bytesToBase64Url(rawPub),
        privateKey,
      };
    }

    const [existing] = await db.drizzle
      .select()
      .from(nodeSettings)
      .where(eq(nodeSettings.key, SIGNING_SETTINGS_KEY))
      .limit(1);

    if (existing?.valueJson) {
      const rec = existing.valueJson as unknown as StoredSigningRecord;
      if (rec.publicKey && rec.privateJwk) {
        const privateKey = await crypto.subtle.importKey(
          'jwk',
          rec.privateJwk,
          { name: 'Ed25519' },
          false,
          ['sign']
        );
        return {
          algorithm: 'Ed25519',
          publicKey: rec.publicKey,
          privateKey,
        };
      }
    }

    const generated = (await crypto.subtle.generateKey(
      { name: 'Ed25519' },
      true,
      ['sign', 'verify']
    )) as CryptoKeyPair;

    const [rawPub, publicJwk, privateJwk] = await Promise.all([
      crypto.subtle.exportKey('raw', generated.publicKey),
      crypto.subtle.exportKey('jwk', generated.publicKey),
      crypto.subtle.exportKey('jwk', generated.privateKey),
    ]);

    const record: StoredSigningRecord = {
      algorithm: 'Ed25519',
      publicKey: bytesToBase64Url(new Uint8Array(rawPub)),
      publicJwk,
      privateJwk,
    };

    await db.drizzle
      .insert(nodeSettings)
      .values({
        key: SIGNING_SETTINGS_KEY,
        valueJson: record as unknown as Record<string, unknown>,
      })
      .onConflictDoNothing();

    // Re-read in case a concurrent cold start won the insert race
    const [canonical] = await db.drizzle
      .select()
      .from(nodeSettings)
      .where(eq(nodeSettings.key, SIGNING_SETTINGS_KEY))
      .limit(1);

    const activeRec = (canonical?.valueJson as unknown as StoredSigningRecord) ?? record;
    const activePrivateKey = await crypto.subtle.importKey(
      'jwk',
      activeRec.privateJwk,
      { name: 'Ed25519' },
      false,
      ['sign']
    );

    return {
      algorithm: 'Ed25519',
      publicKey: activeRec.publicKey,
      privateKey: activePrivateKey,
    };
  } catch {
    return null;
  }
}

export async function signPortableEnvelope(
  envelope: Omit<PortableItemEnvelope, 'signature'> | PortableItemEnvelope,
  privateKey: CryptoKey
): Promise<string> {
  const payload = canonicalizeEnvelopePayload(envelope);
  const sigBuf = await crypto.subtle.sign(
    { name: 'Ed25519' },
    privateKey,
    encoder.encode(payload)
  );
  return bytesToBase64Url(new Uint8Array(sigBuf));
}

export async function verifyPortableEnvelope(
  envelope: PortableItemEnvelope,
  publicKeyBase64Url: string
): Promise<boolean> {
  if (!envelope.signature || !publicKeyBase64Url) return false;
  if (typeof globalThis.crypto?.subtle?.verify !== 'function') return false;

  try {
    const pubBytes = base64UrlToBytes(publicKeyBase64Url);
    const sigBytes = base64UrlToBytes(envelope.signature);
    const pubKey = await crypto.subtle.importKey(
      'raw',
      new Uint8Array(pubBytes),
      { name: 'Ed25519' },
      false,
      ['verify']
    );
    const payload = canonicalizeEnvelopePayload(envelope);
    return await crypto.subtle.verify(
      { name: 'Ed25519' },
      pubKey,
      new Uint8Array(sigBytes),
      encoder.encode(payload)
    );
  } catch {
    return false;
  }
}

export function canonicalizeFederatedMessagePayload(
  envelope: Omit<FederatedMessageEnvelope, 'signature'> | FederatedMessageEnvelope
): string {
  return JSON.stringify({
    protocolVersion: envelope.protocolVersion,
    messageId: envelope.messageId,
    threadId: envelope.threadId,
    originNode: envelope.originNode,
    originNodeName: envelope.originNodeName,
    targetOriginNode: envelope.targetOriginNode,
    canonicalItemUri: envelope.canonicalItemUri ?? null,
    senderHandle: envelope.senderHandle,
    senderUserId: envelope.senderUserId,
    recipientHandle: envelope.recipientHandle ?? null,
    body: envelope.body,
    sentAt: envelope.sentAt,
  });
}

export async function signFederatedMessage(
  envelope: Omit<FederatedMessageEnvelope, 'signature'> | FederatedMessageEnvelope,
  privateKey: CryptoKey
): Promise<string> {
  const payload = canonicalizeFederatedMessagePayload(envelope);
  const sigBuf = await crypto.subtle.sign(
    { name: 'Ed25519' },
    privateKey,
    encoder.encode(payload)
  );
  return bytesToBase64Url(new Uint8Array(sigBuf));
}

export async function verifyFederatedMessage(
  envelope: FederatedMessageEnvelope,
  publicKeyBase64Url: string
): Promise<boolean> {
  if (!envelope.signature || !publicKeyBase64Url) return false;
  if (typeof globalThis.crypto?.subtle?.verify !== 'function') return false;

  try {
    const pubBytes = base64UrlToBytes(publicKeyBase64Url);
    const sigBytes = base64UrlToBytes(envelope.signature);
    const pubKey = await crypto.subtle.importKey(
      'raw',
      new Uint8Array(pubBytes),
      { name: 'Ed25519' },
      false,
      ['verify']
    );
    const payload = canonicalizeFederatedMessagePayload(envelope);
    return await crypto.subtle.verify(
      { name: 'Ed25519' },
      pubKey,
      new Uint8Array(sigBytes),
      encoder.encode(payload)
    );
  } catch {
    return false;
  }
}
