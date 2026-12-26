import { Router } from 'express'
import { ehPdf, tokenDoRoboConfere } from '../services/taxaJeri/guiaReal.js'
import { consultaLigada, criarFila, lerDocumento, limparItens } from '../services/taxaJeri/consulta.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ERROS = {
  desligado: [503, 'A busca está fora do ar agora.'],
  andamento: [409, 'Já existe uma busca em andamento. Aguarde terminar.'],
  cheia: [503, 'Muitas buscas ao mesmo tempo. Tente de novo em um minuto.'],
  limite: [429, 'Você fez muitas buscas seguidas. Aguarde alguns minutos.'],
  demorou: [503, 'O site da Prefeitura demorou para responder. Tente de novo.'],
  portal: [503, 'O site da Prefeitura não respondeu agora. Tente de novo.'],
  semPdf: [503, 'O site da Prefeitura ainda não entregou este PDF. Tente de novo em instantes.'],
  sumiu: [409, 'Esta taxa mudou no site da Prefeitura. Busque de novo.'],
}

// Busca real por CPF ou passaporte: só leitura, só Admin e sem banco de dados.
export function createTaxaConsultaRouter({ authenticate, requireAdmin, env = process.env, fila = criarFila(), espera = 25_000 }) {
  const router = Router(), ligada = consultaLigada(env)
  router.use((_req, res, next) => { res.set('Cache-Control', 'private, no-store'); ligada ? next() : res.status(404).json({ codigo: 'desligado', error: 'Busca indisponível.', cliente: true }) })

  const robo = Router()
  robo.use((req, res, next) => tokenDoRoboConfere(req.headers.authorization, env.ROBO_TAXA_TOKEN) ? next() : res.status(401).json({ error: 'Não autorizado.' }))
  robo.post('/proxima', async (_req, res) => {
    const tarefa = await fila.proxima(espera, (sair) => res.on('close', sair))
    if (!res.destroyed) res.json({ tarefa })
  })
  robo.post('/:id', (req, res) => {
    if (!UUID.test(req.params.id)) return res.status(404).json({ error: 'Pedido não encontrado.' })
    const b = req.body || {}, pdf = b.pdf ? Buffer.from(String(b.pdf), 'base64') : null
    const erro = b.erro ? (Object.hasOwn(ERROS, b.erro) ? b.erro : 'portal') : pdf && !ehPdf(pdf) ? 'semPdf' : null
    return res.json({ ok: fila.responder(req.params.id, erro, pdf || limparItens(b.itens)) })
  })
  router.use('/robo', robo)

  router.use(authenticate, requireAdmin)
  const atender = (montar, devolver) => async (req, res) => {
    const doc = lerDocumento(req.body), extra = montar(req)
    if (doc.error) return res.status(400).json({ ...doc, cliente: true })
    if (!extra) return res.status(400).json({ codigo: 'sumiu', error: ERROS.sumiu[1], cliente: true })
    try {
      const { resposta, desistir } = fila.pedir(req.user.id, { ...extra, ...doc })
      res.on('close', desistir)
      const valor = await resposta
      return res.json(devolver(valor))
    } catch (e) {
      if (res.destroyed) return
      const [status, error] = ERROS[Object.hasOwn(ERROS, e.codigo) ? e.codigo : 'portal']
      return res.status(status).json({ codigo: Object.hasOwn(ERROS, e.codigo) ? e.codigo : 'portal', error, cliente: true })
    }
  }
  router.post('/', atender(() => ({ tipo: 'lista' }), (itens) => ({ itens })))
  router.post('/pdf', atender(
    (req) => ['boleto', 'voucher'].includes(req.body?.tipo) && /^\d{1,12}$/.test(String(req.body?.ref)) ? { tipo: req.body.tipo, ref: String(req.body.ref) } : null,
    (pdf) => ({ content: pdf.toString('base64') })))
  return router
}
