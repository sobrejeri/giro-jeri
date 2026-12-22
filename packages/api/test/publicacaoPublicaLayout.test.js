// Página pública da publicação com cara de post do app (pedido do dono).
import test from 'node:test'
import assert from 'node:assert/strict'
import { renderPublicPost } from '../src/routes/publicSeo.js'
const post = { id: 'e1f8a928-b9cc-4baa-920a-3b29d86d7bb5', title: 'Post <b>', body: 'Texto', video_url: 'https://cdn.exemplo.test/v.mp4', location: 'Caiçara', created_at: '2026-12-02T10:00:00Z', updated_at: '2026-12-02T12:00:00Z' }

test('post do app: autor, mídia, texto, destino e botões de passeio/transfer', () => {
  const html = renderPublicPost(post, { name: 'Lagun', url: 'https://conteudo.turivabrasil.com/destinos/lagun/' })
  assert.match(html, /<div class="author"><span class="avatar" aria-hidden="true">T<\/span><div><strong>Turiva Brasil<\/strong><span>Caiçara<\/span>/)
  assert.match(html, /<a class="dest" href="https:\/\/conteudo\.turivabrasil\.com\/destinos\/lagun\/">/)
  assert.match(html, /class="btn primary" href="https:\/\/turivabrasil\.com\/passeios\/"/)
  assert.match(html, /aria-label="Voltar à Descubra a Vila"/)
  assert.ok(html.includes('Post &lt;b&gt;'))
  assert.doesNotMatch(html, /atualizado em/, 'mesmo dia: só a data de publicação')
  assert.match(html, /src="https:\/\/cdn\.exemplo\.test\/v\.mp4#t=0\.1"/, 'sem capa, o iPhone mostra o primeiro quadro')
  assert.doesNotMatch(html, /<script>(?!\{)/)
})
