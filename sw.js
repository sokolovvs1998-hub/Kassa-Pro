// Kassa Pro: cache only this application's own resources.
const CACHE = 'kassa-pro-cache-v3-26-reconcile1';
const ROOT = new URL('./', self.location.href);
const HOME = new URL('index.html', ROOT).href;
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll([ROOT.href, HOME, new URL('src/finance/core.js', ROOT).href, new URL('src/finance/sqlite-storage.js', ROOT).href, new URL('manifest.json', ROOT).href, new URL('icon.svg', ROOT).href, new URL('src/finance/receipt.js',ROOT).href,new URL('src/finance/scan-ui.js',ROOT).href])).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('kassa-pro-cache-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== ROOT.origin || !url.pathname.startsWith(ROOT.pathname)) return;
  e.respondWith(fetch(e.request).then(async response => {
    if (response.ok && response.type === 'basic') {
      const c = await caches.open(CACHE);
      await c.put(e.request, response.clone()).catch(() => {});
    }
    return response;
  }).catch(async () => {
    const c = await caches.open(CACHE);
    return (await c.match(e.request)) || (e.request.mode === 'navigate' ? await c.match(HOME) : null) || Response.error();
  }));
});
