/* Turiva — Service Worker (PWA offline + Web Push) */

// Suba a versão para invalidar os caches antigos num deploy.
//
// v4: a mudança para domínio próprio trocou a base dos assets de /giro-jeri/
// para a raiz. Quem abriu turivabrasil.com antes disso ficou com um shell
// apontando para caminhos que não existem mais — tela branca e 404 no console.
// Mudar a versão renomeia os caches, e o `activate` apaga os que sobraram.
//
// v5: purga os caches antigos após o redesenho do carrinho (chips que abrem
// direto o seletor). Sem o bump, aparelhos que já tinham o shell antigo podiam
// seguir servindo o bundle anterior até uma navegação nova.
//
// v6: diretório de estabelecimentos 100% Google. Junto veio a auto-atualização
// no main.jsx (recarrega ao trocar de controller), então a partir daqui novos
// deploys aplicam sozinhos, sem o usuário precisar fechar e reabrir o app.
// v8: passa a cachear no aparelho as imagens do Supabase Storage (fotos de
// passeios, stories, estabelecimentos, avatares). Antes toda revisita baixava
// tudo de novo do Supabase — o "cached egress" que estourou a cota. Agora a
// revisita serve do cache do aparelho, sem tocar no Supabase.
// v9: clique na notificação passa a navegar o app por postMessage (no PWA/iOS
// standalone o client.navigate não trocava a tela — abria sempre na Lojinha).
const VERSION      = 'v10'
const SHELL_CACHE  = `turiva-shell-${VERSION}`
const ASSET_CACHE  = `turiva-assets-${VERSION}`
// Cache de imagens SEM versão: sobrevive aos deploys (não readianta baixar
// tudo a cada atualização do app). As URLs são únicas ou levam ?v=timestamp,
// então trocar uma imagem troca a URL — não há risco de servir a antiga.
const IMG_CACHE    = 'turiva-img'
const KEEP         = [SHELL_CACHE, ASSET_CACHE, IMG_CACHE]

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Remove caches de versões anteriores para não acumular lixo no aparelho.
    const names = await caches.keys()
    await Promise.all(names.map((n) => ((!KEEP.includes(n) && ['turiva-shell-', 'turiva-assets-'].some((p) => n.startsWith(p))) ? caches.delete(n) : null)))
    await self.clients.claim()
  })())
})

// Só cuidamos de GET da própria origem. Chamadas à API (outro domínio) e
// qualquer POST/PATCH passam direto — dado de reserva/pagamento nunca é
// servido de cache.
function isCacheableAsset(url, req) {
  if (url.origin !== self.location.origin) return false
  if (url.pathname.endsWith('/sw.js')) return false
  if (['script', 'style', 'image', 'font'].includes(req.destination)) return true
  // Assets com hash do Vite (index-AbC123.js) e o manifesto do PWA.
  return /\/assets\/|\.(?:js|css|woff2?|png|jpe?g|svg|webp|ico|webmanifest)$/i.test(url.pathname)
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return

  const url = new URL(req.url)
  const relativa = url.pathname.slice(new URL(self.registration.scope).pathname.length)
  if (url.origin === self.location.origin && /^(operador|admin|agencia|vendas|motorista)(\/|$)/.test(relativa)) return

  // ── Imagens do Supabase Storage (outra origem): cache-first e longo ──
  // As URLs são imutáveis na prática (únicas ou com ?v=timestamp), então servir
  // do cache do aparelho sem revalidar é seguro e corta o egress do Supabase
  // (a cota de "cached egress") em toda revisita. Só imagens — vídeo não, para
  // não encher o armazenamento do aparelho.
  if (req.destination === 'image' && /\/storage\/v1\/object\/public\//.test(url.pathname)) {
    event.respondWith((async () => {
      const cache  = await caches.open(IMG_CACHE)
      const cached = await cache.match(req)
      if (cached) return cached
      try {
        const res = await fetch(req)
        if (res && res.ok) cache.put(req, res.clone()).catch(() => {})
        return res
      } catch (_) {
        return cached || Response.error()
      }
    })())
    return
  }

  // ── HTML (navegação): rede primeiro, cache como rede de segurança ──
  // Online sempre pega a versão nova; offline abre a última que funcionou.
  // Painel e Admin moram em pastas deste mesmo domínio e têm o próprio app: a
  // página deles não pode virar a cópia sem internet do site.
  if (req.mode === 'navigate' && /^\/(?:operador|admin)(?:\/|$)/.test(url.pathname)) return
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        // `cache: 'no-store'` é o ponto decisivo: sem ele o Safari podia
        // devolver o index.html da própria cache HTTP, ainda apontando para os
        // bundles antigos — e um recarregar não trazia o deploy novo. Em PWA
        // instalado isso deixa o app preso numa versão quebrada.
        const res = await fetch(req, { cache: 'no-store' })
        // Só guarda página que abriu: o 404 (link direto) apenas redireciona e,
        // guardado como cópia, deixaria o app em círculo sem internet.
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

  // ── Assets (JS/CSS/imagens/fontes): cache primeiro ──
  // É o que faltava: sem isso o app não abre offline (o React nem carrega) e
  // a logo da splash vira ícone de imagem quebrada.
  if (isCacheableAsset(url, req)) {
    event.respondWith((async () => {
      const cache  = await caches.open(ASSET_CACHE)
      const cached = await cache.match(req)
      if (cached) {
        // Devolve na hora e atualiza em segundo plano (stale-while-revalidate).
        fetch(req).then((res) => {
          if (res && res.ok) cache.put(req, res.clone())
        }).catch(() => {})
        return cached
      }
      try {
        const res = await fetch(req)
        if (res && res.ok) cache.put(req, res.clone()).catch(() => {})
        return res
      } catch (_) {
        // Sem rede e sem cache: falha silenciosa (o app trata a ausência).
        return Response.error()
      }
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
  const title = data.title || 'Turiva'
  // Destino do clique: url explícita (ex.: post/promoção) tem prioridade; senão
  // vai para a reserva, ou para a lista.
  const path  = data.bookingId ? ('minhas-reservas/' + data.bookingId) : 'minhas-reservas'
  const url   = data.url ? (self.registration.scope + String(data.url).replace(/^\//, '')) : (self.registration.scope + path)
  const options = {
    body:    data.body || '',
    tag:     data.templateKey || 'turiva',
    data:    { url },
    vibrate: [80, 40, 80],
  }
  // Prévia grande da imagem (estilo Instagram) — Android/Chrome mostram; iOS
  // ignora sem quebrar. `image` é a foto grande; deixa o ícone/badge padrão.
  if (data.image) options.image = data.image
  event.waitUntil(Promise.all([
    self.registration.showNotification(title, options),
    atualizarSelo(data.badge),
  ]))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || self.registration.scope
  // Caminho relativo para o router do app (SPA). No PWA, sobretudo iOS
  // standalone, `client.navigate()` não muda a janela já aberta — ela só
  // ganha foco e fica na tela atual (Lojinha). Então, além de tentar navegar,
  // mandamos o caminho por postMessage e o app navega pelo próprio router.
  let path = '/'
  try {
    const u = new URL(url)
    path = u.pathname + u.search + u.hash
  } catch (_) {}
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(self.registration.scope)) {
          if ('navigate' in c) { try { c.navigate(url) } catch (_) {} }
          try { c.postMessage({ type: 'navigate', path }) } catch (_) {}
          if ('focus' in c) return c.focus()
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(url)
    }),
  )
})
