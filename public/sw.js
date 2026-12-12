const CACHE = 'dropchart-v1'

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('message', (event) => {
  const urls = event.data && event.data.cache
  if (!Array.isArray(urls)) return
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      Promise.all(urls.map((url) => cache.match(url, { ignoreVary: true }).then((hit) => hit || cache.add(url).catch(() => undefined)))),
    ),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(request, { ignoreSearch: request.mode === 'navigate', ignoreVary: true })
      const fresh = fetch(request)
        .then((response) => {
          if (response.ok && response.status === 200) cache.put(request, response.clone())
          return response
        })
        .catch(() => cached)
      if (request.mode === 'navigate') return (await fresh) || Response.error()
      return cached || (await fresh) || Response.error()
    }),
  )
})
