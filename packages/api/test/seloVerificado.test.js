// Selo de verificação junto do @: azul nas agências, dourado nas contas da
// Turiva (admin), nada no cliente. O tipo da conta precisa vir do servidor nos
// comentários e avaliações, senão a tela não sabe qual selo mostrar.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { comCadastro, secoesDoPerfil } from '../../turista/src/lib/perfilOperador.js'

const ler = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8')

test('selo: operador é azul, admin é dourado e cliente fica sem', () => {
  const s = ler('turista/src/components/VerifiedBadge.jsx')
  assert.match(s, /userType === 'operator' \? 'agencia' : userType === 'admin' \? 'admin' : null/)
  assert.match(s, /tipo !== 'agencia' && tipo !== 'admin'\) return null/)
})

test('comentários e avaliações informam o tipo da conta', () => {
  const feed = ler('api/src/routes/feed.js'), est = ler('api/src/routes/establishments.js')
  assert.equal(feed.match(/users\(full_name, username, profile_photo_url, user_type\)/g)?.length, 2)
  assert.equal(est.match(/users\(full_name, profile_photo_url, user_type\)/g)?.length, 2)
})

test('todo selo diz de quem é (sem tipo, não aparece)', () => {
  const pastas = ['turista/src', 'operador/src', 'admin/src']
  const andar = (d) => fs.readdirSync(new URL('../../' + d, import.meta.url), { withFileTypes: true })
    .flatMap((f) => (f.isDirectory() ? andar(d + '/' + f.name) : f.name.endsWith('.jsx') ? [d + '/' + f.name] : []))
  for (const f of pastas.flatMap(andar)) for (const uso of ler(f).match(/<VerifiedBadge\b[^>]*>/g) || []) assert.match(uso, /\btipo=/, `${f}: ${uso}`)
})

test('perfil público da agência devolve o @', () => {
  const s = ler('api/src/routes/operator.js'), i = s.indexOf("router.get('/:id/public'")
  assert.match(s.slice(i, i + 9000), /username:\s+data\.username \|\| null/)
})

test('perfil da agência usa o cadastro completo do passeio (modo, preço, cotação)', () => {
  const [a, b] = comCadastro(
    [{ id: 'v', name: 'Voo', featured: true }, { id: 'x', name: 'Fora da lista', featured: false }],
    [{ id: 'v', name: 'Voo', is_shared_enabled: true, is_private_enabled: false, shared_price_per_person: 500 }],
  )
  assert.deepEqual([a.completo, a.featured, a.is_shared_enabled, a.is_private_enabled], [true, true, true, false])
  assert.deepEqual([b.completo, b.name], [false, 'Fora da lista'])
})

test('perfil da agência: destaques, os dela e um carrossel por categoria, sem repetir', () => {
  const cat = (id, name, sort_order) => ({ id, name, sort_order })
  const s = secoesDoPerfil([
    { id: 1, featured: true, categories: cat('t', 'Tradicionais', 2) }, { id: 2, own: true, categories: cat('t', 'Tradicionais', 2) },
    { id: 3, categories: cat('t', 'Tradicionais', 2) }, { id: 4, categories: cat('v', 'Voos', 1) }, { id: 5 },
  ], 'Agência Exemplo')
  assert.deepEqual(s.map((x) => [x.titulo, x.itens.map((i) => i.id)]), [
    ['Destaques', [1]], ['Só com Agência Exemplo', [2]], ['Voos', [4]], ['Tradicionais', [3]], ['Outros passeios', [5]],
  ])
})
