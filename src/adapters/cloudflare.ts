/// <reference types="@cloudflare/workers-types" />
import { DurableObject } from 'cloudflare:workers';
import { Pool } from '@neondatabase/serverless';
import { and, asc, eq } from 'drizzle-orm';
import { drizzle as drizzleNeon } from 'drizzle-orm/neon-serverless';
import { createApp } from '../core/app';
import { createPlatformAI } from '../core/ai/providers';
import type { ChatMessageDTO, RealtimeEvent } from '../core/domain/types';
import { drainPendingJobs } from '../core/jobs';
import { bootstrapConfiguredPeers } from '../core/network/federation';
import type {
  AppPorts,
  DbPort,
  DrizzleDb,
  JobRunnerPort,
  NewChatMessageInput,
  ObjectStorePort,
  RealtimeHubPort,
} from '../core/ports';
import { bootstrapDatabase } from '../db/bootstrap';
import * as schema from '../db/schema';
import { backgroundJobs, chatMessages, tradeParticipants, user } from '../db/schema';
import { seedDatabase } from '../db/seed';

export interface WorkerEnv {
  DATABASE_URL?: string;
  HYPERDRIVE?: Hyperdrive;
  BUCKET: R2Bucket;
  AI?: Ai;
  ASSETS: Fetcher;
  TRADE_ROOMS: DurableObjectNamespace<TradeRoomDO>;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM_EMAIL?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL_FRONTIER?: string;
  GEMINI_MODEL_FAST?: string;
  GEMINI_EMBEDDING_MODEL?: string;
  OPENROUTER_API_KEY?: string;
  OPENROUTER_MODEL_FRONTIER?: string;
  OPENROUTER_MODEL_FAST?: string;
  GROQ_API_KEY?: string;
  GROQ_MODEL_FRONTIER?: string;
  GROQ_MODEL_FAST?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL_FRONTIER?: string;
  OPENAI_MODEL_FAST?: string;
  OPENAI_EMBEDDING_MODEL?: string;
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_MODEL_FRONTIER?: string;
  ANTHROPIC_MODEL_FAST?: string;
  CF_AI_MODEL_FRONTIER?: string;
  CF_AI_MODEL_FAST?: string;
  CF_AI_EMBEDDING_MODEL?: string;
  AI_AUTO_DISCOVER_MODELS?: string;
  R2_PUBLIC_URL?: string;
  ENVIRONMENT?: string;
  GIT_SHA?: string;
  NODE_NAME?: string;
  NODE_REGION?: string;
  NODE_MODE?: string;
  NODE_PROFILE?: string;
  BOOTSTRAP_PEERS?: string;
  NODE_SIGNING_PRIVATE_KEY?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}

interface RoomMessageRow {
  [key: string]: SqlStorageValue;
  id: string;
  trade_offer_id: string;
  sender_user_id: string | null;
  sender_name: string;
  sender_kind: string;
  body: string;
  metadata_json: string | null;
  created_at: string;
  archived: number;
}

interface WsAttachment {
  userId: string;
  userName: string;
  tradeOfferId: string;
}

let bootstrappedConnection: string | null = null;
let bootstrapPromise: Promise<void> | null = null;
let bootstrapPeersKey: string | null = null;
let bootstrapPeersPromise: Promise<void> | null = null;
let stagingSeedChecked = false;
let stagingSeedPromise: Promise<void> | null = null;

async function ensureBootstrapped(pool: Pool, key: string): Promise<void> {
  if (bootstrappedConnection === key && bootstrapPromise) {
    return bootstrapPromise;
  }
  bootstrappedConnection = key;
  bootstrapPromise = (async () => {
    const check = await pool.query(`
      SELECT
        to_regclass('public.items') AS items_reg,
        to_regclass('public.collab_entries') AS collab_reg,
        to_regclass('public.collab_role_claims') AS roles_reg,
        to_regclass('public.network_peers') AS peers_reg,
        to_regclass('public.remote_items') AS remote_reg,
        to_regclass('public.node_settings') AS settings_reg,
        to_regclass('public.notifications') AS notifications_reg,
        to_regclass('public.push_subscriptions') AS push_subs_reg,
        EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'network_peers'
            AND column_name = 'last_synced_at'
        ) AS has_sync_col
    `);
    const row = check.rows?.[0] as
      | {
          items_reg?: string | null;
          collab_reg?: string | null;
          roles_reg?: string | null;
          peers_reg?: string | null;
          remote_reg?: string | null;
          settings_reg?: string | null;
          notifications_reg?: string | null;
          push_subs_reg?: string | null;
          has_sync_col?: boolean;
        }
      | undefined;
    if (
      !row?.items_reg ||
      !row?.collab_reg ||
      !row?.roles_reg ||
      !row?.peers_reg ||
      !row?.remote_reg ||
      !row?.settings_reg ||
      !row?.notifications_reg ||
      !row?.push_subs_reg ||
      !row?.has_sync_col
    ) {
      await bootstrapDatabase(async (stmt) => {
        await pool.query(stmt);
      });
    }
  })();
  return bootstrapPromise;
}

