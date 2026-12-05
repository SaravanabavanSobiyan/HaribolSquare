// Take over immediately so pushManager.subscribe() never sees a stalled worker.
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (event) => { event.waitUntil(self.clients.claim()); });

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data?.text() || 'Open the staff app to review the new request.' };
  }
  event.waitUntil(self.registration.showNotification(payload.title || 'New booking request', {
    body: payload.body || 'Open the staff app to review the new request.',
    icon: '/admin/icon-192.png',
    badge: '/admin/favicon.png',
    tag: payload.tag || 'haribol-booking',
    data: { url: payload.url || '/admin/' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const requestedUrl = new URL(event.notification.data?.url || '/admin/', self.location.origin);
  const target = requestedUrl.origin === self.location.origin ? requestedUrl.href : self.location.origin;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
    const client = clients.find((item) => new URL(item.url).origin === self.location.origin);
    if (client) {
      return client.focus().then(() => client.navigate(target));
    }
    return self.clients.openWindow(target);
  }));
});
