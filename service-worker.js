/* Service worker – offline-first dla GitHub Pages (https://<user>.github.io/<repo>/).
 * Wszystkie ścieżki są względne wobec zakresu rejestracji (self.registration.scope),
 * więc ten sam plik działa pod /<repo-name>/, w domenie własnej i lokalnie.
 * Przy każdej zmianie plików aplikacji podbij VERSION (workflow robi to automatycznie).
 */
const VERSION = 'v1.0.0';
const CACHE = `sedziowanie-${VERSION}`;

const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/app.css',
  './js/app.js',
  './js/db.js',
  './js/store.js',
  './js/model.js',
  './js/ui.js',
  './js/pwa.js',
  './js/sync.js',
  './js/importer.js',
  './js/exporter.js',
  './js/report.js',
  './js/demo.js',
  './js/xlsx-loader.js',
  './js/teams.js',
  './js/teamMatch.js',
  './js/views/teams.js',
  './js/views/matches.js',
  './js/views/matchForm.js',
  './js/views/settlements.js',
  './js/views/summaries.js',
  './js/views/data.js',
  './js/views/settings.js',
  './vendor/xlsx.core.min.js',
  './vendor/leaflet/leaflet.js',
  './vendor/leaflet/leaflet.css',
  './data/mecze.json',
  './data/senior_teams.json',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-192.png',
  './icons/maskable-512.png',
  './icons/shortcut-add.png',
  './icons/shortcut-settle.png',
  './icons/shortcut-summary.png',
  './icons/shortcut-map.png',
];

const scoped = path => new URL(path, self.registration.scope).href;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // cache: 'reload' omija cache HTTP GitHub Pages (max-age=600), żeby nie zapisać starej wersji.
    await cache.addAll(ASSETS.map(p => new Request(scoped(p), { cache: 'reload' })));
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('sedziowanie-') && k !== CACHE).map(k => caches.delete(k)));
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!url.href.startsWith(self.registration.scope)) return;

  // Nawigacje (SPA z routingiem w #hash): sieć z limitem czasu → index.html z cache.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const preload = await event.preloadResponse;
        const net = preload || await timeout(fetch(req), 3500);
        if (net && net.ok) {
          cache.put(scoped('./index.html'), net.clone());
          return net;
        }
        throw new Error('bad response');
      } catch {
        return (await cache.match(scoped('./index.html'))) || (await cache.match(scoped('./'))) || Response.error();
      }
    })());
    return;
  }

  // Zasoby statyczne: cache-first + odświeżenie w tle (stale-while-revalidate).
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    const network = fetch(req).then(res => {
      if (res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    }).catch(() => null);
    if (cached) { event.waitUntil(network); return cached; }
    return (await network) || new Response('Offline', { status: 503, statusText: 'Offline' });
  })());
});

function timeout(promise, ms) {
  return Promise.race([promise, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}
