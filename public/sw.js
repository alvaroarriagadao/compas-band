// v3: el cancionero (/cancionero) carga sin conexión.
// - /api, otros orígenes y peticiones Range (audio) nunca pasan por la caché.
// - /cancionero se sirve desde la caché y se actualiza por detrás: abre al instante aunque la señal sea mala.
// - El resto de las páginas va con red primero; si no hay red (o tarda demasiado) se usa la copia guardada.
const CACHE = 'compas-v3'
const OFFLINE_PAGES = ['/cancionero', '/']
const NAV_TIMEOUT = 4000

/** Guarda una página junto con todos los archivos que necesita (JS, CSS, fuentes). */
async function warmPage(path) {
  const cache = await caches.open(CACHE)
  const res = await fetch(path, { cache: 'no-store', credentials: 'same-origin' })
  if (!res.ok || res.redirected) return
  const html = await res.clone().text()
  const assets = new Set()
  for (const m of html.matchAll(/\/_next\/static\/[^"'\\\s<>)]+/g)) assets.add(m[0])
  await Promise.all([...assets].map(async url => {
    if (await cache.match(url)) return
    try { const r = await fetch(url); if (r.ok) await cache.put(url, r) } catch { /* se intentará la próxima vez */ }
  }))
  // La página se guarda al final: nunca queda una copia que apunte a archivos que no están.
  await cache.put(path, res)
}
const warmAll = () => Promise.all(OFFLINE_PAGES.map(p => warmPage(p).catch(() => {})))

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(c => c.add('/manifest.webmanifest')).catch(() => {})
      .then(warmAll).then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

// La app avisa cuando abre con conexión para refrescar las copias sin conexión.
self.addEventListener('message', e => {
  if (e.data && e.data.type === 'warm') e.waitUntil(warmAll())
})

const cached = (req, opts) => caches.match(req, { ignoreVary: true, ...opts })

async function cancioneroPage(e) {
  const hit = await cached('/cancionero')
  if (hit) { e.waitUntil(warmPage('/cancionero').catch(() => {})); return hit }
  try {
    const res = await fetch(e.request)
    e.waitUntil(warmPage('/cancionero').catch(() => {}))
    return res
  } catch {
    return (await cached('/')) || Response.error()
  }
}

async function page(req) {
  const fallback = () => cached(req, { ignoreSearch: true }).then(r => r || cached('/'))
  const network = fetch(req).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)) }
    return res
  })
  network.catch(() => {})
  const slow = new Promise(resolve => setTimeout(resolve, NAV_TIMEOUT, null))
  try {
    const first = await Promise.race([network, slow])
    if (first) return first
    return (await fallback()) || (await network)
  } catch {
    return (await fallback()) || Response.error()
  }
}

self.addEventListener('fetch', e => {
  const req = e.request
  const url = new URL(req.url)

  if (req.method !== 'GET') return
  if (url.origin !== self.location.origin) return      // Vercel Blob, Neon Auth, fuentes externas
  if (url.pathname.startsWith('/api/')) return          // sesión y datos: siempre red
  if (req.headers.has('range')) return                  // reproducción de audio
  if (url.searchParams.has('_rsc') || req.headers.has('rsc')) return   // datos de navegación de Next: cambian en cada versión

  if (req.mode === 'navigate') {
    e.respondWith(url.pathname === '/cancionero' ? cancioneroPage(e) : page(req))
    return
  }

  // Archivos con hash en el nombre (JS, CSS, fuentes): no cambian nunca, caché primero
  if (url.pathname.startsWith('/_next/static/')) {
    e.respondWith(
      cached(req).then(hit => hit || fetch(req).then(res => {
        if (res.ok && res.status === 200) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)) }
        return res
      }))
    )
    return
  }

  // Lo demás (iconos, imágenes): red primero, caché si no hay conexión
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok && res.status === 200) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)) }
      return res
    }).catch(() => cached(req).then(r => r || Response.error()))
  )
})

// ---------- avisos push ----------
// El servidor envía { title, body, url, tag }. Al tocar el aviso se abre esa pantalla de la app.
self.addEventListener('push', e => {
  let data = {}
  try { data = e.data ? e.data.json() : {} } catch { data = { body: e.data ? e.data.text() : '' } }
  e.waitUntil(self.registration.showNotification(data.title || 'Compás', {
    body: data.body || '',
    icon: '/icon-192',
    badge: '/icon-192',
    tag: data.tag || undefined,
    data: { url: data.url || '/' },
  }))
})

self.addEventListener('notificationclick', e => {
  e.notification.close()
  const target = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin)
  if (target.origin !== self.location.origin) return
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const c of all) {
      if ('focus' in c) {
        await c.focus()
        if ('navigate' in c && c.url !== target.href) await c.navigate(target.href).catch(() => {})
        return
      }
    }
    await self.clients.openWindow(target.href)
  })())
})
