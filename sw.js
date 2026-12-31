// Keeps the app itself on the phone so it opens with no signal.
// Change VERSION whenever you upload new files. It is 'lift-' and the same date and time as RELEASED in app.js.
const VERSION = 'lift-2026-12-30 20:35';
// Kept as they are first used, and not fetched again when the app updates. Raise the number if a file in that folder changes.
const KEPT = { '/moves/': 'moves-1', '/clips/': 'clips-1', '/voice/': 'voice-1' };
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'font.woff2', 'font-i.woff2', 'wear.png', 'grime.png', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('lift-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const folder = Object.keys(KEPT).find(f => new URL(e.request.url).pathname.includes(f));
  if (folder) {
    e.respondWith(caches.open(KEPT[folder]).then(c => c.match(e.request).then(r => r || fetch(e.request).then(n => { if (n.ok) c.put(e.request, n.clone()); return n; }))));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
/* Reminders. An iPhone shows them by itself; other phones and computers ask this file to. */
self.addEventListener('push', e => {
  let n = {}; try { n = e.data.json().notification || {}; } catch { /* shown without words */ }
  e.waitUntil(Promise.all([
    self.registration.showNotification(n.title || 'Ironhive', { body: n.body || '', lang: n.lang, tag: n.tag || 'ironhive', renotify: true, icon: 'icon-180.png', data: { url: n.navigate || './' } }),
    n.app_badge && navigator.setAppBadge ? navigator.setAppBadge(Number(n.app_badge) || 1).catch(() => {}) : null
  ]));
});
self.addEventListener('notificationclick', e => {
  const url = new URL(e.notification.data?.url || './', self.registration.scope).href; e.notification.close();
  if (!url.startsWith(self.registration.scope)) return;
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(list => { if (!list.length) return self.clients.openWindow(url); list[0].postMessage({ go: url }); return list[0].focus(); }));
});
