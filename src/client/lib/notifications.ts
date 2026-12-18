import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type UserProfileDTO } from './api';
import { detectIosSafari, detectStandaloneMode } from './pwa';

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function arrayBufferToBase64Url(buf: ArrayBuffer | null): string {
  if (!buf) return '';
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Browser device';
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone PWA';
  if (/iPad/i.test(ua)) return 'iPad PWA';
  if (/Android/i.test(ua)) {
    return /Chrome/i.test(ua) ? 'Android Chrome' : 'Android Browser';
  }
  if (/Edg\//i.test(ua)) return 'Desktop Edge';
  if (/Chrome/i.test(ua)) return 'Desktop Chrome';
  if (/Firefox/i.test(ua)) return 'Desktop Firefox';
  if (/Safari/i.test(ua)) return 'Desktop Safari';
  return 'Web Browser';
}

export function syncAppBadge(unreadCount: number): void {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & {
    setAppBadge?: (count?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    if (unreadCount > 0 && typeof nav.setAppBadge === 'function') {
      void nav.setAppBadge(unreadCount).catch(() => undefined);
    } else if (unreadCount <= 0 && typeof nav.clearAppBadge === 'function') {
      void nav.clearAppBadge().catch(() => undefined);
    }
  } catch {
    // Ignore unsupported badge environments
  }
}

export function usePushNotifications(opts: {
  user: UserProfileDTO | null;
  onNotify: (tone: 'success' | 'error' | 'info', title: string, detail?: string) => void;
}) {
  const { user, onNotify } = opts;
  const qc = useQueryClient();

  const supportsNotifications = typeof window !== 'undefined' && 'Notification' in window;
  const supportsServiceWorker = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
  const supportsPushManager = typeof window !== 'undefined' && 'PushManager' in window;
  const isIosSafariNotInstalled = detectIosSafari() && !detectStandaloneMode();

  const [permission, setPermission] = useState<NotificationPermission>(() =>
    supportsNotifications ? Notification.permission : 'default'
  );
  const [isDeviceSubscribed, setIsDeviceSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);

  const configQuery = useQuery({
    queryKey: ['notification-config'],
    queryFn: () => api.getNotificationConfig(),
    staleTime: 5 * 60_000,
    retry: false,
  });

  const subscriptionsQuery = useQuery({
    queryKey: ['push-subscriptions', user?.id],
    queryFn: () => api.listPushSubscriptions(),
    enabled: Boolean(user),
    retry: false,
  });

  const syncDeviceSubscription = useCallback(async () => {
    if (supportsNotifications) {
      setPermission(Notification.permission);
    }
    if (!supportsServiceWorker || !supportsPushManager) {
      setIsDeviceSubscribed(false);
      return;
    }
    try {
      const reg = await navigator.serviceWorker.getRegistration('/');
      const sub = await reg?.pushManager.getSubscription();
      setIsDeviceSubscribed(Boolean(sub));
    } catch {
      setIsDeviceSubscribed(false);
    }
  }, [supportsNotifications, supportsPushManager, supportsServiceWorker]);

  useEffect(() => {
    void syncDeviceSubscription();
  }, [syncDeviceSubscription, user?.id]);

  const enablePush = useCallback(async () => {
    if (!user) return;
    if (isIosSafariNotInstalled) {
      onNotify(
        'info',
        'Add BarterVerse to Home Screen first',
        'iOS enables Web Push notifications after you tap Share → Add to Home Screen and open the installed app.'
      );
      return;
    }
    if (!supportsNotifications) {
      onNotify('info', 'In-app alerts active', 'This browser does not expose native notification permissions.');
      return;
    }

    setBusy(true);
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result !== 'granted') {
        onNotify(
          'error',
          result === 'denied' ? 'Notifications blocked' : 'Permission dismissed',
          result === 'denied'
            ? 'Allow notifications in your browser site settings to receive push alerts.'
            : undefined
        );
        return;
      }

      const config = configQuery.data ?? (await api.getNotificationConfig());
      if (!config.pushSupportedOnServer || !config.vapidPublicKey || !supportsServiceWorker || !supportsPushManager) {
        onNotify(
          'success',
          'Browser notifications enabled',
          'In-app alerts are active. Set VAPID keys on the server for background Web Push.'
        );
        return;
      }

      const reg = await navigator.serviceWorker.ready;
      let subscription = await reg.pushManager.getSubscription();
      if (!subscription) {
        subscription = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(config.vapidPublicKey),
        });
      }

      const p256dh = arrayBufferToBase64Url(subscription.getKey('p256dh'));
      const auth = arrayBufferToBase64Url(subscription.getKey('auth'));
      if (!p256dh || !auth) {
        throw new Error('Browser push subscription did not return encryption keys');
      }

      await api.subscribePush({
        endpoint: subscription.endpoint,
        keys: { p256dh, auth },
        deviceLabel: detectDeviceLabel(),
      });
      setIsDeviceSubscribed(true);
      await qc.invalidateQueries({ queryKey: ['push-subscriptions'] });
      onNotify('success', 'Push alerts enabled on this device');
    } catch (err) {
      onNotify(
        'error',
        'Could not enable push alerts',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setBusy(false);
    }
  }, [
    configQuery.data,
    isIosSafariNotInstalled,
    onNotify,
    qc,
    supportsNotifications,
    supportsPushManager,
    supportsServiceWorker,
    user,
  ]);

  const disablePush = useCallback(async () => {
    setBusy(true);
    try {
      if (supportsServiceWorker && supportsPushManager) {
        const reg = await navigator.serviceWorker.getRegistration('/');
        const sub = await reg?.pushManager.getSubscription();
        if (sub) {
          await api.unsubscribePush({ endpoint: sub.endpoint }).catch(() => undefined);
          await sub.unsubscribe().catch(() => undefined);
        }
      }
      setIsDeviceSubscribed(false);
      await qc.invalidateQueries({ queryKey: ['push-subscriptions'] });
      onNotify('info', 'Push alerts paused on this device');
    } finally {
      setBusy(false);
    }
  }, [onNotify, qc, supportsPushManager, supportsServiceWorker]);

  const removeSubscription = useCallback(
    async (id: string) => {
      await api.unsubscribePush({ id });
      await qc.invalidateQueries({ queryKey: ['push-subscriptions'] });
      await syncDeviceSubscription();
      onNotify('info', 'Removed push device');
    },
    [onNotify, qc, syncDeviceSubscription]
  );

  const sendTest = useCallback(async () => {
    setBusy(true);
    try {
      const res = await api.sendTestNotification();
      await qc.invalidateQueries({ queryKey: ['notifications'] });
      if (res.pushDelivered > 0) {
        onNotify('success', 'Test push delivered', 'Check your device notification tray.');
      } else {
        if (supportsNotifications && Notification.permission === 'granted' && supportsServiceWorker) {
          const reg = await navigator.serviceWorker.getRegistration('/');
          if (reg) {
            await reg
              .showNotification('Test alert from BarterVerse', {
                body: 'Local browser notification preview is working.',
                icon: '/icons/icon-192.png',
                badge: '/icons/badge-96.png',
                tag: 'barterverse-test',
                data: { url: '/?tab=trades' },
              })
              .catch(() => undefined);
          }
        }
        onNotify(
          'success',
          'Test notification created',
          res.pushConfigured
            ? 'Added to your notification inbox.'
            : 'Added to your notification inbox (configure VAPID keys for remote background push).'
        );
      }
    } catch (err) {
      onNotify(
        'error',
        'Test notification failed',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setBusy(false);
    }
  }, [onNotify, qc, supportsNotifications, supportsServiceWorker]);

  return {
    supportsNotifications,
    supportsPushManager,
    supportsServiceWorker,
    isIosSafariNotInstalled,
    permission,
    isDeviceSubscribed,
    pushSupportedOnServer: configQuery.data?.pushSupportedOnServer ?? false,
    subscriptions: subscriptionsQuery.data?.subscriptions ?? [],
    busy,
    enablePush,
    disablePush,
    removeSubscription,
    sendTest,
  };
}
