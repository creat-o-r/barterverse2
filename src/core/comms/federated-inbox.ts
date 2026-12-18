import { eq } from 'drizzle-orm';
import {
  commsMessages,
  commsRoomMembers,
  federatedThreads,
  items,
  networkPeers,
  remoteItems,
} from '../../db/schema';
import {
  ensureNodeSigningIdentity,
  signFederatedMessage,
  verifyFederatedMessage,
} from '../network/crypto';
import {
  BARTERVERSE_PROTOCOL_VERSION,
  buildNodeId,
  probePeerManifest,
  validateSafePeerOrigin,
} from '../network/protocol';
import type { AppPorts } from '../ports';
import { ensureCommsRoom, postCommsMessage } from './rooms';
import {
  buildRoomKey,
  type CommsMessageDTO,
  type CommsRoomSummaryDTO,
  type FederatedMessageEnvelope,
  federatedInboxEnvelopeSchema,
} from './types';

function extractLocalItemIdFromUri(canonicalUri: string | null | undefined): string | null {
  if (!canonicalUri) return null;
  try {
    const parsed = new URL(canonicalUri);
    const match = /^\/items\/([^/]+)$/.exec(parsed.pathname);
    return match ? decodeURIComponent(match[1]!) : null;
  } catch {
    return null;
  }
}

export async function receiveFederatedMessage(
  ports: AppPorts,
  rawEnvelope: unknown,
  fetchImpl: typeof fetch = fetch
): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  duplicate?: boolean;
  roomKey?: string;
  message?: CommsMessageDTO;
}> {
  const parsed = federatedInboxEnvelopeSchema.safeParse(rawEnvelope);
  if (!parsed.success) {
    return { ok: false, status: 400, error: 'Invalid federated message envelope' };
  }
  const env: FederatedMessageEnvelope = {
    ...parsed.data,
    canonicalItemUri: parsed.data.canonicalItemUri ?? null,
    recipientHandle: parsed.data.recipientHandle ?? null,
  };

  const originCheck = validateSafePeerOrigin(env.originNode, {
    allowLocalPeers: Boolean(ports.allowLocalPeers),
  });
  if (!originCheck.ok) {
    return { ok: false, status: 400, error: originCheck.error };
  }

  let [peer] = await ports.db.drizzle
    .select()
    .from(networkPeers)
    .where(eq(networkPeers.origin, originCheck.origin))
    .limit(1);

  let publicKey = peer?.publicKey ?? null;
  let peerNodeId = peer?.nodeId ?? buildNodeId(originCheck.origin);
  let peerName = peer?.name ?? env.originNodeName;

  if (!publicKey) {
    const probe = await probePeerManifest(originCheck.origin, fetchImpl, {
      allowLocalPeers: Boolean(ports.allowLocalPeers),
    });
    if (probe.reachable && probe.publicKey) {
      publicKey = probe.publicKey;
      peerNodeId = probe.nodeId ?? peerNodeId;
      peerName = probe.name ?? peerName;
      if (peer) {
        await ports.db.drizzle
          .update(networkPeers)
          .set({ publicKey, lastSeenAt: new Date() })
          .where(eq(networkPeers.id, peer.id));
      }
    }
  }

  if (!publicKey || !env.signature) {
    return {
      ok: false,
      status: 401,
      error: 'Sender node Ed25519 public key or message signature is missing',
    };
  }

  const valid = await verifyFederatedMessage(env, publicKey);
  if (!valid) {
    return {
      ok: false,
      status: 401,
      error: 'Invalid Ed25519 federated message signature',
    };
  }

  const roomKey = buildRoomKey('federated', env.threadId);
  const existingMsgs = await ports.db.drizzle
    .select({ id: commsMessages.id })
    .from(commsMessages)
    .where(eq(commsMessages.roomKey, roomKey))
    .limit(100);

  // Deduplicate by messageId stored in metadataJson or room check
  const allRoomMsgs = await ports.db.drizzle
    .select()
    .from(commsMessages)
    .where(eq(commsMessages.roomKey, roomKey));
  const duplicateRow = allRoomMsgs.find(
    (m) => (m.metadataJson as Record<string, unknown> | null)?.messageId === env.messageId
  );
  if (duplicateRow) {
    return { ok: true, status: 200, duplicate: true, roomKey };
  }
  void existingMsgs;

  let localUserId: string | null = null;
  let itemTitle = '';
  const localItemId = extractLocalItemIdFromUri(env.canonicalItemUri);
  if (localItemId) {
    const [localItem] = await ports.db.drizzle
      .select({ id: items.id, ownerId: items.ownerId, name: items.name })
      .from(items)
      .where(eq(items.id, localItemId))
      .limit(1);
    if (localItem) {
      localUserId = localItem.ownerId;
      itemTitle = localItem.name;
    }
  }

  if (!localUserId) {
    const [existingThread] = await ports.db.drizzle
      .select({ localUserId: federatedThreads.localUserId })
      .from(federatedThreads)
      .where(eq(federatedThreads.remoteThreadId, env.threadId))
      .limit(1);
    localUserId = existingThread?.localUserId ?? null;
  }

  const roomTitle = itemTitle
    ? `${env.senderHandle} (${peerName}) · ${itemTitle}`
    : `${env.senderHandle} (${peerName})`;

  const room = await ensureCommsRoom(ports.db, {
    scope: 'federated',
    entityId: env.threadId,
    title: roomTitle,
    metadataJson: {
      peerOrigin: originCheck.origin,
      peerName,
      canonicalItemUri: env.canonicalItemUri,
      remoteUserHandle: env.senderHandle,
    },
    memberUserIds: localUserId ? [{ userId: localUserId }] : [],
  });

  await ports.db.drizzle
    .insert(federatedThreads)
    .values({
      roomId: room.id,
      peerOrigin: originCheck.origin,
      peerNodeId,
      peerName,
      remoteThreadId: env.threadId,
      canonicalItemUri: env.canonicalItemUri,
      localUserId,
      remoteUserHandle: env.senderHandle,
      signatureVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [federatedThreads.peerOrigin, federatedThreads.remoteThreadId],
      set: {
        signatureVerified: true,
        updatedAt: new Date(),
      },
    });

  if (localUserId) {
    await ports.db.drizzle
      .insert(commsRoomMembers)
      .values({
        roomId: room.id,
        userId: localUserId,
        role: 'member',
      })
      .onConflictDoNothing();
  }

  const message = await postCommsMessage(ports, {
    roomKey,
    scope: 'federated',
    entityId: env.threadId,
    roomTitle,
    senderUserId: null,
    senderName: `${env.senderHandle} (${peerName})`,
    senderKind: 'federated',
    body: env.body,
    metadataJson: {
      messageId: env.messageId,
      originNode: originCheck.origin,
      originNodeName: peerName,
      canonicalItemUri: env.canonicalItemUri,
      signatureVerified: true,
    },
  });

  return { ok: true, status: 201, roomKey, message };
}

