// O manual precisa acompanhar o painel: se um botão mudar de nome ou uma tela
// mudar de endereço, estes testes falham e apontam o trecho para corrigir.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { ASSUNTOS, buscarNoManual, CHECKLIST, DUVIDAS, DUVIDAS_DA_FILA, GRUPOS, manualDe, MANUAL_DA_COOPERATIVA, MANUAL_DA_EQUIPE, MANUAL_EM_TEXTO, MANUAL_EM_TEXTO_ADMIN, MANUAL_EM_TEXTO_VENDEDOR, TELAS } from '../src/lib/manualAgencia.js'

const SRC = fileURLToPath(new URL('../../operador/src/', import.meta.url))
const arquivos = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? arquivos(d + e.name + '/') : /\.(jsx?|mjs)$/.test(e.name) ? [d + e.name] : [])
const codigo = arquivos(SRC).filter((f) => !/Manual\.jsx|components\/manual\/|lib\/ajuda\.js/.test(f)).map((f) => readFileSync(f, 'utf8')).join('\n')
const textos = [...ASSUNTOS.flatMap((a) => [...(a.passos || []).map((p) => p[1]), a.aviso?.[1], a.intro]), ...[...DUVIDAS, ...DUVIDAS_DA_FILA].map((d) => d[1])].filter(Boolean)

