const CACHE = 'ipad-ide-v1';
const SHELL = ['/', '/index.html', '/offline.html'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).catch(() => caches.match('/offline.html'))));
});
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });
