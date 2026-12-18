import { and, eq, inArray, ne, or, sql } from 'drizzle-orm';
import {
  chatThreads,
  items,
  ratings,
  tradeLegs,
  tradeOffers,
  tradeParticipants,
  user,
  userBlocks,
} from '../../db/schema';
import { safeNotifyUsers } from '../notifications/service';
import type { AppPorts } from '../ports';
import type { ProposalKind } from './types';

function computeExclusiveItemIds(
  legs: Array<{
    itemId: string;
    isPartial: boolean;
    subItemId: string | null;
    listingScope?: string | null;
  }>
): string[] {
  const exclusive = new Set<string>();
  for (const leg of legs) {
    if (leg.subItemId) {
      exclusive.add(leg.subItemId);
    } else if (!leg.isPartial && leg.listingScope !== 'general') {
      exclusive.add(leg.itemId);
    }
  }
  return Array.from(exclusive).sort();
}

class TradeConflictError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
  }
}

function extractRows<T extends Record<string, unknown>>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  if (result && typeof result === 'object' && Array.isArray((result as { rows?: unknown }).rows)) {
    return (result as { rows: T[] }).rows;
  }
  return [];
}

async function safePublish(
  ports: AppPorts,
  tradeOfferId: string,
  status: 'pending' | 'accepted' | 'completed' | 'rejected' | 'cancelled' | 'expired'
): Promise<void> {
  try {
    await ports.realtime.publish(tradeOfferId, {
      type: 'trade_updated',
      tradeOfferId,
      status,
    });
  } catch {
    // Realtime broadcast failures must not fail committed trade state transitions
  }
}

