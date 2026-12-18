import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createNodeWebSocket } from '@hono/node-ws';
import { and, asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { createApp } from '../core/app';
import { createPlatformAI } from '../core/ai/providers';
import {
  canAccessCommsRoom,
  dbAppendRoomMessage,
  dbGetRoomMessages,
  dbUpdateRoomMessageMetadata,
} from '../core/comms/rooms';
import {
  buildRoomKey,
  COMMS_ROOM_SCOPES,
  type CommsMessageDTO,
  type CommsPresenceDTO,
  type CommsRoomScope,
  parseRoomKey,
} from '../core/comms/types';
import type { ChatMessageDTO, RealtimeEvent } from '../core/domain/types';
import { drainPendingJobs } from '../core/jobs';
import { bootstrapConfiguredPeers } from '../core/network/federation';
import type { NodeProfile } from '../core/network/protocol';
import type {
  AppPorts,
  DbPort,
  JobRunnerPort,
  NewChatMessageInput,
  NewCommsMessageInput,
  ObjectStorePort,
  PlatformAIPort,
  RealtimeHubPort,
} from '../core/ports';
import { createPgliteDb } from '../db/bootstrap';
import {
  backgroundJobs,
  chatMessages,
  tradeParticipants,
  user,
} from '../db/schema';
import { seedDatabase } from '../db/seed';

interface WsPeer {
  send(data: string): void;
  close?(code?: number, reason?: string): void;
  readyState?: number;
}

interface PeerIdentity {
  userId: string;
  userName: string;
}

const roomPeersByHub = new WeakMap<RealtimeHubPort, Map<string, Set<WsPeer>>>();
const peerIdentityMap = new WeakMap<WsPeer, PeerIdentity>();

async function streamToUint8Array(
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
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

function sanitizeStorageKey(rawKey: string): string {
  const base = path.basename(rawKey).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!base || base === '.' || base === '..') {
    return `${crypto.randomUUID()}.bin`;
  }
  return base;
}

function inferContentTypeFromKey(key: string): string {
  const ext = path.extname(key).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  return 'application/octet-stream';
}

export function createLocalDiskObjectStore(
  rootDir = path.resolve(process.cwd(), '.data/uploads')
): ObjectStorePort {
  return {
    async put(key, body, contentType) {
      await mkdir(rootDir, { recursive: true });
      const safeKey = sanitizeStorageKey(key);
      const filePath = path.join(rootDir, safeKey);
      const metaPath = `${filePath}.meta.json`;
      const bytes = await streamToUint8Array(body);
      await writeFile(filePath, bytes);
      await writeFile(metaPath, JSON.stringify({ contentType }), 'utf8');
      return {
        url: `/api/uploads/${encodeURIComponent(safeKey)}`,
        key: safeKey,
      };
    },

    async get(key) {
      const safeKey = sanitizeStorageKey(key);
      const filePath = path.join(rootDir, safeKey);
      const metaPath = `${filePath}.meta.json`;
      try {
        const data = await readFile(filePath);
        let contentType = inferContentTypeFromKey(safeKey);
        try {
          const metaRaw = await readFile(metaPath, 'utf8');
          const meta = JSON.parse(metaRaw) as { contentType?: string };
          if (meta.contentType) contentType = meta.contentType;
        } catch {
          // Use extension fallback
        }
        return { data: new Uint8Array(data), contentType };
      } catch {
        return null;
      }
    },

    async delete(key) {
      const safeKey = sanitizeStorageKey(key);
      const filePath = path.join(rootDir, safeKey);
      const metaPath = `${filePath}.meta.json`;
      await rm(filePath, { force: true });
      await rm(metaPath, { force: true });
    },
  };
}

function createInMemoryRealtimeHub(dbPort: DbPort): {
  hub: RealtimeHubPort;
  rooms: Map<string, Set<WsPeer>>;
} {
  const rooms = new Map<string, Set<WsPeer>>();

  const broadcastToChannel = (channelKey: string, event: RealtimeEvent): void => {
    const peers = rooms.get(channelKey);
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

  const toChatDto = (dto: CommsMessageDTO): ChatMessageDTO => ({
    id: dto.id,
    tradeOfferId: dto.entityId,
    senderUserId: dto.senderUserId,
    senderName: dto.senderName,
    senderKind: dto.senderKind === 'federated' ? 'system' : dto.senderKind,
    body: dto.body,
    metadataJson: dto.metadataJson ?? null,
    createdAt: dto.createdAt,
  });

  const hub: RealtimeHubPort = {
    async publish(tradeOfferId: string, event: RealtimeEvent): Promise<void> {
      broadcastToChannel(buildRoomKey('trade', tradeOfferId), event);
    },

    async getMessages(tradeOfferId: string, limit = 100): Promise<ChatMessageDTO[]> {
      const commsMsgs = await dbGetRoomMessages(dbPort, buildRoomKey('trade', tradeOfferId), limit);
      if (commsMsgs.length > 0) {
        return commsMsgs.map(toChatDto);
      }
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
      const dto = await hub.appendRoomMessage!({
        roomKey: buildRoomKey('trade', msg.tradeOfferId),
        scope: 'trade',
        entityId: msg.tradeOfferId,
        senderUserId: msg.senderUserId,
        senderName: msg.senderName,
        senderKind: msg.senderKind,
        body: msg.body,
        metadataJson: msg.metadataJson ?? null,
      });
      return toChatDto(dto);
    },

    async publishRoom(roomKey: string, event: RealtimeEvent): Promise<void> {
      broadcastToChannel(roomKey, event);
    },

    async getRoomMessages(roomKey: string, limit = 100): Promise<CommsMessageDTO[]> {
      return dbGetRoomMessages(dbPort, roomKey, limit);
    },

    async appendRoomMessage(msg: NewCommsMessageInput): Promise<CommsMessageDTO> {
      const dto = await dbAppendRoomMessage(dbPort, msg);
      broadcastToChannel(msg.roomKey, { type: 'comms_message', roomKey: msg.roomKey, message: dto });
      if (msg.scope === 'trade') {
        broadcastToChannel(msg.roomKey, { type: 'chat_message', message: toChatDto(dto) });
      }
      return dto;
    },

    async updateRoomMessageMetadata(
      roomKey: string,
      messageId: string,
      metadataJson: Record<string, unknown>
    ): Promise<CommsMessageDTO | null> {
      const updated = await dbUpdateRoomMessageMetadata(dbPort, roomKey, messageId, metadataJson);
      if (updated) {
        broadcastToChannel(roomKey, {
          type: 'comms_message_updated',
          roomKey,
          message: updated,
        });
      }
      return updated;
    },

    async getRoomPresence(roomKey: string): Promise<CommsPresenceDTO> {
      const peers = rooms.get(roomKey);
      const uniqueUsers = new Map<string, string>();
      if (peers) {
        for (const peer of peers) {
          const ident = peerIdentityMap.get(peer);
          if (ident) {
            uniqueUsers.set(ident.userId, ident.userName);
          }
        }
      }
      const users = Array.from(uniqueUsers.entries()).map(([userId, userName]) => ({
        userId,
        userName,
      }));
      return { roomKey, count: users.length, users };
    },

    async publishUserInbox(userId: string, event: RealtimeEvent): Promise<void> {
      broadcastToChannel(`inbox:${userId}`, event);
    },
  };

  roomPeersByHub.set(hub, rooms);
  return { hub, rooms };
}

export async function readLocalIndexHtmlTemplate(): Promise<string> {
  const candidates = [
    path.resolve(process.cwd(), 'dist/client/index.html'),
    path.resolve(process.cwd(), 'index.html'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return readFile(candidate, 'utf8');
    }
  }
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <!--OG_TAGS-->
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;
}

export async function createLocalTestEnvironment(opts?: {
  dataDir?: string;
  ai?: PlatformAIPort;
  autoSeed?: boolean;
  isDev?: boolean;
  environment?: string;
  emailDeliveryConfigured?: boolean;
  baseUrl?: string;
  nodeName?: string;
  nodeProfile?: NodeProfile;
  bootstrapPeers?: string[];
  allowLocalPeers?: boolean;
  nodeSigningPrivateKey?: string;
}) {
  const { db, pg, close: closePglite } = await createPgliteDb(opts?.dataDir ?? ':memory:');
  let closed = false;

  const dbPort: DbPort = {
    drizzle: db,
    async rawQuery<T extends Record<string, unknown> = Record<string, unknown>>(
      sqlText: string,
      params: unknown[] = []
    ): Promise<T[]> {
      const res = await pg.query<T>(sqlText, params);
      return res.rows;
    },
  };

  const { hub } = createInMemoryRealtimeHub(dbPort);
  const storage = createLocalDiskObjectStore();

  let draining = false;
  let drainAgain = false;
  let portsRef: AppPorts | null = null;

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
      if (closed || !portsRef) return;
      queueMicrotask(() => {
        if (closed || !portsRef) return;
        if (draining) {
          drainAgain = true;
          return;
        }
        const run = async () => {
          draining = true;
          try {
            do {
              drainAgain = false;
              if (closed || !portsRef) break;
              await drainPendingJobs(portsRef, 10);
            } while (drainAgain && !closed);
          } catch {
            // Avoid unhandled rejections on background microtask during teardown
          } finally {
            draining = false;
          }
        };
        void run();
      });
    },
  };

  const resolvedEnv = opts?.environment ?? process.env.ENVIRONMENT ?? 'development';
  const bootstrapPeers =
    opts?.bootstrapPeers ??
    (process.env.BOOTSTRAP_PEERS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  const resolvedProfile: NodeProfile =
    opts?.nodeProfile ??
    (process.env.NODE_PROFILE?.trim() === 'protocol_only' ? 'protocol_only' : 'full');

  const ports: AppPorts = {
    db: dbPort,
    realtime: hub,
    storage,
    jobs,
    ai: opts?.ai ?? createPlatformAI(process.env),
    indexHtmlTemplate: readLocalIndexHtmlTemplate,
    isDev: opts?.isDev ?? process.env.NODE_ENV !== 'production',
    environment: resolvedEnv,
    emailDeliveryConfigured:
      opts?.emailDeliveryConfigured ?? Boolean(process.env.RESEND_API_KEY?.trim()),
    baseUrl: opts?.baseUrl ?? process.env.BETTER_AUTH_URL ?? 'http://localhost:5173',
    authSecret: process.env.BETTER_AUTH_SECRET,
    googleClientId: process.env.GOOGLE_CLIENT_ID,
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET,
    gitSha: process.env.GIT_SHA?.trim() || undefined,
    nodeName: opts?.nodeName ?? process.env.NODE_NAME,
    nodeRegion: process.env.NODE_REGION,
    nodeMode: process.env.NODE_MODE === 'federated' ? 'federated' : 'standalone',
    nodeProfile: resolvedProfile,
    bootstrapPeers,
    allowLocalPeers:
      (opts?.allowLocalPeers ?? process.env.ALLOW_LOCAL_PEERS === 'true') &&
      resolvedEnv !== 'production',
    nodeSigningPrivateKey: opts?.nodeSigningPrivateKey ?? process.env.NODE_SIGNING_PRIVATE_KEY,
    vapidPublicKey: process.env.VAPID_PUBLIC_KEY?.trim() || undefined,
    vapidPrivateKey: process.env.VAPID_PRIVATE_KEY?.trim() || undefined,
    vapidSubject: process.env.VAPID_SUBJECT?.trim() || undefined,
    waitUntil: (promise) => {
      void promise.catch(() => undefined);
    },
  };
  portsRef = ports;

  const { app, auth } = createApp(ports);

  if (opts?.autoSeed) {
    await seedDatabase(ports);
    await drainPendingJobs(ports, 50);
  }
  if (bootstrapPeers.length > 0) {
    await bootstrapConfiguredPeers(ports).catch(() => undefined);
  }

  const close = async () => {
    closed = true;
    await closePglite();
  };

  return { ports, app, auth, close };
}

function isMainModule(): boolean {
  if (!process.argv[1]) return false;
  try {
    return pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
  } catch {
    return false;
  }
}

async function startLocalServer(): Promise<void> {
  const port = Number(process.env.PORT ?? 3000);
  const dataDir = process.env.PGLITE_DATA_DIR ?? '.data/pglite';
  const env = await createLocalTestEnvironment({
    dataDir,
    autoSeed: process.env.AUTO_SEED !== 'false',
    baseUrl: process.env.BETTER_AUTH_URL ?? `http://localhost:${port}`,
  });

  const hostApp = new Hono();
  const { upgradeWebSocket, injectWebSocket } = createNodeWebSocket({ app: hostApp });
  const rooms = roomPeersByHub.get(env.ports.realtime) ?? new Map<string, Set<WsPeer>>();

  const broadcastPresence = async (roomKey: string) => {
    if (!env.ports.realtime.getRoomPresence || !env.ports.realtime.publishRoom) return;
    const presence = await env.ports.realtime.getRoomPresence(roomKey);
    await env.ports.realtime.publishRoom(roomKey, {
      type: 'presence',
      roomKey,
      count: presence.count,
      users: presence.users,
    });
  };

  hostApp.get(
    '/ws/trades/:tradeId',
    upgradeWebSocket(async (c) => {
      const tradeId = c.req.param('tradeId') ?? '';
      const roomKey = buildRoomKey('trade', tradeId);
      const session = await env.auth.api.getSession({ headers: c.req.raw.headers });
      let allowedUser: { id: string; name: string } | null = null;

      if (session?.user?.id) {
        const [participant] = await env.ports.db.drizzle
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
          let set = rooms.get(roomKey);
          if (!set) {
            set = new Set();
            rooms.set(roomKey, set);
          }
          peerIdentityMap.set(ws, { userId: allowedUser.id, userName: allowedUser.name });
          set.add(ws);
          void broadcastPresence(roomKey);
        },
        async onMessage(evt, ws) {
          if (!allowedUser) return;
          try {
            const raw = typeof evt.data === 'string' ? evt.data : String(evt.data);
            const payload = JSON.parse(raw) as {
              type?: string;
              body?: string;
              isTyping?: boolean;
            };
            if (payload.type === 'typing') {
              await env.ports.realtime.publish(tradeId, {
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
              await env.ports.realtime.appendMessage({
                tradeOfferId: tradeId,
                senderUserId: allowedUser.id,
                senderName: allowedUser.name,
                senderKind: 'user',
                body: payload.body.trim(),
              });
            }
          } catch {
            // Ignore malformed WS payloads
            void ws;
          }
        },
        onClose(_evt, ws) {
          rooms.get(roomKey)?.delete(ws);
          void broadcastPresence(roomKey);
        },
      };
    })
  );

  hostApp.get(
    '/ws/rooms/:scope/:entityId',
    upgradeWebSocket(async (c) => {
      const rawScope = c.req.param('scope') ?? '';
      const entityId = decodeURIComponent(c.req.param('entityId') ?? '');
      const session = await env.auth.api.getSession({ headers: c.req.raw.headers });
      let allowedUser: { id: string; name: string } | null = null;
      let roomKey = '';

      if (
        session?.user?.id &&
        (COMMS_ROOM_SCOPES as readonly string[]).includes(rawScope) &&
        entityId
      ) {
        const scope = rawScope as CommsRoomScope;
        const access = await canAccessCommsRoom(env.ports.db, session.user.id, scope, entityId);
        if (access.ok) {
          allowedUser = {
            id: session.user.id,
            name: session.user.name || 'Trader',
          };
          roomKey = buildRoomKey(scope, entityId);
        }
      }

      return {
        onOpen(_evt, ws) {
          if (!allowedUser || !roomKey) {
            ws.close(4401, 'Unauthorized');
            return;
          }
          let set = rooms.get(roomKey);
          if (!set) {
            set = new Set();
            rooms.set(roomKey, set);
          }
          peerIdentityMap.set(ws, { userId: allowedUser.id, userName: allowedUser.name });
          set.add(ws);
          void broadcastPresence(roomKey);
        },
        async onMessage(evt, ws) {
          if (!allowedUser || !roomKey) return;
          const parsedKey = parseRoomKey(roomKey);
          if (!parsedKey) return;
          try {
            const raw = typeof evt.data === 'string' ? evt.data : String(evt.data);
            const payload = JSON.parse(raw) as {
              type?: string;
              body?: string;
              isTyping?: boolean;
            };
            if (payload.type === 'typing' && env.ports.realtime.publishRoom) {
              await env.ports.realtime.publishRoom(roomKey, {
                type: 'typing',
                userId: allowedUser.id,
                userName: allowedUser.name,
                isTyping: Boolean(payload.isTyping),
              });
            } else if (
              (payload.type === 'chat_message' || payload.type === 'message') &&
              typeof payload.body === 'string' &&
              payload.body.trim().length > 0 &&
              env.ports.realtime.appendRoomMessage
            ) {
              await env.ports.realtime.appendRoomMessage({
                roomKey,
                scope: parsedKey.scope,
                entityId: parsedKey.entityId,
                senderUserId: allowedUser.id,
                senderName: allowedUser.name,
                senderKind: 'user',
                body: payload.body.trim(),
              });
            }
          } catch {
            void ws;
          }
        },
        onClose(_evt, ws) {
          if (!roomKey) return;
          rooms.get(roomKey)?.delete(ws);
          void broadcastPresence(roomKey);
        },
      };
    })
  );

  hostApp.get(
    '/ws/inbox',
    upgradeWebSocket(async (c) => {
      const session = await env.auth.api.getSession({ headers: c.req.raw.headers });
      const inboxKey = session?.user?.id ? `inbox:${session.user.id}` : '';
      return {
        onOpen(_evt, ws) {
          if (!inboxKey) {
            ws.close(4401, 'Unauthorized');
            return;
          }
          let set = rooms.get(inboxKey);
          if (!set) {
            set = new Set();
            rooms.set(inboxKey, set);
          }
          set.add(ws);
        },
        onClose(_evt, ws) {
          if (inboxKey) {
            rooms.get(inboxKey)?.delete(ws);
          }
        },
      };
    })
  );

  hostApp.route('/', env.app);

  const distClientDir = path.resolve(process.cwd(), 'dist/client');
  if (env.ports.nodeProfile !== 'protocol_only' && existsSync(distClientDir)) {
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

  const server = serve({
    fetch: hostApp.fetch,
    port,
  });
  injectWebSocket(server);
  console.log(`[local] BarterVerse API listening on http://localhost:${port}`);
}

if (isMainModule()) {
  startLocalServer().catch((err) => {
    console.error('[local] Failed to start server:', err);
    process.exit(1);
  });
}
