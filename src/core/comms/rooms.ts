import { and, asc, desc, eq, gt, inArray, or, sql } from 'drizzle-orm';
import {
  chatMessages,
  chatThreads,
  collabEntries,
  commsMessages,
  commsRoomMembers,
  commsRooms,
  federatedThreads,
  items,
  projectMembers,
  projects,
  tradeOffers,
  tradeParticipants,
  user,
  userBlocks,
} from '../../db/schema';
import type { AppPorts, DbPort, NewCommsMessageInput } from '../ports';
import {
  buildDmEntityId,
  buildRoomKey,
  COMMS_ROOM_SCOPES,
  type CommsCardType,
  type CommsMessageDTO,
  type CommsPresenceDTO,
  type CommsRoomScope,
  type CommsRoomSummaryDTO,
  parseRoomKey,
} from './types';

function previewFromMessage(body: string, cardType?: CommsCardType | null): string {
  const trimmed = body.trim();
  if (trimmed) return trimmed.slice(0, 140);
  switch (cardType) {
    case 'counter_offer':
      return 'Sent a counter-offer card';
    case 'meetup_proposal':
      return 'Proposed a meetup';
    case 'quick_list_card':
      return 'Shared quick-listed items';
    case 'ai_mediator_card':
      return 'AI Helper suggestion';
    case 'missing_hop_card':
      return 'Posted a missing-hop callout';
    case 'item_context_card':
      return 'Shared a listing';
    default:
      return 'New message';
  }
}

export async function isBlockedBetween(
  db: DbPort,
  userA: string,
  userB: string
): Promise<boolean> {
  if (!userA || !userB || userA === userB) return false;
  const rows = await db.drizzle
    .select({ id: userBlocks.id })
    .from(userBlocks)
    .where(
      or(
        and(eq(userBlocks.blockerUserId, userA), eq(userBlocks.blockedUserId, userB)),
        and(eq(userBlocks.blockerUserId, userB), eq(userBlocks.blockedUserId, userA))
      )
    )
    .limit(1);
  return rows.length > 0;
}

