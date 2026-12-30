import { z } from 'zod'
import { isPrivateOperatorFixture } from './homologationBookings.js'
import { devolverDireto, sinalDireto } from './devolucaoDireta.js'

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i
const tabela = 'turiva_reembolsos_manuais'
const schema = z.object({
  valor_centavos: z.number().int().positive().max(999999999),
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s => {
    const d = new Date(s+'T00:00:00Z')
    return Number.isFinite(+d) && d.toISOString().slice(0,10) === s
  }),
  meio: z.enum(['pix','cartao','gateway','transferencia','outro']),
  referencia: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9._:/-]{5,79}$/).refine(s=>!s.includes('://')),
  ja_devolvido: z.literal(true),
}).strict()
const devolverSchema = z.object({ valor_centavos: z.number().int().positive().max(999999999), confirmo: z.literal(true) }).strict()
const falhas = {
  negado:[403,'Somente o Admin pode registrar devoluções.'],
  nao_encontrada:[404,'Reserva não encontrada.'],
  nao_cancelada:[409,'O registro só está disponível depois do cancelamento.'],
  sem_pagamento_comprovado:[409,'Não há pagamento comprovado no Turiva para esta reserva.'],
  pagamento_ambiguo:[409,'O pagamento é conjunto ou tem mais de um registro. Confira no provedor; não é possível atribuir o valor a esta reserva.'],
  pix_em_revisao:[409,'O Pix desta reserva ficou em revisão: o valor pode ter entrado fora do prazo ou já ter voltado. Confira no Mercado Pago antes de combinar com o cliente.'],
  acima_do_recebido:[409,'O valor excede o total recebido que ainda não consta como devolvido.'],
  referencia_usada:[409,'Esse comprovante de devolução já foi registrado.'],
  invalido:[400,'Confira o valor, a data, o meio e o código da devolução.'],
}

export function montarRotasReembolsoManual(router, authenticate, requireOperator, db) {
  const admin = (req,res,next) => {
    res.set('Cache-Control','private, no-store')
    if (req.user?.user_type !== 'admin') return res.status(403).json({error:falhas.negado[1]})
    next()
  }
  router.get('/controle/reembolsos-manuais',authenticate,requireOperator,admin,async(req,res,next)=>{
    try {
      const ids = [...new Set(typeof req.query.ids==='string' ? req.query.ids.split(',') : [])]
      if (!ids.length || ids.length>100 || ids.some(id=>!uuid.test(id))) return res.sendStatus(400)
      const {data,error} = await db.from(tabela).select('booking_id,valor_centavos,teto_centavos').in('booking_id',ids)
      if (error) throw error
      const soma = {}
      for (const x of data || []) {
        const linha = soma[x.booking_id] || {valor:0,teto:0}
        linha.valor += Number(x.valor_centavos)
        linha.teto = Math.max(linha.teto,Number(x.teto_centavos))
        soma[x.booking_id] = linha
      }
      res.json(soma)
    } catch(e) { next(e) }
  })
  for (const method of ['get','post']) {
    router[method]('/:id/reembolso-manual',authenticate,requireOperator,admin,async(req,res,next)=>{
      try {
        if (!uuid.test(req.params.id || '')) return res.sendStatus(404)
        if (isPrivateOperatorFixture(req.params.id)) return res.status(409).json({error:'Esta reserva é um piloto privado.'})
        let args={p_ator:req.user.id,p_booking_id:req.params.id}
        if (method==='post') {
          const parsed=schema.safeParse(req.body)
          if (!parsed.success) return res.status(400).json({error:'Confira os dados do comprovante e marque que a devolução já aconteceu.'})
          const {valor_centavos,data,meio,referencia}=parsed.data
          args={...args,p_valor:valor_centavos,p_data:data,p_meio:meio,p_referencia:referencia}
        }
        const {data,error}=await db.rpc('turiva_reembolso_manual',args)
        if (error) throw error
        const estado=data?.estado
        if (method==='get' && ['ok','sem_pagamento_comprovado','pagamento_ambiguo','pix_em_revisao'].includes(estado)) {
          // Sinal dividido na hora: o dinheiro está na conta da agência, não na da Turiva.
          const direto = await sinalDireto(db,req.params.id).catch(()=>null)
          return res.json({...data,aviso:falhas[estado]?.[1] || null,...(direto?{direto}:{})})
        }
        if (method==='post' && estado==='registrado') return res.json({estado})
        if (falhas[estado]) return res.status(falhas[estado][0]).json({error:falhas[estado][1]})
        return res.status(503).json({error:'Não foi possível conferir o registro. Atualize a tela antes de tentar novamente.'})
      } catch(e) { next(e) }
    })
  }
  router.post('/:id/reembolso-mercado-pago',authenticate,requireOperator,admin,async(req,res,next)=>{
    try {
      if (!uuid.test(req.params.id || '')) return res.sendStatus(404)
      if (isPrivateOperatorFixture(req.params.id)) return res.status(409).json({error:'Esta reserva é um piloto privado.'})
      const parsed=devolverSchema.safeParse(req.body)
      if (!parsed.success) return res.status(400).json({error:'Confira o valor e confirme a devolução.'})
      const r=await devolverDireto(db,{ator:req.user.id,bookingId:req.params.id,valor:parsed.data.valor_centavos})
      if (r.estado==='devolvido') return res.json(r)
      const f=falhas[r.estado] || [409,'Não foi possível devolver agora. Atualize a tela.']
      return res.status(f[0]).json({error:f[1]})
    } catch(e) { if (e?.publico) return res.status(e.status).json({error:e.message}); next(e) }
  })
}
