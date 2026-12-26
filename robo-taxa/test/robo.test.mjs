import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { chromium } from 'playwright'
import { centavos, criarTrava, estaPago, eventosDoPedido, abrirPagina, diasEntreDatas, lerDiasPortal, preencher } from '../portal.mjs'
import { criarRobo } from '../robo.mjs'
import { portalSimulado } from './portal-simulado.mjs'

const TOKEN = 'chave-de-teste-com-mais-de-32-letras-ok'
const visitante = { name: 'CLIENTE TESTE', docType: 'CPF', docNumber: '52998224725', gender: 'NaoInfo', birth: '1990-05-20', condition: '1', countryId: '76', state: 'CE', city: 'Fortaleza', streetType: 'RUA', street: 'EXEMPLO', number: '10', phone: '5585900000000', email: 'teste@example.test', hotelId: '0', hotelOther: 'POUSADA EXEMPLO', motive: 'Turismo e Lazer' }
const dados = { chegada: '2027-01-10', saida: '2027-01-14', visitante, valor: 4150 }
let nav; before(async () => { nav = await chromium.launch({executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined }) }); after(() => nav.close())

// Servidor de mentira com as mesmas regras de ordem do banco. `decide` faz o papel do Admin.
async function cena(modo, { decide = {}, tarefa } = {}) {
  const portal = await portalSimulado(modo), h = [], g = { estado: 'preenchendo', portal: {}, arquivos: {} }; let fila = [tarefa || { id: 'g1', etapa: 'preencher', dados }]
  const api = createServer(async (q, r) => {
    let c = ''; for await (const x of q) c += x; const b = JSON.parse(c || '{}'), fim = q.url.split('/').pop(), ok = (o, s = 200) => { r.statusCode = s; r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(o)) }
    if (q.headers.authorization !== 'Bearer ' + TOKEN) return ok({}, 401)
    if (fim === 'proximo') return ok({ tarefa: fila.shift() || null })
    if (fim === 'pulso') { const d = decide[g.estado]; if (d) { g.estado = d; h.push('admin:' + d) } return ok({ estado: g.estado }) }
    if (fim === 'permissao') { const [de, para] = b.etapa === 'dados' ? ['dados_liberados', 'enviando_dados'] : ['guia_liberada', 'gerando']; if (g.estado !== de) return ok({}, 409); g.estado = para; Object.assign(g.portal, b.portal); h.push('permissao:' + b.etapa); return ok({ ok: true }) }
    if (fim === 'progresso') { g.estado = b.para; Object.assign(g.portal, b.portal); Object.assign(g.arquivos, b.arquivos); g.motivo = b.motivo; g.visitante = b.visitante; h.push(b.para); return ok({ ok: true }) }
  })
  await new Promise((ok) => api.listen(0, '127.0.0.1', ok))
  const robo = criarRobo({ api: 'http://127.0.0.1:' + api.address().port, token: TOKEN, portal: portal.url, navegador: nav, espera: 6000, passo: 100 })
  await robo.rodada(); portal.fechar(); api.close()
  return { g, h, p: portal.estado }
}
const SIM = { revisao: 'dados_liberados', total: 'guia_liberada' }
const semEnvio = (p) => { assert.equal(p.cadastros, 0); assert.equal(p.geradas, 0); assert.ok(!p.envios.some((e) => /CONFIRMAR|GERAR O BOLETO/.test(e))) }