test('todo botão ou aba citado em negrito existe no painel', () => {
  const nomes = [...new Set(textos.flatMap((t) => [...t.matchAll(/\*\*(.+?)\*\*/g)].flatMap((m) => m[1].split(' › '))))]
  assert.ok(nomes.length > 70)
  // "Novo vendedor" é montado com o nome da equipe: na cooperativa vira "Novo motorista".
  assert.match(codigo, /Novo \$\{nomes\.um\}|Novo \{nomes\.um\}/)
  const faltam = nomes.filter((n) => n !== 'Novo vendedor' && !codigo.includes(n))
  assert.deepEqual(faltam, [])
})
test('negrito sempre fechado e sem resto de formatação', () => {
  for (const t of textos) assert.equal((t.match(/\*\*/g) || []).length % 2, 0, t)
  for (const texto of [MANUAL_EM_TEXTO, MANUAL_EM_TEXTO_ADMIN, MANUAL_EM_TEXTO_VENDEDOR, MANUAL_DA_COOPERATIVA, MANUAL_DA_EQUIPE]) assert.doesNotMatch(texto, /\*\*|undefined|null|\[object/)
})
test('toda tela aberta pelo manual existe no painel, inclusive a aba do endereço', () => {
  const app = readFileSync(SRC + 'App.jsx', 'utf8'), cat = readFileSync(SRC + 'pages/Servicos.jsx', 'utf8')
  for (const t of TELAS) {
    const [, rota, resto = ''] = t.match(/^\/([a-z-]+)(.*)$/)
    assert.match(app, new RegExp(`<Route path="${rota}"\\s+element=\\{<(?!Navigate)`), t)
    assert.notEqual(rota, 'catalogo', 'endereço antigo')
    if (rota === 'servicos' && resto) assert.ok(cat.includes(`['${resto.slice(1)}',`), t)
    if (rota === 'manual' && resto) assert.ok(resto === '/checklist' || ASSUNTOS.some((a) => '/' + a.id === resto), t)
  }
})
test('assuntos: endereço único, ícone, foto e passos', () => {
  const pagina = readFileSync(SRC + 'pages/Manual.jsx', 'utf8')
  assert.equal(new Set(ASSUNTOS.map((a) => a.id)).size, ASSUNTOS.length); assert.equal(ASSUNTOS.length, 24); assert.equal(GRUPOS.length, 6)
  for (const a of ASSUNTOS) {
    assert.match(a.id, /^[a-z]+$/); assert.match(pagina, new RegExp(`[{ ]${a.icone}: [A-Z]`), a.icone)
    assert.ok(a.passos?.length >= 3 || a.areas?.length, a.id); assert.equal(a.aviso.length, 2)
    if (a.foto) assert.ok(existsSync(SRC + `../public/manual/${a.foto}.webp`), a.foto)
  }
  assert.ok(existsSync(SRC + '../public/manual/capa.webp')); assert.equal(CHECKLIST.reduce((s, [, l]) => s + l.length, 0), 12)
})
test('agência e vendedor leem cada um o seu manual', () => {
  const ag = manualDe(), v = manualDe(true), admin = manualDe(false, true), ids = (m) => m.assuntos.map((a) => a.id)
  assert.ok(ids(ag).includes('vendedores') && !ids(ag).includes('vendedor')); assert.equal(ag.assuntos.length, 19); assert.deepEqual(ag.duvidas, DUVIDAS)
  assert.ok(ids(admin).includes('cadastrosadmin') && ids(admin).includes('propostaadmin'))
  assert.ok(!ids(ag).includes('cadastrosadmin') && !ids(ag).includes('propostaadmin'))
  assert.ok(!ids(v).includes('regioes') && !ids(v).includes('perfil') && !ids(v).includes('cadastrosadmin'))
  assert.deepEqual(ids(v), ['painel', 'vendedor', 'solicitacao', 'cotacao', 'pagamento', 'despacho', 'execucao', 'caixa', 'imprevistos', 'exemplo'])
  // Nenhum atalho do vendedor leva a uma tela que é só da agência.
  const abre = [...v.assuntos.flatMap((a) => [a.abrir?.[0], ...(a.areas || []).map((x) => x[0])]), ...v.duvidas.map((d) => d[2])].filter(Boolean)
  for (const t of abre) assert.match(t, /^\/(dashboard|caixa|clientes|financeiro|manual|perfil)\b/, t)
  assert.deepEqual(v.assuntos[0].areas.map((x) => x[1]), ['Operações', 'Caixa', 'Clientes', 'Financeiro', 'Meu perfil'])
  assert.equal(buscarNoManual('comissao meta', v).assuntos.length, 0); assert.equal(buscarNoManual('comissao meta', ag).assuntos[0].id, 'vendedores')
})
test('cooperativa: a página da fila entra no lugar da de vendedores, só para quem trabalha nela', () => {
  const ids = (m) => m.assuntos.map((a) => a.id), coop = manualDe(false, false, true), eq = manualDe(true, false, true), ag = manualDe()
  assert.ok(!ids(ag).includes('cooperativa') && !ids(ag).includes('minhafila') && !ids(manualDe(true)).includes('minhafila'))
  assert.ok(ids(coop).includes('cooperativa') && !ids(coop).includes('vendedores')); assert.equal(coop.assuntos.length, ag.assuntos.length)
  assert.ok(ids(eq).includes('minhafila') && !ids(eq).includes('vendedor'))
  assert.deepEqual(eq.assuntos[0].areas.map((x) => x[1]), ['Operações', 'Fila', 'Caixa', 'Clientes', 'Financeiro', 'Meu perfil'])
  assert.ok(coop.assuntos.find((a) => a.id === 'painel').areas.some((x) => x[1] === 'Equipe'))
  // "Um vendedor no Essencial" não vale para a cooperativa.
  assert.ok(!coop.duvidas.some((d) => /Quantos vendedores/.test(d[0])) && !ag.duvidas.some((d) => /fila/i.test(d[0])))
  assert.match(MANUAL_DA_EQUIPE, /Trabalhe na fila/); assert.doesNotMatch(MANUAL_EM_TEXTO, /Trabalhe na fila|Organize a fila/)
})
test('o menu mostra o Manual e quem está concluindo serviços com a mensalidade vencida também lê', () => {
  assert.match(readFileSync(SRC + 'components/layout/Sidebar.jsx', 'utf8'), /to: '\/manual',[^\n]*label: 'Manual'/)
  assert.match(codigo, /TELAS_CONCLUIR = \[[^\]]*'\/manual'\]/)
})
test('preço de plano e comissão não ficam escritos no manual: vêm do servidor', () => {
  assert.doesNotMatch(MANUAL_EM_TEXTO, /49,90|299,00|comissão de \d/i)
})
test('a conta do exemplo fecha', () => {
  const d = ASSUNTOS.find((a) => a.id === 'pagamento').destaque, n = (x) => Number(x.replace(/[^\d,]/g, '').replace(',', '.'))
  assert.equal(n(d.total) - n(d.sinal), n(d.saldo))
})
test('busca: ignora acento, exige todas as palavras e diz em que passo achou', () => {
  const ids = (t) => buscarNoManual(t).assuntos.map((a) => a.id)
  assert.equal(buscarNoManual('  '), null); assert.equal(buscarNoManual('a'), null)
  assert.ok(ids('cotacao').includes('cotacao')); assert.deepEqual(ids('COTAÇÃO'), ids('cotacao'))
  assert.equal(buscarNoManual('pin').assuntos[0].achou, 'Encerre no fim do serviço')
  assert.equal(buscarNoManual('cupom').duvidas.length, 1); assert.deepEqual(ids('cotacao xyzw'), [])
})
test('bolinha do chat: em todas as telas e sem cobrir as barras do rodapé', () => {
  const ler = (f) => readFileSync(SRC + f, 'utf8')
  assert.match(ler('components/layout/Layout.jsx'), /<BolinhaAjuda \/>/); assert.match(ler('pages/PdvVender.jsx'), /data-rodape="celular" className="fixed inset-x-0 bottom-0/); assert.match(ler('pages/MinhaLoja.jsx'), /data-rodape="sempre" className="sticky/)
  const css = ler('index.css'); for (const x of ['celular', 'sempre']) assert.ok(css.includes(`[data-rodape=${x}]) .bolinha-ajuda`))
})
test('caminho das telas só tem o que se toca: aviso do cartão não vira botão no chat', () => {
  for (const a of ASSUNTOS) assert.doesNotMatch(a.caminho, /Nova cotação|Aguardando/)
})

test('manual atualizado por perfil: regiões, novo login, agrupamento e notificações', () => {
  assert.match(MANUAL_EM_TEXTO, /catálogo por estado/i)
  assert.match(MANUAL_EM_TEXTO, /Salvar regiões/)
  assert.match(MANUAL_EM_TEXTO, /Definir os 2 valores/)
  assert.match(MANUAL_EM_TEXTO, /Pagar.me está temporariamente oculto/)
  assert.match(MANUAL_EM_TEXTO_VENDEDOR, /conta de cliente continua separada/)
  assert.doesNotMatch(MANUAL_EM_TEXTO_VENDEDOR, /Adicionar outra cidade|promova uma conta/i)
  assert.match(MANUAL_EM_TEXTO_ADMIN, /novo turista|Um turista com WhatsApp confirmado/)
  assert.match(MANUAL_EM_TEXTO_ADMIN, /confira a conta correta, o CNPJ ou CPF/)
  assert.doesNotMatch(MANUAL_EM_TEXTO, /Não promova uma conta/)
})
