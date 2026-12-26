import { Router } from 'express'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { cofre, ehPdf, ehPng, guiaRealLigada, limiteGuias, prepararGuiaReal, tokenDoRoboConfere } from '../services/taxaJeri/guiaReal.js'

const lists = JSON.parse(readFileSync(new URL('../services/taxaJeri/portal-lists.json', import.meta.url), 'utf8'))
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ACOES = { 'liberar-dados': 'liberar_dados', 'liberar-guia': 'liberar_guia', cancelar: 'cancelar', 'tentar-de-novo': 'tentar_de_novo', 'conferir-agora': 'conferir_agora', apagar: 'apagar' }
const FOTOS = ['revisao', 'total', 'resultado', 'parada'], PDFS = ['boleto', 'voucher']
const texto = (x, n) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, n)

// Só passa adiante o que o Admin precisa ver, sem dado pessoal: o resto fica nas fotos cifradas.
function portalLimpo(p = {}) {
  const r = {}
  if (Array.isArray(p.campos)) r.campos = p.campos.slice(0, 30).map((c) => ({ campo: texto(c?.campo, 40), ok: c?.ok === true }))
  if (Number.isInteger(p.qtde)) r.qtde = p.qtde
  if (Number.isInteger(p.anteriores)) r.anteriores = p.anteriores
  if (Number.isInteger(p.valor)) r.valor = p.valor
  if (p.ref) r.ref = texto(p.ref, 20).replace(/\D/g, '')
  if (p.situacao) r.situacao = texto(p.situacao, 40)
  if (Array.isArray(p.refs_antes)) r.refs_antes = p.refs_antes.slice(0, 200).map((x) => texto(x, 20).replace(/\D/g, ''))
  if (p.conferido === true) r.conferido_em = new Date().toISOString()
  return r
}

