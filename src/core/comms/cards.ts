import { and, eq } from 'drizzle-orm';
import { items, projectItems, tradeParticipants } from '../../db/schema';
import { proposeTrade } from '../domain/trades';
import type { AppPorts } from '../ports';
import {
  getRoomMessagesWithFallback,
  postCommsMessage,
  updateRoomMessageMetadataWithFallback,
} from './rooms';
import type {
  CommsMessageDTO,
  CommsRoomScope,
  CounterOfferCardPayload,
  MeetupProposalCardPayload,
  MissingHopCardPayload,
} from './types';

export async function handleCardAction(
  ports: AppPorts,
  caller: { id: string; name: string },
  roomKey: string,
  scope: CommsRoomScope,
  entityId: string,
  messageId: string,
  input: { action: 'accept' | 'decline' | 'confirm' | 'fill'; itemId?: string; note?: string }
): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  message?: CommsMessageDTO;
  tradeOfferId?: string;
}> {
  const roomMessages = await getRoomMessagesWithFallback(ports, roomKey, 200);
  const target = roomMessages.find((m) => m.id === messageId);
  if (!target || !target.metadataJson) {
    return { ok: false, status: 404, error: 'Action card message not found' };
  }

  const cardType = target.cardType ?? (target.metadataJson.cardType as string | undefined);

  if (cardType === 'counter_offer') {
    const meta = target.metadataJson as unknown as CounterOfferCardPayload;
    if (meta.status !== 'open') {
      return { ok: false, status: 409, error: `Counter-offer is already ${meta.status}` };
    }

    if (input.action === 'decline') {
      if (caller.id !== meta.targetUserId && caller.id !== meta.proposerUserId) {
        return { ok: false, status: 403, error: 'Only counter-offer participants can decline' };
      }
      const nextMeta: CounterOfferCardPayload = { ...meta, status: 'declined' };
      const updated = await updateRoomMessageMetadataWithFallback(
        ports,
        roomKey,
        messageId,
        nextMeta as unknown as Record<string, unknown>
      );
      await postCommsMessage(ports, {
        roomKey,
        scope,
        entityId,
        senderUserId: caller.id,
        senderName: caller.name,
        senderKind: 'system',
        body: `${caller.name} declined the counter-offer "${meta.title}".`,
      });
      return { ok: true, status: 200, message: updated ?? target };
    }

    if (input.action === 'accept') {
      if (caller.id !== meta.targetUserId) {
        return {
          ok: false,
          status: 403,
          error: 'Only the recipient of this counter-offer can accept it',
        };
      }

      const tradeRes = await proposeTrade(ports, caller.id, {
        title: meta.title || 'Counter-Offer Swap',
        notes: input.note?.trim() || meta.note || 'Created from chat counter-offer card',
        cycleDepth: 2,
        legs: [
          {
            fromUserId: meta.proposerUserId,
            toUserId: meta.targetUserId,
            itemId: meta.offeredItemId,
            wantItemId: meta.requestedItemId,
          },
          {
            fromUserId: meta.targetUserId,
            toUserId: meta.proposerUserId,
            itemId: meta.requestedItemId,
            wantItemId: meta.offeredItemId,
          },
        ],
      });

      if (!tradeRes.ok || !tradeRes.trade) {
        return {
          ok: false,
          status: tradeRes.status,
          error: tradeRes.error ?? 'Could not create trade from counter-offer',
        };
      }

      const nextMeta: CounterOfferCardPayload = {
        ...meta,
        status: 'accepted',
        resultingTradeOfferId: tradeRes.trade.id,
      };
      const updated = await updateRoomMessageMetadataWithFallback(
        ports,
        roomKey,
        messageId,
        nextMeta as unknown as Record<string, unknown>
      );

      await postCommsMessage(ports, {
        roomKey,
        scope,
        entityId,
        senderUserId: caller.id,
        senderName: caller.name,
        senderKind: 'system',
        body: `${caller.name} accepted the counter-offer — Trade "${tradeRes.trade.title}" created.`,
        metadataJson: { tradeOfferId: tradeRes.trade.id },
      });

      return {
        ok: true,
        status: 200,
        message: updated ?? target,
        tradeOfferId: tradeRes.trade.id,
      };
    }

    return { ok: false, status: 400, error: 'Unsupported action for counter-offer card' };
  }

  if (cardType === 'meetup_proposal') {
    const meta = target.metadataJson as unknown as MeetupProposalCardPayload;
    if (meta.status !== 'open') {
      return { ok: false, status: 409, error: `Meetup proposal is already ${meta.status}` };
    }

    if (input.action === 'decline') {
      const nextMeta: MeetupProposalCardPayload = { ...meta, status: 'declined' };
      const updated = await updateRoomMessageMetadataWithFallback(
        ports,
        roomKey,
        messageId,
        nextMeta as unknown as Record<string, unknown>
      );
      await postCommsMessage(ports, {
        roomKey,
        scope,
        entityId,
        senderUserId: caller.id,
        senderName: caller.name,
        senderKind: 'system',
        body: `${caller.name} declined the meetup at ${meta.locationLabel}.`,
      });
      return { ok: true, status: 200, message: updated ?? target };
    }

    if (input.action === 'confirm') {
      const confirmedSet = new Set(meta.confirmedByUserIds ?? [meta.proposerUserId]);
      confirmedSet.add(caller.id);

      let requiredCount = 2;
      if (scope === 'trade') {
        const parts = await ports.db.drizzle
          .select({ userId: tradeParticipants.userId })
          .from(tradeParticipants)
          .where(eq(tradeParticipants.tradeOfferId, entityId));
        if (parts.length >= 2) {
          requiredCount = parts.length;
        }
      }

      const isConfirmed = confirmedSet.size >= requiredCount;
      const nextMeta: MeetupProposalCardPayload = {
        ...meta,
        confirmedByUserIds: Array.from(confirmedSet),
        status: isConfirmed ? 'confirmed' : 'open',
      };
      const updated = await updateRoomMessageMetadataWithFallback(
        ports,
        roomKey,
        messageId,
        nextMeta as unknown as Record<string, unknown>
      );

      await postCommsMessage(ports, {
        roomKey,
        scope,
        entityId,
        senderUserId: caller.id,
        senderName: caller.name,
        senderKind: 'system',
        body: isConfirmed
          ? `Meetup confirmed at ${meta.locationLabel} (${new Date(meta.proposedTimeIso).toLocaleString()}).`
          : `${caller.name} confirmed the meetup proposal (${confirmedSet.size}/${requiredCount}).`,
      });

      return { ok: true, status: 200, message: updated ?? target };
    }

    return { ok: false, status: 400, error: 'Unsupported action for meetup proposal' };
  }

  if (cardType === 'missing_hop_card') {
    const meta = target.metadataJson as unknown as MissingHopCardPayload;
    if (meta.status !== 'open') {
      return { ok: false, status: 409, error: 'This missing hop has already been filled' };
    }
    if (input.action !== 'fill') {
      return { ok: false, status: 400, error: 'Unsupported action for missing-hop card' };
    }
    if (!input.itemId) {
      return { ok: false, status: 400, error: 'Select one of your available items to fill this hop' };
    }

    const [item] = await ports.db.drizzle
      .select()
      .from(items)
      .where(and(eq(items.id, input.itemId), eq(items.ownerId, caller.id)))
      .limit(1);

    if (!item) {
      return { ok: false, status: 404, error: 'Selected item not found in your listings' };
    }
    if (item.status !== 'available') {
      return { ok: false, status: 409, error: `Item "${item.name}" is currently ${item.status}` };
    }

    if (scope === 'project') {
      await ports.db.drizzle
        .insert(projectItems)
        .values({
          projectId: entityId,
          itemId: item.id,
          addedByUserId: caller.id,
        })
        .onConflictDoNothing();
    }

    const nextMeta: MissingHopCardPayload = {
      ...meta,
      status: 'filled',
      filledByUserId: caller.id,
      filledByUserName: caller.name,
      filledByItemId: item.id,
      filledByItemName: item.name,
    };

    const updated = await updateRoomMessageMetadataWithFallback(
      ports,
      roomKey,
      messageId,
      nextMeta as unknown as Record<string, unknown>
    );

    await postCommsMessage(ports, {
      roomKey,
      scope,
      entityId,
      senderUserId: caller.id,
      senderName: caller.name,
      senderKind: 'system',
      body: `${caller.name} stepped in with "${item.name}" to fill the missing hop for "${meta.neededDescription}"!`,
      metadataJson: { filledByItemId: item.id },
    });

    return { ok: true, status: 200, message: updated ?? target };
  }

  return { ok: false, status: 400, error: 'This message does not support card actions' };
}
