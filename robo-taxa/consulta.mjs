// Busca por documento: lê na hora a tela "Reimprimir Taxa" e devolve a lista ou um PDF.
// Só leitura: a trava desta página nunca recebe permissão para confirmar dados nem gerar guia.
// Nada é gravado e nenhum dado pessoal aparece no registro.
import { ErroDoPortal, abrirPagina, baixar, centavos, consultar, criarTrava, estaPago } from './portal.mjs'

const simples = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()
// Só o suficiente para a pessoa se reconhecer: o nome completo não sai do robô.
export const nomeCurto = (n) => { const p = String(n || '').trim().split(/\s+/).filter(Boolean); return p.length > 1 ? p[0] + ' ' + p.at(-1)[0] + '.' : p[0] || '' }
// O portal mostra os dois ícones em todas as linhas; a situação diz qual deles vale.
export function resumir(l) {
  const s = simples(l.situacao), paga = estaPago(l.situacao), morta = /cancel|isent|estorn/.test(s), aberta = /^(?:abert[oa]|lancad[oa]|pendente|vencid[oa]|a pagar|aguardando pagamento)$/.test(s)
  return { ref: l.ref, nome: nomeCurto(l.nome), valor: centavos(l.valor), situacao: l.situacao, paga, boleto: !paga && !morta && aberta, voucher: paga && !morta }
}

export function criarConsultas({ api, token, portal, abrirNavegador, diz = () => {}, prazo = 55_000, guarda = 180_000 }) {
  const parada = new AbortController()
  let aberta = null // página deixada na tela de consulta, para o PDF e a próxima busca saírem mais rápido
  const chamar = async (caminho, corpo = {}) => {
    const r = await fetch(api + '/api/taxa-consulta/robo' + caminho, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: JSON.stringify(corpo), signal: AbortSignal.any([parada.signal, AbortSignal.timeout(40000)]) })
    if (!r.ok) throw Object.assign(new Error('Servidor respondeu ' + r.status), { status: r.status })
    return r.json()
  }
  const fechar = async () => { const a = aberta; aberta = null; if (a) { clearTimeout(a.relogio); await a.page.context().close().catch(() => {}) } }
  const guardar = () => { clearTimeout(aberta.relogio); aberta.relogio = setTimeout(fechar, guarda); aberta.relogio.unref?.() }

  async function abrir() {
    if (aberta && !aberta.page.isClosed()) { clearTimeout(aberta.relogio); return aberta }
    const page = await abrirPagina(await abrirNavegador(), criarTrava(), portal); page.consultaRapida = true
    return (aberta = { page, chave: null, linhas: [] })
  }
  async function listar(a, t) {
    a.chave = null; a.linhas = await consultar(a.page, t, portal); a.chave = t.docType + t.docNumber; a.page.naConsulta = true
    return a.linhas
  }
  async function fazer(t) {
    const a = await abrir()
    if (t.tipo === 'lista') return { itens: (await listar(a, t)).map(resumir).sort((x, y) => y.ref - x.ref) }
    for (let vez = 1; ; vez++) {
      // Confirma a situação na Prefeitura novamente antes de entregar qualquer PDF:
      // o pagamento pode ter mudado desde a lista mostrada na tela.
      const linhas = await listar(a, t), linha = linhas.find((l) => l.ref === t.ref)
      if (!linha || !resumir(linha)[t.tipo]) return { erro: 'sumiu' }
      const pdf = await baixar(a.page, linha, t.tipo)
      if (pdf) return { pdf: Buffer.from(pdf).toString('base64') }
      diz('PDF não veio:', a.page.falhaPdf || 'sem arquivo')
      if (vez === 2) return { erro: 'semPdf' }
      a.chave = null // a tela pode ter vencido: refaz a consulta uma vez
    }
  }
  return {
    parar: () => parada.abort(),
    fechar,
    async rodada() {
      const { tarefa: t } = await chamar('/proxima')
      if (!t) return false
      let relogio, r; const i = Date.now()
      try {
        const passou = new Promise((_, erro) => { relogio = setTimeout(() => erro(new ErroDoPortal('prazo')), prazo) })
        r = await Promise.race([fazer(t), passou]); if (aberta) guardar()
      } catch (e) { r = { erro: e.message === 'prazo' ? 'demorou' : 'portal' }; await fechar() } finally { clearTimeout(relogio) }
      diz('busca', t.tipo, r.erro || 'ok', Math.round((Date.now() - i) / 1000) + ' s')
      await chamar('/' + t.id, r)
      return true
    },
  }
}
