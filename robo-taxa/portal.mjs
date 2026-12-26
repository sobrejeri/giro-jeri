// Passos no portal da Taxa de Turismo Sustentável (SpeedGov/GeneXus), conferidos em 26/12/2026.
// O portal tem dois envios: "Confirmar Dados" (cadastro) e "Gerar Taxa com esses dados" (a guia).
import { readFile } from 'node:fs/promises'
export const PORTAL = 'https://speedgov.com.br/satjij/servlet/com.satweb.gerataxaturs'
export class ErroDoPortal extends Error {}

const LIVRES = /^(EV[A-Z0-9_]+\.ISVALID\.?|VALIDV?_[A-Z0-9_]+|[A-Z0-9_.]*(REFRESH|LOAD|START)\.?)$/

// Botões que só trocam de página, com os nomes vistos no portal oficial em 26/12/2026.
const MENU = { gerataxaturs: /^E?'PORTUGU[EÊê]S'\.?$/, gerataxatur2: /^E?'?(GERAR|REIMPRIMIR) TAXA(_MPAGE)?'?\.?$/ }

// Quais eventos o pedido dispara. O corpo de qualquer campo cita "GERAR O BOLETO"
// no texto do aviso, então vale só o nome do evento, nunca o texto solto.
export function eventosDoPedido(metodo, url, corpo = '') {
  if (metodo === 'GET') {
    let u = url; try { u = decodeURIComponent(url.replace(/\+/g, ' ')) } catch { /* usa o original */ }
    return [...u.matchAll(/E?'([A-Z][A-Z ]+)'/g)].map((m) => m[0])
  }
  try { const j = JSON.parse(corpo); if (Array.isArray(j.events)) return j.events.map(String) } catch { /* não é JSON */ }
  try { const n = JSON.parse(new URLSearchParams(corpo).get('GXState'))._EventName; if (n) return [String(n)] } catch { /* formato desconhecido */ }
  return ['DESCONHECIDO']
}

// Trava de rede: cada envio sensível precisa de uma permissão, e ela vale uma vez só.
// O portal põe no fim do nome o número da linha clicada: E'IMPRIMIR BOLETO'.0001
const IMPRESSOES = {
  boleto: /^(?:E?'IMPRIMIR BOLETO'\.?|EVIMP\.CLICK\.?)(\d{4})?$/,
  voucher: /^(?:E?'IMPRIMIR VOUCHER'\.?|EVVOUCHER\.CLICK\.?)(\d{4})?$/,
}
// Diagnóstico somente de metadados técnicos da ação bloqueada. Não registra o
// corpo, query string, documento, URL completa ou mensagens do portal.
function resumirBloqueio(metodo, url, corpo, evento) {
  const rota = /com\.satweb\.([a-z][a-z0-9_]{0,40})$/i.exec(new URL(url).pathname)?.[1] || 'outra-rota'
  let formato = metodo === 'GET' ? 'consulta' : 'desconhecido'
  if (metodo === 'POST') {
    try {
      const j = JSON.parse(corpo)
      if (Array.isArray(j.events)) formato = 'json-events-' + (j.events.every(x => typeof x === 'string') ? 'texto' : 'objeto')
      else formato = 'json-sem-eventos'
    } catch {
      try { const p = new URLSearchParams(corpo); formato = p.has('GXState') ? 'form-GXState' : 'form-sem-GXState' } catch { /* sem metadados */ }
    }
  }
  const e = String(evento || '')
  const tecnico = /^(?:E[A-Z_][A-Z0-9_.]{0,48}|E?'[A-Z_]{1,40}'\.?|DESCONHECIDO)$/i.test(e) ||
    /^E?'[A-Z_ ]{1,45}'\.?$/i.test(e) && /\b(?:IMPRIMIR|IMPRIME|REIMPRIMIR|BOLETO|VOUCHER|TAXA|GUIA|TITULO|PAGAMENTO|PRINT)\b/i.test(e)
  return [metodo, rota, formato, tecnico ? e : 'nome-nao-tecnico'].join('/')
}
export function criarTrava() {
  let impressao = null, linhaImpressa = null
  const permitido = new Set(), barrados = [], enviados = [], diagnosticos = []
  return {
    barrados, enviados, diagnosticos,
    permitir(evento) { permitido.add(evento) },
    tem(evento) { return permitido.has(evento) },
    // Libera um documento de uma linha: outra linha da lista continua barrada.
    iniciarImpressao(tipo, linha = null) { if (IMPRESSOES[tipo]) { impressao = tipo; linhaImpressa = linha } },
    terminarImpressao() { impressao = null; linhaImpressa = null },
    avaliar(metodo, url, corpo) {
      const pagina = /\.(formtaxatur|consultataxa|gerataxatur2|gerataxaturs)\b/i.exec(new URL(url).pathname)?.[1]?.toLowerCase()
      const eventos = eventosDoPedido(metodo, url, corpo)
      const bloquear = evento => { barrados.push(String(evento).slice(0, 60)); if (impressao) diagnosticos.push(resumirBloqueio(metodo, url, corpo, evento)); return 'barrado' }
      // Nenhum POST desconhecido ou evento de ação em outra página passa sem revisão.
      if (!pagina && (metodo !== 'GET' || eventos.length)) return bloquear(eventos[0] || metodo)
      if (!['GET', 'POST'].includes(metodo)) return bloquear(metodo)
      let unico = null
      for (const evento of eventos) {
        const nome = /'([^']+)'/.exec(evento)?.[1]
        if (nome && pagina === 'formtaxatur' && permitido.has(nome) && !unico) { unico = nome; continue }
        if (!nome && LIVRES.test(evento)) continue
        const daLinha = pagina === 'consultataxa' && impressao && IMPRESSOES[impressao].exec(evento)
        if (daLinha && (!daLinha[1] || !linhaImpressa || daLinha[1] === linhaImpressa)) continue
        if (MENU[pagina]?.test(evento)) continue
        return bloquear(evento)
      }
      if (unico) { permitido.delete(unico); enviados.push(unico); return 'unico' }
      return 'livre'
    },
  }
}