test('a trava olha o nome do evento e cada permissão vale uma vez', () => {
  const u = 'https://speedgov.com.br/satjij/servlet/com.satweb.formtaxatur?x', post = (ev) => new URLSearchParams({ a: '1', GXState: JSON.stringify({ aviso: "confirm('AO GERAR O BOLETO')", _EventName: ev }) }).toString()
  assert.deepEqual(eventosDoPedido('POST', u, post("E'CONFIRMAR DADOS'.")), ["E'CONFIRMAR DADOS'."])
  const t = criarTrava()
  assert.equal(t.avaliar('POST', u, post('EVTAXATURDATAINI.ISVALID.')), 'livre')
  assert.equal(t.avaliar('POST', u, JSON.stringify({ events: ['VALIDV_VISITANTEUF'] })), 'livre')
  for (const ruim of [post("E'CONFIRMAR DADOS'."), post("E'GERAR O BOLETO'."), JSON.stringify({ events: ["'GERAR O BOLETO'"] }), JSON.stringify({ events: ["'PAGAMENTO'"] }), 'qualquer=coisa']) assert.equal(t.avaliar('POST', u, ruim), 'barrado')
  t.permitir('GERAR O BOLETO')
  assert.equal(t.avaliar('POST', u, post("E'CONFIRMAR DADOS'.")), 'barrado')
  assert.equal(t.avaliar('POST', u, post("E'GERAR O BOLETO'.")), 'unico')
  assert.equal(t.avaliar('POST', u, post("E'GERAR O BOLETO'.")), 'barrado')
  assert.equal(t.avaliar('GET', u + "&e=%27GERAR%20O%20BOLETO%27", ''), 'barrado')
})
test('valores e situação de pagamento', () => {
  assert.equal(centavos('         41,50'), 4150); assert.equal(centavos('1.041,5'), 104150); assert.equal(centavos(''), null)
  for (const s of ['Aberto', 'não pago', 'pagamento pendente', 'pago parcialmente', '']) assert.equal(estaPago(s), false)
  for (const s of ['PAGO', 'Quitada', 'Pagamento confirmado']) assert.equal(estaPago(s), true)
})
test('sem permissão nada é enviado, nem clicando no botão', async () => {
  const p = await portalSimulado(), trava = criarTrava(), page = await abrirPagina(nav, trava, p.url)
  await preencher(page, dados, p.url); await page.click('#BUTTON1'); await page.waitForTimeout(500)
  semEnvio(p.estado); assert.equal(trava.barrados.length, 1); await page.context().close(); p.fechar()
})
test('caminho completo: duas permissões, uma guia, boleto salvo', async () => {
  const { g, h, p } = await cena({}, { decide: SIM })
  assert.deepEqual(h, ['revisao', 'admin:dados_liberados', 'permissao:dados', 'total', 'admin:guia_liberada', 'permissao:guia', 'boleto', 'boleto'])
  assert.equal(p.cadastros, 1); assert.equal(p.geradas, 1); assert.equal(g.portal.ref, '900101'); assert.deepEqual([g.portal.qtde, g.portal.valor], [4, 4150])
  assert.ok(g.portal.campos.length >= 18 && g.portal.campos.every((c) => c.ok))
  assert.match(Buffer.from(g.arquivos.boleto, 'base64').toString(), /^%PDF-[\s\S]*BOLETO-900101/); assert.ok(g.arquivos.revisao && g.arquivos.total && g.arquivos.resultado)
  assert.deepEqual(Object.keys(g.visitante), ['docType', 'docNumber'])
})
test('Admin cancela na conferência: portal não recebe nada', async () => { const { h, p } = await cena({}, { decide: { revisao: 'cancelado' } }); semEnvio(p); assert.deepEqual(h, ['revisao', 'admin:cancelado']) })
test('Admin não responde: para sozinho, sem guia', async () => { const { g, p } = await cena({}); semEnvio(p); assert.equal(g.estado, 'parado'); assert.match(g.motivo, /Nenhuma guia/) })
test('campo diferente do pedido: para antes de enviar', async () => { const { g, p } = await cena({ cadastroAntigo: true }, { decide: SIM }); semEnvio(p); assert.equal(g.estado, 'parado'); assert.match(g.motivo, /Nome/) })
test('portal recusa os dados: mostra o recado e não gera', async () => { const { g, p } = await cena({ recusa: 'Data inválida para o período' }, { decide: SIM }); assert.equal(p.geradas, 0); assert.equal(g.estado, 'parado'); assert.match(g.motivo, /captura protegida/); assert.ok(g.arquivos.parada); assert.doesNotMatch(g.motivo,/Data inválida/) }, { timeout: 70000 })
test('valor ou quantidade diferente: não gera', async () => { for (const m of [{ valor: '83,00' }, { qtde: 2 }]) { const { g, p } = await cena(m, { decide: SIM }); assert.equal(p.geradas, 0); assert.equal(g.estado, 'parado'); assert.match(g.motivo, /esperado era 4 dia\(s\) e R\$ 41,50/) } })
test('queda logo depois de gerar: fica para conferir e nunca gera outra', async () => {
  const velho = { doc: visitante.docNumber, nome: 'X', ref: '555', valor: '41,50', situacao: 'Aberto' }, { g, p } = await cena({ caiAoGerar: true, titulos: [velho] }, { decide: SIM })
  assert.equal(p.geradas, 1); assert.equal(g.estado, 'conferir'); assert.deepEqual(g.portal.refs_antes, ['555'])
  const b = await cena({ titulos: p.titulos }, { tarefa: { id: 'g1', etapa: 'acompanhar', estado: 'conferir', dados: { visitante: g.visitante }, portal: g.portal, arquivos: [] } })
  assert.equal(b.g.portal.ref, undefined); assert.equal(b.g.estado, 'conferir'); assert.equal(b.p.geradas, 0); assert.equal(b.g.arquivos.boleto, undefined); assert.match(b.g.motivo,/diretamente no portal/)
})
test('acompanhamento: em aberto espera; pago traz o voucher', async () => {
  const t = (situacao) => ({ doc: visitante.docNumber, nome: 'X', ref: '900101', valor: '41,50', situacao }), tarefa = { id: 'g1', etapa: 'acompanhar', estado: 'boleto', dados: { visitante: { docType: 'CPF', docNumber: visitante.docNumber } }, portal: { ref: '900101' }, arquivos: ['boleto'] }
  const a = await cena({ titulos: [t('Aberto')] }, { tarefa }); assert.equal(a.g.estado, 'boleto'); assert.equal(a.g.arquivos.voucher, undefined)
  const s = await cena({ titulos: [t('Pago')], semVoucher: true }, { tarefa }); assert.equal(s.g.estado, 'pago')
  const b = await cena({ titulos: [t('Pago')] }, { tarefa }); assert.equal(b.g.estado, 'concluido'); assert.match(Buffer.from(b.g.arquivos.voucher, 'base64').toString(), /VOUCHER-900101/); semEnvio(b.p)
})

