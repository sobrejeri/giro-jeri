// Mensalidade da agência: contador, bloqueio e o que continua funcionando.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
const { situacao, lembrete, somarDias, hojeFortaleza } = await import('../src/lib/mensalidade.js')
const { agenciaBloqueada, esquecer, lembrarVencimentos, semBloqueadas } = await import('../src/services/mensalidade.js')
const { contador, linkZap } = await import('../../operador/src/lib/mensalidade.js')
const { requireOperator } = await import('../src/middleware/auth.js')
const { supabase } = await import('../src/supabase.js')
const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')
const H = '2027-01-10'

test('contador: 30 dias, vence hoje ainda trabalha, bloqueia no dia seguinte', () => {
  assert.equal(contador(situacao({ plano: 'mensal', vence_em: '2027-02-09' }, H)).texto, 'Faltam 30 dias para vencer sua mensalidade')
  assert.equal(contador(situacao({ plano: 'teste', vence_em: '2027-01-11' }, H)).texto, 'Falta 1 dia para vencer seu período de teste')
  const hoje = situacao({ plano: 'mensal', vence_em: H }, H); assert.equal(hoje.bloqueada, false); assert.equal(contador(hoje).texto, 'Vence hoje sua mensalidade')
  assert.equal(situacao({ plano: 'mensal', vence_em: '2027-01-09' }, H).bloqueada, true)
  assert.equal(somarDias('2027-12-31', 1), '2028-01-01')
  assert.equal(hojeFortaleza(Date.parse('2027-01-11T02:59:00Z')), H, 'ainda é dia 10 em Fortaleza')
})
test('sem mensalidade iniciada ou cortesia: sem contador e sem bloqueio', () => {
  assert.equal(situacao(null).bloqueada, false); assert.equal(contador(situacao(null)), null)
  const c = situacao({ plano: 'cortesia', vence_em: null }, H); assert.equal(c.bloqueada, false); assert.equal(contador(c), null)
})

const db = (resp) => ({ from: () => { const q = new Proxy({}, { get: (_, k) => k === 'then' ? (f) => f(resp()) : () => q }); return q } })
test('falha do banco ou tabela ausente nunca bloqueia', async () => {
  for (const error of [{ code: '42P01' }, { code: 'PGRST205' }, { code: 'XX', message: 'fora' }]) {
    esquecer('a'); assert.equal(await agenciaBloqueada('a', db(() => ({ data: null, error }))), false)
  }
  esquecer('a'); assert.equal(await agenciaBloqueada('a', db(() => ({ data: { plano: 'mensal', vence_em: '2020-01-01' } }))), true)
  esquecer('a')
  assert.deepEqual(await semBloqueadas([{ id: 'a' }, { id: 'b' }], db(() => ({ data: [{ operator_id: 'a' }] }))), [{ id: 'b' }])
  assert.deepEqual(await semBloqueadas([{ id: 'a' }], db(() => ({ error: { code: 'x' } }))), [{ id: 'a' }])
})

test('o servidor barra a agência vencida em todo o painel, menos na mensalidade; admin nunca', async () => {
  const original = supabase.from; supabase.from = db(() => ({ data: { plano: 'mensal', vence_em: '2020-01-01' } })).from
  const chamar = (user_type, originalUrl) => new Promise((ok) => {
    const res = { status(c) { this.c = c; return this }, json(b) { ok([this.c, b.code]) } }
    requireOperator({ user: { id: 'vencida-' + user_type, user_type }, originalUrl }, res, () => ok('passou'))
  })
  try {
    for (const u of ['/api/operator/bookings', '/api/operator/pdv/vendas', '/api/feed', '/api/operator/mensalidades', '/api/operator/store?x=/api/operator/mensalidade'])
      assert.deepEqual(await chamar('operator', u), [402, 'mensalidade_vencida'], u)
    for (const u of ['/api/operator/mensalidade', '/api/operator/mensalidade?x=1', '/api/operator/mensalidade/ja-paguei']) assert.equal(await chamar('operator', u), 'passou')
    assert.equal(await chamar('admin', '/api/operator/bookings'), 'passou')
    assert.equal((await chamar('tourist', '/api/operator/mensalidade'))[0], 403)
  } finally { supabase.from = original }
})

test('lembretes: 7, 3, 1, hoje e vencida, uma vez cada e só de dia', async () => {
  const m = (d) => lembrete(situacao({ plano: 'mensal', vence_em: somarDias(H, d) }, H))?.marco
  assert.deepEqual([8, 7, 5, 3, 2, 1, 0, -1].map(m), [undefined, '7', '7', '3', '3', '1', '0', 'venceu'])
  const linha = { operator_id: 'a', plano: 'mensal', vence_em: '2027-01-13', ultimo_aviso: null }, enviados = []
  const fake = { from: () => { let muda; const q = { select: () => q, not: () => q, eq: () => q, is: () => q, update: (v) => { muda = v; return q }, then: (f) => { if (muda) Object.assign(linha, muda); return f({ data: [{ ...linha }] }) } }; return q } }
  const rodar = (iso) => lembrarVencimentos({ db: fake, avisar: async (x) => enviados.push(x), agora: Date.parse(iso) })
  assert.equal(await rodar('2027-01-10T05:00:00Z'), 0, 'de madrugada não')
  assert.equal(await rodar('2027-01-10T14:00:00Z'), 1); assert.equal(await rodar('2027-01-10T15:00:00Z'), 0, 'não repete')
  assert.equal(enviados[0].title, 'Sua mensalidade vence em 3 dias')
})

test('loja sai do ar, admin protegido e painel não é montado por baixo do bloqueio', () => {
  assert.match(ler('../src/routes/operator.js'), /await agenciaBloqueada\(data\.id\) \? \{ \.\.\.lojaRaw, active: false \}/)
  assert.match(ler('../src/routes/admin.js'), /router\.use\('\/mensalidades', requireAdmin, adminMensalidades\)/)
  assert.match(ler('../../operador/src/components/layout/Layout.jsx'), /if \(m\?\.bloqueada\) return <BloqueioMensalidade/)
  for (const f of ['../src/routes/mensalidade.js', '../src/routes/agencyStores.js']) assert.match(ler(f), /action_type: 'update'/, 'tipo aceito pelo banco')
  assert.doesNotMatch(ler('../src/routes/settings.js'), /mensalidade_pix/, 'chave Pix não é pública')
  assert.equal(linkZap('(88) 99999-0002'), 'https://wa.me/5588999990002')
})

test('venda pelo link da agência vencida vai para a fila geral', async () => {
  const { parceiroDaVenda } = await import('../src/routes/partner.js')
  const original = supabase.from
  const com = (vence_em) => { supabase.from = (t) => db(() => ({ data: t === 'users' ? { id: 'ag' + vence_em, partner_slug: 'x' } : { plano: 'mensal', vence_em } })).from(t) }
  try { com('2020-01-01'); assert.equal(await parceiroDaVenda('x'), null); com('2099-01-01'); assert.equal((await parceiroDaVenda('x')).partner_slug, 'x') } finally { supabase.from = original }
  assert.equal(ler('../src/routes/payments.js').match(/await parceiroDaVenda\(partner_slug\)/g).length, 2)
})
