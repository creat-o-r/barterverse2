import { z } from 'zod';
import {
  DELIVERY_METHODS,
  type DeliveryMethod,
  type ItemIntent,
} from '../domain/types';

export const COMMS_ROOM_SCOPES = [
  'trade',
  'item',
  'dm',
  'project',
  'collab',
  'federated',
] as const;
export type CommsRoomScope = (typeof COMMS_ROOM_SCOPES)[number];

export const COMMS_SENDER_KINDS = [
  'user',
  'ai_negotiator',
  'system',
  'federated',
] as const;
export type CommsSenderKind = (typeof COMMS_SENDER_KINDS)[number];

export const COMMS_CARD_TYPES = [
  'counter_offer',
  'meetup_proposal',
  'quick_list_card',
  'ai_mediator_card',
  'missing_hop_card',
  'item_context_card',
] as const;
export type CommsCardType = (typeof COMMS_CARD_TYPES)[number];

export const PROJECT_BRIDGE_KINDS = ['discord', 'telegram', 'webhook'] as const;
export type ProjectBridgeKind = (typeof PROJECT_BRIDGE_KINDS)[number];

export const PROJECT_BRIDGE_EVENTS = ['item_added', 'missing_hop', 'message'] as const;
export type ProjectBridgeEvent = (typeof PROJECT_BRIDGE_EVENTS)[number];

export function buildRoomKey(scope: CommsRoomScope, entityId: string): string {
  return `${scope}:${entityId}`;
}

export function buildDmEntityId(userA: string, userB: string): string {
  return [userA, userB].sort().join('__');
}

export function parseRoomKey(
  roomKey: string
): { scope: CommsRoomScope; entityId: string } | null {
  const idx = roomKey.indexOf(':');
  if (idx <= 0) return null;
  const rawScope = roomKey.slice(0, idx);
  const entityId = roomKey.slice(idx + 1);
  if (!entityId) return null;
  if (!(COMMS_ROOM_SCOPES as readonly string[]).includes(rawScope)) {
    return null;
  }
  return { scope: rawScope as CommsRoomScope, entityId };
}

export interface CounterOfferCardPayload {
  cardType: 'counter_offer';
  proposalId: string;
  status: 'open' | 'accepted' | 'declined' | 'superseded';
  title: string;
  offeredItemId: string;
  offeredItemName?: string;
  requestedItemId: string;
  requestedItemName?: string;
  note?: string;
  proposerUserId: string;
  targetUserId: string;
  resultingTradeOfferId?: string | null;
}

export interface MeetupProposalCardPayload {
  cardType: 'meetup_proposal';
  status: 'open' | 'confirmed' | 'declined';
  locationLabel: string;
  deliveryMethod: DeliveryMethod;
  proposedTimeIso: string;
  notes?: string;
  proposerUserId: string;
  confirmedByUserIds: string[];
}

export interface QuickListCardPayload {
  cardType: 'quick_list_card';
  items: Array<{
    id: string;
    name: string;
    category: string;
    intent: ItemIntent;
    imageUrl?: string | null;
  }>;
}

export interface AiMediatorCardPayload {
  cardType: 'ai_mediator_card';
  suggestions: string[];
  referencedItemIds: string[];
  recommendedAction?: 'meetup' | 'sweetener' | 'accept';
}

export interface MissingHopCardPayload {
  cardType: 'missing_hop_card';
  projectId?: string | null;
  offeringItemName: string;
  offeringUserName: string;
  neededDescription: string;
  neededCategory: string;
  status: 'open' | 'filled';
  filledByUserId?: string | null;
  filledByUserName?: string | null;
  filledByItemId?: string | null;
  filledByItemName?: string | null;
}

export interface ItemContextCardPayload {
  cardType: 'item_context_card';
  itemId: string;
  name: string;
  category: string;
  intent: ItemIntent;
  imageUrl?: string | null;
  ownerName?: string;
}

export type CommsCardPayload =
  | CounterOfferCardPayload
  | MeetupProposalCardPayload
  | QuickListCardPayload
  | AiMediatorCardPayload
  | MissingHopCardPayload
  | ItemContextCardPayload;

export interface CommsMessageDTO {
  id: string;
  roomKey: string;
  scope: CommsRoomScope;
  entityId: string;
  senderUserId: string | null;
  senderName: string;
  senderKind: CommsSenderKind;
  body: string;
  cardType: CommsCardType | null;
  metadataJson?: Record<string, unknown> | null;
  createdAt: string;
}

