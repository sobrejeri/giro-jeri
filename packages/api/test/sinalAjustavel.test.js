// O sinal com qualquer porcentagem: contas, limites e o que cada tela lê e envia.
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const { juntarSinal, lerLoja, lojaPublica, lojaSchema } = await import('../src/lib/lojaAgencia.js')
const { partePadrao, partes } = await import('../src/lib/repassesCooperativa.js')
const { comSinal, comSinalNasCotacoes, faixaDoSinal, sinalLivre } = await import('../src/services/sinal.js')
const { contaDoSinal, lerSinal, paraCampo, soNumero } = await import('../../operador/src/lib/sinalLoja.js')
const { comparacao } = await import('../../operador/src/lib/mensalidade.js')
const cliente = await import('../../turista/src/lib/sinal.js')
const ler = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')

test('loja: qualquer valor de 1% a 100%, com duas casas, ou o padrão', () => {
  for (const v of [1, 7.5, 10, 22.25, 99, 100, null]) assert.equal(lojaSchema.safeParse({ sinal_loja: v }).success, true, String(v))
  for (const v of [0, 0.5, 100.01, 7.123, -5, '10']) assert.equal(lojaSchema.safeParse({ sinal_loja: v }).success, false, String(v))
  assert.equal(lerLoja({}).sinal_loja, null, 'sem escolha segue o padrão')
  assert.equal(lerLoja({ sinal_pct: 50 }).sinal_loja, 50, 'a escolha antiga continua valendo')
  assert.equal(lerLoja({ sinal_pct: 50, sinal_loja: null }).sinal_loja, null, 'voltou para o padrão')
  assert.deepEqual(juntarSinal({ sinal_loja: 7.5 }), { sinal_loja: 7.5, sinal_pct: 15 }); assert.deepEqual(juntarSinal({ sinal_loja: 30 }), { sinal_loja: 30, sinal_pct: 30 })
  assert.equal('sinal_loja' in lojaPublica(lerLoja({ active: true, sinal_loja: 20 })), false)
})

test('campo da agência: em branco segue o padrão, vírgula vale e o limite é avisado', () => {
  assert.deepEqual(lerSinal(''), { pct: null }); assert.deepEqual(lerSinal(null), { pct: null })
  assert.deepEqual(lerSinal('7,5'), { pct: 7.5 }); assert.deepEqual(lerSinal('100'), { pct: 100 })
  for (const t of ['0', '0,5', '101', '1,234', ',']) assert.ok(lerSinal(t).erro, t)
  assert.equal(paraCampo(7.5), '7,5'); assert.equal(paraCampo(null), ''); assert.equal(soNumero('a10%'), '10')
})

test('painel e site fazem a mesma conta, sem perder centavo', () => {
  const cent = (v) => Math.round(v * 100)
  for (const total of [1, 10.1, 103.5, 333.33, 1999.99]) for (const pct of [1, 7.5, 10, 12.25, 22.5, 99.99, 100]) {
    const c = contaDoSinal(total, pct, 0.0099), exato = Math.floor((cent(total) * Math.round(pct * 100) + 5000) / 10000)
    assert.equal(cent(cliente.sinalDe(total, pct)), exato, `site: ${total} a ${pct}%`); assert.equal(cent(c.sinal), exato, `painel: ${total} a ${pct}%`)
    assert.equal(cent(cliente.restanteDe(total, pct)) + exato, cent(total))
  }
  assert.deepEqual(cliente.faixaDe([{ min: 10, max: 10 }, { min: 7.5, max: 50 }]), { min: 7.5, max: 50 }); assert.equal(cliente.faixaDe([]), null)
  assert.equal(cliente.textoPct(7.5), '7,5%')
})

test('três partes: sinal maior é adiantamento, não tira de quem fez', () => {
  assert.equal(partePadrao(15, 15), 85); assert.equal(partePadrao(10, 10), 90); assert.equal(partePadrao(50, 15), 85); assert.equal(partePadrao(100, 15), 85)
  assert.equal(partePadrao(50, 10), 85, 'baixar o padrão da casa não mexe na cooperativa que cobra 50%')
  for (const [turiva, pessoa] of [[5, 85], [5, 90], [3, 70], [0, 100]]) { const p = partes(turiva, pessoa); assert.equal(p.turiva + p.casa + p.pessoa, 100) }
})

test('comparação dos planos mostra o sinal da casa', () => {
  const linha = (padrao) => comparacao(null, true, padrao).find((l) => l.includes('Você escolhe'))
  assert.ok(linha().includes('15%')); assert.ok(linha(10).includes('10%'))
})

// Banco sem o SQL: a tabela nova não existe e as outras respondem vazio.
const semSql = { rpc: async () => { throw new Error('função que ainda não existe') }, from: (t) => { const r = t === 'agencia_sinais' ? { data: null, error: { code: 'PGRST205' } } : { data: [], error: null }
  const q = new Proxy({}, { get: (_, k) => (k === 'then' ? (f) => f(r) : () => q) }); return q } }
test('sem o SQL, tudo segue como antes', async () => {
  assert.equal(await sinalLivre(semSql), false)
  assert.deepEqual(await comSinal([{ id: 'x', service_type: 'tour' }], semSql), [{ id: 'x', service_type: 'tour' }])
  assert.deepEqual(await comSinalNasCotacoes('tour', [{ id: 'x', status: 'quoted' }], semSql), [{ id: 'x', status: 'quoted' }])
  assert.equal(await faixaDoSinal({ service_type: 'tour', service_id: 'x', cidade: 'c' }, semSql), null)
})

test('as telas não têm mais porcentagem fixa', () => {
  for (const l of ['pt', 'en', 'es']) { const t = ler(`../../turista/src/i18n/locales/${l}.json`), p = JSON.parse(t).checkoutPg
    assert.ok(p.pagar.sinalFaixa && p.pagar.depende && p.sinalSite.faixa && p.sinalLoja.faixa, l)
    assert.doesNotMatch(JSON.stringify(p), /\{\{(pct|min|max)\}\}/, `${l}: número com vírgula ou ponto conforme o idioma`) }
  assert.doesNotMatch(ler('../../turista/src/components/SinalExterno.jsx'), /15%|85%/)
  assert.doesNotMatch(ler('../../operador/src/components/ControleSinaisExternos.jsx'), /15%|85%/)
})
