import { Pool } from '@neondatabase/serverless';
import { AwsClient } from 'aws4fetch';
import { asc, eq } from 'drizzle-orm';
import { drizzle as drizzleNeon } from 'drizzle-orm/neon-serverless';
import { createApp } from '../core/app';
import { createPlatformAI } from '../core/ai/providers';
import type { ChatMessageDTO } from '../core/domain/types';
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
import { backgroundJobs, chatMessages, chatThreads, user } from '../db/schema';

let bootstrappedConn: string | null = null;
let bootstrapPromise: Promise<void> | null = null;
let bootstrapPeersKey: string | null = null;
let bootstrapPeersPromise: Promise<void> | null = null;

async function ensureBootstrapped(pool: Pool, key: string): Promise<void> {
  if (bootstrappedConn === key && bootstrapPromise) {
    return bootstrapPromise;
  }
  bootstrappedConn = key;
  bootstrapPromise = (async () => {
    const check = await pool.query(`
      SELECT
        to_regclass('public.items') AS items_reg,
        to_regclass('public.collab_entries') AS collab_reg,
        to_regclass('public.collab_role_claims') AS roles_reg,
        to_regclass('public.remote_items') AS remote_reg,
        to_regclass('public.node_settings') AS settings_reg,
        to_regclass('public.notifications') AS notifications_reg,
        to_regclass('public.push_subscriptions') AS push_subs_reg,
        to_regclass('public.comms_rooms') AS comms_rooms_reg,
        to_regclass('public.federated_threads') AS fed_threads_reg,
        to_regclass('public.project_bridges') AS bridges_reg,
        EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'network_peers'
            AND column_name = 'last_synced_at'
        ) AS has_sync_col,
        EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'items'
            AND column_name = 'locations'
        ) AS has_item_locations,
        EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'user_locations'
            AND column_name = 'lat'
            AND is_nullable = 'YES'
        ) AS loc_lat_nullable,
        EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'items'
            AND column_name = 'listing_scope'
        ) AS has_listing_scope,
        EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'trade_legs'
            AND column_name = 'is_partial'
        ) AS has_leg_partial
    `);
    const row = check.rows?.[0] as
      | {
          items_reg?: string | null;
          collab_reg?: string | null;
          roles_reg?: string | null;
          remote_reg?: string | null;
          settings_reg?: string | null;
          notifications_reg?: string | null;
          push_subs_reg?: string | null;
          comms_rooms_reg?: string | null;
          fed_threads_reg?: string | null;
          bridges_reg?: string | null;
          has_sync_col?: boolean;
          has_item_locations?: boolean;
          loc_lat_nullable?: boolean;
          has_listing_scope?: boolean;
          has_leg_partial?: boolean;
        }
      | undefined;

    if (
      !row?.items_reg ||
      !row?.collab_reg ||
      !row?.roles_reg ||
      !row?.remote_reg ||
      !row?.settings_reg ||
      !row?.notifications_reg ||
      !row?.push_subs_reg ||
      !row?.comms_rooms_reg ||
      !row?.fed_threads_reg ||
      !row?.bridges_reg ||
      !row?.has_sync_col ||
      !row?.has_item_locations ||
      !row?.loc_lat_nullable ||
      !row?.has_listing_scope ||
      !row?.has_leg_partial
    ) {
      await bootstrapDatabase(async (stmt) => {
        await pool.query(stmt);
      });
    }
  })();
  return bootstrapPromise;
}