function getConnectionString(env: WorkerEnv): string {
  const conn = env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL;
  if (!conn) {
    throw new Error('Either HYPERDRIVE or DATABASE_URL binding is required');
  }
  return conn;
}

/**
 * Authoritative per-trade chat Durable Object using the WebSocket Hibernation API
 * and DO SQLite (`room_messages`), with batched alarm archival to Postgres.
 */
export class TradeRoomDO extends DurableObject<WorkerEnv> {
  constructor(ctx: DurableObjectState, env: WorkerEnv) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS room_messages (
          id TEXT PRIMARY KEY,
          trade_offer_id TEXT NOT NULL,
          sender_user_id TEXT,
          sender_name TEXT NOT NULL,
          sender_kind TEXT NOT NULL,
          body TEXT NOT NULL,
          metadata_json TEXT,
          created_at TEXT NOT NULL,
          archived INTEGER NOT NULL DEFAULT 0
        )
      `);
    });
  }

  private broadcast(event: RealtimeEvent): void {
    const serialized = JSON.stringify(event);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(serialized);
      } catch {
        // Ignore stale hibernated sockets
      }
    }
  }

  private rowToDto(row: RoomMessageRow): ChatMessageDTO {
    let metadataJson: Record<string, unknown> | null = null;
    if (row.metadata_json) {
      try {
        metadataJson = JSON.parse(row.metadata_json) as Record<string, unknown>;
      } catch {
        metadataJson = null;
      }
    }
    return {
      id: row.id,
      tradeOfferId: row.trade_offer_id,
      senderUserId: row.sender_user_id,
      senderName: row.sender_name,
      senderKind: row.sender_kind as ChatMessageDTO['senderKind'],
      body: row.body,
      metadataJson,
      createdAt: row.created_at,
    };
  }

  private async storeAndBroadcastMessage(dto: ChatMessageDTO): Promise<void> {
    this.ctx.storage.sql.exec(
      `INSERT OR IGNORE INTO room_messages
         (id, trade_offer_id, sender_user_id, sender_name, sender_kind, body, metadata_json, created_at, archived)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      dto.id,
      dto.tradeOfferId,
      dto.senderUserId,
      dto.senderName,
      dto.senderKind,
      dto.body,
      dto.metadataJson ? JSON.stringify(dto.metadataJson) : null,
      dto.createdAt
    );

    this.broadcast({ type: 'chat_message', message: dto });

    const existingAlarm = await this.ctx.storage.getAlarm();
    if (!existingAlarm) {
      await this.ctx.storage.setAlarm(Date.now() + 15_000);
    }
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const userId = request.headers.get('X-User-Id');
      const userName = request.headers.get('X-User-Name') || 'Trader';
      const tradeOfferId = request.headers.get('X-Trade-Offer-Id') || '';

      if (!userId || !tradeOfferId) {
        return new Response('Unauthorized', { status: 401 });
      }

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair) as [WebSocket, WebSocket];
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({
        userId,
        userName,
        tradeOfferId,
      } satisfies WsAttachment);

      return new Response(null, { status: 101, webSocket: client });
    }

    if (request.method === 'POST' && url.pathname === '/publish') {
      const event = (await request.json()) as RealtimeEvent;
      this.broadcast(event);
      return Response.json({ ok: true });
    }

    if (request.method === 'GET' && url.pathname === '/messages') {
      const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') ?? 100)));
      const rows = this.ctx.storage.sql
        .exec<RoomMessageRow>(
          `SELECT id, trade_offer_id, sender_user_id, sender_name, sender_kind, body, metadata_json, created_at, archived
           FROM room_messages
           ORDER BY created_at ASC
           LIMIT ?`,
          limit
        )
        .toArray();
      return Response.json({ messages: rows.map((r) => this.rowToDto(r)) });
    }

    if (request.method === 'POST' && url.pathname === '/messages') {
      const dto = (await request.json()) as ChatMessageDTO;
      await this.storeAndBroadcastMessage(dto);
      return Response.json({ message: dto });
    }

    return new Response('Not found', { status: 404 });
  }

  override async webSocketMessage(ws: WebSocket, rawMessage: string | ArrayBuffer): Promise<void> {
    const attachment = ws.deserializeAttachment() as WsAttachment | null;
    if (!attachment?.userId || !attachment.tradeOfferId) return;

    const text =
      typeof rawMessage === 'string' ? rawMessage : new TextDecoder().decode(rawMessage);
    let parsed: { type?: string; body?: string; isTyping?: boolean };
    try {
      parsed = JSON.parse(text);
    } catch {
      return;
    }

    if (parsed.type === 'typing') {
      this.broadcast({
        type: 'typing',
        userId: attachment.userId,
        userName: attachment.userName,
        isTyping: Boolean(parsed.isTyping),
      });
      return;
    }

    if (
      (parsed.type === 'chat_message' || parsed.type === 'message') &&
      typeof parsed.body === 'string' &&
      parsed.body.trim().length > 0
    ) {
      const dto: ChatMessageDTO = {
        id: crypto.randomUUID(),
        tradeOfferId: attachment.tradeOfferId,
        senderUserId: attachment.userId,
        senderName: attachment.userName,
        senderKind: 'user',
        body: parsed.body.trim(),
        metadataJson: null,
        createdAt: new Date().toISOString(),
      };
      await this.storeAndBroadcastMessage(dto);
    }
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    try {
      ws.close(1000, 'Closed');
    } catch {
      // Already closed
    }
    if (this.ctx.getWebSockets().length === 0) {
      await this.alarm();
    }
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    try {
      ws.close(1011, 'Socket error');
    } catch {
      // Ignore
    }
  }

  override async alarm(): Promise<void> {
    const unarchived = this.ctx.storage.sql
      .exec<RoomMessageRow>(
        `SELECT id, trade_offer_id, sender_user_id, sender_name, sender_kind, body, metadata_json, created_at, archived
         FROM room_messages
         WHERE archived = 0
         ORDER BY created_at ASC`
      )
      .toArray();

    if (unarchived.length === 0) return;

    const connStr = getConnectionString(this.env);
    const pool = new Pool({ connectionString: connStr });
    try {
      const tradeOfferId = unarchived[0].trade_offer_id;
      const lastTimestamp = unarchived[unarchived.length - 1].created_at;

      await pool.query(
        `INSERT INTO chat_threads (id, trade_offer_id, last_message_at, summary_json, created_at)
         VALUES ($1, $2, $3::timestamptz, '{}'::jsonb, now())
         ON CONFLICT (trade_offer_id) DO UPDATE SET last_message_at = EXCLUDED.last_message_at`,
        [crypto.randomUUID(), tradeOfferId, lastTimestamp]
      );

      for (const row of unarchived) {
        await pool.query(
          `INSERT INTO chat_messages
             (id, trade_offer_id, sender_user_id, sender_kind, body, metadata_json, created_at)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::timestamptz)
           ON CONFLICT (id) DO NOTHING`,
          [
            row.id,
            row.trade_offer_id,
            row.sender_user_id,
            row.sender_kind,
            row.body,
            row.metadata_json,
            row.created_at,
          ]
        );
      }

      const archivedIds = unarchived.map((r) => r.id);
      for (const id of archivedIds) {
        this.ctx.storage.sql.exec(`UPDATE room_messages SET archived = 1 WHERE id = ?`, id);
      }
    } finally {
      await pool.end();
    }
  }
}

