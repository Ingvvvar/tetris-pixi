// Minimal offline service worker (phase 8 task 3). Runtime cache-first for
// same-origin GETs, so after the first online load the app shell + hashed
// build assets are served from cache — the game works offline and Chrome sees
// an offline-capable navigation (its installability criterion historically
// wants a SW with a fetch handler). Deliberately tiny: no precache manifest
// (asset hashes change per build), cache is filled on demand and revalidated
// in the background (stale-while-revalidate).

const CACHE = 'tetris-v1'

self.addEventListener('install', () => {
  // Take over as soon as installed; the fetch handler fills the cache lazily.
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  if (new URL(request.url).origin !== self.location.origin) return
  event.respondWith(
    caches.open(CACHE).then((cache) =>
      cache.match(request).then((cached) => {
        const network = fetch(request)
          .then((response) => {
            if (response && response.status === 200 && response.type === 'basic') {
              cache.put(request, response.clone())
            }
            return response
          })
          .catch(() => cached)
        // Cache-first for speed/offline; the network copy refreshes the cache.
        return cached || network
      }),
    ),
  )
})