export async function canAccessCommsRoom(
  db: DbPort,
  userId: string,
  scope: CommsRoomScope,
  entityId: string
): Promise<{ ok: boolean; status: number; error?: string; defaultTitle?: string }> {
  if (!(COMMS_ROOM_SCOPES as readonly string[]).includes(scope) || !entityId) {
    return { ok: false, status: 400, error: 'Invalid room scope or entity ID' };
  }

  if (scope === 'trade') {
    const [participant] = await db.drizzle
      .select({ id: tradeParticipants.id })
      .from(tradeParticipants)
      .where(
        and(
          eq(tradeParticipants.tradeOfferId, entityId),
          eq(tradeParticipants.userId, userId)
        )
      )
      .limit(1);
    if (!participant) {
      return { ok: false, status: 403, error: 'Only trade participants can access this trade room' };
    }
    const [offer] = await db.drizzle
      .select({ title: tradeOffers.title })
      .from(tradeOffers)
      .where(eq(tradeOffers.id, entityId))
      .limit(1);
    return { ok: true, status: 200, defaultTitle: offer?.title ?? 'Trade Room' };
  }

  if (scope === 'dm') {
    const parts = entityId.split('__');
    if (parts.length !== 2 || !parts[0] || !parts[1] || !parts.includes(userId)) {
      return { ok: false, status: 403, error: 'Forbidden' };
    }
    const otherUserId = parts[0] === userId ? parts[1] : parts[0];
    if (await isBlockedBetween(db, userId, otherUserId)) {
      return { ok: false, status: 403, error: 'Messaging is unavailable due to a user block' };
    }
    const [otherUser] = await db.drizzle
      .select({ id: user.id, name: user.name })
      .from(user)
      .where(eq(user.id, otherUserId))
      .limit(1);
    if (!otherUser) {
      return { ok: false, status: 404, error: 'Trader not found' };
    }
    return { ok: true, status: 200, defaultTitle: `Chat with ${otherUser.name}` };
  }

  if (scope === 'item') {
    const [item] = await db.drizzle
      .select({ id: items.id, name: items.name, ownerId: items.ownerId })
      .from(items)
      .where(eq(items.id, entityId))
      .limit(1);
    if (!item) {
      return { ok: false, status: 404, error: 'Listing not found' };
    }
    if (item.ownerId !== userId && (await isBlockedBetween(db, userId, item.ownerId))) {
      return { ok: false, status: 403, error: 'This listing thread is unavailable' };
    }
    return { ok: true, status: 200, defaultTitle: `Q&A: ${item.name}` };
  }

  if (scope === 'project') {
    const [project] = await db.drizzle
      .select({
        id: projects.id,
        name: projects.name,
        ownerId: projects.ownerId,
        visibility: projects.visibility,
      })
      .from(projects)
      .where(eq(projects.id, entityId))
      .limit(1);
    if (!project) {
      return { ok: false, status: 404, error: 'Project pool not found' };
    }
    if (project.visibility === 'private' && project.ownerId !== userId) {
      const [member] = await db.drizzle
        .select({ id: projectMembers.id })
        .from(projectMembers)
        .where(
          and(
            eq(projectMembers.projectId, project.id),
            eq(projectMembers.userId, userId)
          )
        )
        .limit(1);
      if (!member) {
        return { ok: false, status: 403, error: 'Forbidden' };
      }
    }
    return { ok: true, status: 200, defaultTitle: `${project.name} Lounge` };
  }

  if (scope === 'collab') {
    const [entry] = await db.drizzle
      .select({ id: collabEntries.id, title: collabEntries.title })
      .from(collabEntries)
      .where(eq(collabEntries.id, entityId))
      .limit(1);
    if (!entry) {
      return { ok: false, status: 404, error: 'Open Lab entry not found' };
    }
    return { ok: true, status: 200, defaultTitle: `Open Lab: ${entry.title}` };
  }

  if (scope === 'federated') {
    const roomKey = buildRoomKey('federated', entityId);
    const [room] = await db.drizzle
      .select()
      .from(commsRooms)
      .where(eq(commsRooms.roomKey, roomKey))
      .limit(1);
    if (!room) {
      return { ok: false, status: 404, error: 'Federated thread not found' };
    }
    const [member] = await db.drizzle
      .select({ id: commsRoomMembers.id })
      .from(commsRoomMembers)
      .where(
        and(eq(commsRoomMembers.roomId, room.id), eq(commsRoomMembers.userId, userId))
      )
      .limit(1);
    if (!member) {
      const [thread] = await db.drizzle
        .select({ localUserId: federatedThreads.localUserId })
        .from(federatedThreads)
        .where(eq(federatedThreads.roomId, room.id))
        .limit(1);
      if (!thread || thread.localUserId !== userId) {
        return { ok: false, status: 403, error: 'Forbidden' };
      }
    }
    return { ok: true, status: 200, defaultTitle: room.title };
  }

  return { ok: false, status: 400, error: 'Unsupported room scope' };
}

export async function ensureCommsRoom(
  db: DbPort,
  opts: {
    scope: CommsRoomScope;
    entityId: string;
    title: string;
    metadataJson?: Record<string, unknown>;
    memberUserIds?: Array<{ userId: string; role?: 'member' | 'owner' | 'moderator' }>;
  }
): Promise<typeof commsRooms.$inferSelect> {
  const roomKey = buildRoomKey(opts.scope, opts.entityId);
  const now = new Date();

  await db.drizzle
    .insert(commsRooms)
    .values({
      roomKey,
      scope: opts.scope,
      entityId: opts.entityId,
      title: opts.title,
      metadataJson: opts.metadataJson ?? {},
      createdAt: now,
    })
    .onConflictDoNothing();

  const [room] = await db.drizzle
    .select()
    .from(commsRooms)
    .where(eq(commsRooms.roomKey, roomKey))
    .limit(1);

  if (!room) {
    throw new Error(`Failed to ensure comms room ${roomKey}`);
  }

  if (opts.memberUserIds && opts.memberUserIds.length > 0) {
    const uniqueMembers = new Map<string, 'member' | 'owner' | 'moderator'>();
    for (const m of opts.memberUserIds) {
      if (m.userId) uniqueMembers.set(m.userId, m.role ?? 'member');
    }
    for (const [uid, role] of uniqueMembers.entries()) {
      await db.drizzle
        .insert(commsRoomMembers)
        .values({
          roomId: room.id,
          userId: uid,
          role,
          joinedAt: now,
        })
        .onConflictDoNothing();
    }
  }

  return room;
}