export async function proposeTrade(
  ports: AppPorts,
  initiatorUserId: string,
  input: {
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
  }
): Promise<{ ok: boolean; status: number; trade?: any; error?: string }> {
  const db = ports.db.drizzle;

  if (!input.legs || input.legs.length === 0) {
    return { ok: false, status: 400, error: 'Trade proposal must include at least one leg' };
  }
  if (!input.title || !input.title.trim()) {
    return { ok: false, status: 400, error: 'Trade title is required' };
  }

  for (const leg of input.legs) {
    if (leg.fromUserId === leg.toUserId) {
      return { ok: false, status: 400, error: 'Trade leg cannot transfer an item to the same user' };
    }
  }

  const itemIds = input.legs.map((l) => l.itemId);
  if (new Set(itemIds).size !== itemIds.length) {
    return { ok: false, status: 400, error: 'Duplicate itemId across trade legs is not allowed' };
  }

  const [initiator] = await db
    .select({ id: user.id, emailVerified: user.emailVerified })
    .from(user)
    .where(eq(user.id, initiatorUserId))
    .limit(1);

  if (!initiator) {
    return { ok: false, status: 404, error: 'Initiator user not found' };
  }
  if (!initiator.emailVerified) {
    return {
      ok: false,
      status: 403,
      error: 'Verified email is required before proposing trades',
    };
  }

  const participantIds = Array.from(
    new Set([
      initiatorUserId,
      ...input.legs.flatMap((l) => [l.fromUserId, l.toUserId]),
    ])
  );

  if (participantIds.length < 2) {
    return { ok: false, status: 400, error: 'Trade must involve at least two distinct participants' };
  }

  const participantUsers = await db
    .select({ id: user.id })
    .from(user)
    .where(inArray(user.id, participantIds));
  if (participantUsers.length !== participantIds.length) {
    return { ok: false, status: 404, error: 'One or more trade participants do not exist' };
  }

  // Bidirectional block check across all participants
  const blocks = await db
    .select({
      blockerUserId: userBlocks.blockerUserId,
      blockedUserId: userBlocks.blockedUserId,
    })
    .from(userBlocks)
    .where(
      and(
        inArray(userBlocks.blockerUserId, participantIds),
        inArray(userBlocks.blockedUserId, participantIds)
      )
    );
  if (blocks.length > 0) {
    return {
      ok: false,
      status: 403,
      error: 'Trade cannot be proposed because a block exists between participants',
    };
  }

  // Verify every leg item is available and owned by leg.fromUserId
  const subItemIds = Array.from(
    new Set(input.legs.map((l) => l.subItemId).filter((id): id is string => Boolean(id)))
  );
  const wantItemIds = Array.from(
    new Set(input.legs.map((l) => l.wantItemId).filter((id): id is string => Boolean(id)))
  );
  const allReferencedIds = Array.from(new Set([...itemIds, ...subItemIds, ...wantItemIds]));

  const legItems = await db
    .select({
      id: items.id,
      ownerId: items.ownerId,
      status: items.status,
      intent: items.intent,
      listingScope: items.listingScope,
      parentItemId: items.parentItemId,
    })
    .from(items)
    .where(inArray(items.id, allReferencedIds));

  const itemById = new Map(legItems.map((i) => [i.id, i]));
  let hasAnyPartialLeg = false;
  let hasGeneralWant = false;

  const resolvedLegs: Array<{
    fromUserId: string;
    toUserId: string;
    itemId: string;
    wantItemId: string | null;
    isPartial: boolean;
    specifiedScope: string | null;
    subItemId: string | null;
  }> = [];

  for (const leg of input.legs) {
    const item = itemById.get(leg.itemId);
    if (!item) {
      return { ok: false, status: 404, error: `Item ${leg.itemId} not found` };
    }
    if (item.ownerId !== leg.fromUserId) {
      return {
        ok: false,
        status: 403,
        error: `Item ${leg.itemId} is not owned by ${leg.fromUserId}`,
      };
    }
    if (item.status !== 'available') {
      return {
        ok: false,
        status: 409,
        error: `Item ${leg.itemId} is currently ${item.status} and unavailable for trade`,
      };
    }

    const subItemId = leg.subItemId?.trim() || null;
    if (subItemId) {
      const subItem = itemById.get(subItemId);
      if (!subItem) {
        return { ok: false, status: 404, error: `Sub-listing ${subItemId} not found` };
      }
      if (subItem.ownerId !== leg.fromUserId) {
        return { ok: false, status: 403, error: `Sub-listing ${subItemId} is not owned by ${leg.fromUserId}` };
      }
      if (subItem.parentItemId !== leg.itemId) {
        return {
          ok: false,
          status: 400,
          error: `Sub-listing ${subItemId} does not belong to general listing ${leg.itemId}`,
        };
      }
      if (subItem.status !== 'available') {
        return {
          ok: false,
          status: 409,
          error: `Sub-listing ${subItemId} is currently ${subItem.status} and unavailable for trade`,
        };
      }
    }

    const wantItemId = leg.wantItemId?.trim() || null;
    if (wantItemId) {
      const wantItem = itemById.get(wantItemId);
      if (!wantItem) {
        return { ok: false, status: 404, error: `Target listing ${wantItemId} not found` };
      }
      if (wantItem.status !== 'available') {
        return {
          ok: false,
          status: 409,
          error: `Target listing ${wantItemId} is currently ${wantItem.status} and unavailable`,
        };
      }
      if (wantItem.listingScope === 'general') {
        hasGeneralWant = true;
      }
    }

    const effectiveIsPartial = Boolean(leg.isPartial) || item.listingScope === 'general';
    if (effectiveIsPartial) hasAnyPartialLeg = true;

    resolvedLegs.push({
      fromUserId: leg.fromUserId,
      toUserId: leg.toUserId,
      itemId: leg.itemId,
      wantItemId,
      isPartial: effectiveIsPartial,
      specifiedScope: leg.specifiedScope?.trim() || null,
      subItemId,
    });
  }

  const effectiveProposalKind: ProposalKind =
    input.proposalKind === 'partial' || hasAnyPartialLeg || hasGeneralWant ? 'partial' : 'full';

  const now = new Date();
  const expiresInHours = Math.max(1, input.expiresInHours ?? 72);
  const expiresAt = new Date(now.getTime() + expiresInHours * 3600 * 1000);
  const cycleDepth = input.cycleDepth ?? Math.max(2, participantIds.length);

  const created = await db.transaction(async (tx) => {
    const [offer] = await tx
      .insert(tradeOffers)
      .values({
        initiatorUserId,
        title: input.title.trim(),
        notes: (input.notes ?? '').trim(),
        status: 'pending',
        proposalKind: effectiveProposalKind,
        cycleDepth,
        expiresAt,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const insertedLegs = await tx
      .insert(tradeLegs)
      .values(
        resolvedLegs.map((l) => ({
          tradeOfferId: offer.id,
          fromUserId: l.fromUserId,
          toUserId: l.toUserId,
          itemId: l.itemId,
          wantItemId: l.wantItemId,
          isPartial: l.isPartial,
          specifiedScope: l.specifiedScope,
          subItemId: l.subItemId,
        }))
      )
      .returning();

    const insertedParticipants = await tx
      .insert(tradeParticipants)
      .values(
        participantIds.map((uid) => ({
          tradeOfferId: offer.id,
          userId: uid,
          acceptedAt: uid === initiatorUserId ? now : null,
          completedAt: null,
          rejectedAt: null,
        }))
      )
      .returning();

    await tx.insert(chatThreads).values({
      tradeOfferId: offer.id,
      lastMessageAt: null,
      summaryJson: {},
      createdAt: now,
    });

    return {
      ...offer,
      legs: insertedLegs,
      participants: insertedParticipants,
    };
  });

  const recipientIds = participantIds.filter((uid) => uid !== initiatorUserId);
  await safeNotifyUsers(ports, recipientIds, {
    kind: 'trade_proposed',
    title: 'New trade proposal',
    body: `${created.title} (${participantIds.length}-party swap)`,
    url: `/?tab=trades&tradeId=${encodeURIComponent(created.id)}`,
    entityType: 'trade_offer',
    entityId: created.id,
    actorUserId: initiatorUserId,
    tag: `trade-${created.id}`,
  });

  return { ok: true, status: 201, trade: created };
}

export async function acceptTrade(
  ports: AppPorts,
  tradeOfferId: string,
  userId: string
): Promise<{
  ok: boolean;
  status: number;
  tradeStatus?: string;
  acceptedCount?: number;
  totalParticipants?: number;
  error?: string;
}> {
  const db = ports.db.drizzle;
  const now = new Date();

  try {
    const outcome = await db.transaction(async (tx) => {
      const [offer] = await tx
        .select()
        .from(tradeOffers)
        .where(eq(tradeOffers.id, tradeOfferId))
        .limit(1);

      if (!offer) {
        throw new TradeConflictError(404, 'Trade offer not found');
      }

      if (offer.status === 'pending' && offer.expiresAt <= now) {
        await tx
          .update(tradeOffers)
          .set({ status: 'expired', updatedAt: now })
          .where(eq(tradeOffers.id, tradeOfferId));
        return {
          ok: false,
          status: 409,
          tradeStatus: 'expired',
          error: 'Trade offer has expired',
        };
      }

      if (offer.status !== 'pending') {
        throw new TradeConflictError(409, `Trade offer is already ${offer.status}`);
      }

      const participants = await tx
        .select()
        .from(tradeParticipants)
        .where(eq(tradeParticipants.tradeOfferId, tradeOfferId));

      const callerParticipant = participants.find((p) => p.userId === userId);
      if (!callerParticipant) {
        throw new TradeConflictError(403, 'You are not a participant in this trade offer');
      }
      if (callerParticipant.rejectedAt) {
        throw new TradeConflictError(409, 'You already rejected this trade offer');
      }

      if (!callerParticipant.acceptedAt) {
        await tx
          .update(tradeParticipants)
          .set({ acceptedAt: now })
          .where(
            and(
              eq(tradeParticipants.tradeOfferId, tradeOfferId),
              eq(tradeParticipants.userId, userId)
            )
          );
        callerParticipant.acceptedAt = now;
      }

      const totalParticipants = participants.length;
      const acceptedCount = participants.filter((p) => p.acceptedAt !== null).length;

      // Keep items 'available' until the FINAL (N-th) participant accepts
      if (acceptedCount < totalParticipants) {
        return {
          ok: true,
          status: 200,
          tradeStatus: 'pending',
          acceptedCount,
          totalParticipants,
        };
      }

      // Final N-th participant accepted -> atomic sorted FOR UPDATE lock
      const legs = await tx
        .select()
        .from(tradeLegs)
        .where(eq(tradeLegs.tradeOfferId, tradeOfferId));

      const sortedItemIds = Array.from(
        new Set([
          ...legs.map((l) => l.itemId),
          ...legs.map((l) => l.subItemId).filter((id): id is string => Boolean(id)),
        ])
      ).sort();
      if (sortedItemIds.length === 0) {
        throw new TradeConflictError(409, 'Trade offer has no item legs to lock');
      }

      const lockRes = await tx.execute(
        sql`SELECT id, status, listing_scope FROM items WHERE id IN (${sql.join(
          sortedItemIds.map((id) => sql`${id}`),
          sql`, `
        )}) ORDER BY id FOR UPDATE`
      );
      const lockedRows = extractRows<{ id: string; status: string; listing_scope: string }>(lockRes);

      if (lockedRows.length !== sortedItemIds.length) {
        throw new TradeConflictError(409, 'One or more items in this trade no longer exist');
      }
      const unavailable = lockedRows.find((r) => r.status !== 'available');
      if (unavailable) {
        throw new TradeConflictError(
          409,
          `Item ${unavailable.id} is already ${unavailable.status} and cannot be locked`
        );
      }

      const scopeByItemId = new Map(lockedRows.map((r) => [r.id, r.listing_scope]));
      const exclusiveItemIds = computeExclusiveItemIds(
        legs.map((l) => ({
          itemId: l.itemId,
          isPartial: l.isPartial,
          subItemId: l.subItemId,
          listingScope: scopeByItemId.get(l.itemId),
        }))
      );

      if (exclusiveItemIds.length > 0) {
        await tx
          .update(items)
          .set({ status: 'pending', updatedAt: now })
          .where(inArray(items.id, exclusiveItemIds));
      }

      await tx
        .update(tradeOffers)
        .set({ status: 'accepted', updatedAt: now })
        .where(eq(tradeOffers.id, tradeOfferId));

      // Auto-cancel competing pending trade offers ONLY when they exclusively claim a locked item
      if (exclusiveItemIds.length > 0) {
        const competingLegs = await tx
          .select({ tradeOfferId: tradeLegs.tradeOfferId })
          .from(tradeLegs)
          .where(
            and(
              ne(tradeLegs.tradeOfferId, tradeOfferId),
              or(
                and(
                  inArray(tradeLegs.itemId, exclusiveItemIds),
                  eq(tradeLegs.isPartial, false)
                ),
                inArray(tradeLegs.subItemId, exclusiveItemIds)
              )
            )
          );
        const competingOfferIds = Array.from(new Set(competingLegs.map((l) => l.tradeOfferId)));
        if (competingOfferIds.length > 0) {
          await tx
            .update(tradeOffers)
            .set({ status: 'cancelled', updatedAt: now })
            .where(
              and(
                inArray(tradeOffers.id, competingOfferIds),
                eq(tradeOffers.status, 'pending')
              )
            );
        }
      }

      return {
        ok: true,
        status: 200,
        tradeStatus: 'accepted',
        acceptedCount,
        totalParticipants,
      };
    });

    if (outcome.ok && outcome.tradeStatus === 'accepted') {
      await safePublish(ports, tradeOfferId, 'accepted');
    } else if (outcome.tradeStatus === 'expired') {
      await safePublish(ports, tradeOfferId, 'expired');
    }

    if (outcome.ok) {
      const recipients = await db
        .select({ userId: tradeParticipants.userId })
        .from(tradeParticipants)
        .where(and(eq(tradeParticipants.tradeOfferId, tradeOfferId), ne(tradeParticipants.userId, userId)));
      const [offerRow] = await db
        .select({ title: tradeOffers.title })
        .from(tradeOffers)
        .where(eq(tradeOffers.id, tradeOfferId))
        .limit(1);
      const isLocked = outcome.tradeStatus === 'accepted';
      await safeNotifyUsers(
        ports,
        recipients.map((r) => r.userId),
        {
          kind: 'trade_accepted',
          title: isLocked ? 'Trade agreed & items locked' : 'Participant accepted trade',
          body: isLocked
            ? `${offerRow?.title ?? 'Your swap'} is agreed by all parties — coordinate handoff in chat.`
            : `${offerRow?.title ?? 'Swap offer'} (${outcome.acceptedCount ?? 1}/${outcome.totalParticipants ?? 2} accepted).`,
          url: `/?tab=trades&tradeId=${encodeURIComponent(tradeOfferId)}`,
          entityType: 'trade_offer',
          entityId: tradeOfferId,
          actorUserId: userId,
          tag: `trade-${tradeOfferId}`,
        }
      );
    }

    return outcome;
  } catch (err) {
    if (err instanceof TradeConflictError) {
      return { ok: false, status: err.status, error: err.message };
    }
    throw err;
  }
}

export async function confirmTradeCompletion(
  ports: AppPorts,
  tradeOfferId: string,
  userId: string
): Promise<{
  ok: boolean;
  status: number;
  tradeStatus?: string;
  completedCount?: number;
  totalParticipants?: number;
  error?: string;
}> {
  const db = ports.db.drizzle;
  const now = new Date();

  try {
    const outcome = await db.transaction(async (tx) => {
      const [offer] = await tx
        .select()
        .from(tradeOffers)
        .where(eq(tradeOffers.id, tradeOfferId))
        .limit(1);

      if (!offer) {
        throw new TradeConflictError(404, 'Trade offer not found');
      }
      if (offer.status !== 'accepted') {
        throw new TradeConflictError(
          409,
          `Cannot confirm completion while trade is ${offer.status}`
        );
      }

      const participants = await tx
        .select()
        .from(tradeParticipants)
        .where(eq(tradeParticipants.tradeOfferId, tradeOfferId));

      const caller = participants.find((p) => p.userId === userId);
      if (!caller) {
        throw new TradeConflictError(403, 'You are not a participant in this trade offer');
      }

      if (!caller.completedAt) {
        await tx
          .update(tradeParticipants)
          .set({ completedAt: now })
          .where(
            and(
              eq(tradeParticipants.tradeOfferId, tradeOfferId),
              eq(tradeParticipants.userId, userId)
            )
          );
        caller.completedAt = now;
      }

      const totalParticipants = participants.length;
      const completedCount = participants.filter((p) => p.completedAt !== null).length;

      if (completedCount < totalParticipants) {
        return {
          ok: true,
          status: 200,
          tradeStatus: 'accepted',
          completedCount,
          totalParticipants,
        };
      }

      const legs = await tx
        .select({
          itemId: tradeLegs.itemId,
          isPartial: tradeLegs.isPartial,
          subItemId: tradeLegs.subItemId,
          listingScope: items.listingScope,
        })
        .from(tradeLegs)
        .innerJoin(items, eq(tradeLegs.itemId, items.id))
        .where(eq(tradeLegs.tradeOfferId, tradeOfferId));
      const exclusiveItemIds = computeExclusiveItemIds(legs);

      await tx
        .update(tradeOffers)
        .set({ status: 'completed', updatedAt: now })
        .where(eq(tradeOffers.id, tradeOfferId));

      if (exclusiveItemIds.length > 0) {
        await tx
          .update(items)
          .set({ status: 'traded', updatedAt: now })
          .where(inArray(items.id, exclusiveItemIds));
      }

      const participantUserIds = participants.map((p) => p.userId);
      if (participantUserIds.length > 0) {
        await tx
          .update(user)
          .set({
            tradesCompleted: sql`${user.tradesCompleted} + 1`,
            updatedAt: now,
          })
          .where(inArray(user.id, participantUserIds));
      }

      return {
        ok: true,
        status: 200,
        tradeStatus: 'completed',
        completedCount,
        totalParticipants,
      };
    });

    if (outcome.ok && outcome.tradeStatus === 'completed') {
      await safePublish(ports, tradeOfferId, 'completed');
    }
    if (outcome.ok) {
      const recipients = await db
        .select({ userId: tradeParticipants.userId })
        .from(tradeParticipants)
        .where(and(eq(tradeParticipants.tradeOfferId, tradeOfferId), ne(tradeParticipants.userId, userId)));
      const [offerRow] = await db
        .select({ title: tradeOffers.title })
        .from(tradeOffers)
        .where(eq(tradeOffers.id, tradeOfferId))
        .limit(1);
      const finished = outcome.tradeStatus === 'completed';
      await safeNotifyUsers(
        ports,
        recipients.map((r) => r.userId),
        {
          kind: 'trade_completed',
          title: finished ? 'Swap completed!' : 'Swap completion confirmed',
          body: finished
            ? `${offerRow?.title ?? 'Your swap'} is complete. Leave a rating when ready!`
            : `A trader confirmed completion for ${offerRow?.title ?? 'your swap'}.`,
          url: `/?tab=trades&tradeId=${encodeURIComponent(tradeOfferId)}`,
          entityType: 'trade_offer',
          entityId: tradeOfferId,
          actorUserId: userId,
          tag: `trade-${tradeOfferId}`,
        }
      );
    }
    return outcome;
  } catch (err) {
    if (err instanceof TradeConflictError) {
      return { ok: false, status: err.status, error: err.message };
    }
    throw err;
  }
}

export async function cancelOrRejectTrade(
  ports: AppPorts,
  tradeOfferId: string,
  userId: string,
  action: 'cancel' | 'reject'
): Promise<{ ok: boolean; status: number; error?: string }> {
  const db = ports.db.drizzle;
  const now = new Date();
  const nextStatus = action === 'reject' ? 'rejected' : 'cancelled';

  try {
    await db.transaction(async (tx) => {
      const [offer] = await tx
        .select()
        .from(tradeOffers)
        .where(eq(tradeOffers.id, tradeOfferId))
        .limit(1);

      if (!offer) {
        throw new TradeConflictError(404, 'Trade offer not found');
      }
      if (offer.status !== 'pending' && offer.status !== 'accepted') {
        throw new TradeConflictError(409, `Trade is already ${offer.status}`);
      }

      const [participant] = await tx
        .select()
        .from(tradeParticipants)
        .where(
          and(
            eq(tradeParticipants.tradeOfferId, tradeOfferId),
            eq(tradeParticipants.userId, userId)
          )
        )
        .limit(1);

      if (!participant) {
        throw new TradeConflictError(403, 'You are not a participant in this trade offer');
      }

      if (action === 'reject') {
        await tx
          .update(tradeParticipants)
          .set({ rejectedAt: now })
          .where(eq(tradeParticipants.id, participant.id));
      }

      // If trade had already locked exclusive items to 'pending', unlock them back to 'available'
      if (offer.status === 'accepted') {
        const legs = await tx
          .select({
            itemId: tradeLegs.itemId,
            isPartial: tradeLegs.isPartial,
            subItemId: tradeLegs.subItemId,
            listingScope: items.listingScope,
          })
          .from(tradeLegs)
          .innerJoin(items, eq(tradeLegs.itemId, items.id))
          .where(eq(tradeLegs.tradeOfferId, tradeOfferId));
        const exclusiveItemIds = computeExclusiveItemIds(legs);
        if (exclusiveItemIds.length > 0) {
          await tx
            .update(items)
            .set({ status: 'available', updatedAt: now })
            .where(and(inArray(items.id, exclusiveItemIds), eq(items.status, 'pending')));
        }
      }

      await tx
        .update(tradeOffers)
        .set({ status: nextStatus, updatedAt: now })
        .where(eq(tradeOffers.id, tradeOfferId));
    });

    await safePublish(ports, tradeOfferId, nextStatus);
    const recipients = await db
      .select({ userId: tradeParticipants.userId })
      .from(tradeParticipants)
      .where(and(eq(tradeParticipants.tradeOfferId, tradeOfferId), ne(tradeParticipants.userId, userId)));
    const [offerRow] = await db
      .select({ title: tradeOffers.title })
      .from(tradeOffers)
      .where(eq(tradeOffers.id, tradeOfferId))
      .limit(1);
    await safeNotifyUsers(
      ports,
      recipients.map((r) => r.userId),
      {
        kind: 'trade_cancelled',
        title: action === 'reject' ? 'Trade offer declined' : 'Trade offer cancelled',
        body: `${offerRow?.title ?? 'Swap offer'} was ${nextStatus}.`,
        url: `/?tab=trades&tradeId=${encodeURIComponent(tradeOfferId)}`,
        entityType: 'trade_offer',
        entityId: tradeOfferId,
        actorUserId: userId,
        tag: `trade-${tradeOfferId}`,
      }
    );
    return { ok: true, status: 200 };
  } catch (err) {
    if (err instanceof TradeConflictError) {
      return { ok: false, status: err.status, error: err.message };
    }
    throw err;
  }
}

export async function submitTradeRating(
  ports: AppPorts,
  tradeOfferId: string,
  raterUserId: string,
  input: {
    rateeUserId: string;
    overall: number;
    responsiveness: number;
    accuracy: number;
    communication: number;
    comment?: string;
  }
): Promise<{ ok: boolean; status: number; error?: string }> {
  const db = ports.db.drizzle;
  const scores = [input.overall, input.responsiveness, input.accuracy, input.communication];
  if (scores.some((s) => !Number.isInteger(s) || s < 1 || s > 5)) {
    return { ok: false, status: 400, error: 'All rating dimensions must be integers between 1 and 5' };
  }
  if (raterUserId === input.rateeUserId) {
    return { ok: false, status: 400, error: 'You cannot rate yourself' };
  }

  const [offer] = await db
    .select()
    .from(tradeOffers)
    .where(eq(tradeOffers.id, tradeOfferId))
    .limit(1);

  if (!offer) {
    return { ok: false, status: 404, error: 'Trade offer not found' };
  }
  if (offer.status !== 'completed') {
    return { ok: false, status: 409, error: 'Ratings can only be submitted after trade completion' };
  }

  const participants = await db
    .select({ userId: tradeParticipants.userId })
    .from(tradeParticipants)
    .where(eq(tradeParticipants.tradeOfferId, tradeOfferId));
  const participantSet = new Set(participants.map((p) => p.userId));

  if (!participantSet.has(raterUserId) || !participantSet.has(input.rateeUserId)) {
    return { ok: false, status: 403, error: 'Both rater and ratee must be trade participants' };
  }

  const [existing] = await db
    .select({ id: ratings.id })
    .from(ratings)
    .where(
      and(
        eq(ratings.tradeOfferId, tradeOfferId),
        eq(ratings.raterUserId, raterUserId),
        eq(ratings.rateeUserId, input.rateeUserId)
      )
    )
    .limit(1);

  if (existing) {
    return { ok: false, status: 409, error: 'You have already rated this participant for this trade' };
  }

  await db.transaction(async (tx) => {
    await tx.insert(ratings).values({
      tradeOfferId,
      raterUserId,
      rateeUserId: input.rateeUserId,
      overall: input.overall,
      responsiveness: input.responsiveness,
      accuracy: input.accuracy,
      communication: input.communication,
      comment: (input.comment ?? '').trim(),
    });

    const [agg] = await tx
      .select({
        avgScore: sql<number>`coalesce(avg(${ratings.overall}), 0)`,
        totalCount: sql<number>`count(*)`,
      })
      .from(ratings)
      .where(eq(ratings.rateeUserId, input.rateeUserId));

    await tx
      .update(user)
      .set({
        ratingAvg: Number(agg?.avgScore ?? input.overall),
        ratingsCount: Number(agg?.totalCount ?? 1),
        updatedAt: new Date(),
      })
      .where(eq(user.id, input.rateeUserId));
  });

  await safeNotifyUsers(ports, [input.rateeUserId], {
    kind: 'trade_rated',
    title: 'You received a trade rating',
    body: `${input.overall}/5 stars on ${offer.title}${input.comment?.trim() ? ` — "${input.comment.trim().slice(0, 80)}"` : ''}`,
    url: `/?tab=trades&tradeId=${encodeURIComponent(tradeOfferId)}`,
    entityType: 'trade_offer',
    entityId: tradeOfferId,
    actorUserId: raterUserId,
    tag: `rating-${tradeOfferId}`,
  });

  return { ok: true, status: 201 };
}