export interface CommsPresenceDTO {
  roomKey: string;
  count: number;
  users: Array<{ userId: string; userName: string }>;
}

export interface CommsRoomSummaryDTO {
  id: string;
  roomKey: string;
  scope: CommsRoomScope;
  entityId: string;
  title: string;
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  unreadCount: number;
  lastReadAt: string | null;
  metadataJson: Record<string, unknown>;
}

export interface FederatedMessageEnvelope {
  protocolVersion: string;
  messageId: string;
  threadId: string;
  originNode: string;
  originNodeName: string;
  targetOriginNode: string;
  canonicalItemUri: string | null;
  senderHandle: string;
  senderUserId: string;
  recipientHandle: string | null;
  body: string;
  sentAt: string;
  signature?: string;
}

export interface ProjectBridgeDTO {
  id: string;
  projectId: string;
  kind: ProjectBridgeKind;
  label: string;
  webhookUrl: string;
  events: ProjectBridgeEvent[];
  enabled: boolean;
  lastDeliveredAt: string | null;
  lastError: string | null;
  createdAt: string;
}

export const counterOfferCardInputSchema = z.object({
  cardType: z.literal('counter_offer'),
  title: z.string().trim().min(2).max(160).optional(),
  offeredItemId: z.string().min(1),
  requestedItemId: z.string().min(1),
  targetUserId: z.string().min(1),
  note: z.string().trim().max(500).optional(),
});

export const meetupProposalCardInputSchema = z.object({
  cardType: z.literal('meetup_proposal'),
  locationLabel: z.string().trim().min(2).max(160),
  deliveryMethod: z.enum(DELIVERY_METHODS).default('public_meetup'),
  proposedTimeIso: z.string().min(4).max(80),
  notes: z.string().trim().max(500).optional(),
});

export const missingHopCardInputSchema = z.object({
  cardType: z.literal('missing_hop_card'),
  offeringItemName: z.string().trim().min(2).max(160),
  neededDescription: z.string().trim().min(2).max(400),
  neededCategory: z.string().trim().min(1).max(80).default('General'),
});

export const postCommsMessageSchema = z.object({
  body: z.string().trim().max(2000).optional().default(''),
  card: z
    .discriminatedUnion('cardType', [
      counterOfferCardInputSchema,
      meetupProposalCardInputSchema,
      missingHopCardInputSchema,
    ])
    .optional(),
});

export const cardActionSchema = z.object({
  action: z.enum(['accept', 'decline', 'confirm', 'fill']),
  itemId: z.string().min(1).optional(),
  note: z.string().trim().max(400).optional(),
});

export const startDmSchema = z.object({
  targetUserId: z.string().min(1),
  contextItemId: z.string().min(1).optional().nullable(),
  initialMessage: z.string().trim().max(2000).optional(),
});

export const roomQuickListSchema = z.object({
  text: z.string().trim().min(3).max(1200),
});

export const roomAiAssistSchema = z.object({
  prompt: z.string().trim().max(600).optional(),
});

export const createBridgeSchema = z.object({
  kind: z.enum(PROJECT_BRIDGE_KINDS),
  label: z.string().trim().min(2).max(100),
  webhookUrl: z.string().trim().url().max(500),
  events: z.array(z.enum(PROJECT_BRIDGE_EVENTS)).min(1).default(['item_added', 'missing_hop', 'message']),
});

export const federatedInboxEnvelopeSchema = z.object({
  protocolVersion: z.string().min(1).max(40),
  messageId: z.string().min(1).max(120),
  threadId: z.string().min(1).max(160),
  originNode: z.string().trim().url().max(300),
  originNodeName: z.string().trim().min(1).max(120),
  targetOriginNode: z.string().trim().url().max(300),
  canonicalItemUri: z.string().trim().max(500).nullable().optional(),
  senderHandle: z.string().trim().min(1).max(120),
  senderUserId: z.string().trim().min(1).max(120),
  recipientHandle: z.string().trim().max(120).nullable().optional(),
  body: z.string().trim().min(1).max(2000),
  sentAt: z.string().min(4).max(80),
  signature: z.string().trim().min(8).max(512).optional(),
});

export const sendFederatedMessageSchema = z.object({
  remoteItemId: z.string().min(1).optional(),
  threadId: z.string().min(1).optional(),
  body: z.string().trim().min(1).max(2000),
});