export async function syncDefaultMembersForRoom(
  db: DbPort,
  room: typeof commsRooms.$inferSelect,
  callerUserId?: string
): Promise<string[]> {
  const memberIds = new Set<string>();
  if (callerUserId) memberIds.add(callerUserId);

  if (room.scope === 'trade') {
    const parts = await db.drizzle
      .select({ userId: tradeParticipants.userId })
      .from(tradeParticipants)
      .where(eq(tradeParticipants.tradeOfferId, room.entityId));
    for (const p of parts) memberIds.add(p.userId);
  } else if (room.scope === 'dm') {
    for (const part of room.entityId.split('__')) {
      if (part) memberIds.add(part);
    }
  } else if (room.scope === 'item') {
    const [item] = await db.drizzle
      .select({ ownerId: items.ownerId })
      .from(items)
      .where(eq(items.id, room.entityId))
      .limit(1);
    if (item?.ownerId) memberIds.add(item.ownerId);
  } else if (room.scope === 'project') {
    const [project] = await db.drizzle
      .select({ ownerId: projects.ownerId })
      .from(projects)
      .where(eq(projects.id, room.entityId))
      .limit(1);
    if (project?.ownerId) memberIds.add(project.ownerId);
    const pMembers = await db.drizzle
      .select({ userId: projectMembers.userId })
      .from(projectMembers)
      .where(eq(projectMembers.projectId, room.entityId));
    for (const m of pMembers) memberIds.add(m.userId);
  } else if (room.scope === 'collab') {
    const [entry] = await db.drizzle
      .select({ authorUserId: collabEntries.authorUserId })
      .from(collabEntries)
      .where(eq(collabEntries.id, room.entityId))
      .limit(1);
    if (entry?.authorUserId) memberIds.add(entry.authorUserId);
  }

  for (const uid of memberIds) {
    await db.drizzle
      .insert(commsRoomMembers)
      .values({
        roomId: room.id,
        userId: uid,
        role: 'member',
        joinedAt: new Date(),
      })
      .onConflictDoNothing();
  }

  const allRows = await db.drizzle
    .select({ userId: commsRoomMembers.userId })
    .from(commsRoomMembers)
    .where(eq(commsRoomMembers.roomId, room.id));

  return allRows.map((r) => r.userId);
}

export async function dbAppendRoomMessage(
  db: DbPort,
  msg: NewCommsMessageInput
): Promise<CommsMessageDTO> {
  const now = new Date();
  const room = await ensureCommsRoom(db, {
    scope: msg.scope,
    entityId: msg.entityId,
    title: msg.roomTitle ?? `${msg.scope}:${msg.entityId}`,
    memberUserIds: msg.senderUserId ? [{ userId: msg.senderUserId }] : [],
  });

  const messageId = crypto.randomUUID();
  const preview = previewFromMessage(msg.body, msg.cardType ?? null);

  await db.drizzle.insert(commsMessages).values({
    id: messageId,
    roomId: room.id,
    roomKey: msg.roomKey,
    senderUserId: msg.senderUserId,
    senderName: msg.senderName,
    senderKind: msg.senderKind,
    body: msg.body,
    cardType: msg.cardType ?? null,
    metadataJson: msg.metadataJson ?? null,
    createdAt: now,
  });

  await db.drizzle
    .update(commsRooms)
    .set({
      lastMessageAt: now,
      lastMessagePreview: preview,
    })
    .where(eq(commsRooms.id, room.id));

  if (msg.scope === 'trade' && msg.senderKind !== 'federated') {
    await db.drizzle
      .insert(chatThreads)
      .values({
        tradeOfferId: msg.entityId,
        lastMessageAt: now,
        summaryJson: {},
        createdAt: now,
      })
      .onConflictDoNothing();

    await db.drizzle.insert(chatMessages).values({
      id: messageId,
      tradeOfferId: msg.entityId,
      senderUserId: msg.senderUserId,
      senderKind: msg.senderKind,
      body: msg.body,
      metadataJson: msg.metadataJson ?? null,
      createdAt: now,
    });

    await db.drizzle
      .update(chatThreads)
      .set({ lastMessageAt: now })
      .where(eq(chatThreads.tradeOfferId, msg.entityId));
  }

  return {
    id: messageId,
    roomKey: msg.roomKey,
    scope: msg.scope,
    entityId: msg.entityId,
    senderUserId: msg.senderUserId,
    senderName: msg.senderName,
    senderKind: msg.senderKind,
    body: msg.body,
    cardType: msg.cardType ?? null,
    metadataJson: msg.metadataJson ?? null,
    createdAt: now.toISOString(),
  };
}