test('não entrega boleto/voucher com valor divergente', async () => {
 const tarefa={id:'g1',etapa:'acompanhar',estado:'boleto',dados:{visitante:{docType:'CPF',docNumber:visitante.docNumber},valor:4150},portal:{ref:'900101'},arquivos:[]}
 const {g,p}=await cena({titulos:[{doc:visitante.docNumber,nome:'X',ref:'900101',valor:'83,00',situacao:'Pago'}]},{tarefa})
 assert.equal(g.estado,'boleto'); assert.equal(g.arquivos.voucher,undefined); assert.equal(g.arquivos.boleto,undefined); assert.match(g.motivo,/Valor/); semEnvio(p)
})
test('rede cai ao abrir e ao preencher: insiste e segue sem repetir envio', async () => {
  const { g, p } = await cena({ cai: { PORTUGU: 2, 'DATAINI.ISVALID': 1, VALIDV_VISITANTEUF: 1 } }, { decide: SIM })
  assert.equal(p.quedas, 4); assert.equal(g.estado, 'boleto'); assert.equal(p.cadastros, 1); assert.equal(p.geradas, 1); assert.ok(g.portal.campos.every((c) => c.ok))
})
test('rede não volta: para, diz o motivo e não envia nada', async () => {
  const { g, p } = await cena({ cai: { PORTUGU: 99 } }, { decide: SIM }); semEnvio(p); assert.ok(p.quedas >= 4); assert.equal(g.estado, 'parado'); assert.match(g.motivo, /caiu 4 vezes seguidas \(ERR_[A-Z_]+\)\. Nenhuma guia foi gerada/); assert.doesNotMatch(g.motivo, /52998224725|CLIENTE/)
})
test('rede cai no envio dos dados: um envio só, sem guia', async () => {
  const { g, p } = await cena({ cai: { 'CONFIRMAR DADOS': 1 } }, { decide: SIM })
  assert.equal(p.envios.filter((e) => /CONFIRMAR/.test(e)).length, 1); assert.equal(p.geradas, 0); assert.equal(g.estado, 'parado'); assert.match(g.motivo, /caiu ao enviar os dados/)
})
test('a trava deixa passar a bandeira e o menu com os nomes do portal oficial, e só na página certa', () => {
  const base = 'https://speedgov.com.br/satjij/servlet/com.satweb.', t = criarTrava(), post = (ev) => new URLSearchParams({ GXState: JSON.stringify({ _EventName: ev }) }).toString()
  assert.equal(t.avaliar('POST', base + 'gerataxaturs?a1', post("E'PORTUGUêS'.")), 'livre')
  for (const ev of ['EGERAR TAXA_MPAGE.', 'EREIMPRIMIR TAXA_MPAGE.']) { assert.equal(t.avaliar('POST', base + 'gerataxatur2?a1', post(ev)), 'livre'); assert.equal(t.avaliar('POST', base + 'formtaxatur?a1', post(ev)), 'barrado') }
  for (const ev of ["E'GERAR O BOLETO'.", "E'CONFIRMAR DADOS'.", "E'PAGAMENTO'.", 'EGERAR TAXA COM ESSES DADOS_MPAGE.', 'ESAIR_MPAGE.']) for (const pag of ['gerataxaturs', 'gerataxatur2']) assert.equal(t.avaliar('POST', base + pag, post(ev)), 'barrado')
})
test('se a trava segurar um botão do caminho, o motivo diz isso e não fala em rede', async () => {
  const { g, p } = await cena({ bandeira: "E'OUTRO NOME'." }, { decide: SIM }); semEnvio(p); assert.equal(g.estado, 'parado'); assert.match(g.motivo, /bloqueou por segurança.*OUTRO NOME/); assert.doesNotMatch(g.motivo, /caiu/)
})