const codigo = (m) => /ERR_[A-Z0-9_]+|\bE[A-Z]{4,}\b/.exec(m || '')?.[0] || (/timeout/i.test(m || '') ? 'demorou demais' : 'sem resposta')

export async function abrirPagina(navegador, trava, portal = PORTAL) {
  const casa = new URL(portal).host
  const ctx = await navegador.newContext({ locale: 'pt-BR', acceptDownloads: true, viewport: { width: 1280, height: 900 } })
  const nossos = new WeakSet(), quedas = [] // pedidos que a própria trava cortou não contam como queda
  await ctx.route('**/*', async (rota) => {
    const r = rota.request(), u = new URL(r.url())
    if (!/^https?:$/.test(u.protocol)) return rota.continue()
    if (u.host !== casa) { nossos.add(r); if (r.resourceType() === 'document') page.foraDaCasa.push(u.host.slice(0, 60)); return rota.abort() }
    const decisao = trava.avaliar(r.method(), r.url(), r.postData() || '')
    if (decisao === 'barrado') { nossos.add(r); return rota.abort() }
    if (decisao === 'livre') return rota.continue()
    // Envio único: se a conexão cai, o navegador reenvia sozinho e sairiam duas guias.
    // Por aqui o pedido sai uma vez só; sem resposta, a guia vai para conferência.
    try { await rota.fulfill({ response: await rota.fetch({ maxRetries: 0, maxRedirects: 0, timeout: 60000 }) }) } catch (e) { nossos.add(r); quedas.push(codigo(e.message)); await rota.abort().catch(() => {}) }
  })
  const page = await ctx.newPage(); page.setDefaultTimeout(25000)
  // Quedas de rede em páginas e envios do portal: só o código do erro, nunca o conteúdo.
  const vale = (r) => ['document', 'xhr', 'fetch'].includes(r.resourceType()) && r.url().includes(casa) && !nossos.has(r)
  page.on('requestfailed', (r) => { const e = r.failure()?.errorText || ''; if (vale(r) && !/ERR_ABORTED/.test(e)) quedas.push(codigo(e)) })
  page.on('response', (r) => { if (r.status() >= 500 && vale(r.request())) quedas.push('HTTP ' + r.status()) })
  page.quedas = quedas; page.trava = trava; page.barrados = trava.barrados; page.foraDaCasa = []; page.avisos = []; page.rapido = new URL(portal).hostname === '127.0.0.1'
  page.on('dialog', (d) => { if (d.type() === 'alert') page.avisos.push(d.message().slice(0, 300)); (d.type() === 'alert' || trava.tem('GERAR O BOLETO') ? d.accept() : d.dismiss()).catch(() => {}) })
  return page
}