export async function dbGetRoomMessages(
  db: DbPort,
  roomKey: string,
  limit = 100
): Promise<CommsMessageDTO[]> {
  const parsed = parseRoomKey(roomKey);
  if (!parsed) return [];

  const rows = await db.drizzle
    .select({
      id: commsMessages.id,
      roomKey: commsMessages.roomKey,
      senderUserId: commsMessages.senderUserId,
      senderName: commsMessages.senderName,
      senderKind: commsMessages.senderKind,
      body: commsMessages.body,
      cardType: commsMessages.cardType,
      metadataJson: commsMessages.metadataJson,
      createdAt: commsMessages.createdAt,
    })
    .from(commsMessages)
    .where(eq(commsMessages.roomKey, roomKey))
    .orderBy(asc(commsMessages.createdAt))
    .limit(limit);

  const byId = new Map<string, CommsMessageDTO>();
  for (const r of rows) {
    byId.set(r.id, {
      id: r.id,
      roomKey: r.roomKey,
      scope: parsed.scope,
      entityId: parsed.entityId,
      senderUserId: r.senderUserId,
      senderName: r.senderName,
      senderKind: r.senderKind,
      body: r.body,
      cardType: r.cardType ?? null,
      metadataJson: r.metadataJson ?? null,
      createdAt: r.createdAt.toISOString(),
    });
  }

  // Backfill legacy trade messages from chat_messages if not yet in comms_messages
  if (parsed.scope === 'trade') {
    const legacyRows = await db.drizzle
      .select({
        id: chatMessages.id,
        tradeOfferId: chatMessages.tradeOfferId,
        senderUserId: chatMessages.senderUserId,
        senderKind: chatMessages.senderKind,
        body: chatMessages.body,
        metadataJson: chatMessages.metadataJson,
        createdAt: chatMessages.createdAt,
        userName: user.name,
      })
      .from(chatMessages)
      .leftJoin(user, eq(chatMessages.senderUserId, user.id))
      .where(eq(chatMessages.tradeOfferId, parsed.entityId))
      .orderBy(asc(chatMessages.createdAt))
      .limit(limit);

    for (const lr of legacyRows) {
      if (!byId.has(lr.id)) {
        const metaCardType =
          lr.metadataJson && typeof lr.metadataJson.cardType === 'string'
            ? (lr.metadataJson.cardType as CommsCardType)
            : null;
        byId.set(lr.id, {
          id: lr.id,
          roomKey,
          scope: 'trade',
          entityId: parsed.entityId,
          senderUserId: lr.senderUserId,
          senderName:
            lr.userName ??
            (lr.senderKind === 'ai_negotiator'
              ? 'AI Trade Negotiator'
              : lr.senderKind === 'system'
                ? 'System'
                : 'Trader'),
          senderKind: lr.senderKind,
          body: lr.body,
          cardType: metaCardType,
          metadataJson: lr.metadataJson ?? null,
          createdAt: lr.createdAt.toISOString(),
        });
      }
    }
  }

  return Array.from(byId.values())
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(-limit);
}

