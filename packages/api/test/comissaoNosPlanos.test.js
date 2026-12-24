// A comparação dos planos mostra a comissão que o admin definiu, e não "Normal".
process.env.SUPABASE_URL ||= 'http://x'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const { comissaoDaTuriva } = await import('../src/services/comissaoTuriva.js')
const { comissaoPorCategoria, comparacao, resumoPlano, textoComissao } = await import('../../operador/src/lib/mensalidade.js')
const ler = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')

const banco = ({ geral = '15', meios = [], agencia = null, erro = null } = {}) => {
  const lidas = []
  const resposta = { users: { data: { platform_split_pct: agencia } }, system_settings: { data: geral == null ? null : { setting_value: geral } }, service_modals: { data: meios } }
  return { lidas, from: (t) => { lidas.push(t); const q = new Proxy({}, { get: (_, k) => (k === 'then' ? (f) => f(erro === t ? { data: null, error: { message: 'x' } } : { error: null, ...resposta[t] }) : () => q) }); return q } }
}
const meio = (name, p = null) => ({ name, platform_commission_pct: p })

test('padrão da casa: um número só, igual para todas as categorias', async () => {
  const c = await comissaoDaTuriva(null, banco({ meios: [meio('Terrestre'), meio('Aéreo')] }))
  assert.deepEqual(c, { min: 15, max: 15, categorias: [] })
  assert.equal(textoComissao(c), '15%'); assert.equal(comissaoPorCategoria(c), null)
  assert.deepEqual(await comissaoDaTuriva(null, banco()), { min: 15, max: 15, categorias: [] }, 'sem categorias cadastradas')
})

test('categoria com percentual próprio: faixa na tabela e cada número embaixo', async () => {
  const c = await comissaoDaTuriva(null, banco({ meios: [meio('Terrestre'), meio('Aéreo', '7.50')] }))
  assert.equal(textoComissao(c), '7,5% a 15%'); assert.equal(comissaoPorCategoria(c).replace(/\u00a0/g, ' '), 'Terrestre 15% · Aéreo 7,5%')
  assert.match(comissaoPorCategoria(c), /Aéreo\u00a07,5%/, 'nome e número não se separam na quebra de linha')
  const iguais = await comissaoDaTuriva(null, banco({ geral: '15', meios: [meio('Terrestre', 12), meio('Aéreo', 12)] }))
  assert.equal(textoComissao(iguais), '12%', 'o padrão não aparece quando nenhuma categoria usa')
})

test('acordo com a agência vale para tudo no painel dela, e nunca aparece no cadastro público', async () => {
  assert.equal(textoComissao(await comissaoDaTuriva('a1', banco({ agencia: '10', meios: [meio('Aéreo', 7)] }))), '10%')
  assert.equal(textoComissao(await comissaoDaTuriva('a1', banco({ meios: [meio('Terrestre')] }))), '15%', 'sem acordo segue o padrão')
  assert.equal(textoComissao(await comissaoDaTuriva('a1', banco({ agencia: 0 }))), 'Zero')
  const db = banco({ agencia: '10' }); await comissaoDaTuriva(null, db); assert.ok(!db.lidas.includes('users'))
  assert.match(ler('../src/routes/cadastroAgencia.js'), /comissaoDaTuriva\(\)/)
  assert.match(ler('../src/routes/mensalidade.js'), /comissaoDaTuriva\(req\.user\.id\)/)
})

test('sem o número, a tela não inventa', async () => {
  for (const o of [{ erro: 'system_settings' }, { erro: 'service_modals' }, { geral: null }, { geral: '' }]) assert.equal(await comissaoDaTuriva(null, banco(o)), null)
  assert.equal(await comissaoDaTuriva('a1', banco({ erro: 'users' })), null, 'na dúvida não mostra o padrão a quem pode ter acordo')
  const linhas = comparacao(null).filter(([r]) => /Comissão/.test(r)); assert.deepEqual(linhas.map((l) => l.slice(1)), [['Consulte', 'Zero'], ['Consulte', 'Consulte']])
  assert.equal(resumoPlano('essencial', undefined), 'Serviços com valor fixo. Comissão da Turiva em cada venda.')
})

test('tabela: percentual no Essencial e no site oficial; zero só na loja do Completo', () => {
  const l = Object.fromEntries(comparacao({ min: 15, max: 15 }).map(([r, ...v]) => [r, v]))
  assert.deepEqual(l['Comissão da Turiva na sua loja'], ['15%', 'Zero']); assert.deepEqual(l['Comissão da Turiva no site oficial'], ['15%', '15%'])
  assert.equal(resumoPlano('essencial', { min: 15, max: 15 }), 'Serviços com valor fixo. Comissão da Turiva: 15%.')
  assert.doesNotMatch(ler('../../operador/src/lib/mensalidade.js'), /'Normal'/)
})

test('a regra é a mesma da cobrança, e o campo antigo sem efeito sai do Admin', () => {
  const conta = ler('../src/services/payouts.js'), i = (t) => conta.indexOf(t, conta.indexOf('export async function pctDaPlataforma'))
  assert.ok(i('op?.platform_split_pct != null') < i('modal?.platform_commission_pct != null') && i('modal?.platform_commission_pct != null') < i('Number(geral)'))
  assert.match(ler('../../admin/src/pages/Configuracoes.jsx'), /SEM_EFEITO_KEYS = new Set\(\[[^\]]*'platform_fee_percent'/)
})
