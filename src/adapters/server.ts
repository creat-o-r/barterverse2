import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createNodeWebSocket } from '@hono/node-ws';
import { AwsClient } from 'aws4fetch';
import { and, asc, eq } from 'drizzle-orm';
import { drizzle as drizzlePostgres } from 'drizzle-orm/postgres-js';
import { Hono } from 'hono';
import postgres from 'postgres';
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
import {
  backgroundJobs,
  chatMessages,
  chatThreads,
  tradeParticipants,
  user,
} from '../db/schema';
import { seedDatabase } from '../db/seed';
import { createLocalDiskObjectStore, readLocalIndexHtmlTemplate } from './local';

interface WsPeer {
  send(data: string): void;
  close?(code?: number, reason?: string): void;
  readyState?: number;
}

async function bodyToUint8Array(
  body: Uint8Array | ReadableStream<Uint8Array>
): Promise<Uint8Array> {
  if (body instanceof Uint8Array) return body;
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      total += value.byteLength;
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return merged;
}

function createS3ObjectStore(): ObjectStorePort {
  const endpoint = process.env.S3_ENDPOINT?.trim();
  const bucket = process.env.S3_BUCKET?.trim();
  const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim();

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    return createLocalDiskObjectStore();
  }

  const normalizedEndpoint = endpoint.replace(/\/+$/, '');
  const publicBase = (process.env.S3_PUBLIC_URL?.trim() || `${normalizedEndpoint}/${bucket}`).replace(
    /\/+$/,
    ''
  );
  const aws = new AwsClient({
    accessKeyId,
    secretAccessKey,
    service: 's3',
    region: process.env.S3_REGION?.trim() || 'auto',
  });

  return {
    async put(key, body, contentType) {
      const cleanKey = key.replace(/^\/+/, '');
      const targetUrl = `${normalizedEndpoint}/${bucket}/${cleanKey}`;
      const bytes = await bodyToUint8Array(body);
      const res = await aws.fetch(targetUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': contentType,
          'Content-Length': String(bytes.byteLength),
        },
        body: Buffer.from(bytes),
      });
      if (!res.ok) {
        throw new Error(`S3 upload failed (${res.status})`);
      }
      return {
        url: `${publicBase}/${cleanKey}`,
        key: cleanKey,
      };
    },

    async get(key) {
      const cleanKey = key.replace(/^\/+/, '');
      const targetUrl = `${normalizedEndpoint}/${bucket}/${cleanKey}`;
      const res = await aws.fetch(targetUrl, { method: 'GET' });
      if (res.status === 404) return null;
      if (!res.ok) {
        throw new Error(`S3 read failed (${res.status})`);
      }
      const data = new Uint8Array(await res.arrayBuffer());
      const contentType = res.headers.get('content-type') || 'application/octet-stream';
      return { data, contentType };
    },

    async delete(key) {
      const cleanKey = key.replace(/^\/+/, '');
      const targetUrl = `${normalizedEndpoint}/${bucket}/${cleanKey}`;
      const res = await aws.fetch(targetUrl, { method: 'DELETE' });
      if (!res.ok && res.status !== 404) {
        throw new Error(`S3 delete failed (${res.status})`);
      }
    },
  };
}