// No portal simulado (local) as pausas são curtas; no verdadeiro, esperam a rede assentar.
const calma = async (page, ms = 400) => { if (page.rapido) return page.waitForTimeout(Math.min(ms, 120)); await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {}); await page.waitForTimeout(ms) }
const br = (iso) => iso.split('-').reverse().join('/')
export const centavos = (t) => { const d = String(t ?? '').replace(/[^\d,]/g, ''); if (!d) return null; const [r, c = ''] = d.split(','); return Number(r || 0) * 100 + Number(c.padEnd(2, '0').slice(0, 2)) }

// Repete do zero uma etapa que não grava nada (abrir, preencher, consultar) se a rede cair no meio.
// Os dois envios que gravam nunca passam por aqui.
async function insistir(page, etapa, vezes = 4) {
  for (let i = 1; ; i++) {
    page.quedas.length = 0; const antes = page.barrados.length; let erro = null
    try { const r = await etapa(); if (!page.quedas.length && page.barrados.length === antes) return r } catch (e) { erro = e }
    if (page.barrados.length > antes) throw new ErroDoPortal(`O robô bloqueou por segurança um passo do portal que ele não conhece (${page.barrados[antes]}).`)
    if (erro instanceof ErroDoPortal && !page.quedas.length) throw erro
    if (i >= vezes) throw new ErroDoPortal(page.quedas.length ? `A conexão com o portal caiu ${vezes} vezes seguidas (${[...new Set(page.quedas)].slice(0, 3).join(', ')}).` : 'O portal demorou demais para responder.')
    await page.waitForTimeout(page.rapido ? 50 : 4000 * i)
  }
}

// Antes de um envio único: garante que o portal responde e deixa a conexão aberta.
// Lê só um arquivo público da página, sem tocar no pedido.
export async function aquecer(page, portal = PORTAL) {
  const alvo = await page.evaluate(() => [...document.scripts].map((x) => x.src).find((x) => x.startsWith(location.origin))) || portal
  for (let i = 1; ; i++) {
    let erro
    try { const r = await page.context().request.get(alvo, { timeout: 20000, maxRetries: 0 }); if (r.status() < 500) return; erro = 'HTTP ' + r.status() } catch (e) { erro = codigo(e.message) }
    if (i >= 4) throw new ErroDoPortal(`O portal parou de responder antes do envio (${erro}). Nada foi enviado nesta etapa.`)
    await page.waitForTimeout(page.rapido ? 50 : 3000 * i)
  }
}

async function chegar(page, destino) {
  const antes = page.barrados.length
  await esperarAlgo(page, () => destino.test(page.url()) || page.quedas.length > 0 || page.barrados.length > antes, 30000)
  if (!destino.test(page.url())) throw new Error('não chegou')
  await page.waitForLoadState('load'); await calma(page)
}
async function menu(page, portal, botao, destino) {
  await page.goto(portal, { waitUntil: 'load', timeout: 60000 }); await calma(page)
  await page.click('#IMAGE1'); await chegar(page, /gerataxatur2/)
  await page.click(botao); await chegar(page, destino); await calma(page, 600)
}

// Campo travado pelo portal (cadastro antigo) não é forçado: a conferência acusa se o valor for outro.
async function texto(page, id, valor) {
  const c = page.locator('#' + id); if (!(await c.isEditable())) return
  await c.fill(String(valor || '')); await c.press('Tab'); await calma(page, 200)
}
async function data(page, id, iso) {
  const c = page.locator('#' + id); if (!(await c.isEditable())) return
  await c.click(); await c.press('Control+A'); await c.press('Backspace')
  await c.pressSequentially(br(iso).replace(/\D/g, ''), { delay: 35 }); await c.press('Tab'); await calma(page, 300)
}
async function lista(page, id, valor) {
  const c = page.locator('#' + id); if (!(await c.isEnabled())) return
  const feito = await c.selectOption(valor, { timeout: 12000 }).catch(() => [])
  if (!feito.length) throw new ErroDoPortal('O portal não tem mais uma das opções escolhidas. Atualize as listas.')
  await calma(page, 350)
}