function parseBootstrapPeers(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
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

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function createVercelObjectStore(): ObjectStorePort {
  const s3Endpoint = process.env.S3_ENDPOINT?.trim();
  const s3Bucket = process.env.S3_BUCKET?.trim();
  const s3AccessKey = process.env.S3_ACCESS_KEY_ID?.trim();
  const s3SecretKey = process.env.S3_SECRET_ACCESS_KEY?.trim();

  if (s3Endpoint && s3Bucket && s3AccessKey && s3SecretKey) {
    const normalizedEndpoint = s3Endpoint.replace(/\/+$/, '');
    const publicBase = (
      process.env.S3_PUBLIC_URL?.trim() || `${normalizedEndpoint}/${s3Bucket}`
    ).replace(/\/+$/, '');
    const aws = new AwsClient({
      accessKeyId: s3AccessKey,
      secretAccessKey: s3SecretKey,
      service: 's3',
      region: process.env.S3_REGION?.trim() || 'auto',
    });

    return {
      async put(key, body, contentType) {
        const cleanKey = key.replace(/^\/+/, '');
        const targetUrl = `${normalizedEndpoint}/${s3Bucket}/${cleanKey}`;
        const bytes = await bodyToUint8Array(body);
        const res = await aws.fetch(targetUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': contentType,
            'Content-Length': String(bytes.byteLength),
          },
          body: new Uint8Array(bytes),
        });
        if (!res.ok) {
          throw new Error(`S3 upload failed (${res.status})`);
        }
        return { url: `${publicBase}/${cleanKey}`, key: cleanKey };
      },
      async delete(key) {
        const cleanKey = key.replace(/^\/+/, '');
        await aws.fetch(`${normalizedEndpoint}/${s3Bucket}/${cleanKey}`, { method: 'DELETE' });
      },
    };
  }

  const blobToken = process.env.BLOB_READ_WRITE_TOKEN?.trim();
  if (blobToken) {
    return {
      async put(key, body, contentType) {
        const cleanKey = key.replace(/^\/+/, '');
        const bytes = await bodyToUint8Array(body);
        const res = await fetch(`https://blob.vercel-storage.com/${encodeURI(cleanKey)}`, {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${blobToken}`,
            'x-api-version': '7',
            'x-content-type': contentType,
            'x-add-random-suffix': '0',
          },
          body: new Uint8Array(bytes),
        });
        if (!res.ok) {
          throw new Error(`Vercel Blob upload failed (${res.status})`);
        }
        const data = (await res.json()) as { url: string };
        return { url: data.url, key: cleanKey };
      },
      async delete(key) {
        if (!key) return;
        await fetch('https://blob.vercel-storage.com/delete', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${blobToken}`,
            'x-api-version': '7',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ urls: [key] }),
        }).catch(() => undefined);
      },
    };
  }

  // Zero-config fallback: inline base64 data URI (capped at 1.5 MB)
  return {
    async put(key, body, contentType) {
      const cleanKey = key.replace(/^\/+/, '');
      const bytes = await bodyToUint8Array(body);
      if (bytes.byteLength > 1_500_000) {
        throw new Error(
          'Images over 1.5 MB require Vercel Blob (BLOB_READ_WRITE_TOKEN) or S3 storage credentials'
        );
      }
      return {
        url: `data:${contentType};base64,${bytesToBase64(bytes)}`,
        key: cleanKey,
      };
    },
    async delete() {
      // No-op for inline data URLs
    },
  };
}

function resolveVercelBaseUrl(requestUrl: string): string {
  const explicit = process.env.BETTER_AUTH_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  const prodHost = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (prodHost) return `https://${prodHost.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
  const previewHost = process.env.VERCEL_URL?.trim();
  if (previewHost) return `https://${previewHost.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
  return new URL(requestUrl).origin;
}

