// Passos no portal da Taxa de Turismo Sustentável (SpeedGov/GeneXus), conferidos em 26/12/2026.
// O portal tem dois envios: "Confirmar Dados" (cadastro) e "Gerar Taxa com esses dados" (a guia).
import { readFile } from 'node:fs/promises'
export const PORTAL = 'https://speedgov.com.br/satjij/servlet/com.satweb.gerataxaturs'
export class ErroDoPortal extends Error {}

const LIVRES = /^(EV[A-Z0-9_]+\.ISVALID\.?|VALIDV?_[A-Z0-9_]+|[A-Z0-9_.]*(REFRESH|LOAD|START)\.?)$/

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
export function criarTrava() {
  const permitido = new Set(), barrados = [], enviados = []
  return {
    barrados, enviados,
    permitir(evento) { permitido.add(evento) },
    tem(evento) { return permitido.has(evento) },
    avaliar(metodo, url, corpo) {
      const pagina = /\.(formtaxatur|consultataxa|gerataxatur2|gerataxaturs)\b/i.exec(new URL(url).pathname)?.[1]?.toLowerCase()
      const eventos = eventosDoPedido(metodo, url, corpo)
      const bloquear = evento => { barrados.push(String(evento).slice(0, 60)); return 'barrado' }
      // Nenhum POST desconhecido ou evento de ação em outra página passa sem revisão.
      if (!pagina && (metodo !== 'GET' || eventos.length)) return bloquear(eventos[0] || metodo)
      if (!['GET', 'POST'].includes(metodo)) return bloquear(metodo)
      let unico = null
      for (const evento of eventos) {
        const nome = /'([^']+)'/.exec(evento)?.[1]
        if (nome && pagina === 'formtaxatur' && permitido.has(nome) && !unico) { unico = nome; continue }
        if (!nome && LIVRES.test(evento)) continue
        if (pagina === 'consultataxa' && ['IMPRIMIR BOLETO', 'IMPRIMIR VOUCHER'].includes(nome)) continue
        if (['gerataxatur2','gerataxaturs'].includes(pagina) && ['GERAR TAXA','REIMPRIMIR TAXA'].includes(nome)) continue
        return bloquear(evento)
      }
      if (unico) { permitido.delete(unico); enviados.push(unico); return 'unico' }
      return 'livre' 
    },
  }
}

export async function abrirPagina(navegador, trava, portal = PORTAL) {
  const casa = new URL(portal).host
  const ctx = await navegador.newContext({ locale: 'pt-BR', acceptDownloads: true, viewport: { width: 1280, height: 900 } })
  await ctx.route('**/*', async (rota) => {
    const r = rota.request(), u = new URL(r.url())
    if (!/^https?:$/.test(u.protocol)) return rota.continue()
    if (u.host !== casa) return rota.abort()
    const decisao = trava.avaliar(r.method(), r.url(), r.postData() || '')
    if (decisao === 'barrado') return rota.abort()
    if (decisao === 'livre') return rota.continue()
    // Envio único: se a conexão cai, o navegador reenvia sozinho e sairiam duas guias.
    // Por aqui o pedido sai uma vez só; sem resposta, a guia vai para conferência.
    try { await rota.fulfill({ response: await rota.fetch({ maxRetries: 0, maxRedirects: 0, timeout: 60000 }) }) } catch { await rota.abort().catch(() => {}) }
  })
  const page = await ctx.newPage(); page.setDefaultTimeout(25000)
  page.avisos = []; page.rapido = new URL(portal).hostname === '127.0.0.1'
  page.on('dialog', (d) => { if (d.type() === 'alert') page.avisos.push(d.message().slice(0, 300)); (d.type() === 'alert' || trava.tem('GERAR O BOLETO') ? d.accept() : d.dismiss()).catch(() => {}) })
  return page
}

// No portal simulado (local) as pausas são curtas; no verdadeiro, esperam a rede assentar.
const calma = async (page, ms = 400) => { if (page.rapido) return page.waitForTimeout(Math.min(ms, 120)); await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {}); await page.waitForTimeout(ms) }
const br = (iso) => iso.split('-').reverse().join('/')
export const centavos = (t) => { const d = String(t ?? '').replace(/[^\d,]/g, ''); if (!d) return null; const [r, c = ''] = d.split(','); return Number(r || 0) * 100 + Number(c.padEnd(2, '0').slice(0, 2)) }