// Preenche o formulário oficial. Não clica em nenhum botão de envio.
export const preencher = (page, pedido, portal = PORTAL) => insistir(page, () => preencherUmaVez(page, pedido, portal))
async function preencherUmaVez(page, { chegada, saida, visitante: v }, portal) {
  await menu(page, portal, '#BUTTON2_MPAGE', /formtaxatur/)
  await data(page, 'vTAXATURDATAINI', chegada); await data(page, 'vTAXATURDATAFIN', saida); await lista(page, 'vTAXATURMOTIVO', v.motive)
  await lista(page, 'vVISITANTEDOCTIPO', v.docType === 'PASSAPORTE' ? '4' : '1'); await texto(page, 'vVISITANTEDOCNUM', v.docNumber); await calma(page, 1200)
  await lista(page, 'vTAXATURSEXO', v.gender); await texto(page, 'vTAXATURNOME', v.name); await data(page, 'vTAXATURDATANASC', v.birth)
  await lista(page, 'vVISITANTESIT1', v.condition); await lista(page, 'vPAISID', v.countryId); await calma(page, 600)
  if (v.countryId === '76') { await lista(page, 'vVISITANTEUF', v.state); await lista(page, 'vVISITANTECIDADE', { label: v.city }) }
  else { await texto(page, 'vVISITANTEUF1', v.state); await texto(page, 'vVISITANTECIDADE1', v.city) }
  await texto(page, 'vPRPLGRTIP', v.streetType); await texto(page, 'vPRPLGRNOM', v.street); await texto(page, 'vPRPLGRNUM', v.number)
  await texto(page, 'vPRPFONERES', v.phone); await texto(page, 'vPRPEMAIL', v.email); await lista(page, 'vHOTELID1', v.hotelId)
  if (v.hotelId === '0') await texto(page, 'vVISITANTEHOTELOUT', v.hotelOther)
  await calma(page, 700)
}

// Relê a tela e compara campo a campo com o que foi pedido.
export async function conferir(page, { chegada, saida, visitante: v }) {
  const br76 = v.countryId === '76'
  const alvo = [['Chegada', 'vTAXATURDATAINI', br(chegada)], ['Saída', 'vTAXATURDATAFIN', br(saida)], ['Motivo', 'vTAXATURMOTIVO', v.motive], ['Tipo de documento', 'vVISITANTEDOCTIPO', v.docType === 'PASSAPORTE' ? '4' : '1'],
    ['Documento', 'vVISITANTEDOCNUM', v.docNumber], ['Gênero', 'vTAXATURSEXO', v.gender], ['Nome', 'vTAXATURNOME', v.name], ['Nascimento', 'vTAXATURDATANASC', br(v.birth)], ['Condição', 'vVISITANTESIT1', v.condition], ['País', 'vPAISID', v.countryId],
    ['Estado', br76 ? 'vVISITANTEUF' : 'vVISITANTEUF1', v.state], ['Cidade', br76 ? 'vVISITANTECIDADE' : 'vVISITANTECIDADE1', v.city], ['Tipo de rua', 'vPRPLGRTIP', v.streetType], ['Rua', 'vPRPLGRNOM', v.street], ['Número', 'vPRPLGRNUM', v.number],
    ['Telefone', 'vPRPFONERES', v.phone], ['E-mail', 'vPRPEMAIL', v.email], ['Hospedagem', 'vHOTELID1', v.hotelId], ...(v.hotelId === '0' ? [['Outra hospedagem', 'vVISITANTEHOTELOUT', v.hotelOther]] : [])]
  const igual = (a) => String(a || '').normalize('NFC').replace(/\s+/g, ' ').trim().toUpperCase(), so = (a) => igual(a).replace(/[^A-Z0-9]/g, ''), r = []
  for (const [campo, id, esperado] of alvo) {
    const [valor, rotulo] = await page.$eval('#' + id, (e) => [e.value, e.tagName === 'SELECT' ? e.options[e.selectedIndex]?.text : e.value]).catch(() => ['', ''])
    const f = ['Documento', 'Telefone'].includes(campo) ? so : igual
    r.push({ campo, ok: f(valor) === f(esperado) || f(rotulo) === f(esperado) })
  }
  return r
}

const visivel = (page, id) => page.locator('#' + id).isVisible().catch(() => false)
async function esperarAlgo(page, teste, limite = 40000) {
  const fim = Date.now() + (page.rapido ? 5000 : limite)
  while (Date.now() < fim) { if (await teste()) return true; await page.waitForTimeout(page.rapido ? 100 : 500) }
  return false
}
export async function recado(page) {
  const t = await page.$$eval('.gx-warning-message,.gx-error-message,.ErrorViewer,[id*=ErrorViewer]', (es) => es.filter((e) => e.offsetParent).map((e) => e.innerText.trim()).filter(Boolean)).catch(() => [])
  return [...new Set([...t, ...page.avisos])].join(' · ').slice(0, 250)
}

