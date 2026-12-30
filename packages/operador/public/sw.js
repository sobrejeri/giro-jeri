/* Turiva Operador — Service Worker (PWA + Web Push)
   v2: adiciona estratégia de rede. Antes o SW era só push, então o iOS podia
   servir um index.html antigo apontando para um CSS que mudou de hash — o app
   abria SEM ESTILO. Agora HTML é rede-primeiro (sempre pega o deploy novo) e os
   assets são cache-primeiro (abre offline). Junto com a auto-atualização no
   main.jsx, novos deploys aplicam sozinhos. */
const VERSION = 'op-v4'
const PASTA = new URL(self.registration.scope).pathname.split('/').filter(Boolean).at(-1) || 'operador'
const PREFIXO = `turiva-pwa-${PASTA}-`
const SHELL_CACHE = `${PREFIXO}shell-${VERSION}`
const ASSET_CACHE = `${PREFIXO}assets-${VERSION}`
const KEEP        = [SHELL_CACHE, ASSET_CACHE]

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names.map((n) => ((!KEEP.includes(n) && (n.startsWith(PREFIXO) || (PASTA === 'operador' && /^turiva-op-(shell|assets)-/.test(n)))) ? caches.delete(n) : null)))
    await self.clients.claim()
  })())
})

function isCacheableAsset(url, req) {
  if (url.origin !== self.location.origin) return false
  if (url.pathname.endsWith('/sw.js')) return false
  if (['script', 'style', 'image', 'font'].includes(req.destination)) return true
  return /\/assets\/|\.(?:js|css|woff2?|png|jpe?g|svg|webp|ico|webmanifest)$/i.test(url.pathname)
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)

  // HTML (navegação): rede primeiro (no-store), cache como rede de segurança.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const res = await fetch(req, { cache: 'no-store' })
        if (res.ok) {
          const copy = res.clone()
          caches.open(SHELL_CACHE).then((c) => c.put('shell', copy)).catch(() => {})
        }
        return res
      } catch (_) {
        const cached = await caches.open(SHELL_CACHE).then((c) => c.match('shell'))
        return cached || Response.error()
      }
    })())
    return
  }

  // Assets: cache primeiro, atualiza em segundo plano.
  if (isCacheableAsset(url, req)) {
    event.respondWith((async () => {
      const cache  = await caches.open(ASSET_CACHE)
      const cached = await cache.match(req)
      if (cached) {
        fetch(req).then((res) => { if (res && res.ok) cache.put(req, res.clone()) }).catch(() => {})
        return cached
      }
      try {
        const res = await fetch(req)
        if (res && res.ok) cache.put(req, res.clone()).catch(() => {})
        return res
      } catch (_) { return Response.error() }
    })())
  }
})

// Número no ícone do app (Badging API): o servidor manda no push quantas
// notificações estão sem ler — o mesmo número do sininho. iPhone (iOS 16.4+,
// app na Tela de Início) e Chrome/Edge no computador mostram; onde não há
// suporte, não faz nada. Com o app aberto, quem mantém o número é o próprio app.
function atualizarSelo(n) {
  try {
    const nav = self.navigator
    if (typeof n !== 'number' || !nav || !('setAppBadge' in nav)) return Promise.resolve()
    return (n > 0 ? nav.setAppBadge(n) : nav.clearAppBadge()).catch(() => {})
  } catch (_) { return Promise.resolve() }
}

self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch (_) {}
  const title = data.title || 'Giro Jeri'
  // A cotação não tem bookingId; o servidor informa a referência sem usar a FK de reserva.
  const filaId = data.templateKey === 'fila_chamada' && typeof data.url === 'string' && data.url.startsWith('reservas?')
    ? new URLSearchParams(data.url.slice('reservas?'.length)).get('pedido') : null
  const pedido = filaId || (['new_booking', 'payment_received', 'fila_chamada'].includes(data.templateKey) ? data.bookingId : null)
  const options = {
    body:    data.body || '',
    tag:     data.templateKey || 'giro-jeri',
    // Pedido novo ou pagamento: abre a própria reserva, como o link do WhatsApp.
    data:    { url: self.registration.scope + 'reservas' + (pedido ? '?pedido=' + encodeURIComponent(pedido) : '') },
    vibrate: [80, 40, 80],
  }
  event.waitUntil(Promise.all([
    self.registration.showNotification(title, options),
    atualizarSelo(data.badge),
  ]))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || self.registration.scope
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (list) => {
      for (const c of list) {
        if (c.url.startsWith(self.registration.scope)) {
          if ('navigate' in c) { try { await c.navigate(url) } catch (_) { continue } }
          if ('focus' in c) return c.focus()
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(url)
    }),
  )
})
