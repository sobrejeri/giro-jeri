// Mensalidade da agência: contador, bloqueio e o que continua funcionando.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
const { situacao, lembrete, somarDias, hojeFortaleza, vendaEmAberto } = await import('../src/lib/mensalidade.js')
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

test('vencida: conclui tudo que está em aberto e não pega nada novo; admin nunca é barrado', async () => {
  const original = supabase.from; supabase.from = db(() => ({ data: { plano: 'mensal', vence_em: '2020-01-01' } })).from
  const chamar = (user_type, method, originalUrl) => new Promise((ok) => {
    const res = { status(c) { this.c = c; return this }, json(b) { ok(this.c ? [this.c, b.code] : b) } }
    const req = { user: { id: 'vencida-' + user_type, user_type }, method, originalUrl }
    requireOperator(req, res, () => ok(req.mensalidadeVencida ? 'concluir' : 'passou'))
  })
  const id = '11111111-1111-4111-8111-111111111111', O = '/api/operator', B = `${O}/bookings/${id}`
  try {
    for (const [m, u] of [['POST', `${B}/accept`], ['POST', `${O}/bookings/group/${id}/accept`], ['POST', `${O}/legs/${id}/accept`], ['PATCH', `/api/transfers/quotes/${id}/quote`], ['PATCH', `/api/tour-quotes/${id}/quote`],
      ['POST', `${O}/pdv/vendas`], ['POST', `${O}/pdv/vendas-livres`], ['PUT', `${O}/store`], ['POST', `${O}/services`], ['POST', '/api/feed'], ['POST', `${O}/external-bookings`], ['POST', `${B}/accept?x=/start`], ['POST', `${B}/start/x`], ['POST', `${O}/rota-nova`]])
      assert.deepEqual(await chamar('operator', m, u), [402, 'mensalidade_vencida'], m + ' ' + u)
    for (const [m, u] of [['GET', `${O}/bookings`], ['GET', '/api/admin/operational?date=all'], ['POST', `${B}/start`], ['POST', `${B}/confirm`], ['POST', `${B}/complete`], ['POST', `/api/admin/operational/${id}/assign`], ['POST', `/api/admin/operational/${id}/os-link`],
      ['PATCH', `${O}/pdv/movimentos/${id}`], ['POST', `${O}/pdv/movimentos/${id}/repasse-pago`], ['POST', `${O}/pdv/caixa/abrir`], ['POST', `${O}/pdv/caixa/fechar`], ['GET', `${O}/mensalidade`], ['POST', `${O}/mensalidade/ja-paguei`]])
      assert.equal(await chamar('operator', m, u), 'concluir', m + ' ' + u)
    for (const u of ['/api/transfers/quotes/pending', '/api/tour-quotes/pending?x=1']) assert.deepEqual(await chamar('operator', 'GET', u), [])
    assert.equal(await chamar('admin', 'POST', `${B}/accept`), 'passou')
    assert.equal((await chamar('tourist', 'GET', `${O}/mensalidade`))[0], 403)
  } finally { supabase.from = original }
  const op = ler('../src/routes/operator.js')
  assert.match(op, /const semNovos = req\.mensalidadeVencida \|\| req\.vendedor\?\.pausado;/)
  assert.match(op, /const pendingRaw = \(semNovos \? \[\] :/); assert.match(op, /const legPending = semNovos \? \[\] :/)
})

test('venda do Caixa em aberto: serviço futuro, a receber ou repasse a pagar', () => {
  const v = (x) => vendaEmAberto({ kind: 'venda', status: 'paid', items: [], ...x }, H)
  assert.equal(v({ service_date: H }), true); assert.equal(v({ service_date: '2027-01-09' }), false)
  assert.equal(v({ detalhes: { data_hora: '2027-01-12T09:00' } }), true); assert.equal(v({ status: 'pending' }), true)
  assert.equal(v({ items: [{ repasse: { pago: false } }] }), true); assert.equal(v({ items: [{ repasse: { pago: true } }] }), false)
  assert.equal(v({ status: 'cancelled', service_date: '2027-02-01' }), false); assert.equal(v({ kind: 'despesa', status: 'pending' }), false)
})

test('lembretes: 7, 5, 3, 1, hoje e vencida, uma vez cada e só de dia', async () => {
  const m = (d) => lembrete(situacao({ plano: 'mensal', vence_em: somarDias(H, d) }, H))?.marco
  assert.deepEqual([8, 7, 6, 5, 4, 3, 2, 1, 0, -1].map(m), [undefined, '7', '7', '5', '5', '3', '3', '1', '0', 'venceu'])
  const linha = { operator_id: 'a', plano: 'mensal', vence_em: '2027-01-13', ultimo_aviso: null }, enviados = []
  const fake = { from: () => { let muda; const q = { select: () => q, not: () => q, eq: () => q, is: () => q, update: (v) => { muda = v; return q }, then: (f) => { if (muda) Object.assign(linha, muda); return f({ data: [{ ...linha }] }) } }; return q } }
  const rodar = (iso) => lembrarVencimentos({ db: fake, avisar: async (x) => enviados.push(x), agora: Date.parse(iso) })
  assert.equal(await rodar('2027-01-10T05:00:00Z'), 0, 'de madrugada não')
  assert.equal(await rodar('2027-01-10T14:00:00Z'), 1); assert.equal(await rodar('2027-01-10T15:00:00Z'), 0, 'não repete')
  assert.equal(enviados[0].title, 'Sua mensalidade vence em 3 dias')
})

test('loja sai do ar sem esconder a reserva do cliente; admin protegido', () => {
  assert.match(ler('../src/routes/operator.js'), /vencida \? \{ \.\.\.lojaRaw, active: false \}/)
  assert.match(ler('../../turista/src/loja/AppDaLoja.jsx'), /Ver minha reserva/)
  assert.match(ler('../src/routes/admin.js'), /router\.use\('\/mensalidades', requireAdmin, adminMensalidades\)/)
  const layout = ler('../../operador/src/components/layout/Layout.jsx')
  assert.match(layout, /podeConcluir = cobrir && concluindo && textoAbertos\(m\.abertos\)/); assert.match(layout, /cobrir = restrito && !vendedor/); assert.match(layout, /if \(cobrir && !podeConcluir\) \{\s+return <BloqueioMensalidade/)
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

test('agência vencida não é avisada por nenhum canal (o corte é na origem) nem aparece na vitrine', () => {
  const frota = ler('../src/services/fleet.js').split('async function activeFleetOperators')[1].slice(0, 900)
  assert.equal(frota.match(/return semBloqueadas\(/g).length, 2)
  assert.match(ler('../src/routes/operator.js'), /await semBloqueadas\(data \|\| \[\]\)\)\.map/)
})

test('loja personalizada acompanha o plano e pagamento errado pode ser desfeito', () => {
  const r = ler('../src/routes/mensalidade.js')
  assert.match(r, /if \(!antes\) await ligarPersonalizada\(u\.id, true\)/); assert.match(r, /await ligarPersonalizada\(req\.params\.id, false\)/)
  assert.match(r, /rpc\('desfazer_mensalidade'/); assert.match(r, /select\('valor'\)\.is\('cancelado_em', null\)/)
})