// 1º envio: "Confirmar Dados". Abre o 3º e o 4º passo, com o total. Ainda não há guia.
export function diasEntreDatas(chegada, saida) {
  const dias = (Date.parse(saida) - Date.parse(chegada)) / 86400000
  return Number.isInteger(dias) && dias >= 0 && dias <= 9 ? dias : null
}
export function lerDiasPortal(texto) {
  const s = String(texto ?? '').trim()
  return /^\d{1,2}$/.test(s) ? Number(s) : null
}
export async function enviarDados(page) {
  page.quedas.length = 0; await page.click('#BUTTON1')
  await esperarAlgo(page, async () => await visivel(page, 'BUTTON4') || page.quedas.length > 0 || !!(await recado(page))); await calma(page, 1200)
  const pronto = await visivel(page, 'BUTTON4')
  const ler = (id) => page.$eval('#' + id, (e) => e.value).catch(() => '')
  return { pronto, qtde: lerDiasPortal(await ler('vTOTALDIAS')), valor: centavos(await ler('vVALORTOTAL')), queda: page.quedas[0] || null, recado: await recado(page) }
}

// 2º envio: "Gerar Taxa com esses dados". A partir daqui a guia existe de verdade.
export async function gerarGuia(page) {
  await page.click('#BUTTON4')
  let ref = ''
  await esperarAlgo(page, async () => { ref = String(await page.$eval('#vTITNUM', (e) => e.value).catch(() => '')).replace(/\D/g, ''); return Number(ref) > 0 }, 60000)
  await calma(page, 800)
  return { ref: Number(ref) > 0 ? ref : null, recado: await recado(page) }
}

// "Reimprimir Taxa": só leitura. As colunas são achadas pelo título, porque há duas escondidas.
export const consultar = (page, documento, portal = PORTAL) => insistir(page, () => consultarUmaVez(page, documento, portal))
async function consultarUmaVez(page, { docType, docNumber }, portal) {
  // Tela de consulta já aberta: recarrega e aproveita. Se a sessão venceu, volta pelo menu.
  const reusar = page.naConsulta; page.naConsulta = false
  if (reusar) { await page.reload({ waitUntil: 'load', timeout: 20000 }).catch(() => {}); await calma(page, 200); page.quedas.length = 0 }
  if (!reusar || !/consultataxa/.test(page.url()) || !(await visivel(page, 'vTAXATURDOCNUM'))) await menu(page, portal, '#BUTTON3_MPAGE', /consultataxa/)
  await lista(page, 'vTAXATURTIPODOC', docType === 'PASSAPORTE' ? '4' : '1')
  // Só lê a lista depois que a resposta deste documento chegou.
  let chegou = false; const ouvir = (r) => { if (/consultataxa\?/.test(r.url())) chegou = true }
  page.on('response', ouvir)
  try {
    await page.fill('#vTAXATURDOCNUM', docNumber); await page.press('#vTAXATURDOCNUM', 'Tab')
    await esperarAlgo(page, () => chegou || page.quedas.length > 0, 20000)
  } finally { page.off('response', ouvir) }
  if (!chegou && !page.quedas.length) throw new ErroDoPortal('O portal demorou demais para responder.')
  await calma(page, page.consultaRapida ? 500 : 1500)
  return page.$eval('#Grid1ContainerTbl', (t, doc) => {
    const limpo = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '')
    const col = {}; [...t.querySelectorAll('thead th')].forEach((h, i) => { col[limpo(h.textContent)] = i })
    return [...t.querySelectorAll('tbody tr')].map((tr, linha) => {
      const td = [...tr.children], ler = (n) => (td[col[n]]?.innerText || td[col[n]]?.textContent || '').trim()
      return { linha, nome: ler('NOME'), doc: limpo(ler('NDOCUMENTO') || ler('NODOCUMENTO')), ref: ler('TITULO').replace(/\D/g, ''), valor: ler('VALORDATAXA'), situacao: ler('STATUS'), boleto: col.BOLETO, voucher: col.VOUCHER }
    }).filter((l) => l.doc === limpo(doc) && l.ref)
  }, docNumber)
}
export const estaPago = (s) => ['pago', 'paga', 'quitado', 'quitada', 'liquidado', 'liquidada', 'baixado', 'baixada', 'recebido', 'recebida', 'pagamento confirmado'].includes(String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase())

