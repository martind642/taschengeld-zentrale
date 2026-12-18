// Service Worker der Taschengeld-Zentrale
// App-Hülle: cache-first (im Hintergrund aktualisiert). API: network-first,
// getAppData wird zwischengespeichert und offline mit Header X-TZ-Offline geliefert.
const VERSION = 'tz-v1';
const SHELL = ['./', 'index.html', 'config.js', 'offline.html', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'];
const API_CACHE_KEY = new URL('__api/getAppData', self.registration ? self.registration.scope : self.location.href).href;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function apiFetch(req) {
  let action = '';
  try { action = JSON.parse(await req.clone().text()).action; } catch (e) {}
  try {
    const res = await fetch(req);
    if (action === 'getAppData' && res.ok) {
      const body = await res.clone().text();
      try {
        if (JSON.parse(body).ok) {
          const c = await caches.open(VERSION);
          await c.put(API_CACHE_KEY, new Response(body, { headers: { 'Content-Type': 'application/json', 'X-TZ-Saved': String(Date.now()) } }));
        }
      } catch (e) {}
    }
    return res;
  } catch (err) {
    if (action === 'getAppData') {
      const hit = await caches.match(API_CACHE_KEY);
      if (hit) return new Response(await hit.text(), { headers: { 'Content-Type': 'application/json', 'X-TZ-Offline': hit.headers.get('X-TZ-Saved') || '1' } });
    }
    throw err; // Aktionen (melden, freigeben …) offline bewusst NICHT vortäuschen
  }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.hostname.endsWith('script.google.com') || url.hostname.endsWith('googleusercontent.com')) {
    if (req.method === 'POST') e.respondWith(apiFetch(req));
    return;
  }
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(res => { const copy = res.clone(); caches.open(VERSION).then(c => c.put('index.html', copy)); return res; })
      .catch(async () => (await caches.match('index.html')) || caches.match('offline.html')));
    return;
  }
  e.respondWith(caches.match(req).then(hit => {
    const net = fetch(req).then(res => { if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); } return res; });
    return hit || net.catch(() => caches.match('offline.html'));
  }));
});
