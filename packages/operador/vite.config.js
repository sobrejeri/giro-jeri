import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { writeFileSync, cpSync } from 'node:fs'
import { join } from 'node:path'
import { PERFIS_PWA } from './src/lib/pwaPerfil.js'

const isProd  = process.env.NODE_ENV === 'production'
// Onde o site vive. Com domínio próprio, na raiz; sem ele, em /giro-jeri/ do
// github.io. UMA variável decide as duas coisas — a base dos assets e o CNAME
// publicado — porque separá-las permitiria subir um CNAME com os assets
// apontando para o caminho antigo, e a página abriria em branco.
const CUSTOM_DOMAIN = (process.env.CUSTOM_DOMAIN || '').trim()
const SITE_ROOT     = CUSTOM_DOMAIN ? '' : '/giro-jeri'
const buildId = String(Date.now())
const perfil = process.env.VITE_TURIVA_PWA || ''
if (perfil && !Object.hasOwn(PERFIS_PWA, perfil)) throw new Error('Perfil PWA inválido')
const identidade = PERFIS_PWA[perfil]
const pasta = perfil || 'operador'
const base = isProd ? `${SITE_ROOT}/${pasta}/` : '/'

// Um único código, quatro saídas do painel. Cada instalação tem seu manifesto,
// caminho, ícone e worker; o build antigo continua disponível em /operador/.
function identidadeDoPwa() {
  return {
    name: 'identidade-pwa',
    transformIndexHtml(html) {
      if (!identidade) return html
      return html.replace(/href="(manifest\.webmanifest|icons\/[^"]+)"/g, (_, ref) => `href="${base}${ref}"`)
        .replace('content="Turiva Op"', `content="${identidade.curto}"`)
        .replace('<title>Turiva — Painel Operacional</title>', `<title>${identidade.nome}</title>`)
    },
    writeBundle(opts) {
      if (!identidade) return
      const manifest = { id: base, name: identidade.nome, short_name: identidade.curto, description: identidade.descricao, lang: 'pt-BR', start_url: base, scope: base, display: 'standalone', orientation: 'portrait', background_color: '#ffffff', theme_color: '#FF6A00', icons: [
        { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ] }
      writeFileSync(join(opts.dir, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2))
      cpSync(join('pwa-icons', perfil), join(opts.dir, 'icons'), { recursive: true })
      // Deep links locais, inclusive durante preview, não podem desviar de perfil.
      writeFileSync(join(opts.dir, '404.html'), `<!doctype html><meta charset="utf-8"><title>${identidade.nome}</title><script>sessionStorage.setItem('spa_redirect',location.pathname+location.search+location.hash);location.replace(${JSON.stringify(base)});</script>`)
    },
  }
}

// Emite dist/version.json no build — usado pelo app para detectar nova
// versão em produção e oferecer ao usuário recarregar.
function emitVersionJson() {
  return {
    name: 'emit-version-json',
    apply: 'build',
    writeBundle(opts) {
      writeFileSync(join(opts.dir, 'version.json'), JSON.stringify({ buildId }))
    },
  }
}

export default defineConfig({
  plugins: [react(), emitVersionJson(), identidadeDoPwa()],
  define:  { __BUILD_ID__: JSON.stringify(buildId) },
  base,
  build: { outDir: perfil ? `dist-${perfil}` : 'dist' },
  server: {
    port: 5174,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
})
