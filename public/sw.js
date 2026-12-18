const CACHE_NAME = 'barterverse-pwa-v2';
const PRECACHE_URLS = [
  '/offline.html',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/badge-96.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => {
        if (!self.registration.active) {
          return self.skipWaiting();
        }
        return undefined;
      })
      .catch(() => undefined)
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('barterverse-pwa-') && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/ws/') ||
    url.pathname.startsWith('/.well-known/')
  ) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cachedOffline = await caches.match('/offline.html');
        return cachedOffline || new Response('Offline', { status: 503, statusText: 'Offline' });
      })
    );
    return;
  }

  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              void cache.put(request, response.clone());
            }
            return response;
          })
          .catch(() => undefined);

        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }
        const fresh = await networkPromise;
        return fresh || Response.error();
      })
    );
  }
});

self.addEventListener('push', (event) => {
  let data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch {
      try {
        data = { body: event.data.text() };
      } catch {
        data = {};
      }
    }
  }

  const title = typeof data.title === 'string' && data.title ? data.title : 'BarterVerse';
  const body = typeof data.body === 'string' ? data.body : 'You have a new update.';
  const url = typeof data.url === 'string' && data.url ? data.url : '/';
  const notificationId = typeof data.notificationId === 'string' ? data.notificationId : null;
  const tag = typeof data.tag === 'string' && data.tag ? data.tag : notificationId || 'barterverse';
  const icon = typeof data.icon === 'string' && data.icon ? data.icon : '/icons/icon-192.png';
  const badge = typeof data.badge === 'string' && data.badge ? data.badge : '/icons/badge-96.png';
  const unreadCount = typeof data.unreadCount === 'number' ? data.unreadCount : undefined;

  const work = (async () => {
    await self.registration.showNotification(title, {
      body,
      icon,
      badge,
      tag,
      renotify: Boolean(data.tag),
      data: { url, notificationId },
    });

    if (typeof unreadCount === 'number') {
      try {
        if (unreadCount > 0 && self.navigator && typeof self.navigator.setAppBadge === 'function') {
          await self.navigator.setAppBadge(unreadCount);
        } else if (
          unreadCount === 0 &&
          self.navigator &&
          typeof self.navigator.clearAppBadge === 'function'
        ) {
          await self.navigator.clearAppBadge();
        }
      } catch {
        // App Badging API is optional across browsers
      }
    }

    const windowClients = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    });
    for (const client of windowClients) {
      if (client.url.startsWith(self.location.origin)) {
        client.postMessage({
          type: 'PUSH_RECEIVED',
          notificationId,
          url,
          unreadCount,
        });
      }
    }
  })();

  event.waitUntil(work);
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl =
    event.notification.data && typeof event.notification.data.url === 'string'
      ? event.notification.data.url
      : '/';
  const notificationId =
    event.notification.data && typeof event.notification.data.notificationId === 'string'
      ? event.notification.data.notificationId
      : null;

  let targetUrl = `${self.location.origin}/`;
  let targetPathAndQuery = '/';
  try {
    const resolved = new URL(rawUrl, self.location.origin);
    if (resolved.origin === self.location.origin) {
      targetUrl = resolved.href;
      targetPathAndQuery = `${resolved.pathname}${resolved.search}${resolved.hash}`;
    }
  } catch {
    // Keep root fallback
  }

  const focusOrOpen = (async () => {
    const windowClients = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    });
    for (const client of windowClients) {
      if (client.url.startsWith(self.location.origin)) {
        await client.focus();
        client.postMessage({
          type: 'NAVIGATE_NOTIFICATION',
          url: targetPathAndQuery,
          notificationId,
        });
        return;
      }
    }
    if (self.clients.openWindow) {
      await self.clients.openWindow(targetUrl);
    }
  })();

  event.waitUntil(focusOrOpen);
});
