import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { notifications, pushSubscriptions, user } from '../../db/schema';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type NotificationDTO,
  type NotificationKind,
  type NotificationPreferences,
  type UserPreferences,
} from '../domain/types';
import type { AppPorts } from '../ports';
import { sendWebPush, type VapidConfig } from './web-push';

export interface CreateNotificationInput {
  kind: NotificationKind;
  title: string;
  body: string;
  url?: string;
  entityType?: string | null;
  entityId?: string | null;
  actorUserId?: string | null;
  tag?: string;
  metadataJson?: Record<string, unknown>;
  awaitPush?: boolean;
}

export interface NotificationDispatchSummary {
  notifications: NotificationDTO[];
  pushAttempted: number;
  pushDelivered: number;
  pushFailed: number;
}

export function isPushConfigured(ports: AppPorts): boolean {
  return Boolean(ports.vapidPublicKey?.trim() && ports.vapidPrivateKey?.trim());
}

export function getVapidConfig(ports: AppPorts): VapidConfig | null {
  const publicKey = ports.vapidPublicKey?.trim();
  const privateKey = ports.vapidPrivateKey?.trim();
  if (!publicKey || !privateKey) return null;
  const subject = ports.vapidSubject?.trim() || 'mailto:notifications@barterverse.app';
  return { publicKey, privateKey, subject };
}

export function getEffectiveNotificationPrefs(
  userPrefs: Partial<UserPreferences> | null | undefined
): NotificationPreferences {
  const raw = userPrefs?.notifications;
  return {
    pushEnabled: raw?.pushEnabled ?? DEFAULT_NOTIFICATION_PREFERENCES.pushEnabled,
    tradeOffers: raw?.tradeOffers ?? DEFAULT_NOTIFICATION_PREFERENCES.tradeOffers,
    tradeMessages: raw?.tradeMessages ?? DEFAULT_NOTIFICATION_PREFERENCES.tradeMessages,
    tradeRatings: raw?.tradeRatings ?? DEFAULT_NOTIFICATION_PREFERENCES.tradeRatings,
    matchAlerts: raw?.matchAlerts ?? DEFAULT_NOTIFICATION_PREFERENCES.matchAlerts,
  };
}

export function shouldPushForKind(prefs: NotificationPreferences, kind: NotificationKind): boolean {
  if (!prefs.pushEnabled) return false;
  switch (kind) {
    case 'trade_proposed':
    case 'trade_accepted':
    case 'trade_completed':
    case 'trade_cancelled':
      return prefs.tradeOffers;
    case 'trade_message':
      return prefs.tradeMessages;
    case 'trade_rated':
      return prefs.tradeRatings;
    case 'match_found':
      return prefs.matchAlerts;
    case 'system':
      return true;
    default:
      return true;
  }
}