export async function dbUpdateRoomMessageMetadata(
  db: DbPort,
  roomKey: string,
  messageId: string,
  metadataJson: Record<string, unknown>
): Promise<CommsMessageDTO | null> {
  const parsed = parseRoomKey(roomKey);
  if (!parsed) return null;

  const [updated] = await db.drizzle
    .update(commsMessages)
    .set({ metadataJson })
    .where(and(eq(commsMessages.id, messageId), eq(commsMessages.roomKey, roomKey)))
    .returning();

  if (!updated) return null;

  if (parsed.scope === 'trade') {
    await db.drizzle
      .update(chatMessages)
      .set({ metadataJson })
      .where(eq(chatMessages.id, messageId));
  }

  return {
    id: updated.id,
    roomKey: updated.roomKey,
    scope: parsed.scope,
    entityId: parsed.entityId,
    senderUserId: updated.senderUserId,
    senderName: updated.senderName,
    senderKind: updated.senderKind,
    body: updated.body,
    cardType: updated.cardType ?? null,
    metadataJson: updated.metadataJson ?? null,
    createdAt: updated.createdAt.toISOString(),
  };
}

export async function postCommsMessage(
  ports: AppPorts,
  input: NewCommsMessageInput & { notifyMembers?: boolean }
): Promise<CommsMessageDTO> {
  const room = await ensureCommsRoom(ports.db, {
    scope: input.scope,
    entityId: input.entityId,
    title: input.roomTitle ?? `${input.scope}:${input.entityId}`,
    memberUserIds: input.senderUserId ? [{ userId: input.senderUserId }] : [],
  });

  const memberIds = await syncDefaultMembersForRoom(
    ports.db,
    room,
    input.senderUserId ?? undefined
  );

  const dto = ports.realtime.appendRoomMessage
    ? await ports.realtime.appendRoomMessage(input)
    : await dbAppendRoomMessage(ports.db, input);

  // Mark sender's own read cursor up to date
  if (input.senderUserId) {
    await ports.db.drizzle
      .update(commsRoomMembers)
      .set({ lastReadAt: new Date() })
      .where(
        and(
          eq(commsRoomMembers.roomId, room.id),
          eq(commsRoomMembers.userId, input.senderUserId)
        )
      );
  }

  if (input.notifyMembers !== false) {
    const recipients = memberIds.filter((uid) => uid !== input.senderUserId);
    const preview = previewFromMessage(dto.body, dto.cardType);

    for (const recipientId of recipients) {
      if (ports.realtime.publishUserInbox) {
        await ports.realtime
          .publishUserInbox(recipientId, {
            type: 'inbox_event',
            roomKey: dto.roomKey,
            scope: dto.scope,
            entityId: dto.entityId,
            title: room.title,
            preview,
            senderName: dto.senderName,
            createdAt: dto.createdAt,
          })
          .catch(() => undefined);
      }
    }
  }

  return dto;
}

export async function getRoomMessagesWithFallback(
  ports: AppPorts,
  roomKey: string,
  limit = 100
): Promise<CommsMessageDTO[]> {
  if (ports.realtime.getRoomMessages) {
    return ports.realtime.getRoomMessages(roomKey, limit);
  }
  return dbGetRoomMessages(ports.db, roomKey, limit);
}

export async function updateRoomMessageMetadataWithFallback(
  ports: AppPorts,
  roomKey: string,
  messageId: string,
  metadataJson: Record<string, unknown>
): Promise<CommsMessageDTO | null> {
  if (ports.realtime.updateRoomMessageMetadata) {
    return ports.realtime.updateRoomMessageMetadata(roomKey, messageId, metadataJson);
  }
  return dbUpdateRoomMessageMetadata(ports.db, roomKey, messageId, metadataJson);
}

export async function getRoomPresenceWithFallback(
  ports: AppPorts,
  roomKey: string
): Promise<CommsPresenceDTO> {
  if (ports.realtime.getRoomPresence) {
    return ports.realtime.getRoomPresence(roomKey);
  }
  return { roomKey, count: 0, users: [] };
}