export function createGuiaRealRouter({ db, authenticate, requireAdmin, env = process.env, now = () => Date.now() }) {
  const router = Router(), ligada = guiaRealLigada(env), caixa = ligada ? cofre(env.ROBO_TAXA_TOKEN) : null
  router.use((_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next() })
  const rpc = async (nome, args) => { const { data, error } = await db.rpc('turiva_guia_real_' + nome, args); if (error) throw error; return data }
  const falha = (res, e) => {
    const c = String(e?.code || ''), m = String(e?.message || '')
    if (m.includes('GUIA_LIMITE')) return res.status(409).json({ error: 'O limite de guias reais deste teste já foi usado.', cliente: true })
    if (c === '42501') return res.status(403).json({ error: 'Só o Admin pode usar o teste real.', cliente: true })
    if (c === '23505') return res.status(409).json({ error: 'Essa etapa já mudou. Atualize a tela.', cliente: true })
    if (c === 'P0002') return res.status(404).json({ error: 'Pedido não encontrado.', cliente: true })
    if (c === '22023') return res.status(400).json({ error: 'Confira os dados.', cliente: true })
    console.warn('[guia-real] indisponível', c || 'erro')
    return res.status(503).json({ error: 'O teste real está indisponível agora. Confira se o SQL foi aplicado.', cliente: true })
  }

  // ── Robô: chave própria, sem acesso ao banco nem às rotas do Admin ──
  const robo = Router()
  robo.use((req, res, next) => {
    if (!ligada) return res.status(404).json({ error: 'Desligado.' })
    if (!tokenDoRoboConfere(req.headers.authorization, env.ROBO_TAXA_TOKEN)) return res.status(401).json({ error: 'Não autorizado.' })
    next()
  })
  robo.param('id', (req, res, next, id) => UUID.test(id) ? next() : res.status(404).json({ error: 'Pedido não encontrado.' }))
  robo.post('/proximo', async (_req, res) => {
    try {
      const t = await rpc('robo', { p_acao: 'proximo' })
      if (!t) return res.json({ tarefa: null })
      return res.json({ tarefa: { ...t, dados: JSON.parse(caixa.abrir(t.id + ':dados', t.dados)) } })
    } catch (e) { return falha(res, e) }
  })
  robo.post('/:id/pulso', async (req, res) => { try { return res.json(await rpc('robo', { p_acao: 'pulso', p_id: req.params.id })) } catch (e) { return falha(res, e) } })
  robo.post('/:id/permissao', async (req, res) => {
    try { return res.json(await rpc('robo', { p_acao: 'permissao', p_id: req.params.id, p_args: { etapa: texto(req.body?.etapa, 10), portal: portalLimpo(req.body?.portal) } })) } catch (e) { return falha(res, e) }
  })
  robo.post('/:id/progresso', async (req, res) => {
    try {
      const id = req.params.id.toLowerCase(), b = req.body || {}, arquivos = {}
      for (const [tipo, base64] of Object.entries(b.arquivos || {})) {
        const bytes = Buffer.from(String(base64), 'base64')
        if (!(FOTOS.includes(tipo) && ehPng(bytes)) && !(PDFS.includes(tipo) && ehPdf(bytes))) return res.status(400).json({ error: 'Arquivo inválido.' })
        arquivos[tipo] = caixa.fechar(id + ':' + tipo, bytes)
      }
      const args = { para: texto(b.para, 20), motivo: b.motivo ? texto(b.motivo, 400) : null, portal: portalLimpo(b.portal), arquivos }
      // Depois da guia, o robô só precisa do documento para consultar o pagamento.
      if (['boleto', 'conferir'].includes(b.para) && b.visitante?.docNumber) args.dados = caixa.fechar(id + ':dados', JSON.stringify({ visitante: { docType: b.visitante.docType === 'PASSAPORTE' ? 'PASSAPORTE' : 'CPF', docNumber: texto(b.visitante.docNumber, 20) }, valor: lists.fee }))
      return res.json(await rpc('robo', { p_acao: 'progresso', p_id: id, p_args: args }))
    } catch (e) { return falha(res, e) }
  })
  router.use('/robo', robo)

  // ── Admin ──
  router.use(authenticate, requireAdmin)
  router.get('/', async (req, res) => {
    if (!ligada) return res.json({ ligada: false })
    try {
      const r = await rpc('ver', { p_actor: req.user.id }), max = limiteGuias(env)
      const { refs_antes: _oculto, ...portal } = r.guia?.portal || {}
      return res.json({ ligada: true, robo: !!r.robo_visto_em && now() - Date.parse(r.robo_visto_em) < 90_000, robo_visto_em: r.robo_visto_em, limite: max, geradas: r.geradas, valor: lists.fee, guia: r.guia ? { ...r.guia, portal } : null })
    } catch (e) { return falha(res, e) }
  })
  router.use((_req, res, next) => ligada ? next() : res.status(404).json({ error: 'O teste real está desligado no servidor.', cliente: true }))
  router.post('/', async (req, res) => {
    const p = prepararGuiaReal(req.body, lists, now())
    if (p.error) return res.status(400).json({ error: p.error, cliente: true })
    try {
      const id = randomUUID()
      await rpc('criar', { p_actor: req.user.id, p_id: id, p_dados: caixa.fechar(id + ':dados', JSON.stringify(p.dados)), p_resumo: p.resumo, p_max: limiteGuias(env) })
      return res.status(201).json({ id })
    } catch (e) { return falha(res, e) }
  })
  router.post('/:id/:acao', async (req, res) => {
    const acao = ACOES[req.params.acao]
    if (!UUID.test(req.params.id) || !acao) return res.status(404).json({ error: 'Ação indisponível.' })
    if (acao === 'liberar_guia' && req.body?.ciente !== true) return res.status(400).json({ error: 'Confirme que a guia é verdadeira e precisa ser paga.', cliente: true })
    try { await rpc('decidir', { p_actor: req.user.id, p_id: req.params.id, p_acao: acao, p_max: limiteGuias(env) }); return res.json({ ok: true }) } catch (e) { return falha(res, e) }
  })
  router.get('/:id/arquivos/:tipo', async (req, res) => {
    const { id, tipo } = req.params
    if (!UUID.test(id) || ![...FOTOS, ...PDFS].includes(tipo)) return res.status(404).json({ error: 'Arquivo indisponível.' })
    try {
      const c = await rpc('arquivo', { p_actor: req.user.id, p_id: id, p_tipo: tipo })
      if (!c) return res.status(404).json({ error: 'Arquivo indisponível.', cliente: true })
      return res.json({ mime: PDFS.includes(tipo) ? 'application/pdf' : 'image/png', content: caixa.abrir(id.toLowerCase() + ':' + tipo, c).toString('base64') })
    } catch (e) { return falha(res, e) }
  })
  return router
}
