import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const isProd  = process.env.NODE_ENV === 'production'
// Onde o site vive. Com domínio próprio, na raiz; sem ele, em /giro-jeri/ do
// github.io. UMA variável decide as duas coisas — a base dos assets e o CNAME
// publicado — porque separá-las permitiria subir um CNAME com os assets
// apontando para o caminho antigo, e a página abriria em branco.
const CUSTOM_DOMAIN = (process.env.CUSTOM_DOMAIN || '').trim()
const SITE_ROOT     = CUSTOM_DOMAIN ? '' : '/giro-jeri'
const buildId = String(Date.now())

// Origem ABSOLUTA do site publicado — usada nas meta tags Open Graph (og:url,
// og:image). O WhatsApp/Instagram/Facebook NÃO executam JS: leem o HTML estático
// e precisam de uma URL absoluta e pública para a imagem da prévia. Com domínio
// próprio é ele; sem ele, o caminho do github.io. Injetada no index.html no
// lugar de %SITE_ORIGIN%.
const SITE_ORIGIN = CUSTOM_DOMAIN ? `https://${CUSTOM_DOMAIN}` : 'https://sobrejeri.github.io/giro-jeri'

function injectOgOrigin() {
  return {
    name: 'inject-og-origin',
    transformIndexHtml(html) {
      return html.replaceAll('%SITE_ORIGIN%', SITE_ORIGIN)
    },
  }
}

// Visual da Lojinha com a cor da agência: cada laranja do CSS vira uma variável
// com ele mesmo de padrão. Fora da loja nada muda; dentro, loja/tema.js define
// as variáveis. Feito aqui para o CSS continuar com as cores do Turiva escritas.
const TONS = {
  '#e84303': 'escuro', '#ff6400': 'cor', '#fb5600': 'cor', '#ff6200': 'cor', '#ff6a00': 'cor', '#e65100': 'cor', '#e85400': 'cor',
  '#ff8d11': 'claro', '#ff8e11': 'claro', '#fff8f1': 'tinta', '#fff1e6': 'tinta', '#fff0dd': 'tinta2', '#ffe9d9': 'tinta2', '#ffe3c6': 'tinta2',
  '#ffd2aa': 'borda', '#ffc78f': 'borda',
}
const LUZES = { '255,177,48': 'brilho', '255,191,65': 'brilho', '248,102,22': 'sombra', '244,104,16': 'sombra', '255,101,0': 'sombra' }
function coresDaLoja() {
  return {
    name: 'cores-da-loja',
    enforce: 'pre',
    transform(css, id) {
      if (!id.split('?')[0].endsWith('ToursVisual2026.css')) return null
      return {
        code: css.replace(/#[0-9a-f]{6}\b/gi, (h) => (TONS[h.toLowerCase()] ? `var(--v-${TONS[h.toLowerCase()]},${h})` : h))
          .replace(/rgba\((\d+,\d+,\d+),/g, (m, c) => (LUZES[c] ? `rgba(var(--v-${LUZES[c]},${c}),` : m)),
        map: null,
      }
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
      // Give the private route a real HTML entrypoint. The router and API
      // still require login; this only avoids a 404 + sessionStorage redirect
      // for new tabs, in-app browsers, and links opened on a phone.
      const pilot = join(opts.dir, 'estacionamento', 'piloto-cartao')
      mkdirSync(pilot, { recursive: true })
      copyFileSync(join(opts.dir, 'index.html'), join(pilot, 'index.html'))
      const privatePix = join(opts.dir, 'piloto-pix')
      mkdirSync(privatePix, { recursive: true })
      copyFileSync(join(opts.dir, 'index.html'), join(privatePix, 'index.html'))
      const transferPilot = join(opts.dir, 'piloto-transfer-pix')
      mkdirSync(transferPilot, { recursive: true })
      copyFileSync(join(opts.dir, 'index.html'), join(transferPilot, 'index.html'))
    },
  }
}

export default defineConfig({
  plugins: [coresDaLoja(), react(), emitVersionJson(), injectOgOrigin()],
  define:  { __BUILD_ID__: JSON.stringify(buildId) },
  base: isProd ? `${SITE_ROOT}/` : '/',
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
})