test('dias do portal não são quantidade de taxas; datas e leitura estritas', () => {
  assert.equal(diasEntreDatas('2026-12-27', '2026-12-31'), 4)
  assert.equal(diasEntreDatas('2026-12-30', '2027-01-02'), 3)
  assert.equal(diasEntreDatas('2026-12-27', '2026-12-27'), 0)
  assert.equal(diasEntreDatas('2026-12-27', '2026-12-26'), null)
  assert.equal(diasEntreDatas('2026-12-27', '2027-01-06'), null)
  for (const valor of ['', '4x', '4,5', '4 dias', '-4']) assert.equal(lerDiasPortal(valor), null)
  assert.equal(lerDiasPortal(' 4 '), 4)
  assert.equal(lerDiasPortal('0'), 0)
})

test('impressão só aceita controle conhecido no contexto da consulta e do tipo correto', () => {
 const t=criarTrava(), base='https://speedgov.com.br/satjij/servlet/com.satweb.', post=ev=>JSON.stringify({events:[ev]});
 const check=(pagina,ev)=>t.avaliar('POST',base+pagina,post(ev));
 assert.equal(check('consultataxa','EVIMP.CLICK.'),'barrado');
 t.iniciarImpressao('boleto');
 assert.equal(check('consultataxa','EVIMP.CLICK.'),'livre');
 assert.equal(check('consultataxa','EVVOUCHER.CLICK.'),'barrado');
 assert.equal(check('formtaxatur','EVIMP.CLICK.'),'barrado');
 assert.equal(check('consultataxa',"E'GERAR O BOLETO'."),'barrado');
 assert.equal(check('consultataxa',"E'PAGAMENTO'."),'barrado');
 t.terminarImpressao();
 assert.equal(check('consultataxa','EVIMP.CLICK.'),'barrado');
 t.iniciarImpressao('voucher');
 assert.equal(check('consultataxa','EVVOUCHER.CLICK.'),'livre');
 assert.equal(check('consultataxa','EVIMP.CLICK.'),'barrado');
})

test('reimpressão localiza os controles por título e documento mesmo com cabeçalho desalinhado', async () => {
 const outra = {doc:visitante.docNumber,nome:'OUTRO TÍTULO',ref:'900102',valor:'41,50',situacao:'Pago'}
 const correta = {doc:visitante.docNumber,nome:'CLIENTE TESTE',ref:'900101',valor:'41,50',situacao:'Pago'}
 const tarefa = {id:'g1',etapa:'acompanhar',estado:'boleto',dados:{visitante:{docType:visitante.docType,docNumber:visitante.docNumber},valor:4150},portal:{ref:'900101'},arquivos:[]}
 const {g,p} = await cena({titulos:[outra,correta],cabecalhoDesalinhado:true},{tarefa})
 assert.equal(g.estado,'concluido'); assert.equal(p.geradas,0)
 assert.match(Buffer.from(g.arquivos.boleto,'base64').toString(),/BOLETO-900101/)
 assert.match(Buffer.from(g.arquivos.voucher,'base64').toString(),/VOUCHER-900101/)
})