export async function markRoomRead(
  db: DbPort,
  userId: string,
  scope: CommsRoomScope,
  entityId: string,
  defaultTitle?: string
): Promise<string> {
  const room = await ensureCommsRoom(db, {
    scope,
    entityId,
    title: defaultTitle ?? `${scope}:${entityId}`,
    memberUserIds: [{ userId }],
  });
  const now = new Date();
  await db.drizzle
    .insert(commsRoomMembers)
    .values({
      roomId: room.id,
      userId,
      role: 'member',
      lastReadAt: now,
      joinedAt: now,
    })
    .onConflictDoUpdate({
      target: [commsRoomMembers.roomId, commsRoomMembers.userId],
      set: { lastReadAt: now },
    });
  return now.toISOString();
}

export async function listUserInbox(
  db: DbPort,
  userId: string
): Promise<{ rooms: CommsRoomSummaryDTO[]; totalUnread: number }> {
  // Ensure any active trade rooms the user participates in are registered
  const myTradeRows = await db.drizzle
    .select({
      tradeOfferId: tradeParticipants.tradeOfferId,
      title: tradeOffers.title,
    })
    .from(tradeParticipants)
    .innerJoin(tradeOffers, eq(tradeParticipants.tradeOfferId, tradeOffers.id))
    .where(eq(tradeParticipants.userId, userId));

  for (const tr of myTradeRows) {
    await ensureCommsRoom(db, {
      scope: 'trade',
      entityId: tr.tradeOfferId,
      title: tr.title,
      memberUserIds: [{ userId }],
    });
  }

  const memberships = await db.drizzle
    .select({
      roomId: commsRooms.id,
      roomKey: commsRooms.roomKey,
      scope: commsRooms.scope,
      entityId: commsRooms.entityId,
      title: commsRooms.title,
      metadataJson: commsRooms.metadataJson,
      lastMessageAt: commsRooms.lastMessageAt,
      lastMessagePreview: commsRooms.lastMessagePreview,
      createdAt: commsRooms.createdAt,
      lastReadAt: commsRoomMembers.lastReadAt,
    })
    .from(commsRoomMembers)
    .innerJoin(commsRooms, eq(commsRoomMembers.roomId, commsRooms.id))
    .where(eq(commsRoomMembers.userId, userId))
    .orderBy(desc(sql`coalesce(${commsRooms.lastMessageAt}, ${commsRooms.createdAt})`))
    .limit(60);

  if (memberships.length === 0) {
    return { rooms: [], totalUnread: 0 };
  }

  const roomIds = memberships.map((m) => m.roomId);
  const recentMsgs = await db.drizzle
    .select({
      roomId: commsMessages.roomId,
      senderUserId: commsMessages.senderUserId,
      createdAt: commsMessages.createdAt,
    })
    .from(commsMessages)
    .where(inArray(commsMessages.roomId, roomIds))
    .orderBy(desc(commsMessages.createdAt))
    .limit(500);

  const msgsByRoom = new Map<string, Array<{ senderUserId: string | null; createdAt: Date }>>();
  for (const m of recentMsgs) {
    const arr = msgsByRoom.get(m.roomId) ?? [];
    arr.push({ senderUserId: m.senderUserId, createdAt: m.createdAt });
    msgsByRoom.set(m.roomId, arr);
  }

  let totalUnread = 0;
  const summaries: CommsRoomSummaryDTO[] = memberships.map((m) => {
    const roomMsgs = msgsByRoom.get(m.roomId) ?? [];
    let unreadCount = 0;
    for (const msg of roomMsgs) {
      if (msg.senderUserId === userId) continue;
      if (!m.lastReadAt || msg.createdAt > m.lastReadAt) {
        unreadCount++;
      }
    }
    totalUnread += unreadCount;
    return {
      id: m.roomId,
      roomKey: m.roomKey,
      scope: m.scope,
      entityId: m.entityId,
      title: m.title,
      lastMessageAt: m.lastMessageAt ? m.lastMessageAt.toISOString() : null,
      lastMessagePreview: m.lastMessagePreview ?? null,
      unreadCount,
      lastReadAt: m.lastReadAt ? m.lastReadAt.toISOString() : null,
      metadataJson: m.metadataJson ?? {},
    };
  });

  return { rooms: summaries, totalUnread };
}

