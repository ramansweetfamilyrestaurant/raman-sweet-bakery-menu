/* TouchQR Service Worker — Background Web Push & Notification Click Handler */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch (_) {
    payload = { title: 'TouchQR Alert', body: event.data.text() };
  }

  const title = payload.title || '🛎️ TouchQR Live Alert';
  const options = {
    body: payload.body || 'New activity in your restaurant.',
    icon: payload.icon || '/icon-192.png?v=2',
    badge: payload.badge || '/badge-96.png?v=2',
    tag: payload.tag || 'touchqr-live-alert',
    renotify: true,
    requireInteraction: payload.requireInteraction !== false,
    vibrate: Array.isArray(payload.vibrate) ? payload.vibrate : [300, 100, 300, 100, 400],
    data: {
      url: payload.url || '/admin',
      tab: payload.tab || null,
      spaceType: payload.spaceType || null,
      spaceNumber: payload.spaceNumber || null,
      type: payload.type || 'order_alert',
      orderId: payload.orderId || null
    }
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawData = (event.notification && event.notification.data) || {};
  const rawTargetUrl = rawData.url || '/admin';
  let resolvedTargetUrl = rawTargetUrl;
  let targetSlug = '';
  try {
    const targetParsed = new URL(rawTargetUrl, self.location.origin);
    resolvedTargetUrl = targetParsed.href;
    const targetSlugMatch = targetParsed.pathname.match(/^\/([^/]+)\/admin(\/|$)/);
    if (targetSlugMatch) targetSlug = targetSlugMatch[1].toLowerCase();
  } catch (_) {}

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (!client.url || !('focus' in client)) continue;
        try {
          const parsedUrl = new URL(client.url);
          const isSameOrigin = parsedUrl.origin === self.location.origin;
          const slugMatch = parsedUrl.pathname.match(/^\/([^/]+)\/admin(\/|$)/);
          const isAdminRoute =
            parsedUrl.pathname === '/admin' ||
            parsedUrl.pathname.startsWith('/admin/') ||
            Boolean(slugMatch);
          const clientSlug = slugMatch ? slugMatch[1].toLowerCase() : '';
          const matchesTenant = !targetSlug || !clientSlug || clientSlug === targetSlug;
          if (isSameOrigin && isAdminRoute && matchesTenant) {
            try {
              client.postMessage({
                type: 'TOUCHQR_PUSH_CLICKED',
                data: rawData
              });
            } catch (_) {}
            return client.focus();
          }
        } catch (_) {}
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(resolvedTargetUrl);
      }
      return undefined;
    })
  );
});

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    try {
      const appServerKey = event.oldSubscription?.options?.applicationServerKey;
      let newSub = null;
      if (appServerKey) {
        newSub = await self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appServerKey
        });
      }
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clients) {
        try {
          client.postMessage({
            type: 'TOUCHQR_PUSH_SUBSCRIPTION_CHANGED',
            subscription: newSub ? (typeof newSub.toJSON === 'function' ? newSub.toJSON() : null) : null
          });
        } catch (_) {}
      }
    } catch (_) {}
  })());
});