export function serializeNotificationRow(row: typeof notifications.$inferSelect): NotificationDTO {
  return {
    id: row.id,
    userId: row.userId,
    kind: row.kind,
    title: row.title,
    body: row.body,
    url: row.url,
    entityType: row.entityType ?? null,
    entityId: row.entityId ?? null,
    actorUserId: row.actorUserId ?? null,
    metadataJson: (row.metadataJson ?? {}) as Record<string, unknown>,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function getUnreadNotificationCount(ports: AppPorts, userId: string): Promise<number> {
  const [row] = await ports.db.drizzle
    .select({ total: sql<number>`count(*)` })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return Number(row?.total ?? 0);
}

export async function listUserNotifications(
  ports: AppPorts,
  userId: string,
  limit = 50
): Promise<{ notifications: NotificationDTO[]; unreadCount: number }> {
  const [rows, unreadCount] = await Promise.all([
    ports.db.drizzle
      .select()
      .from(notifications)
      .where(eq(notifications.userId, userId))
      .orderBy(desc(notifications.createdAt))
      .limit(limit),
    getUnreadNotificationCount(ports, userId),
  ]);

  return {
    notifications: rows.map(serializeNotificationRow),
    unreadCount,
  };
}

async function dispatchPushToSubscriptions(
  ports: AppPorts,
  vapid: VapidConfig,
  subs: Array<typeof pushSubscriptions.$inferSelect>,
  payload: Record<string, unknown>
): Promise<{ attempted: number; delivered: number; failed: number }> {
  let attempted = 0;
  let delivered = 0;
  let failed = 0;
  const now = new Date();

  await Promise.all(
    subs.map(async (sub) => {
      attempted++;
      try {
        const res = await sendWebPush({
          subscription: {
            endpoint: sub.endpoint,
            p256dh: sub.p256dh,
            auth: sub.auth,
          },
          payload,
          vapid,
          fetchImpl: ports.pushFetch,
        });

        if (res.ok) {
          delivered++;
          await ports.db.drizzle
            .update(pushSubscriptions)
            .set({
              lastSuccessAt: now,
              failureCount: 0,
              updatedAt: now,
            })
            .where(eq(pushSubscriptions.id, sub.id));
        } else if (res.gone) {
          failed++;
          await ports.db.drizzle.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
        } else {
          failed++;
          await ports.db.drizzle
            .update(pushSubscriptions)
            .set({
              lastFailureAt: now,
              failureCount: sub.failureCount + 1,
              updatedAt: now,
            })
            .where(eq(pushSubscriptions.id, sub.id));
        }
      } catch {
        failed++;
        await ports.db.drizzle
          .update(pushSubscriptions)
          .set({
            lastFailureAt: now,
            failureCount: sub.failureCount + 1,
            updatedAt: now,
          })
          .where(eq(pushSubscriptions.id, sub.id))
          .catch(() => undefined);
      }
    })
  );

  return { attempted, delivered, failed };
}

export async function notifyUsers(
  ports: AppPorts,
  recipientUserIds: string[],
  input: CreateNotificationInput
): Promise<NotificationDispatchSummary> {
  const uniqueRecipientIds = Array.from(new Set(recipientUserIds.filter(Boolean)));
  if (uniqueRecipientIds.length === 0) {
    return { notifications: [], pushAttempted: 0, pushDelivered: 0, pushFailed: 0 };
  }

  const now = new Date();
  const insertedRows = await ports.db.drizzle
    .insert(notifications)
    .values(
      uniqueRecipientIds.map((userId) => ({
        userId,
        kind: input.kind,
        title: input.title.slice(0, 140),
        body: input.body.slice(0, 400),
        url: input.url ?? '/',
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        actorUserId: input.actorUserId ?? null,
        metadataJson: input.metadataJson ?? {},
        createdAt: now,
      }))
    )
    .returning();

  const dtos = insertedRows.map(serializeNotificationRow);
  const vapid = getVapidConfig(ports);
  if (!vapid) {
    return { notifications: dtos, pushAttempted: 0, pushDelivered: 0, pushFailed: 0 };
  }

  const [recipientUsers, allSubs] = await Promise.all([
    ports.db.drizzle
      .select({ id: user.id, preferences: user.preferences })
      .from(user)
      .where(inArray(user.id, uniqueRecipientIds)),
    ports.db.drizzle
      .select()
      .from(pushSubscriptions)
      .where(inArray(pushSubscriptions.userId, uniqueRecipientIds)),
  ]);

  if (allSubs.length === 0) {
    return { notifications: dtos, pushAttempted: 0, pushDelivered: 0, pushFailed: 0 };
  }

  const prefsByUser = new Map<string, NotificationPreferences>();
  for (const row of recipientUsers) {
    prefsByUser.set(row.id, getEffectiveNotificationPrefs(row.preferences));
  }

  const subsByUser = new Map<string, Array<typeof pushSubscriptions.$inferSelect>>();
  for (const sub of allSubs) {
    const list = subsByUser.get(sub.userId) ?? [];
    list.push(sub);
    subsByUser.set(sub.userId, list);
  }

  const pushWork = (async () => {
    let pushAttempted = 0;
    let pushDelivered = 0;
    let pushFailed = 0;

    for (const dto of dtos) {
      const userSubs = subsByUser.get(dto.userId) ?? [];
      if (userSubs.length === 0) continue;
      const prefs = prefsByUser.get(dto.userId) ?? DEFAULT_NOTIFICATION_PREFERENCES;
      if (!shouldPushForKind(prefs, dto.kind)) continue;

      const unreadCount = await getUnreadNotificationCount(ports, dto.userId);
      const res = await dispatchPushToSubscriptions(ports, vapid, userSubs, {
        title: dto.title,
        body: dto.body,
        url: dto.url,
        tag: input.tag ?? dto.id,
        notificationId: dto.id,
        unreadCount,
        icon: '/icons/icon-192.png',
        badge: '/icons/badge-96.png',
      });
      pushAttempted += res.attempted;
      pushDelivered += res.delivered;
      pushFailed += res.failed;
    }

    return { pushAttempted, pushDelivered, pushFailed };
  })();

  if (input.awaitPush) {
    const counts = await pushWork;
    return { notifications: dtos, ...counts };
  }

  if (ports.waitUntil) {
    ports.waitUntil(pushWork);
  } else {
    void pushWork.catch(() => undefined);
  }

  return { notifications: dtos, pushAttempted: 0, pushDelivered: 0, pushFailed: 0 };
}

export async function createAndDispatchNotification(
  ports: AppPorts,
  userId: string,
  input: CreateNotificationInput
): Promise<{
  notification: NotificationDTO | null;
  pushAttempted: number;
  pushDelivered: number;
  pushFailed: number;
}> {
  const res = await notifyUsers(ports, [userId], input);
  return {
    notification: res.notifications[0] ?? null,
    pushAttempted: res.pushAttempted,
    pushDelivered: res.pushDelivered,
    pushFailed: res.pushFailed,
  };
}

export async function safeNotifyUsers(
  ports: AppPorts,
  recipientUserIds: string[],
  input: CreateNotificationInput
): Promise<void> {
  try {
    await notifyUsers(ports, recipientUserIds, input);
  } catch {
    // Notification dispatch must never fail core trade or chat transitions
  }
}