// Baixa o PDF da linha. O navegador pode entregar como download (na página ou em
// aba nova) ou como resposta; vale o primeiro que chegar inteiro.
export async function baixar(page, linha, coluna) {
  const ctx = page.context()
  if (!['boleto','voucher'].includes(coluna)) { page.falhaPdf = 'tipo de documento inválido'; return null }
  // Cabeçalho e linha podem ter estruturas diferentes. Localiza por CPF/passaporte
  // e título exatos na mesma linha; nunca por índice da coluna de impressão.
  const linhas = page.locator('#Grid1ContainerTbl tbody tr')
  const candidatas = await linhas.evaluateAll((rows, l) => {
    const limpo = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '')
    return rows.flatMap((row, i) => {
      const td = [...row.children].filter(e => e.tagName === 'TD')
      const valores = td.map(e => limpo(e.innerText || e.textContent))
      return valores.includes(l.doc) && valores.includes(l.ref) ? [i] : []
    })
  }, { doc: linha.doc, ref: linha.ref })
  if (candidatas.length !== 1) { page.falhaPdf = 'linha da guia não confirmada'; return null }
  const linhaExata = linhas.nth(candidatas[0])
  // Controles observados na reimpressão oficial: vIMP_0001 e vVOUCHER_0001.
  const seletor = coluna === 'boleto' ? 'img[id^="vIMP_"]' : 'img[id^="vVOUCHER_"]'
  const alvo = linhaExata.locator(seletor)
  if (await alvo.count() !== 1) { page.falhaPdf = 'controle de impressão não encontrado na linha da guia'; return null }
  // A resposta deve pertencer ao mesmo portal e ser um PDF completo; não segue redirecionamento.
  let pdf = null; const abas = [], antes = page.barrados.length, antesDiag = page.trava.diagnosticos.length
  const guardar = (b) => { if (!pdf && b?.length > 100 && b.length < 5e6 && b.subarray(0, 5).toString() === '%PDF-' && /%%EOF\s*$/.test(b.subarray(-1024).toString('latin1'))) pdf = b }
  const baixou = async (d) => { const c = await d.path().catch(() => null); if (c) guardar(await readFile(c).catch(() => null)) }
  const abriu = (p) => { abas.push(p); p.on('download', baixou) }
  // Só o nome da página ou do endereço que abriu no lugar do PDF, sem parâmetros.
  const comoVeio = () => {
    const nome = (u) => { try { return new URL(u).pathname.split('/').pop().replace(/[^a-z._]/gi, '').slice(0, 40) } catch { return '' } }
    const abertas = [...abas.map((a) => 'aba ' + nome(a.url())), ...page.frames().slice(1).map((f) => 'quadro ' + nome(f.url())), ...page.foraDaCasa.map((h) => 'outro endereço ' + h), ...(page.avisos.length ? ['aviso do portal'] : [])]
    return abertas.length ? ' (' + [...new Set(abertas)].slice(0, 4).join('; ') + ')' : ''
  }
  const veio = async (r) => {
    try {
      if (new URL(r.url()).origin !== new URL(page.url()).origin) return
      const h = r.headers(), tipo = h['content-type'] || '', disp = h['content-disposition'] || ''
      if (!/application\/(?:pdf|octet-stream)/i.test(tipo) && !/\.pdf\b/i.test(disp)) return
      guardar(await r.body().catch(() => null))
      if (!pdf && r.request().method() === 'GET') guardar(await ctx.request.get(r.url(), { maxRedirects: 0, maxRetries: 0 }).then(x => x.ok() ? x.body() : null).catch(() => null))
    } catch { /* ainda pode chegar pelo evento de download */ }
  }
  page.falhaPdf = null; page.foraDaCasa.length = 0; page.trava.iniciarImpressao(coluna, /_(\d{4})$/.exec(await alvo.getAttribute('id'))?.[1])
  ctx.on('response', veio); ctx.on('page', abriu); page.on('download', baixou)
  try {
    await alvo.click({ timeout: 8000 })
    await esperarAlgo(page, () => !!pdf || page.barrados.length > antes, 25000)
    if (!pdf) {
      const d = page.trava.diagnosticos[antesDiag] || ''
      page.falhaPdf = page.barrados.length > antes ? 'evento de impressão não reconhecido' + (d ? ' (' + d + ')' : '') : 'PDF não recebido' + comoVeio()
    }
    return pdf
  } catch { page.falhaPdf = 'controle de impressão sem resposta'; return null }
  finally { page.trava.terminarImpressao(); ctx.off('response', veio); ctx.off('page', abriu); page.off('download', baixou); for (const a of abas) { a.off('download', baixou); await a.close().catch(() => {}) } }
}
