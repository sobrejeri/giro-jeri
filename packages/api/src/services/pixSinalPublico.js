import {getMpPaymentCompleto,cancelarPagamentoMp} from './mercadoPago.js'
import {emitirSinal,liquidoDoPagamento,recebedorDaTentativa} from './recebimentoDireto.js'
import {isPrivateOperatorFixture} from './homologationBookings.js'
import {registrarDevolucaoDireta} from './devolucaoDireta.js'
import {aposSinalConfirmado,conciliarSinaisDoCliente} from './sinalConfirmado.js'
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
// Cobrança encerrada no Mercado Pago sem ter recebido nada: não é caso de revisão,
// a pessoa só não pagou a tempo.
const semPagamento=p=>['cancelled','rejected'].includes(p.status)&&!p.date_approved&&
 Number(p.transaction_amount_refunded??0)===0&&!p.refunds?.length
// A cobrança é da conta que ficou gravada na tentativa: a da agência, no sinal dividido
// na hora, ou a da Turiva.
const pertence=(p,linha,mp,quem)=>!!p&&String(p.id)===String(mp)&&p.external_reference==='turiva-sinal:'+linha.tentativa&&
 p.live_mode===true&&p.payment_method_id==='pix'&&p.currency_id==='BRL'&&valido(p.collector_id)&&String(p.collector_id)===(quem?.conta||process.env.TURIVA_SINAL_REAL_RECEBEDOR_MP)
// Com a autorização da agência; se ela foi retirada, tenta a da Turiva, dona do aplicativo.
async function consultar(mp,quem){
 return (quem?.token&&await getMpPaymentCompleto(mp,quem.token))||await getMpPaymentCompleto(mp)
}
const cancelar=async(mp,quem)=>(quem?.token&&await cancelarPagamentoMp(mp,quem.token))||await cancelarPagamentoMp(mp)
async function verificar(db,linha,mp){
 const quem=await recebedorDaTentativa(db,linha.tentativa)
 let p=await consultar(mp,quem)
 if(!p)throw new Error('Consulta Pix indisponível')
 if(!pertence(p,linha,mp,quem))return 'revisao'
 // Venceu e ainda está aberta lá: encerra antes de oferecer outro Pix.
 if(p.status==='pending'&&linha.vence&&new Date(linha.vence)<=new Date())p=await cancelar(mp,quem)||p
 if(!pertence(p,linha,mp,quem))return 'revisao'
 if(p.status==='pending'||p.status==='in_process')return 'pendente'
 if(semPagamento(p))return 'expirado'
 if(p.status!=='approved'||!p.date_approved||Number(p.transaction_amount_refunded??0)!==0||p.refunds?.length){
  const {error}=await db.rpc('turiva_pix_alerta',{tid:linha.tentativa,pagamento:String(mp)})
  if(error)throw error
  if(quem&&linha.booking_id)await registrarDevolucaoDireta(db,{tentativa:linha.tentativa,booking_id:linha.booking_id,mp,quem,p})
  return 'revisao'
 }
 const caiu=quem?liquidoDoPagamento(p,quem.turiva):null
 if(caiu!=null&&caiu!==quem.liquido)await rpc(db,'turiva_pix_direto_valores',{tid:linha.tentativa,pagamento:String(mp),caiu})
 const estado=await rpc(db,'turiva_pix_gravar',{tid:linha.tentativa,pagamento:String(mp),aprovado_em:p.date_approved,valor:Math.round(Number(p.transaction_amount)*100)})
 if(estado==='aprovado'&&linha.booking_id)await aposSinalConfirmado(linha.booking_id,{aprovadoEm:p.date_approved,
  direto:quem?{turiva:quem.turiva,pct:quem.pct??0,liquido:caiu??quem.liquido}:null})
  .catch(e=>console.error('[pix-sinal] avisos',e.code||e.message))
 return estado
}
// Só renova depois que o Mercado Pago confirmou que nada foi pago. Sem a função no
// banco (SQL pendente), segue como antes: o Pix aparece como vencido.
async function renovar(db,linha,mp){
 const {data,error}=await db.rpc('turiva_pix_renovar',{tid:linha.tentativa,pagamento:String(mp)})
 if(error){if(!['PGRST202','42883'].includes(error.code))console.error('[pix-sinal] renovar',error.code);return false}
 return data===true
}
export async function desfazerSinalNaoPago(db,bookingId){
 try{
  const {data:l}=await db.from('turiva_pix_sinal').select('tentativa,mp,aprovado,teste').eq('booking_id',bookingId).maybeSingle()
  if(!l||l.aprovado||l.teste||!l.mp)return false
  const quem=await recebedorDaTentativa(db,l.tentativa),anterior=await consultar(l.mp,quem)
  if(!pertence(anterior,l,l.mp,quem)||(!semPagamento(anterior)&&anterior.status!=='pending'))return false
  const p=semPagamento(anterior)?anterior:await cancelar(l.mp,quem)
  return pertence(p,l,l.mp,quem)&&semPagamento(p)&&await renovar(db,l,l.mp)
 }catch(e){console.error('[pix-sinal] desfazer',e.code||e.message);return false}
}
export const conciliarSinais=(uid,db)=>conciliarSinaisDoCliente(uid,l=>verificar(db,l,l.mp),db)
// Confere uma tentativa e devolve em que pé ela está no Mercado Pago.
export const conferirTentativa=(db,linha)=>verificar(db,linha,linha.mp)
export async function avisoSinal(db,id){
 if(!valido(id))return false
 const {data,error}=await db.from('turiva_pix_sinal').select('tentativa,booking_id,vence').eq('mp',String(id)).maybeSingle()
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
    (acao==='sinal'&&(!Number.isSafeInteger(total)||total<100)))return negar()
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
     const p=await emitirSinal(db,v,bid,{amount:v.sinal/100,description:v.teste?'Turiva Brasil – teste isolado de sinal':v.saldo===0?'Turiva Brasil – pagamento da reserva':'Turiva Brasil – sinal de reserva',
      payerDoc:cpf,payerEmail:req.user.email,payerName:req.user.full_name,externalRef:'turiva-sinal:'+v.tentativa,
      sinalKey:v.tentativa,sinalVence:v.vence})
     if(!valido(p.mp_id)||!['pending','approved'].includes(p.status))return negar()
     const status=await rpc(db,'turiva_pix_gravar',{tid:v.tentativa,pagamento:p.mp_id,pix:p.pix_code||null})
     if(status==='invalido')return negar()
     v=await ler()
    }
   }
   // Vencido (ou parado em revisão por ter vencido): confere no Mercado Pago ao
   // abrir a tela e, se nada foi pago, já oferece um Pix novo.
   if(v?.mp&&(['expirado','revisao'].includes(v.estado)||(acao==='conferir'&&v.estado==='pendente'))){
    // Falha na consulta nunca é prova de que a cobrança venceu sem pagamento.
    const estado=await verificar(db,{...v,booking_id:bid},v.mp).catch(e=>{if(acao==='conferir')throw e;return null})
    if(estado==='expirado'&&v.estado!=='aprovado'){
     const novo=await renovar(db,v,v.mp)
     v=await ler()
     if(novo&&v?.estado==='oferta')return res.json({estado:'oferta',total:v.total,sinal:v.sinal,saldo:v.saldo,pct:v.pct,teste:v.teste,selecionado:false,vencido:true})
     if(v&&!novo&&v.estado!=='revisao')v.estado='expirado'
    }else{
     v=await ler()
     if(estado==='revisao'&&v)v.estado='revisao'
    }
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