export async function sendFederatedMessage(
  ports: AppPorts,
  caller: { id: string; name: string },
  input: {
    remoteItemId?: string;
    threadId?: string;
    body: string;
    currentOrigin?: string;
  },
  fetchImpl: typeof fetch = fetch
): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  delivered?: boolean;
  deliveryError?: string | null;
  room?: CommsRoomSummaryDTO;
  message?: CommsMessageDTO;
}> {
  let targetOrigin = '';
  let peerNodeId = '';
  let peerName = 'Other Community';
  let canonicalItemUri: string | null = null;
  let recipientHandle: string | null = null;
  let threadId = input.threadId?.trim() || '';
  let roomTitle = 'Community Chat';

  if (threadId) {
    const [existingThread] = await ports.db.drizzle
      .select()
      .from(federatedThreads)
      .where(eq(federatedThreads.remoteThreadId, threadId))
      .limit(1);
    if (!existingThread) {
      return { ok: false, status: 404, error: 'Federated thread not found' };
    }
    targetOrigin = existingThread.peerOrigin;
    peerNodeId = existingThread.peerNodeId;
    peerName = existingThread.peerName;
    canonicalItemUri = existingThread.canonicalItemUri ?? null;
    recipientHandle = existingThread.remoteUserHandle;
    roomTitle = `${recipientHandle} (${peerName})`;
  } else if (input.remoteItemId) {
    const [remote] = await ports.db.drizzle
      .select()
      .from(remoteItems)
      .where(eq(remoteItems.id, input.remoteItemId))
      .limit(1);
    if (!remote) {
      return { ok: false, status: 404, error: 'Remote listing not found' };
    }
    const [peer] = await ports.db.drizzle
      .select()
      .from(networkPeers)
      .where(eq(networkPeers.id, remote.peerId))
      .limit(1);
    targetOrigin = remote.originNode;
    peerNodeId = peer?.nodeId ?? buildNodeId(remote.originNode);
    peerName = peer?.name ?? remote.originNode;
    canonicalItemUri = remote.canonicalUri;
    recipientHandle = remote.ownerHandle;
    threadId = `fed_${caller.id}_${remote.remoteItemId}`;
    roomTitle = `${remote.ownerHandle} (${peerName}) · ${remote.name}`;
  } else {
    return { ok: false, status: 400, error: 'Provide either remoteItemId or threadId' };
  }

  const originCheck = validateSafePeerOrigin(targetOrigin, {
    allowLocalPeers: Boolean(ports.allowLocalPeers),
  });
  if (!originCheck.ok) {
    return { ok: false, status: 400, error: originCheck.error };
  }

  const roomKey = buildRoomKey('federated', threadId);
  const room = await ensureCommsRoom(ports.db, {
    scope: 'federated',
    entityId: threadId,
    title: roomTitle,
    metadataJson: {
      peerOrigin: originCheck.origin,
      peerName,
      canonicalItemUri,
      remoteUserHandle: recipientHandle,
    },
    memberUserIds: [{ userId: caller.id, role: 'owner' }],
  });

  await ports.db.drizzle
    .insert(federatedThreads)
    .values({
      roomId: room.id,
      peerOrigin: originCheck.origin,
      peerNodeId,
      peerName,
      remoteThreadId: threadId,
      canonicalItemUri,
      localUserId: caller.id,
      remoteUserHandle: recipientHandle ?? 'Community Trader',
      signatureVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .onConflictDoNothing();

  const localOrigin = (ports.baseUrl || input.currentOrigin || 'http://localhost:3000').replace(
    /\/+$/,
    ''
  );
  const messageId = crypto.randomUUID();
  const envelope: FederatedMessageEnvelope = {
    protocolVersion: BARTERVERSE_PROTOCOL_VERSION,
    messageId,
    threadId,
    originNode: localOrigin,
    originNodeName: ports.nodeName?.trim() || 'BarterVerse Community Node',
    targetOriginNode: originCheck.origin,
    canonicalItemUri,
    senderHandle: caller.name,
    senderUserId: caller.id,
    recipientHandle,
    body: input.body.trim(),
    sentAt: new Date().toISOString(),
  };

  const identity = await ensureNodeSigningIdentity(ports.db, ports.nodeSigningPrivateKey);
  if (identity) {
    envelope.signature = await signFederatedMessage(envelope, identity.privateKey);
  }

  let delivered = false;
  let deliveryError: string | null = null;
  try {
    const res = await fetchImpl(`${originCheck.origin}/api/network/inbox`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(envelope),
      signal: AbortSignal.timeout(3500),
    });
    if (res.ok) {
      delivered = true;
    } else {
      const errBody = await res.text().catch(() => '');
      deliveryError = `Remote node returned HTTP ${res.status}${errBody ? `: ${errBody.slice(0, 120)}` : ''}`;
    }
  } catch (err) {
    deliveryError = err instanceof Error ? err.message : String(err);
  }

  const message = await postCommsMessage(ports, {
    roomKey,
    scope: 'federated',
    entityId: threadId,
    roomTitle,
    senderUserId: caller.id,
    senderName: caller.name,
    senderKind: 'user',
    body: input.body.trim(),
    metadataJson: {
      messageId,
      targetOrigin: originCheck.origin,
      delivered,
      deliveryError,
    },
    notifyMembers: false,
  });

  return {
    ok: true,
    status: 201,
    delivered,
    deliveryError,
    room: {
      id: room.id,
      roomKey,
      scope: 'federated',
      entityId: threadId,
      title: room.title,
      lastMessageAt: message.createdAt,
      lastMessagePreview: message.body.slice(0, 140),
      unreadCount: 0,
      lastReadAt: message.createdAt,
      metadataJson: room.metadataJson ?? {},
    },
    message,
  };
}
