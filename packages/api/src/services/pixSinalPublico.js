import {createPixPayment,getMpPaymentCompleto} from './mercadoPago.js'
import {isPrivateOperatorFixture} from './homologationBookings.js'
export const testeSinal='11b69274-ccc8-484a-ab0a-ae2cb636585e'
const valido=id=>/^[1-9][0-9]{0,19}$/.test(String(id))
async function rpc(db,nome,args){
 const {data,error}=await db.rpc(nome,args)
 if(error)throw error
 return data
}
export async function reservarIntegral(db,b,uid){
 return (await rpc(db,'turiva_pix_preparar',{bid:b.id,comprador:uid,modo:'integral'}))?.integral===true
}
async function verificar(db,linha,mp){
 const p=await getMpPaymentCompleto(mp)
 if(!p)throw new Error('Consulta Pix indisponível')
 if(String(p.id)!==String(mp)||p.external_reference!=='turiva-sinal:'+linha.tentativa||
   p.live_mode!==true||p.payment_method_id!=='pix'||p.currency_id!=='BRL'||!valido(p.collector_id)||String(p.collector_id)!==process.env.TURIVA_SINAL_REAL_RECEBEDOR_MP)return 'revisao'
 if(p.status==='pending'||p.status==='in_process')return 'pendente'
 if(p.status!=='approved'||!p.date_approved||Number(p.transaction_amount_refunded??0)!==0||p.refunds?.length){
  const {error}=await db.rpc('turiva_pix_alerta',{tid:linha.tentativa,pagamento:String(mp)})
  if(error)throw error
  return 'revisao'
 }
 return rpc(db,'turiva_pix_gravar',{tid:linha.tentativa,pagamento:String(mp),aprovado_em:p.date_approved,valor:Math.round(Number(p.transaction_amount)*100)})
}
export async function avisoSinal(db,id){
 if(!valido(id))return false
 const {data,error}=await db.from('turiva_pix_sinal').select('tentativa').eq('mp',String(id)).maybeSingle()
 if(error)throw error
 if(!data)return false
 await verificar(db,data,String(id))
 return true
}
export function instalarSinal(router,auth,db,habilitado){
 router.post('/pix-sinal/:id',auth,async(req,res)=>{
  res.set('Cache-Control','no-store')
  const bid=req.params.id
  const {acao,total,cpf}=req.body||{}
  const negar=()=>res.status(409).json({error:'Sinal indisponível para esta reserva. Confira a reserva antes de pagar.'})
  if(!['consulta','sinal','conferir'].includes(acao)||!/^[a-f0-9-]{36}$/.test(bid)||
    (acao==='sinal'&&(!Number.isSafeInteger(total)||total<664)))return negar()
  if(bid!==testeSinal&&isPrivateOperatorFixture(bid))return res.json({estado:'indisponivel'})
  const ler=()=>rpc(db,'turiva_pix_preparar',{bid,comprador:req.user.id,modo:'consulta'})
  try{
   let v=await ler()
   if(!v)return res.json({estado:'indisponivel'})
   if(v.estado==='oferta'&&!(await habilitado()))return res.json({estado:'indisponivel'})
   if(acao==='sinal'){
    if(typeof cpf!=='string'||!/^\d{11}$/.test(cpf)||/^(\d)\1{10}$/.test(cpf)||![9,10].every(n=>{
     let soma=0;for(let i=0;i<n;i++)soma+=Number(cpf[i])*(n+1-i)
     return (soma*10%11)%10===Number(cpf[n])
    }))return res.status(400).json({error:'Confira o CPF do pagador.'})
    if(!req.user.email)return res.status(400).json({error:'Complete o e-mail no seu perfil para gerar o Pix.'})
    if(total!==v.total||!(await habilitado()))return negar()
    v=await rpc(db,'turiva_pix_preparar',{bid,comprador:req.user.id,modo:'sinal',esperado:total})
    if(!v)return negar()
    if(v.estado==='emitir'||v.estado==='gerando'){
     const p=await createPixPayment({amount:v.sinal/100,description:v.teste?'Turiva Brasil – teste isolado de sinal':'Turiva Brasil – sinal de reserva',
      payerDoc:cpf,payerEmail:req.user.email,payerName:req.user.full_name,externalRef:'turiva-sinal:'+v.tentativa,
      sinalKey:v.tentativa,sinalVence:v.vence})
     if(!valido(p.mp_id)||!['pending','approved'].includes(p.status))return negar()
     const status=await rpc(db,'turiva_pix_gravar',{tid:v.tentativa,pagamento:p.mp_id,pix:p.pix_code||null})
     if(status==='invalido')return negar()
     v=await ler()
    }
   }
   if(acao==='conferir'&&v?.mp&&['pendente','expirado'].includes(v.estado)){
    const estado=await verificar(db,v,v.mp)
    v=await ler()
    if(estado==='revisao')v.estado='revisao'
   }
   if(!v)return negar()
   const {mp,tentativa,codigo,...publico}=v
   return res.json({...publico,...(v.estado==='pendente'?{codigo}:{})})
  }catch(e){
   console.error('[pix-sinal]',acao,e.code||e.status||'indisponivel')
   return res.status(503).json({error:'Não foi possível conferir o Pix. Atualize a reserva antes de tentar novamente.'})
  }
 })
}