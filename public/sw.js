/* Service Worker untuk Web Push Notification - Catatan Gerak Janin */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'Catatan Gerak Janin',
    body: 'Ada catatan gerakan baru.',
    url: '/?source=pwa',
    tag: 'movement-update',
  };

  try {
    if (event.data) {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    }
  } catch {
    if (event.data) {
      payload.body = event.data.text();
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/icon-192.png',
      badge: '/badge-96.png',
      tag: payload.tag || 'movement-update',
      renotify: true,
      data: { url: '/?source=pwa' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = new URL('/?source=pwa', self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      // 1. Prioritaskan jendela aplikasi PWA yang sudah terbuka
      for (const client of clientList) {
        if (client.url && client.url.includes('source=pwa') && 'focus' in client) {
          return client.focus();
        }
      }

      // 2. Jika belum terbuka, buka langsung ke start_url aplikasi PWA (WebAPK)
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }

      // 3. Fallback ke jendela lain yang satu origin
      for (const client of clientList) {
        if (client.url && client.url.startsWith(self.location.origin) && 'focus' in client) {
          return client.focus();
        }
      }
    })
  );
});