export async function handleVercelRequest(request: Request): Promise<Response> {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    return new Response(
      JSON.stringify({ error: 'DATABASE_URL environment variable is required' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const pool = new Pool({ connectionString: databaseUrl, max: 3 });
  await ensureBootstrapped(pool, databaseUrl);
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

  const realtime: RealtimeHubPort = {
    async publish() {
      // Vercel Functions use stateless HTTP + client 4s polling fallback in TradesView
    },
    async getMessages(tradeOfferId, limit = 100): Promise<ChatMessageDTO[]> {
      const rows = await db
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
      await db
        .insert(chatThreads)
        .values({
          tradeOfferId: msg.tradeOfferId,
          lastMessageAt: now,
          summaryJson: {},
          createdAt: now,
        })
        .onConflictDoNothing();

      const [inserted] = await db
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

      await db
        .update(chatThreads)
        .set({ lastMessageAt: now })
        .where(eq(chatThreads.tradeOfferId, msg.tradeOfferId));

      return {
        id: inserted.id,
        tradeOfferId: inserted.tradeOfferId,
        senderUserId: inserted.senderUserId,
        senderName: msg.senderName,
        senderKind: inserted.senderKind,
        body: inserted.body,
        metadataJson: inserted.metadataJson ?? null,
        createdAt: inserted.createdAt.toISOString(),
      };
    },
  };

  let portsRef: AppPorts | null = null;
  const pendingDrains: Promise<unknown>[] = [];
  const jobs: JobRunnerPort = {
    async enqueue(jobType, payload) {
      const [row] = await db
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
      pendingDrains.push(drainPendingJobs(portsRef, 10).catch(() => undefined));
    },
  };

  const baseUrl = resolveVercelBaseUrl(request.url);
  const envName =
    process.env.ENVIRONMENT?.trim() ||
    (process.env.VERCEL_ENV === 'preview' ? 'staging' : 'production');
  const resendApiKey = process.env.RESEND_API_KEY?.trim();

  const ports: AppPorts = {
    db: dbPort,
    realtime,
    storage: createVercelObjectStore(),
    jobs,
    ai: createPlatformAI(process.env),
    indexHtmlTemplate: async () => {
      try {
        const res = await fetch(new URL('/index.html', baseUrl));
        if (res.ok) return await res.text();
      } catch {
        // Fallback template below
      }
      return `<!doctype html><html><head><!--OG_TAGS--></head><body><div id="root"></div></body></html>`;
    },
    isDev: envName === 'development',
    environment: envName,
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
                from:
                  process.env.RESEND_FROM_EMAIL?.trim() || 'BarterVerse <noreply@barterverse.app>',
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
    baseUrl,
    authSecret: process.env.BETTER_AUTH_SECRET,
    googleClientId: process.env.GOOGLE_CLIENT_ID,
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET,
    gitSha:
      process.env.GIT_SHA?.trim() ||
      process.env.VERCEL_GIT_COMMIT_SHA?.trim() ||
      undefined,
    nodeName: process.env.NODE_NAME,
    nodeRegion: process.env.NODE_REGION || process.env.VERCEL_REGION,
    nodeMode: process.env.NODE_MODE === 'federated' ? 'federated' : 'standalone',
    nodeProfile:
      process.env.NODE_PROFILE?.trim() === 'protocol_only' ? 'protocol_only' : 'full',
    bootstrapPeers: parseBootstrapPeers(process.env.BOOTSTRAP_PEERS),
    allowLocalPeers: false,
    nodeSigningPrivateKey: process.env.NODE_SIGNING_PRIVATE_KEY,
    vapidPublicKey: process.env.VAPID_PUBLIC_KEY?.trim() || undefined,
    vapidPrivateKey: process.env.VAPID_PRIVATE_KEY?.trim() || undefined,
    vapidSubject: process.env.VAPID_SUBJECT?.trim() || undefined,
    waitUntil: (promise) => {
      pendingDrains.push(promise.catch(() => undefined));
    },
  };
  portsRef = ports;

  if (ports.bootstrapPeers && ports.bootstrapPeers.length > 0) {
    const peerKey = `${databaseUrl}:${ports.bootstrapPeers.join(',')}`;
    if (bootstrapPeersKey !== peerKey) {
      bootstrapPeersKey = peerKey;
      bootstrapPeersPromise = bootstrapConfiguredPeers(ports)
        .then(() => undefined)
        .catch(() => undefined);
    }
    if (bootstrapPeersPromise) {
      await bootstrapPeersPromise;
    }
  }

  try {
    const { app } = createApp(ports);
    const response = await app.fetch(request);
    if (pendingDrains.length > 0) {
      await Promise.allSettled(pendingDrains);
    }
    return response;
  } finally {
    await Promise.allSettled(pendingDrains);
    await pool.end().catch(() => undefined);
  }
}
