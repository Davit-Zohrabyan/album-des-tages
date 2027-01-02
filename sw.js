'use strict';
const SHELL = 'shell-v6', COVERS = 'covers-v1';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'data.js', 'config.js', 'notes.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== SHELL && k !== COVERS).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function cached(req, name, refresh) {
  const cache = await caches.open(name);
  const hit = await cache.match(req, { ignoreSearch: refresh });
  if (hit && !refresh) return hit;
  const net = fetch(req).then(r => { if (r.ok) cache.put(req, r.clone()); return r; });
  if (!hit) return net;
  net.catch(() => {});
  return hit; // app files: serve from cache, update in the background
}
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin === location.origin) e.respondWith(cached(e.request, SHELL, true));
  else if (url.hostname.endsWith('.mzstatic.com')) e.respondWith(cached(e.request, COVERS, false));
});
