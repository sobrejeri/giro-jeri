import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
const { diaLocal, pagamentoAPartirDe, pagamentoDoConcluido, situacaoDaComissao } = await import('../src/lib/pagamentoAfiliado.js')
const { lembrarPagamento, pagarComissoes, proximoPagamento } = await import('../src/services/pagamentoAfiliados.js')

const com = (id, x = {}, b = {}) => ({ id, booking_id: 'b' + id, affiliate_id: 'ana', commission_percent: 5, commission_amount: 10, payout_status: 'pending', created_at: '2026-12-01T12:00:00Z', ...x,
  bookings: { booking_code: 'GJ' + id, service_type: 'tour', service_date: '2027-01-02', status_operational: 'completed', status_commercial: 'paid', completed_at: '2027-01-02T15:00:00-03:00', ...b } })
function banco(linhas, eventos = new Set()) {
  return { linhas, from(tabela) {
    let l = tabela === 'commissions' ? linhas : [], mudar = null, novo = null
    const q = new Proxy({}, { get: (_, k) => {
      if (k === 'then') return (ok) => { if (novo) return ok(eventos.has(novo.gateway_event_id) ? { error: { code: '23505' } } : (eventos.add(novo.gateway_event_id), { error: null })); const d = l.map((x) => ({ ...x })); if (mudar) for (const x of l) Object.assign(x, mudar); return ok({ data: d, error: null }) }
      if (k === 'in') return (c, v) => { l = l.filter((x) => v.includes(x[c])); return q }
      if (k === 'update') return (v) => { mudar = v; return q }
      if (k === 'insert') return (v) => { novo = v; return q }
      if (k === 'range') return (a, b) => { l = l.slice(a, b + 1); return q }
      if (k === 'maybeSingle') return async () => ({ data: null, error: null })
      return () => q
    } })
    return q
  } }
}
const semAviso = { notifyUser: () => {} }

test('datas: dia 5 e dia 20, com o concluído até a véspera', () => {
  const casos = { '2026-12-19': '2026-12-20', '2026-12-20': '2027-01-05', '2026-12-31': '2027-01-05', '2027-01-04': '2027-01-05', '2027-01-05': '2027-01-20', '2027-02-28': '2027-03-05' }
  for (const [fim, paga] of Object.entries(casos)) assert.equal(pagamentoDoConcluido(fim), paga, fim)
  assert.equal(pagamentoAPartirDe('2027-01-05'), '2027-01-05'); assert.equal(pagamentoAPartirDe('2027-01-21'), '2027-02-05')
  assert.equal(diaLocal(new Date('2027-01-05T02:30:00Z')), '2027-01-04', 'à noite ainda é o dia do Ceará')
})
test('situação: só serviço concluído libera', () => {
  const s = (x, b, hoje = '2027-01-03') => situacaoDaComissao(com('1', x, b), hoje)
  assert.deepEqual(s(), { situacao: 'liberada', dia: '2027-01-05' }); assert.deepEqual(s({}, {}, '2027-01-05'), { situacao: 'pagar', dia: '2027-01-05' })
  assert.deepEqual(s({}, { status_operational: 'assigned', service_date: '2027-01-10' }), { situacao: 'aguardando', dia: '2027-01-20' })
  assert.deepEqual(s({}, { status_operational: 'assigned', service_date: '2027-01-01' }), { situacao: 'aguardando', dia: null }, 'passou e ninguém concluiu: sem data')
  assert.equal(s({}, { status_commercial: 'refunded' }).situacao, 'aguardando'); assert.equal(s({ payout_status: 'cancelled' }).situacao, 'cancelled'); assert.equal(s({ payout_status: 'paid' }).situacao, 'paid')
  assert.equal(s({}, { completed_at: null }).dia, '2027-01-05', 'sem a hora da conclusão vale a data do serviço')
})
test('próximo pagamento soma por pessoa e separa o que ainda não entra', async () => {
  const p = await proximoPagamento(banco([com('1'), com('2', { commission_amount: 0.1 }), com('3', { affiliate_id: 'beto', commission_amount: 50 }), com('4', {}, { completed_at: '2027-01-05T09:00:00-03:00' }), com('5', {}, { status_operational: 'assigned' }), com('6', { payout_status: 'cancelled' })]), '2027-01-05')
  assert.deepEqual([p.dia, p.hoje, p.total], ['2027-01-05', true, 6010]); assert.deepEqual(p.pessoas.map((x) => [x.affiliate_id, x.total, x.comissoes.length]), [['beto', 5000, 1], ['ana', 1010, 2]])
  assert.deepEqual([p.depois.total, p.aguardando.total], [1000, 1000])
})
test('pagar: grava só quando tudo confere', async () => {
  const novo = () => banco([com('1'), com('2'), com('3', {}, { status_operational: 'assigned' }), com('4', { affiliate_id: 'beto' }), com('5', { payout_status: 'cancelled' })])
  const nao = async (o, status) => { const db = novo(); await assert.rejects(pagarComissoes(o, db, semAviso), (e) => e.status === status); assert.ok(db.linhas.every((x) => x.payout_status !== 'paid')) }
  await nao({ affiliateId: 'ana', ids: ['1', '2'], totalCentavos: 1999 }, 409); await nao({ affiliateId: 'ana', ids: ['1', '3'], totalCentavos: 2000 }, 409); await nao({ affiliateId: 'ana', ids: ['1', '4'], totalCentavos: 2000 }, 400); await nao({ ids: ['5'] }, 409); await nao({ ids: [] }, 409)
  const db = novo(), r = await pagarComissoes({ affiliateId: 'ana', ids: ['1', '2', '2'], totalCentavos: 2000 }, db, semAviso); assert.deepEqual(r, { ok: true, pagas: 2, total: 2000 })
  assert.deepEqual(db.linhas.map((x) => x.payout_status), ['paid', 'paid', 'pending', 'pending', 'cancelled']); await assert.rejects(pagarComissoes({ affiliateId: 'ana', ids: ['1', '2'], totalCentavos: 2000 }, db, semAviso), (e) => e.status === 409)
})
test('aviso ao Admin: nos dias 5 e 20, uma vez, e só com alguém para pagar', async () => {
  const db = banco([com('1')]), av = [], avisar = async (x) => av.push(x)
  assert.equal(await lembrarPagamento(db, { hoje: '2027-01-06', avisar }), false); assert.equal(await lembrarPagamento(db, { hoje: '2027-01-05', avisar }), true); assert.equal(await lembrarPagamento(db, { hoje: '2027-01-05', avisar }), false)
  assert.equal(await lembrarPagamento(banco([]), { hoje: '2027-01-20', avisar }), false); assert.equal(av.length, 1)
})
test('nenhum texto promete mais o prazo de 7 dias', () => {
  const ler = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
  for (const l of ['pt', 'en', 'es']) { const t = JSON.stringify(JSON.parse(ler(`../turista/src/i18n/locales/${l}.json`)).affiliatePg); assert.doesNotMatch(t, /7 (dias|days|días)/); assert.match(t, /5/); assert.match(t, /20/) }
  assert.doesNotMatch(ler('src/routes/payments.js'), /PIX em até 7 dias/); assert.doesNotMatch(ler('src/services/whatsapp.js'), /PIX em até \*7 dias/)
})
