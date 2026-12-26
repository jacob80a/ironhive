// Keeps the app itself on the phone so it opens with no signal.
// Change VERSION whenever you upload new files. It is 'lift-' and the same date and time as RELEASED in app.js.
const VERSION = 'lift-2026-12-25 23:01', MOVES = 'moves-1';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'font.woff2', 'font-i.woff2', 'wear.png', 'grime.png', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('lift-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // Exercise pictures are kept as they are first used. They stay when the app updates; change MOVES if a picture changes.
  if (new URL(e.request.url).pathname.includes('/moves/')) {
    e.respondWith(caches.open(MOVES).then(c => c.match(e.request).then(r => r || fetch(e.request).then(n => { if (n.ok) c.put(e.request, n.clone()); return n; }))));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