export async function startProductionServer(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required for server adapter');
  }

  const sqlClient = postgres(databaseUrl, {
    max: Number(process.env.PG_POOL_MAX ?? 10),
    idle_timeout: 20,
    connect_timeout: 15,
  });

  await bootstrapDatabase(async (stmt) => {
    await sqlClient.unsafe(stmt);
  });

  const db = drizzlePostgres(sqlClient, { schema }) as unknown as DrizzleDb;
  const dbPort: DbPort = {
    drizzle: db,
    async rawQuery<T extends Record<string, unknown> = Record<string, unknown>>(
      sqlText: string,
      params: unknown[] = []
    ): Promise<T[]> {
      const rows = await sqlClient.unsafe(sqlText, params as never[]);
      return rows as unknown as T[];
    },
  };

  const rooms = new Map<string, Set<WsPeer>>();
  const broadcastLocal = (tradeOfferId: string, event: RealtimeEvent) => {
    const peers = rooms.get(tradeOfferId);
    if (!peers || peers.size === 0) return;
    const serialized = JSON.stringify(event);
    for (const peer of Array.from(peers)) {
      try {
        if (peer.readyState !== undefined && peer.readyState !== 1) {
          peers.delete(peer);
          continue;
        }
        peer.send(serialized);
      } catch {
        peers.delete(peer);
      }
    }
  };

  let listenerReady = false;
  try {
    await sqlClient.listen('trade_chat', (rawPayload) => {
      try {
        const parsed = JSON.parse(rawPayload) as {
          tradeOfferId?: string;
          event?: RealtimeEvent;
        };
        if (parsed.tradeOfferId && parsed.event) {
          broadcastLocal(parsed.tradeOfferId, parsed.event);
        }
      } catch {
        // Ignore malformed notify payloads
      }
    });
    listenerReady = true;
  } catch (err) {
    console.warn('[server] Postgres LISTEN unavailable, falling back to local WS broadcast:', err);
  }

  const realtime: RealtimeHubPort = {
    async publish(tradeOfferId: string, event: RealtimeEvent): Promise<void> {
      const payload = JSON.stringify({ tradeOfferId, event });
      if (listenerReady && Buffer.byteLength(payload, 'utf8') < 7500) {
        try {
          await sqlClient`SELECT pg_notify('trade_chat', ${payload})`;
          return;
        } catch {
          // Fall through to local fan-out
        }
      }
      broadcastLocal(tradeOfferId, event);
    },

    async getMessages(tradeOfferId: string, limit = 100): Promise<ChatMessageDTO[]> {
      const rows = await dbPort.drizzle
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
        .limit(limit);

      return rows.map((r) => ({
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
      }));
    },

    async appendMessage(msg: NewChatMessageInput): Promise<ChatMessageDTO> {
      const now = new Date();
      await dbPort.drizzle
        .insert(chatThreads)
        .values({
          tradeOfferId: msg.tradeOfferId,
          lastMessageAt: now,
          summaryJson: {},
          createdAt: now,
        })
        .onConflictDoNothing();

      const [inserted] = await dbPort.drizzle
        .insert(chatMessages)
        .values({
          tradeOfferId: msg.tradeOfferId,
          senderUserId: msg.senderUserId,
          senderKind: msg.senderKind,
          body: msg.body,
          metadataJson: msg.metadataJson ?? null,
          createdAt: now,
        })
        .returning();

      await dbPort.drizzle
        .update(chatThreads)
        .set({ lastMessageAt: now })
        .where(eq(chatThreads.tradeOfferId, msg.tradeOfferId));

      const dto: ChatMessageDTO = {
        id: inserted.id,
        tradeOfferId: inserted.tradeOfferId,
        senderUserId: inserted.senderUserId,
        senderName: msg.senderName,
        senderKind: inserted.senderKind,
        body: inserted.body,
        metadataJson: inserted.metadataJson ?? null,
        createdAt: inserted.createdAt.toISOString(),
      };

      await realtime.publish(msg.tradeOfferId, { type: 'chat_message', message: dto });
      return dto;
    },
  };

  let draining = false;
  let portsRef: AppPorts | null = null;
  const triggerDrain = () => {
    if (draining || !portsRef) return;
    draining = true;
    drainPendingJobs(portsRef, 10)
      .catch((err) => console.error('[server] job drain error:', err))
      .finally(() => {
        draining = false;
      });
  };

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
      queueMicrotask(triggerDrain);
    },
  };

  const envName =
    process.env.ENVIRONMENT ??
    (process.env.NODE_ENV === 'production' ? 'production' : 'development');
  const ports: AppPorts = {
    db: dbPort,
    realtime,
    storage: createS3ObjectStore(),
    jobs,
    ai: createPlatformAI(process.env),
    indexHtmlTemplate: readLocalIndexHtmlTemplate,
    isDev: process.env.NODE_ENV !== 'production',
    environment: envName,
    emailDeliveryConfigured: Boolean(process.env.RESEND_API_KEY?.trim()),
    baseUrl: process.env.BETTER_AUTH_URL ?? 'http://localhost:3000',
    authSecret: process.env.BETTER_AUTH_SECRET,
    googleClientId: process.env.GOOGLE_CLIENT_ID,
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET,
    gitSha: process.env.GIT_SHA?.trim() || undefined,
    nodeName: process.env.NODE_NAME,
    nodeRegion: process.env.NODE_REGION,
    nodeMode: process.env.NODE_MODE === 'federated' ? 'federated' : 'standalone',
    nodeProfile:
      process.env.NODE_PROFILE?.trim() === 'protocol_only' ? 'protocol_only' : 'full',
    bootstrapPeers: (process.env.BOOTSTRAP_PEERS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    allowLocalPeers:
      process.env.ALLOW_LOCAL_PEERS === 'true' && envName !== 'production',
    nodeSigningPrivateKey: process.env.NODE_SIGNING_PRIVATE_KEY,
    vapidPublicKey: process.env.VAPID_PUBLIC_KEY?.trim() || undefined,
    vapidPrivateKey: process.env.VAPID_PRIVATE_KEY?.trim() || undefined,
    vapidSubject: process.env.VAPID_SUBJECT?.trim() || undefined,
    waitUntil: (promise) => {
      void promise.catch(() => undefined);
    },
  };
  portsRef = ports;

  if (process.env.AUTO_SEED === 'true') {
    await seedDatabase(ports);
  }
  if (ports.bootstrapPeers && ports.bootstrapPeers.length > 0) {
    await bootstrapConfiguredPeers(ports).catch(() => undefined);
  }

  const { app, auth } = createApp(ports);
  const hostApp = new Hono();
  const { upgradeWebSocket, injectWebSocket } = createNodeWebSocket({ app: hostApp });

  hostApp.get(
    '/ws/trades/:tradeId',
    upgradeWebSocket(async (c) => {
      const tradeId = c.req.param('tradeId') ?? '';
      const session = await auth.api.getSession({ headers: c.req.raw.headers });
      let allowedUser: { id: string; name: string } | null = null;

      if (session?.user?.id) {
        const [participant] = await dbPort.drizzle
          .select({ userId: tradeParticipants.userId })
          .from(tradeParticipants)
          .where(
            and(
              eq(tradeParticipants.tradeOfferId, tradeId),
              eq(tradeParticipants.userId, session.user.id)
            )
          )
          .limit(1);
        if (participant) {
          allowedUser = {
            id: session.user.id,
            name: session.user.name || 'Trader',
          };
        }
      }

      return {
        onOpen(_evt, ws) {
          if (!allowedUser) {
            ws.close(4401, 'Unauthorized');
            return;
          }
          let set = rooms.get(tradeId);
          if (!set) {
            set = new Set();
            rooms.set(tradeId, set);
          }
          set.add(ws);
        },
        async onMessage(evt) {
          if (!allowedUser) return;
          try {
            const raw = typeof evt.data === 'string' ? evt.data : String(evt.data);
            const payload = JSON.parse(raw) as {
              type?: string;
              body?: string;
              isTyping?: boolean;
            };
            if (payload.type === 'typing') {
              await realtime.publish(tradeId, {
                type: 'typing',
                userId: allowedUser.id,
                userName: allowedUser.name,
                isTyping: Boolean(payload.isTyping),
              });
            } else if (
              (payload.type === 'chat_message' || payload.type === 'message') &&
              typeof payload.body === 'string' &&
              payload.body.trim().length > 0
            ) {
              await realtime.appendMessage({
                tradeOfferId: tradeId,
                senderUserId: allowedUser.id,
                senderName: allowedUser.name,
                senderKind: 'user',
                body: payload.body.trim(),
              });
            }
          } catch {
            // Ignore malformed WS messages
          }
        },
        onClose(_evt, ws) {
          rooms.get(tradeId)?.delete(ws);
        },
      };
    })
  );

  hostApp.route('/', app);

  const distClientDir = path.resolve(process.cwd(), 'dist/client');
  if (ports.nodeProfile !== 'protocol_only' && existsSync(distClientDir)) {
    hostApp.use('/sw.js', async (c, next) => {
      await next();
      c.header('Cache-Control', 'no-cache, no-store, must-revalidate');
      c.header('Service-Worker-Allowed', '/');
    });
    hostApp.use('/manifest.webmanifest', async (c, next) => {
      await next();
      c.header('Content-Type', 'application/manifest+json; charset=utf-8');
    });
    hostApp.use('/*', serveStatic({ root: './dist/client' }));
    hostApp.get('*', async (c) => {
      if (
        c.req.path.startsWith('/api/') ||
        c.req.path.startsWith('/ws/') ||
        c.req.path.startsWith('/.well-known/')
      ) {
        return c.notFound();
      }
      const html = await readLocalIndexHtmlTemplate();
      return c.html(html);
    });
  }

  const pollIntervalMs = Number(process.env.JOB_POLL_INTERVAL_MS ?? 5000);
  const pollTimer = setInterval(triggerDrain, pollIntervalMs);
  pollTimer.unref?.();

  const port = Number(process.env.PORT ?? 3000);
  const server = serve({
    fetch: hostApp.fetch,
    port,
  });
  injectWebSocket(server);
  console.log(`[server] BarterVerse listening on port ${port}`);
}

function isMainModule(): boolean {
  if (!process.argv[1]) return false;
  try {
    return pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
  } catch {
    return false;
  }
}

if (isMainModule()) {
  startProductionServer().catch((err) => {
    console.error('[server] Fatal startup error:', err);
    process.exit(1);
  });
}