async function menu(page, portal, botao, destino) {
  await page.goto(portal, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await page.click('#IMAGE1'); await page.waitForURL(/gerataxatur2/); await calma(page)
  await page.click(botao); await page.waitForURL(destino); await calma(page, 900)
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
export async function preencher(page, { chegada, saida, visitante: v }, portal = PORTAL) {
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
export async function enviarDados(page) {
  await page.click('#BUTTON1')
  await esperarAlgo(page, async () => await visivel(page, 'BUTTON4') || !!(await recado(page))); await calma(page, 1200)
  const pronto = await visivel(page, 'BUTTON4')
  const ler = (id) => page.$eval('#' + id, (e) => e.value).catch(() => '')
  return { pronto, qtde: Number(String(await ler('vTOTALDIAS')).replace(/\D/g, '')) || 0, valor: centavos(await ler('vVALORTOTAL')), recado: await recado(page) }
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
export async function consultar(page, { docType, docNumber }, portal = PORTAL) {
  await menu(page, portal, '#BUTTON3_MPAGE', /consultataxa/)
  await lista(page, 'vTAXATURTIPODOC', docType === 'PASSAPORTE' ? '4' : '1')
  await page.fill('#vTAXATURDOCNUM', docNumber); await page.press('#vTAXATURDOCNUM', 'Tab'); await calma(page, 1500)
  return page.$eval('#Grid1ContainerTbl', (t, doc) => {
    const limpo = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '')
    const col = {}; [...t.querySelectorAll('thead th')].forEach((h, i) => { col[limpo(h.textContent)] = i })
    return [...t.querySelectorAll('tbody tr')].map((tr, linha) => {
      const td = [...tr.children], ler = (n) => (td[col[n]]?.innerText || td[col[n]]?.textContent || '').trim()
      return { linha, doc: limpo(ler('NDOCUMENTO') || ler('NODOCUMENTO')), ref: ler('TITULO').replace(/\D/g, ''), valor: ler('VALORDATAXA'), situacao: ler('STATUS'), boleto: col.BOLETO, voucher: col.VOUCHER }
    }).filter((l) => l.doc === limpo(doc) && l.ref)
  }, docNumber)
}
export const estaPago = (s) => ['pago', 'paga', 'quitado', 'quitada', 'liquidado', 'liquidada', 'baixado', 'baixada', 'recebido', 'recebida', 'pagamento confirmado'].includes(String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase())

// Baixa o PDF da linha. O navegador pode entregar como download (na página ou em
// aba nova) ou como resposta; vale o primeiro que chegar inteiro.
export async function baixar(page, linha, coluna) {
  const ctx = page.context(), alvo = page.locator('#Grid1ContainerTbl tbody tr').nth(linha.linha).locator('td').nth(linha[coluna]).locator('a,img,input,button').first()
  if (!(await alvo.count())) return null
  let pdf = null; const abas = [], guardar = (b) => { if (!pdf && b?.subarray(0, 5).toString() === '%PDF-') pdf = b }
  const baixou = async (d) => { const c = await d.path().catch(() => null); if (c) guardar(await readFile(c)) }
  const abriu = (p) => { abas.push(p); p.on('download', baixou) }
  const veio = async (r) => {
    if (!/application\/pdf/i.test(r.headers()['content-type'] || '')) return
    guardar(await r.body().catch(() => null))
    // O visualizador do navegador às vezes troca o arquivo pela página dele: busca o original.
    if (!pdf && r.request().method() === 'GET' && new URL(r.url()).origin === new URL(page.url()).origin) guardar(await ctx.request.get(r.url(), { maxRedirects: 0 }).then((x) => x.ok() ? x.body() : null).catch(() => null))
  }
  ctx.on('response', veio); ctx.on('page', abriu); page.on('download', baixou)
  try {
    await alvo.click({ timeout: 8000 }); await esperarAlgo(page, () => !!pdf, 25000)
    return pdf
  } finally { ctx.off('response', veio); ctx.off('page', abriu); page.off('download', baixou); for (const a of abas) await a.close().catch(() => {}) }
}
