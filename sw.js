/* Ursa field PWA: network first, cached copy when offline. */
'use strict';

const CACHE = 'ursa-field-v2';
const SHELL = [
  '/', '/index.html',
  '/tools.html', '/tools',
  '/call/', '/call/index.html',
  '/ursa40/', '/ursa40/index.html',
  '/favicon.svg', '/manifest.webmanifest',
  '/assets/icon-192.png', '/assets/icon-512.png', '/assets/apple-touch-icon.png',

  /* PLC workbench: page, styles and every module main.js pulls in */
  '/lab/', '/lab/index.html', '/lab/css/lab.css',
  '/lab/js/main.js',
  '/lab/js/core/electrical.js', '/lab/js/core/ladder.js', '/lab/js/core/network.js',
  '/lab/js/core/share.js', '/lab/js/core/store.js', '/lab/js/core/tracks.js',
  '/lab/js/missions/missions.js',
  '/lab/js/ui/ladder-editor.js', '/lab/js/ui/network-view.js', '/lab/js/ui/plant-view.js',
  '/lab/js/ui/scenes-extra.js', '/lab/js/ui/trend-view.js',

  /* Data center architecture lab */
  '/arch/', '/arch/index.html', '/arch/css/arch.css',
  '/arch/js/arch-ui.js', '/arch/js/arch-core.js'
];
/* On a weak signal, stop waiting and use the cached copy (if there is one) after this long */
const SLOW_MS = 4000;

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE).then((cache) => Promise.all(
      /* one missing route must not abort the install */
      SHELL.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => {}))
    ))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key.startsWith('ursa-field-') && key !== CACHE).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  if (new URL(req.url).origin !== self.location.origin) return;

  /* no-cache: revalidate with the server so a new deploy is not hidden by the HTTP cache */
  const network = fetch(req, { cache: 'no-cache' });
  event.waitUntil(network.then((res) => store(req, res.clone())).catch(() => {}));
  event.respondWith(respond(req, network));
});

/* Pages are stored without their query, so /call/?id=vfd and /call/ share one copy */
function cacheKey(req) {
  const url = new URL(req.url);
  return req.mode === 'navigate' ? url.origin + url.pathname : req.url;
}

async function store(req, res) {
  if (res.status !== 200 || res.type !== 'basic') return;
  const cache = await caches.open(CACHE);
  await cache.put(cacheKey(req), res);
}

async function fromCache(req) {
  const cache = await caches.open(CACHE);
  const key = cacheKey(req);
  let hit = await cache.match(key);
  if (!hit && req.mode === 'navigate') {
    /* the host serves clean URLs, so try the other spellings of the same page */
    const base = key.replace(/\/$/, '');
    for (const alt of [base + '/', base + '/index.html', base + '.html']) {
      hit = await cache.match(alt);
      if (hit) break;
    }
  }
  /* browsers refuse a redirected response for a page load, so rebuild it */
  if (hit && hit.redirected) {
    hit = new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers: hit.headers });
  }
  return hit;
}

async function respond(req, network) {
  let timer;
  const slow = new Promise((resolve) => { timer = setTimeout(resolve, SLOW_MS); });
  try {
    const res = await Promise.race([network, slow]);
    if (res) return res;
    return (await fromCache(req)) || (await network);
  } catch (err) {
    const hit = await fromCache(req);
    if (hit) return hit;
    return req.mode === 'navigate' ? offlinePage() : Response.error();
  } finally {
    clearTimeout(timer);
  }
}

function offlinePage() {
  return new Response(
    '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Offline | Ursa Systems</title></head>' +
    '<body style="background:#0b1018;color:#e5e7eb;font-family:sans-serif;padding:24px;line-height:1.6">' +
    '<h1>You are offline</h1><p>This page is not saved on this device. Try one of these:</p>' +
    '<p><a style="color:#f59e0b" href="/call/">Fault Calls</a></p>' +
    '<p><a style="color:#f59e0b" href="/tools">Field Tools</a></p></body></html>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}
