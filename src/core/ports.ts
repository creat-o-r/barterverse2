import type { PgDatabase } from 'drizzle-orm/pg-core';
import type * as schema from '../db/schema';
import type {
  CommsCardType,
  CommsMessageDTO,
  CommsPresenceDTO,
  CommsRoomScope,
  CommsSenderKind,
} from './comms/types';
import type { ChatMessageDTO, JobType, RealtimeEvent } from './domain/types';
import type { NodeProfile } from './network/protocol';

export type DrizzleDb = PgDatabase<any, typeof schema>;

export interface DbPort {
  drizzle: DrizzleDb;
  rawQuery<T extends Record<string, unknown> = Record<string, unknown>>(
    sqlText: string,
    params?: unknown[]
  ): Promise<T[]>;
}

export interface NewChatMessageInput {
  tradeOfferId: string;
  senderUserId: string | null;
  senderName: string;
  senderKind: 'user' | 'ai_negotiator' | 'system';
  body: string;
  metadataJson?: Record<string, unknown> | null;
}

export interface NewCommsMessageInput {
  roomKey: string;
  scope: CommsRoomScope;
  entityId: string;
  roomTitle?: string;
  senderUserId: string | null;
  senderName: string;
  senderKind: CommsSenderKind;
  body: string;
  cardType?: CommsCardType | null;
  metadataJson?: Record<string, unknown> | null;
}

export interface RealtimeHubPort {
  publish(tradeOfferId: string, event: RealtimeEvent): Promise<void>;
  getMessages(tradeOfferId: string, limit?: number): Promise<ChatMessageDTO[]>;
  appendMessage(msg: NewChatMessageInput): Promise<ChatMessageDTO>;
  publishRoom?(roomKey: string, event: RealtimeEvent): Promise<void>;
  getRoomMessages?(roomKey: string, limit?: number): Promise<CommsMessageDTO[]>;
  appendRoomMessage?(msg: NewCommsMessageInput): Promise<CommsMessageDTO>;
  updateRoomMessageMetadata?(
    roomKey: string,
    messageId: string,
    metadataJson: Record<string, unknown>
  ): Promise<CommsMessageDTO | null>;
  getRoomPresence?(roomKey: string): Promise<CommsPresenceDTO>;
  publishUserInbox?(userId: string, event: RealtimeEvent): Promise<void>;
}

export interface ObjectStorePort {
  put(
    key: string,
    body: Uint8Array | ReadableStream<Uint8Array>,
    contentType: string
  ): Promise<{ url: string; key: string }>;
  get?(key: string): Promise<{ data: Uint8Array; contentType: string } | null>;
  delete(key: string): Promise<void>;
}

export interface JobRunnerPort {
  enqueue(jobType: JobType, payload: Record<string, unknown>): Promise<string>;
  kick(): void;
}

export interface MultimodalImageInput {
  mimeType: string;
  base64: string;
  name?: string;
}

export interface StructuredLLMRequest {
  system: string;
  prompt: string;
  jsonSchema: Record<string, unknown>;
  tier?: 'fast' | 'frontier';
  maxOutputTokens?: number;
  images?: MultimodalImageInput[];
}

export interface GenerateImageRequest {
  prompt: string;
  steps?: number;
  width?: number;
  height?: number;
}

export interface GeneratedImageCandidate {
  base64: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  provider: string;
  model: string;
}

export interface PlatformAIPort {
  providerName: string;
  isAvailable(): boolean;
  embed(texts: string[]): Promise<number[][]>;
  completeJSON<T>(opts: StructuredLLMRequest): Promise<T | null>;
  completeText?(system: string, prompt: string, tier?: 'fast' | 'frontier'): Promise<string | null>;
  generateImage?(opts: GenerateImageRequest): Promise<GeneratedImageCandidate | null>;
}

export interface AppPorts {
  db: DbPort;
  realtime: RealtimeHubPort;
  storage: ObjectStorePort;
  jobs: JobRunnerPort;
  ai: PlatformAIPort;
  indexHtmlTemplate?: () => Promise<string>;
  isDev?: boolean;
  environment?: string;
  emailDeliveryConfigured?: boolean;
  sendEmail?: (msg: { to: string; subject: string; html: string }) => Promise<void>;
  baseUrl?: string;
  authSecret?: string;
  googleClientId?: string;
  googleClientSecret?: string;
  gitSha?: string;
  nodeName?: string;
  nodeRegion?: string;
  nodeMode?: 'standalone' | 'federated';
  nodeProfile?: NodeProfile;
  bootstrapPeers?: string[];
  allowLocalPeers?: boolean;
  nodeSigningPrivateKey?: string;
  openSourceRepo?: string;
  vapidPublicKey?: string;
  vapidPrivateKey?: string;
  vapidSubject?: string;
  waitUntil?: (promise: Promise<unknown>) => void;
  pushFetch?: typeof fetch;
}
