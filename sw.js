// Service worker: offline + OneSignal (push) w jednym pliku.
try {
  importScripts('https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js');
} catch (e) {
  // offline podczas instalacji — aplikacja działa dalej, push dołączy przy kolejnej aktualizacji
}

const VERSION = 'klaps-v3';
const IMG_CACHE = 'klaps-img-v1';
const SHELL = [
  './', 'index.html', 'app-config.js', 'manifest.webmanifest',
  'css/app.css', 'js/app.js', 'js/push.js', 'js/util.js', 'js/ics.js',
  'icons/icon.svg', 'icons/icon-192.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => {}))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== IMG_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function networkFirst(req, fallbackKey) {
  const cache = await caches.open(VERSION);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(fallbackKey || req, res.clone());
    return res;
  } catch (e) {
    return (await cache.match(fallbackKey || req)) || Response.error();
  }
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(req);
  const net = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => hit);
  return hit || net;
}

async function cacheFirstImg(req) {
  const cache = await caches.open(IMG_CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') {
    cache.put(req, res.clone());
    cache.keys().then((keys) => { if (keys.length > 400) keys.slice(0, keys.length - 400).forEach((k) => cache.delete(k)); });
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    if (req.mode === 'navigate') return void event.respondWith(networkFirst(req, 'index.html'));
    if (url.pathname.endsWith('/data/catalog.json')) return void event.respondWith(networkFirst(req));
    return void event.respondWith(staleWhileRevalidate(req));
  }
  if (url.hostname === 'image.tmdb.org') event.respondWith(cacheFirstImg(req));
});
