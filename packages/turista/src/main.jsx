import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import ErroNaTela from './components/ErroNaTela'
import { ReactQueryDevtools } from '@tanstack/react-query-devtools'
import App from './App'
import AppDaLoja from './loja/AppDaLoja'
import { lojaAtual, raizDoApp } from './lib/lojaAtual'
import UpdatePrompt from './components/UpdatePrompt'
import VoltaAoTopo from './components/VoltaAoTopo'
import { AuthProvider } from './contexts/AuthContext'
import { RegionProvider } from './contexts/RegionContext'
import { FavoritesProvider } from './contexts/FavoritesContext'
import { CartProvider } from './contexts/CartContext'
import { api } from './lib/api'
import { queryClient } from './lib/queryClient'
import { restaurarLinkDireto, tirarBarraDoFim } from './lib/linkDireto'
import './i18n/index.js'
import './index.css'

restaurarLinkDireto()
tirarBarraDoFim()

// O endereço decide: /loja/<@>/… é a loja da agência, o resto é o Turiva.
const loja = lojaAtual()
if (!loja) {
  // Mostrar o documento empresarial durante a splash sem atrasar a navegação.
  queryClient.fetchQuery({queryKey:['public-settings'],queryFn:api.getPublicSettings,staleTime:5*60_000})
    .then((dados)=>{
      const cnpj=/^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/.test(dados?.turiva_public_cnpj||'')?dados.turiva_public_cnpj:null
      try { if(cnpj)localStorage.setItem('turiva_public_cnpj',cnpj);else localStorage.removeItem('turiva_public_cnpj') } catch {}
      const el=document.getElementById('splash-cnpj')
      if(el){el.textContent=cnpj?'CNPJ: '+cnpj:'';el.hidden=!cnpj}
    }).catch(()=>{})
}
// "Voltar" do navegador que cruza de uma loja para outra (ou para o Turiva)
// troca só o endereço, sem recarregar: aqui recarregamos no app certo.
window.addEventListener('popstate', () => { if (lojaAtual() !== loja) window.location.reload() })

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {/* Barreira por FORA de tudo: erro em qualquer provider ou tela vira uma
        tela com explicação e botão, nunca mais tela branca. */}
    <ErroNaTela>
    <QueryClientProvider client={queryClient}>
      {/* sem a barra do fim: com ela, /loja/<@> não casa com a própria raiz */}
      <BrowserRouter basename={raizDoApp().replace(/(.)\/$/, '$1')}>
        <VoltaAoTopo />
        <RegionProvider>
          <AuthProvider>
            <FavoritesProvider>
              <CartProvider>
                {loja ? <AppDaLoja /> : <App />}
                <UpdatePrompt />
              </CartProvider>
            </FavoritesProvider>
          </AuthProvider>
        </RegionProvider>
      </BrowserRouter>
      <ReactQueryDevtools initialIsOpen={false} />
    </QueryClientProvider>
    </ErroNaTela>
  </React.StrictMode>
)

// Esconde a splash quando o app pintou o primeiro quadro (respeitando o
// tempo mínimo definido no index.html). Dois rAFs = app já visível por baixo.
requestAnimationFrame(() =>
  requestAnimationFrame(() => window.__hideSplash && window.__hideSplash())
)

// PWA: registra o service worker (instalável + offline básico + push)
//
// Auto-atualização: o SW novo já faz skipWaiting()+clients.claim(), então ao
// publicar um deploy ele assume o controle e dispara `controllerchange`. Aqui
// recarregamos a página UMA vez nesse momento — assim o app pega o bundle novo
// sozinho, sem depender de o usuário fechar e reabrir. Guardamos contra o
// disparo da PRIMEIRA instalação (quando ainda não havia controller) para não
// recarregar à toa no primeiro acesso.
if ('serviceWorker' in navigator) {
  let recarregando = false
  let tinhaControle = !!navigator.serviceWorker.controller
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!tinhaControle) { tinhaControle = true; return } // 1ª instalação: não recarrega
    if (recarregando) return
    recarregando = true
    window.location.reload()
  })
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js')
      .then((reg) => {
        reg.update?.()
        // Ao voltar para o app, checa se há versão nova.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update?.()
        })
      })
      .catch(() => {})
  })
}

// PWA: captura o evento de instalação (Android) cedo, para o botão usar depois
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  window.deferredInstallPrompt = e
})
