import { dadosDaOrdem } from './dadosOrdemSinal.js'

// Apenas coordena o RPC transacional. Não emite link, QR ou pagamento.
const ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const meios = new Set(['pix_externo','cartao_externo_1x'])
const respostas = new Set(['indisponivel','bloqueado','pendente','confirmado','elegivel','revisao'])
const campos = ['id','codigo','estado','total','sinal','saldo','meio']
const publico = (v) => Object.fromEntries(campos.filter(k => Object.hasOwn(v,k)).map(k => [k,v[k]]))
const rpcAusente = e => e?.code === 'PGRST202' || e?.code === '42883'
const pareceCartao = (s) => {
 const n = s.replace(/[ -]/g,'')
 if (!/^\d{13,19}$/.test(n)) return false
 return [...n].reverse().reduce((a,d,i)=>{
  const j = Number(d) * (i%2 ? 2 : 1)
  return a + (j>9 ? j-9 : j)
 },0)%10===0
}

export function instalarSinalExterno(router, autenticar, db, { habilitado = () => process.env.TURIVA_SINAL_EXTERNO_WHATSAPP === '1', aoConfirmar = async () => {}, piloto = () => process.env.TURIVA_SINAL_EXTERNO_RESERVA_PILOTO, exigeOrdem = () => process.env.TURIVA_SINAL_EXTERNO_EXIGIR_OS === '1', pilotoSemOrdem = () => process.env.TURIVA_SINAL_EXTERNO_OS_EXCECAO } = {}) {
 const autorizada = id => {
  const alvo = piloto()
  return alvo == null || (typeof alvo === 'string' && ID.test(alvo) && id.toLowerCase() === alvo.toLowerCase())
 }
 const ordemPara = id => exigeOrdem() && id !== pilotoSemOrdem()
 async function chamar(req, acao, body = {}) {
  const comOrdem = (acao === 'listar' && exigeOrdem()) || (acao === 'confirmar' && ordemPara(req.params.id))
  return db.rpc(comOrdem ? 'turiva_confirmar_sinal_com_ordem' : 'turiva_sinal_externo', {
   p_ator: req.user.id,
   p_acao: acao,
   p_reserva: req.params.id || null,
   p_meio: body.meio || null,
   p_valor_centavos: body.valor_centavos ?? null,
   p_referencia: body.referencia || null,
   p_conferido: body.conferido === true,
   ...(comOrdem ? { p_dados: body.dados_ordem ?? null } : {}),
  })
 }
 function confirmarAdmin(req, res, next) {
  if (req.user?.user_type !== 'admin') return res.sendStatus(403)
  next()
 }
 const cache = (_req,res,next) => { res.set('Cache-Control','private, no-store'); next() }
 const erro = res => res.status(503).json({error:'Não foi possível conferir o sinal externo agora.'})
 router.get('/controle/sinais-externos', cache, autenticar, confirmarAdmin, async (req,res) => {
  try {
   const {data,error} = await chamar(req,'listar')
   if (error) return !habilitado() && rpcAusente(error) ? res.json({lista:[]}) : erro(res)
   if (!Array.isArray(data?.lista)) return erro(res)
   res.json({lista: data.lista.filter(v => v && typeof v === 'object' && (v.estado !== 'elegivel' || (habilitado() && typeof v.id === 'string' && autorizada(v.id)))).map(v => ({...publico(v), ...(ordemPara(v.id) ? { exige_dados_ordem: true, quantidade_passageiros: v.quantidade_passageiros } : {})}))})
  } catch { return erro(res) }
 })
 router.get('/:id/sinal-externo', cache, autenticar, async (req,res) => {
  if (!ID.test(req.params.id)) return res.sendStatus(404)
  try {
   const {data,error} = await chamar(req,'consulta')
   if (error) return !habilitado() && rpcAusente(error) ? res.json({estado:'indisponivel'}) : erro(res)
   if (!data || !respostas.has(data.estado)) return erro(res)
   res.json(publico(data))
  } catch { return erro(res) }
 })
 router.post('/:id/sinal-externo', cache, autenticar, confirmarAdmin, async (req,res) => {
  if (!habilitado()) return res.status(409).json({estado:'indisponivel',error:'O sinal externo ainda não está habilitado.'})
  const {acao,meio,valor_centavos,referencia,conferido} = req.body || {}
  if (!ID.test(req.params.id)) return res.sendStatus(404)
  if (!autorizada(req.params.id)) return res.status(409).json({estado:'indisponivel',error:'Esta reserva não está no piloto de sinal externo.'})
  if (!['preparar','confirmar'].includes(acao) || !meios.has(meio) || conferido !== true)
   return res.status(400).json({error:'Confira o meio e confirme a declaração antes de salvar.'})
  let ref = null
  let dados_ordem = null
  if (acao==='confirmar') {
   if (typeof referencia !== 'string' || !Number.isSafeInteger(valor_centavos) || valor_centavos <= 0)
    return res.status(400).json({error:'Informe o valor conferido e a referência da transação.'})
   if (ordemPara(req.params.id)) {
    dados_ordem = dadosDaOrdem(req.body?.dados_ordem, valor_centavos)
    if (!dados_ordem) return res.status(400).json({error:'Preencha os valores, o nome completo e o CPF válido de cada pessoa da ordem de serviço.'})
   }
   ref = referencia.trim()
   if (!/^[A-Za-z0-9][A-Za-z0-9 _:/.-]{3,119}$/.test(ref) || (meio==='cartao_externo_1x' && pareceCartao(ref)))
    return res.status(400).json({error:'Informe a referência da transação, sem dados do cartão.'})
  }
  try {
   const {data,error} = await chamar(req,acao,{meio,valor_centavos:acao==='confirmar'?valor_centavos:null,referencia:ref,conferido:true,dados_ordem})
   if (data?.estado === 'dados_ordem_invalidos') return res.status(409).json({error:'Confira o total e a quantidade de passageiros da reserva antes de confirmar.'})
   if (error || !data || !respostas.has(data.estado)) return erro(res)
   if (!['pendente','confirmado'].includes(data.estado)) return res.status(409).json({
    ...publico(data),error:'Ação bloqueada. Confira o estado da reserva e qualquer cobrança anterior.',
   })
   res.json(publico(data))
   if (acao === 'confirmar' && data.estado === 'confirmado' && data.novo === true) {
    // Disparo pós-gravação e somente na primeira confirmação. Uma repetição
    // da requisição não tenta enviar de novo, inclusive em timeout do provedor.
    Promise.resolve().then(() => aoConfirmar(req.params.id, publico(data)))
      .catch(() => console.warn('[sinal-externo] aviso não confirmado'))
   }
  } catch { return erro(res) }
 })
}
