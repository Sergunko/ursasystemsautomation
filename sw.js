/* Ursa field PWA: pages are network first with a cached fallback; lab and arch code is cache first.
   Bump CACHE on EVERY deploy that changes a file listed below. Cached /lab/ and /arch/ .js and .css
   are never refreshed inside one CACHE version, so returning visitors keep the old code until it changes. */
'use strict';

const CACHE = 'ursa-field-v10';

/* All or nothing: if one of these fails, the install fails and the old worker keeps its old cache */
const REQUIRED_SHELL = [
  '/', '/tools.html', '/call/', '/ursa40/', '/assets/site.css',

  /* PLC workbench: page, styles and every module main.js pulls in */
  '/lab/', '/lab/css/lab.css',
  '/lab/js/main.js',
  '/lab/js/core/electrical.js', '/lab/js/core/ladder.js', '/lab/js/core/network.js',
  '/lab/js/core/share.js', '/lab/js/core/store.js', '/lab/js/core/tracks.js',
  '/lab/js/missions/missions.js',
  '/lab/js/ui/ladder-editor.js', '/lab/js/ui/network-view.js', '/lab/js/ui/plant-view.js',
  '/lab/js/ui/scenes-extra.js', '/lab/js/ui/trend-view.js',

  /* Data center architecture lab */
  '/arch/', '/arch/css/arch.css',
  '/arch/js/arch-ui.js', '/arch/js/arch-core.js'
];

/* Other spellings of the same pages, secondary pages and icons: a miss here must not block the install */
const OPTIONAL_ALIASES = [
  '/index.html', '/tools', '/call/index.html', '/ursa40/index.html', '/lab/index.html', '/arch/index.html',
  '/teams/index.html', '/partners.html',
  '/guides/', '/guides/index.html',
  '/guides/loto-vfd-dcbus/', '/guides/ieee43-420ma/', '/guides/dual-channel-safety/',
  '/guides/industrial-laser-marking/', '/guides/crah-airflow-failover/', '/guides/vfd-motor-reversal-and-output/',
  '/ursa40/summary/',
  '/about/', '/privacy/', '/changelog/', '/bench/', '/LICENSE',
  '/favicon.svg', '/manifest.webmanifest',
  '/assets/icon-192.png', '/assets/icon-512.png', '/assets/icon-maskable-512.png', '/assets/apple-touch-icon.png'
];

/* Folder pages: offline, send the slashless address to the slash form (query kept) so relative
   links such as ./css/ and ./js/ resolve */
const SLASH_ROUTES = [
  '/lab', '/arch', '/call', '/ursa40', '/ursa40/summary', '/teams',
  '/guides', '/guides/loto-vfd-dcbus', '/guides/ieee43-420ma', '/guides/dual-channel-safety',
  '/guides/industrial-laser-marking', '/guides/crah-airflow-failover', '/guides/vfd-motor-reversal-and-output',
  '/about', '/privacy', '/changelog', '/bench'
];

/* Short links, resolved here when the server cannot be reached */
const OFFLINE_REDIRECTS = {
  '/vfd': '/lab/?ex=m3_vfd60hz',
  '/estop': '/lab/?ex=m4_discrepancy',
  '/irtest': '/lab/?ex=m6_irtest',
  '/megger': '/lab/?ex=m6_irtest',
  '/sorter': '/lab/?ex=m12_sorter_quest',
  '/tank': '/lab/?ex=m8_pumptank',
  '/datacenter': '/arch/'
};

const LAB_CODE = /^\/(lab|arch|assets)\/.+\.(js|css)$/;

/* On a weak signal, stop waiting and use the cached copy (if there is one) after this long */
const SLOW_MS = 4000;

self.addEventListener('install', (event) => {
  const fresh = (url) => new Request(url, { cache: 'reload' });
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(REQUIRED_SHELL.map(fresh));
    await Promise.all(OPTIONAL_ALIASES.map((url) => cache.add(fresh(url)).catch(() => {})));
    await self.skipWaiting();
  })());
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
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode !== 'navigate' && LAB_CODE.test(url.pathname)) {
    event.respondWith(cacheFirst(event, req));
    return;
  }

  const network = fromNetwork(event, req);
  event.respondWith(respond(req, network));
});

/* no-cache: revalidate with the server so a new deploy is not hidden by the HTTP cache */
function fromNetwork(event, req) {
  const network = fetch(req, { cache: 'no-cache' });
  event.waitUntil(network.then((res) => store(req, res.clone())).catch(() => {}));
  return network;
}

/* No background refresh: updating files one by one would mix old and new modules */
async function cacheFirst(event, req) {
  return (await fromCache(req)) || fromNetwork(event, req);
}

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
  if (req.mode === 'navigate') {
    const url = new URL(req.url);
    if (SLASH_ROUTES.includes(url.pathname)) return redirect(url.pathname + '/' + url.search);
  }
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
    return req.mode === 'navigate' ? offlineRedirect(req) || offlinePage() : Response.error();
  } finally {
    clearTimeout(timer);
  }
}

function redirect(path) {
  return Response.redirect(self.location.origin + path, 302);
}

function offlineRedirect(req) {
  const path = new URL(req.url).pathname.replace(/\/$/, '');
  const call = path.match(/^\/call\/(megger|vfd|estop|crah|loop|motor|sealin|pnp|subnet|regen)$/);
  if (call) return redirect('/call/?id=' + call[1]);
  return Object.hasOwn(OFFLINE_REDIRECTS, path) ? redirect(OFFLINE_REDIRECTS[path]) : null;
}

function offlinePage() {
  const links = [
    ['/call/', 'Fault Calls'], ['/tools', 'Field Tools'], ['/ursa40/', 'The Ursa 40'],
    ['/lab/', 'PLC Workbench'], ['/arch/', 'Data Center Lab']
  ].map(([href, label]) => `<p><a style="color:#f59e0b" href="${href}">${label}</a></p>`).join('');
  return new Response(
    '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Offline | Ursa Systems</title></head>' +
    '<body style="background:#0b1018;color:#e5e7eb;font-family:sans-serif;padding:24px;line-height:1.6">' +
    '<h1>You are offline</h1><p>This page is not saved on this device. Try one of these:</p>' +
    links + '</body></html>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}
