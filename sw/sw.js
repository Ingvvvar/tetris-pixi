/**
 * Tetris service worker — offline play AND a working update path.
 *
 * NOT in public/: this file is a TEMPLATE. The `tetris-service-worker` plugin in
 * vite.config.ts emits the real dist/sw.js, substituting two placeholders (the
 * literal tokens are spelled out only in the two `const` lines below, so the
 * substitution cannot accidentally land in prose):
 *   BUILD_ID  — a hash of every byte this release ships;
 *   PRECACHE  — the exact list of URLs that make up this release.
 *
 * Why (pre-release audit finding B1). The previous worker was byte-identical
 * between releases, so the browser never saw a new worker: `install`/`activate`
 * never re-ran, the hard-coded `tetris-v1` cache was never purged, and every
 * request — including the navigation — was served cache-first from it. A
 * returning player could stay on an old build indefinitely, and an installed PWA
 * could end up with a NEW index.html next to MISSING new chunks, which booted to
 * an empty #root offline. Four things fix that, and all four are load-bearing:
 *
 *   1. the build id lands in THIS FILE's bytes, so a release makes the browser
 *      see a genuinely new worker and run install/activate again;
 *   2. install precaches the whole release ATOMICALLY (addAll), so the cache can
 *      never hold a half-update;
 *   3. the cache name carries the build id, so activate's purge finally deletes
 *      something;
 *   4. navigations are network-first, so a fresh index.html (and therefore the
 *      matching asset hashes) arrives on the very first online visit.
 */

const BUILD_ID = '__BUILD_ID__'
const CACHE = `tetris-${BUILD_ID}`
const PRECACHE = __PRECACHE__

// sw.js is served from the app root (…/tetris-pixi/sw.js), so './' resolves to
// the deploy base without the build having to inject it separately.
const SCOPE_PATH = new URL('./', self.location.href).pathname
const SHELL = `${SCOPE_PATH}index.html`
/** Vite puts a content hash in every filename under assets/ — those are immutable. */
const IMMUTABLE_PREFIX = `${SCOPE_PATH}assets/`

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // Atomic: either the WHOLE release lands in this cache or install fails and
      // the previous worker keeps serving. This is what stops a half-updated
      // cache (new HTML + missing new chunks) from booting to a blank page.
      // `cache: 'reload'` keeps the HTTP cache from handing us stale copies.
      .then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      // Now genuinely reachable: CACHE changes every release, so every older
      // build's cache is deleted here instead of accumulating forever.
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

/** A real, honest response — never `undefined`, which respondWith turns into an opaque error. */
function offlineShellFallback() {
  return new Response(
    '<!doctype html><meta charset="utf-8"><title>Tetris — offline</title>' +
      '<body style="margin:0;height:100vh;display:grid;place-items:center;background:#0a0a12;' +
      'color:#66e6ff;font:16px/1.6 system-ui,sans-serif;text-align:center">' +
      '<p>Offline.<br>Open the game once while online to install it for offline play.</p>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  )
}

async function cachePut(cache, request, response) {
  if (response.ok && response.type === 'basic') await cache.put(request, response.clone())
}

/**
 * Navigations: network-first. The cached shell is only a fallback, so a new
 * release is picked up on the FIRST online visit rather than the second (or
 * never). `cache: 'reload'` bypasses the HTTP cache — GitHub Pages serves HTML
 * with a short max-age, and without this the worker would happily re-cache the
 * OLD html for the whole freshness window.
 */
async function navigationNetworkFirst(request) {
  const cache = await caches.open(CACHE)
  try {
    const response = await fetch(request.url, { cache: 'reload', credentials: 'same-origin' })
    await cachePut(cache, request, response)
    return response
  } catch {
    const cached =
      (await cache.match(request, { ignoreSearch: true })) ?? (await cache.match(SHELL))
    return cached ?? offlineShellFallback()
  }
}

/**
 * Everything else: cache-first. Safe because assets/ filenames carry a content
 * hash, and because install precached exactly this release's set.
 */
async function assetCacheFirst(event) {
  const cache = await caches.open(CACHE)
  const cached = await cache.match(event.request)
  if (cached) {
    // Hashed assets can never change under a fixed URL, so revalidating them
    // would be pure waste. Anything else (manifest, icons, favicon) is refreshed
    // in the background — held open by waitUntil, because the browser is free to
    // kill the worker the instant respondWith settles, which would silently drop
    // the write.
    if (!event.request.url.startsWith(new URL(IMMUTABLE_PREFIX, self.location.origin).href)) {
      event.waitUntil(
        fetch(event.request)
          .then((response) => cachePut(cache, event.request, response))
          .catch(() => {}),
      )
    }
    return cached
  }
  try {
    const response = await fetch(event.request)
    await cachePut(cache, event.request, response)
    return response
  } catch {
    return Response.error() // explicit network error, never undefined
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  if (new URL(request.url).origin !== self.location.origin) return
  event.respondWith(
    request.mode === 'navigate' ? navigationNetworkFirst(request) : assetCacheFirst(event),
  )
})