export async function startOrGetDmRoom(
  ports: AppPorts,
  caller: { id: string; name: string },
  input: {
    targetUserId: string;
    contextItemId?: string | null;
    initialMessage?: string;
  }
): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  room?: CommsRoomSummaryDTO;
}> {
  if (input.targetUserId === caller.id) {
    return { ok: false, status: 400, error: 'Cannot start a direct message with yourself' };
  }
  if (await isBlockedBetween(ports.db, caller.id, input.targetUserId)) {
    return { ok: false, status: 403, error: 'Messaging is unavailable due to a user block' };
  }

  const [targetUser] = await ports.db.drizzle
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(eq(user.id, input.targetUserId))
    .limit(1);
  if (!targetUser) {
    return { ok: false, status: 404, error: 'Target trader not found' };
  }

  const entityId = buildDmEntityId(caller.id, targetUser.id);
  const roomKey = buildRoomKey('dm', entityId);

  const room = await ensureCommsRoom(ports.db, {
    scope: 'dm',
    entityId,
    title: `${caller.name} ↔ ${targetUser.name}`,
    metadataJson: {
      participantNames: {
        [caller.id]: caller.name,
        [targetUser.id]: targetUser.name,
      },
      ...(input.contextItemId ? { contextItemId: input.contextItemId } : {}),
    },
    memberUserIds: [{ userId: caller.id }, { userId: targetUser.id }],
  });

  if (input.contextItemId) {
    const [ctxItem] = await ports.db.drizzle
      .select({
        id: items.id,
        name: items.name,
        category: items.category,
        intent: items.intent,
        imageUrls: items.imageUrls,
        ownerName: user.name,
      })
      .from(items)
      .leftJoin(user, eq(items.ownerId, user.id))
      .where(eq(items.id, input.contextItemId))
      .limit(1);

    if (ctxItem) {
      const existingMsgs = await getRoomMessagesWithFallback(ports, roomKey, 20);
      const alreadyLinked = existingMsgs.some(
        (m) =>
          m.cardType === 'item_context_card' &&
          m.metadataJson?.itemId === ctxItem.id
      );
      if (!alreadyLinked) {
        await postCommsMessage(ports, {
          roomKey,
          scope: 'dm',
          entityId,
          roomTitle: room.title,
          senderUserId: caller.id,
          senderName: caller.name,
          senderKind: 'system',
          body: `Started conversation about "${ctxItem.name}"`,
          cardType: 'item_context_card',
          metadataJson: {
            cardType: 'item_context_card',
            itemId: ctxItem.id,
            name: ctxItem.name,
            category: ctxItem.category,
            intent: ctxItem.intent,
            imageUrl: ctxItem.imageUrls?.[0] ?? null,
            ownerName: ctxItem.ownerName ?? targetUser.name,
          },
          notifyMembers: !input.initialMessage,
        });
      }
    }
  }

  if (input.initialMessage && input.initialMessage.trim()) {
    await postCommsMessage(ports, {
      roomKey,
      scope: 'dm',
      entityId,
      roomTitle: room.title,
      senderUserId: caller.id,
      senderName: caller.name,
      senderKind: 'user',
      body: input.initialMessage.trim(),
    });
  }

  return {
    ok: true,
    status: 200,
    room: {
      id: room.id,
      roomKey,
      scope: 'dm',
      entityId,
      title: room.title,
      lastMessageAt: room.lastMessageAt ? room.lastMessageAt.toISOString() : null,
      lastMessagePreview: room.lastMessagePreview ?? null,
      unreadCount: 0,
      lastReadAt: new Date().toISOString(),
      metadataJson: room.metadataJson ?? {},
    },
  };
}