async function createWorkerPorts(
  env: WorkerEnv,
  ctx: ExecutionContext,
  requestUrl?: string
): Promise<{ ports: AppPorts; closePoolAfterBackground: () => Promise<void> }> {
  const connStr = getConnectionString(env);
  const pool = new Pool({ connectionString: connStr });
  await ensureBootstrapped(pool, connStr);

  const db = drizzleNeon(pool, { schema }) as unknown as DrizzleDb;
  const dbPort: DbPort = {
    drizzle: db,
    async rawQuery<T extends Record<string, unknown> = Record<string, unknown>>(
      sqlText: string,
      params: unknown[] = []
    ): Promise<T[]> {
      const res = await pool.query(sqlText, params);
      return res.rows as T[];
    },
  };

  const getRoomStub = (tradeOfferId: string) => {
    const id = env.TRADE_ROOMS.idFromName(tradeOfferId);
    return env.TRADE_ROOMS.get(id);
  };

  const realtime: RealtimeHubPort = {
    async publish(tradeOfferId: string, event: RealtimeEvent): Promise<void> {
      const stub = getRoomStub(tradeOfferId);
      await stub.fetch('https://trade-room.internal/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(event),
      });
    },

    async getMessages(tradeOfferId: string, limit = 100): Promise<ChatMessageDTO[]> {
      const stub = getRoomStub(tradeOfferId);
      const [doRes, pgRows] = await Promise.all([
        stub.fetch(`https://trade-room.internal/messages?limit=${limit}`),
        dbPort.drizzle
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
          .where(eq(chatMessages.tradeOfferId, tradeOfferId))
          .orderBy(asc(chatMessages.createdAt))
          .limit(limit),
      ]);

      const doJson = (await doRes.json()) as { messages?: ChatMessageDTO[] };
      const byId = new Map<string, ChatMessageDTO>();

      for (const r of pgRows) {
        byId.set(r.id, {
          id: r.id,
          tradeOfferId: r.tradeOfferId,
          senderUserId: r.senderUserId,
          senderName:
            r.userName ??
            (r.senderKind === 'ai_negotiator'
              ? 'AI Trade Negotiator'
              : r.senderKind === 'system'
                ? 'System'
                : 'Trader'),
          senderKind: r.senderKind,
          body: r.body,
          metadataJson: r.metadataJson ?? null,
          createdAt: r.createdAt.toISOString(),
        });
      }

      for (const m of doJson.messages ?? []) {
        byId.set(m.id, m);
      }

      return Array.from(byId.values())
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .slice(-limit);
    },

    async appendMessage(msg: NewChatMessageInput): Promise<ChatMessageDTO> {
      const dto: ChatMessageDTO = {
        id: crypto.randomUUID(),
        tradeOfferId: msg.tradeOfferId,
        senderUserId: msg.senderUserId,
        senderName: msg.senderName,
        senderKind: msg.senderKind,
        body: msg.body,
        metadataJson: msg.metadataJson ?? null,
        createdAt: new Date().toISOString(),
      };
      const stub = getRoomStub(msg.tradeOfferId);
      await stub.fetch('https://trade-room.internal/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dto),
      });
      return dto;
    },
  };

  const storage: ObjectStorePort = {
    async put(key, body, contentType) {
      const cleanKey = key.replace(/^\/+/, '');
      await env.BUCKET.put(cleanKey, body, {
        httpMetadata: { contentType },
      });
      const url = env.R2_PUBLIC_URL
        ? `${env.R2_PUBLIC_URL.replace(/\/+$/, '')}/${cleanKey}`
        : `/api/uploads/${encodeURIComponent(cleanKey)}`;
      return { url, key: cleanKey };
    },
    async get(key) {
      const cleanKey = key.replace(/^\/+/, '');
      const obj = await env.BUCKET.get(cleanKey);
      if (!obj) return null;
      const buf = await obj.arrayBuffer();
      return {
        data: new Uint8Array(buf),
        contentType: obj.httpMetadata?.contentType || 'application/octet-stream',
      };
    },
    async delete(key) {
      const cleanKey = key.replace(/^\/+/, '');
      await env.BUCKET.delete(cleanKey);
    },
  };

  let portsRef: AppPorts | null = null;
  const backgroundTasks: Promise<unknown>[] = [];
  const jobs: JobRunnerPort = {
    async enqueue(jobType, payload) {
      const [row] = await dbPort.drizzle
        .insert(backgroundJobs)
        .values({
          jobType,
          payloadJson: payload,
          status: 'pending',
        })
        .returning({ id: backgroundJobs.id });
      return row.id;
    },
    kick() {
      if (!portsRef) return;
      const currentPorts = portsRef;
      const task = drainPendingJobs(currentPorts, 10).catch(() => undefined);
      backgroundTasks.push(task);
      ctx.waitUntil(task);
    },
  };

  const origin = requestUrl ? new URL(requestUrl).origin : undefined;
  const resendApiKey = env.RESEND_API_KEY?.trim();
  const environment = env.ENVIRONMENT ?? 'production';
  const ports: AppPorts = {
    db: dbPort,
    realtime,
    storage,
    jobs,
    ai: createPlatformAI({
      GEMINI_API_KEY: env.GEMINI_API_KEY,
      GEMINI_MODEL_FRONTIER: env.GEMINI_MODEL_FRONTIER,
      GEMINI_MODEL_FAST: env.GEMINI_MODEL_FAST,
      GEMINI_EMBEDDING_MODEL: env.GEMINI_EMBEDDING_MODEL,
      OPENROUTER_API_KEY: env.OPENROUTER_API_KEY,
      OPENROUTER_MODEL_FRONTIER: env.OPENROUTER_MODEL_FRONTIER,
      OPENROUTER_MODEL_FAST: env.OPENROUTER_MODEL_FAST,
      GROQ_API_KEY: env.GROQ_API_KEY,
      GROQ_MODEL_FRONTIER: env.GROQ_MODEL_FRONTIER,
      GROQ_MODEL_FAST: env.GROQ_MODEL_FAST,
      OPENAI_API_KEY: env.OPENAI_API_KEY,
      OPENAI_MODEL_FRONTIER: env.OPENAI_MODEL_FRONTIER,
      OPENAI_MODEL_FAST: env.OPENAI_MODEL_FAST,
      OPENAI_EMBEDDING_MODEL: env.OPENAI_EMBEDDING_MODEL,
      ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY,
      ANTHROPIC_MODEL_FRONTIER: env.ANTHROPIC_MODEL_FRONTIER,
      ANTHROPIC_MODEL_FAST: env.ANTHROPIC_MODEL_FAST,
      CF_AI: env.AI,
      CF_AI_MODEL_FRONTIER: env.CF_AI_MODEL_FRONTIER,
      CF_AI_MODEL_FAST: env.CF_AI_MODEL_FAST,
      CF_AI_EMBEDDING_MODEL: env.CF_AI_EMBEDDING_MODEL,
      AI_AUTO_DISCOVER_MODELS: env.AI_AUTO_DISCOVER_MODELS,
    }),
    indexHtmlTemplate: async () => {
      const assetUrl = new URL('/index.html', requestUrl ?? 'https://barterverse.local');
      const res = await env.ASSETS.fetch(new Request(assetUrl.toString()));
      return res.text();
    },
    isDev: environment === 'development',
    environment,
    emailDeliveryConfigured: Boolean(resendApiKey),
    ...(resendApiKey
      ? {
          sendEmail: async ({ to, subject, html }) => {
            const resp = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${resendApiKey}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                from: env.RESEND_FROM_EMAIL?.trim() || 'BarterVerse <noreply@barterverse.app>',
                to: [to],
                subject,
                html,
              }),
            });
            if (!resp.ok) {
              throw new Error(`Resend email failed (${resp.status})`);
            }
          },
        }
      : {}),
    baseUrl: env.BETTER_AUTH_URL?.trim() || origin,
    authSecret: env.BETTER_AUTH_SECRET,
    googleClientId: env.GOOGLE_CLIENT_ID,
    googleClientSecret: env.GOOGLE_CLIENT_SECRET,
    gitSha: env.GIT_SHA?.trim() || undefined,
    nodeName: env.NODE_NAME,
    nodeRegion: env.NODE_REGION,
    nodeMode: env.NODE_MODE === 'federated' ? 'federated' : 'standalone',
    nodeProfile: env.NODE_PROFILE?.trim() === 'protocol_only' ? 'protocol_only' : 'full',
    bootstrapPeers: (env.BOOTSTRAP_PEERS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    allowLocalPeers: false,
    nodeSigningPrivateKey: env.NODE_SIGNING_PRIVATE_KEY,
    vapidPublicKey: env.VAPID_PUBLIC_KEY?.trim() || undefined,
    vapidPrivateKey: env.VAPID_PRIVATE_KEY?.trim() || undefined,
    vapidSubject: env.VAPID_SUBJECT?.trim() || undefined,
    waitUntil: (promise) => {
      const tracked = promise.catch(() => undefined);
      backgroundTasks.push(tracked);
      ctx.waitUntil(tracked);
    },
  };
  portsRef = ports;

  if (ports.bootstrapPeers && ports.bootstrapPeers.length > 0) {
    const pKey = `${connStr}:${ports.bootstrapPeers.join(',')}`;
    if (bootstrapPeersKey !== pKey) {
      bootstrapPeersKey = pKey;
      bootstrapPeersPromise = bootstrapConfiguredPeers(ports)
        .then(() => undefined)
        .catch(() => undefined);
    }
    if (bootstrapPeersPromise) {
      await bootstrapPeersPromise;
    }
  }

  // Auto-seed strictly in staging (never production) if demo users are not yet present
  if (environment === 'staging' && !stagingSeedChecked) {
    if (!stagingSeedPromise) {
      stagingSeedPromise = (async () => {
        const res = await pool.query(`SELECT 1 FROM "user" WHERE id = 'user_alice' LIMIT 1`);
        if ((res.rows?.length ?? 0) === 0) {
          await seedDatabase(ports);
        }
        stagingSeedChecked = true;
      })().finally(() => {
        stagingSeedPromise = null;
      });
    }
    await stagingSeedPromise;
  }

  return {
    ports,
    closePoolAfterBackground: () =>
      Promise.allSettled(backgroundTasks).then(() => pool.end().catch(() => undefined)),
  };
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const { ports, closePoolAfterBackground } = await createWorkerPorts(env, ctx, request.url);

    try {
      const { app, auth } = createApp(ports);

      if (
        url.pathname.startsWith('/ws/trades/') &&
        request.headers.get('Upgrade')?.toLowerCase() === 'websocket'
      ) {
        const tradeId = decodeURIComponent(url.pathname.slice('/ws/trades/'.length));
        const session = await auth.api.getSession({ headers: request.headers });
        if (!session?.user?.id) {
          return new Response('Unauthorized', { status: 401 });
        }

        const [participant] = await ports.db.drizzle
          .select({ userId: tradeParticipants.userId })
          .from(tradeParticipants)
          .where(
            and(
              eq(tradeParticipants.tradeOfferId, tradeId),
              eq(tradeParticipants.userId, session.user.id)
            )
          )
          .limit(1);
        if (!participant) {
          return new Response('Forbidden', { status: 403 });
        }

        const stub = env.TRADE_ROOMS.get(env.TRADE_ROOMS.idFromName(tradeId));
        const headers = new Headers(request.headers);
        headers.set('X-User-Id', session.user.id);
        headers.set('X-User-Name', session.user.name || 'Trader');
        headers.set('X-Trade-Offer-Id', tradeId);

        return await stub.fetch(new Request(request.url, { headers }));
      }

      const isItemHtmlRequest =
        request.method === 'GET' &&
        /^\/items\/[^/]+$/.test(url.pathname) &&
        (request.headers.get('Accept') ?? '').includes('text/html');

      if (
        url.pathname.startsWith('/api/') ||
        url.pathname.startsWith('/.well-known/') ||
        (ports.nodeProfile === 'protocol_only' && url.pathname === '/') ||
        isItemHtmlRequest
      ) {
        return await app.fetch(request, env, ctx);
      }

      return await env.ASSETS.fetch(request);
    } finally {
      ctx.waitUntil(closePoolAfterBackground());
    }
  },

  async scheduled(_controller: ScheduledController, env: WorkerEnv, ctx: ExecutionContext): Promise<void> {
    const { ports, closePoolAfterBackground } = await createWorkerPorts(env, ctx);
    ctx.waitUntil(
      (async () => {
        await ports.jobs.enqueue('sync_peer_feeds', { scheduled: true });
        await drainPendingJobs(ports, 25);
      })()
        .catch((err) => {
          console.error('[cloudflare] scheduled job drain error:', err);
        })
        .finally(() => closePoolAfterBackground())
    );
  },
};
