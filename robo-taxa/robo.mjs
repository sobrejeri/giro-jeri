// Robô do teste com guia real. Fala só com a API do Turiva (chave própria) e com o portal.
// Nunca imprime dados pessoais e nunca repete um envio: cada etapa pede permissão ao servidor.
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { criarConsultas } from './consulta.mjs'
import { PORTAL, ErroDoPortal, centavos, abrirPagina, aquecer, baixar, conferir, consultar, criarTrava, diasEntreDatas, enviarDados, estaPago, gerarGuia, preencher, recado } from './portal.mjs'

const dormir = (ms) => new Promise((r) => setTimeout(r, ms))
const reais = (c) => c == null ? 'sem valor' : 'R$ ' + (c / 100).toFixed(2).replace('.', ',')
const b64 = (b) => Buffer.from(b).toString('base64')
class Encerrado extends Error {}

export function criarRobo({ api, token, portal = PORTAL, navegador, espera = 15 * 60_000, passo = 4000, diz = () => {} }) {
  async function chamar(caminho, corpo = {}, tentativas = 3) {
    for (let i = 1; ; i++) {
      try {
        const r = await fetch(api + '/api/taxa-real/robo' + caminho, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(30000) })
        if (r.ok) return await r.json()
        if (r.status < 500 && r.status !== 429) throw Object.assign(new Error('Servidor recusou: ' + r.status), { status: r.status })
        throw new Error('Servidor fora: ' + r.status)
      } catch (e) { if (e.status || i >= tentativas) throw e; await dormir(1500 * i) }
    }
  }
  const progresso = (id, para, extra = {}, n = 3) => chamar(`/${id}/progresso`, { para, ...extra }, n)
  const foto = (page) => page.screenshot({ fullPage: true }).then(b64).catch(() => null)

  // Espera a decisão do Admin com a página aberta, exatamente a que ele viu na foto.
  async function esperar(id, alvo) {
    const fim = Date.now() + espera
    while (Date.now() < fim) {
      const { estado } = await chamar(`/${id}/pulso`)
      if (estado === alvo) return
      if (['cancelado', 'apagado', 'parado'].includes(estado)) throw new Encerrado(estado)
      await dormir(passo)
    }
    throw new ErroDoPortal('Tempo de espera esgotado. Nenhuma guia foi gerada.')
  }

  async function fazerGuia({ id, dados }) {
    const trava = criarTrava(), page = await abrirPagina(navegador, trava, portal), v = dados.visitante
    const pulso = setInterval(() => chamar(`/${id}/pulso`, {}, 1).catch(() => {}), 20000)
    let gerou = false
    const parar = async (motivo) => { const f = await foto(page); diz('parado', page.quedas.join(',') || 'sem queda de rede'); await progresso(id, 'parado', { motivo, arquivos: f ? { parada: f } : {} }) }
    try {
      const antes = await consultar(page, v, portal)
      await preencher(page, dados, portal)
      const campos = await conferir(page, dados), errados = campos.filter((c) => !c.ok).map((c) => c.campo)
      if (errados.length) return await parar('O portal ficou com valor diferente em: ' + errados.join(', ') + '. Nada foi enviado.')
      await progresso(id, 'revisao', { portal: { campos, anteriores: antes.length }, arquivos: { revisao: await foto(page) } }); diz('esperando permissão para enviar os dados')

      await esperar(id, 'dados_liberados'); await aquecer(page, portal); await chamar(`/${id}/permissao`, { etapa: 'dados' }, 1); trava.permitir('CONFIRMAR DADOS')
      const r = await enviarDados(page)
      if (trava.barrados.length) return await parar('O portal pediu uma etapa que o robô não conhece (' + trava.barrados[0] + '). Nenhuma guia foi gerada.')
      if (!r.pronto && r.queda) return await parar(`A conexão com o portal caiu ao enviar os dados (${r.queda}). Nenhuma guia foi gerada.`)
      if (!r.pronto) return await parar('O portal não abriu o cálculo da taxa.' + (r.recado ? ' Veja o recado na captura protegida.' : '') + ' Nenhuma guia foi gerada.')
      // vTOTALDIAS mostra o intervalo entre chegada e saída, não o número de guias.
      // A emissão continua limitada a uma pessoa e ao valor esperado; qualquer divergência bloqueia.
      const dias = diasEntreDatas(dados.chegada, dados.saida)
      if (dias === null || r.qtde !== dias || r.valor !== dados.valor) return await parar(`O portal calculou ${r.qtde ?? 'sem quantidade'} dia(s) e ${reais(r.valor)}; o esperado era ${dias ?? 'período válido'} dia(s) e ${reais(dados.valor)}. Nenhuma guia foi gerada.`)
      await progresso(id, 'total', { portal: { qtde: r.qtde, valor: r.valor }, arquivos: { total: await foto(page) } }); diz('esperando permissão para gerar a guia')

      await esperar(id, 'guia_liberada'); await aquecer(page, portal)
      await chamar(`/${id}/permissao`, { etapa: 'guia', portal: { refs_antes: antes.map((l) => l.ref) } }, 1)
      gerou = true; trava.permitir('GERAR O BOLETO')
      const g = await gerarGuia(page), f = await foto(page), doc = { docType: v.docType, docNumber: v.docNumber }
      if (!g.ref || antes.some(l => l.ref === g.ref)) { diz('guia incerta'); return await progresso(id, 'conferir', { motivo: 'O portal não confirmou um número novo de guia.' + (g.recado ? ' Veja o recado na captura protegida.' : '') + ' Confira na reimpressão; o robô não associa automaticamente sem número confirmado.', visitante: doc, arquivos: f ? { resultado: f } : {} }, 8) }
      await progresso(id, 'boleto', { portal: { ref: g.ref, valor: dados.valor }, visitante: doc, arquivos: f ? { resultado: f } : {} }, 8); diz('guia gerada')
      await acompanhar({ id, dados: { visitante: doc }, estado: 'boleto', portal: { ref: g.ref }, arquivos: [] }, page).catch(() => diz('boleto fica para a próxima conferência'))
    } catch (e) {
      if (e instanceof Encerrado) return diz('encerrado pelo Admin')
      if (gerou) return void await progresso(id, 'conferir', { motivo: 'O robô perdeu a tela depois da ordem de gerar. Vai procurar a guia na reimpressão.', visitante: { docType: v.docType, docNumber: v.docNumber } }, 8).catch(() => {})
      await parar(e instanceof ErroDoPortal ? (/Nenhuma guia/.test(e.message) ? e.message : e.message + ' Nenhuma guia foi gerada.') : 'O portal não respondeu como esperado. Nenhuma guia foi gerada.').catch(() => {})
    } finally { clearInterval(pulso); await page.context().close().catch(() => {}) }
  }

  // Só leitura: acha a guia pelo número, baixa o boleto, confere o pagamento e baixa o voucher.
  async function acompanhar(t, aberta) {
    const page = aberta || await abrirPagina(navegador, criarTrava(), portal), v = t.dados.visitante
    try {
      const linhas = await consultar(page, v, portal), antes = t.portal.refs_antes || []
      if (t.estado === 'conferir') {
        const novas = linhas.filter((l) => !antes.includes(l.ref))
        if (novas.length !== 1) return await progresso(t.id, 'conferir', { portal: { conferido: true }, motivo: novas.length ? 'Há mais de uma guia nova neste documento. Confira direto no portal.' : 'Nenhuma guia nova apareceu no portal até agora.' })
        return await progresso(t.id, 'conferir', { portal: { conferido: true }, motivo: 'Uma nova guia apareceu, mas o número não foi confirmado na emissão. Confira diretamente no portal antes de associar o boleto.' })
      }
      const linha = linhas.find((l) => l.ref === t.portal.ref), estado = t.estado === 'pago' ? 'pago' : 'boleto'
      if (linha && centavos(linha.valor) !== (t.dados.valor ?? t.portal.valor ?? 4150)) return await progresso(t.id, t.estado, { portal: { conferido: true }, motivo: 'Valor da guia diferente do teste. Confira manualmente no portal.' })
      if (!linha) return await progresso(t.id, estado, { portal: { conferido: true }, motivo: 'A guia ainda não apareceu na reimpressão do portal.' })
      const base = { ref: linha.ref, situacao: linha.situacao, conferido: true }, arquivos = {}
      if (!t.arquivos.includes('boleto')) {
        const p = await baixar(page, linha, 'boleto')
        if (p) { arquivos.boleto = b64(p); diz('boleto PDF salvo') } else diz('boleto PDF pendente:', page.falhaPdf || 'sem arquivo')
      }
      const pago = estaPago(linha.situacao)
      if (!pago) return await progresso(t.id, estado, { portal: base, visitante: { docType: v.docType, docNumber: v.docNumber }, arquivos, motivo: !t.arquivos.includes('boleto') && !arquivos.boleto ? 'Boleto oficial ainda indisponível: ' + (page.falhaPdf || 'PDF não recebido') + '.' : null })
      if (t.estado === 'conferir') await progresso(t.id, 'boleto', { portal: base, visitante: { docType: v.docType, docNumber: v.docNumber } })
      const voucher = await baixar(page, linha, 'voucher')
      if (voucher) arquivos.voucher = b64(voucher)
      await progresso(t.id, voucher ? 'concluido' : 'pago', { portal: base, arquivos, motivo: voucher ? null : 'Pago. O voucher ainda não está disponível no portal.' }); diz(voucher ? 'voucher salvo' : 'pago, aguardando voucher')
    } finally { if (!aberta) await page.context().close().catch(() => {}) }
  }

  return {
    async rodada() {
      const { tarefa } = await chamar('/proximo')
      if (!tarefa) return false
      diz(tarefa.etapa)
      if (tarefa.etapa === 'preencher') await fazerGuia(tarefa); else await acompanhar(tarefa)
      return true
    },
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { ROBO_TAXA_TOKEN: token, TURIVA_API = 'https://giro-jeri-api.onrender.com', PORTAL_URL = PORTAL } = process.env, local = (u) => ['127.0.0.1', 'localhost'].includes(new URL(u).hostname)
  if (String(token || '').length < 32) { console.error('Falta ROBO_TAXA_TOKEN (o mesmo da API, com 32 letras ou mais).'); process.exit(1) }
  if (!TURIVA_API.startsWith('https://') && !local(TURIVA_API)) { console.error('TURIVA_API precisa ser https.'); process.exit(1) }
  if (PORTAL_URL !== PORTAL && !local(PORTAL_URL)) { console.error('PORTAL_URL só pode mudar para um portal simulado local.'); process.exit(1) }
  const diz = (...x) => console.log(new Date().toISOString(), ...x)
  const api = TURIVA_API.replace(/\/$/, '')
  let navegador = null, abrindo = null, saindo = false
  // Um navegador só para as duas filas; se ele cair, a próxima rodada abre outro.
  const abrirNavegador = async () => {
    if (navegador?.isConnected()) return navegador
    abrindo ||= chromium.launch({ executablePath: process.env.ROBO_CHROMIUM || undefined, args: ['--disable-dev-shm-usage', '--disable-gpu'] }).finally(() => { abrindo = null })
    return (navegador = await abrindo)
  }
  const consultas = criarConsultas({ api, token, portal: PORTAL_URL, abrirNavegador, diz })
  for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { saindo = true; consultas.parar() })
  // Cada fila tem a sua vez: uma guia esperando o Admin não segura as buscas.
  const fila = async (nome, rodada, folga) => {
    let desligada = false
    while (!saindo) {
      try { const fez = await rodada(); desligada = false; if (!fez) await dormir(folga) } catch (e) {
        if (saindo) return
        if (e.status === 404) { if (!desligada) diz(nome + ' desligada no servidor.'); desligada = true; await dormir(60000) }
        else { diz(nome + ': nova tentativa em 30 s:', e.message.slice(0, 120)); await dormir(30000) }
      }
    }
  }
  diz('Robô ligado.')
  await Promise.all([
    fila('Guia real', async () => criarRobo({ api, token, portal: PORTAL_URL, navegador: await abrirNavegador(), diz }).rodada(), 12000),
    fila('Busca por documento', () => consultas.rodada(), 50),
  ])
  await navegador?.close().catch(() => {})
}
