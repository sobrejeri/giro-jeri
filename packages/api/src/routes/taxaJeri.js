import { Router } from 'express'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { jsPDF } from 'jspdf'
import QRCode from 'qrcode'
import { simularEnvioTaxa } from '../services/taxaJeri/noticeMock.js'
import { prepararPedidoTaxa, officialPrices } from '../services/taxaJeri/validation.mjs'
const lists=JSON.parse(readFileSync(new URL('../services/taxaJeri/portal-lists.json',import.meta.url),'utf8'))
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const cleanId=v=>typeof v==='string'&&UUID.test(v)?v.toLowerCase():null
export function taxaJeriHabilitada(env=process.env){return env.TAXA_JERI_HOMOLOGACAO==='true'}
export function avisoTaxaJeri(kind,orderId,origin='https://turivabrasil.com'){
  const assunto=kind==='boleto'?'Sua guia de demonstração está pronta.':'Seu voucher de demonstração está pronto.'
  return 'TURIVA · Taxa de Turismo — TESTE\n'+assunto+'\nSem validade fiscal e sem cobrança.\n'+origin+'/taxa-turismo?pedido='+encodeURIComponent(orderId)
}
const dataBr=iso=>String(iso||'').split('-').reverse().join('/')
// PDF claramente fictício, com a marca do Turiva e nunca da Prefeitura. O QR é
// texto de demonstração, jamais Pix.
async function pdfDemo(job,kind,orderId){
  const guia=kind==='boleto',doc=new jsPDF({unit:'mm',format:'a4'}),X=16,DIR=194
  const texto=(t,x,y,{tam=11,cor=[33,37,41],negrito=false,...op}={})=>{doc.setFont('helvetica',negrito?'bold':'normal');doc.setFontSize(tam);doc.setTextColor(...cor);doc.text(t,x,y,op)}
  const CINZA=[95,103,112]
  for(const y of [150,215,280])texto('DEMONSTRAÇÃO',38,y,{tam:58,cor:[247,240,234],negrito:true,angle:24})
  doc.setFillColor(255,98,0);doc.rect(0,0,210,32,'F')
  texto('TURIVA',X,16,{tam:22,cor:[255,255,255],negrito:true});texto('Taxa de Turismo',X,24,{tam:12,cor:[255,255,255]})
  texto(guia?'GUIA':'VOUCHER',DIR,16,{tam:18,cor:[255,255,255],negrito:true,align:'right'});texto('Pedido '+orderId.slice(0,8).toUpperCase(),DIR,24,{tam:11,cor:[255,255,255],align:'right'})
  doc.setFillColor(253,236,234);doc.setDrawColor(190,40,30);doc.setLineWidth(.5);doc.roundedRect(X,40,DIR-X,21,3,3,'FD')
  texto('DEMONSTRAÇÃO — SEM VALIDADE OFICIAL',105,49,{tam:14,cor:[165,30,20],negrito:true,align:'center'})
  texto(guia?'NÃO PAGAR. Esta guia não é boleto e não gera cobrança.':'NÃO APRESENTAR. Este voucher não comprova o pagamento da taxa.',105,56,{tam:10.5,cor:[165,30,20],align:'center'})
  // Régua com as quatro etapas, igual à da tela.
  ;['Pedido','Guia','Pagamento','Voucher'].forEach((nome,i)=>{const feito=i<(guia?2:4),x=X+i*45
    if(feito)doc.setFillColor(255,98,0);else doc.setFillColor(222,226,230)
    doc.roundedRect(x,69,43,1.6,.8,.8,'F');texto(nome,x,75.5,{tam:9.5,cor:feito?[33,37,41]:CINZA,negrito:feito})})
  const nome=doc.setFont('helvetica','bold').setFontSize(15).splitTextToSize(String(job.name||'TESTE').slice(0,50),DIR-X)
  texto('Viajante',X,88,{tam:9.5,cor:CINZA});texto(nome,X,95,{tam:15,negrito:true})
  const y=95+(nome.length-1)*6.5,dias=Math.round((Date.parse(job.end)-Date.parse(job.start))/86400000)+1
  const campo=(rotulo,valor,x,yy)=>{texto(rotulo,x,yy,{tam:9.5,cor:CINZA});texto(valor,x,yy+6,{tam:12.5,negrito:true})}
  doc.setDrawColor(222,226,230);doc.setLineWidth(.3);doc.line(X,y+6,DIR,y+6)
  campo('Chegada',dataBr(job.start),X,y+14);campo('Saída',dataBr(job.end),X+60,y+14);campo('Estadia',dias===1?'1 dia':dias+' dias',X+120,y+14)
  doc.line(X,y+27,DIR,y+27)
  campo('Situação',guia?'Aguardando pagamento simulado':'Pagamento simulado',X,y+35);campo('Taxa estimada',(officialPrices(lists).base/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}).replace(/\u00a0/g,' ')+' (sem cobrança)',X+90,y+35)
  doc.line(X,y+48,DIR,y+48)
  const qr=await QRCode.toDataURL('TURIVA HOMOLOGACAO SEM VALOR OFICIAL '+orderId,{width:160,margin:1})
  doc.addImage(qr,'PNG',X,y+55,36,36)
  texto('QR de demonstração',X+43,y+63,{tam:12,negrito:true})
  texto(['Não contém dados de pagamento.','Nenhuma taxa foi gerada no site da Prefeitura.','Este documento não é boleto bancário nem comprovante municipal.'],X+43,y+70,{tam:10.5,lineHeightFactor:1.45})
  doc.line(X,277,DIR,277)
  texto('Turiva não é um canal oficial da Prefeitura. A taxa real deve ser paga no canal municipal autorizado.',X,283,{tam:9,cor:CINZA})
  texto('Gerado no ambiente de testes em '+new Date().toLocaleString('pt-BR',{timeZone:'America/Fortaleza',dateStyle:'short',timeStyle:'short'})+' · Pedido '+orderId,X,288,{tam:9,cor:CINZA})
  return Buffer.from(doc.output('arraybuffer')).toString('base64')
}
export function createTaxaJeriRouter({db,authenticate,requireAdmin,enabled=taxaJeriHabilitada(),now=()=>Date.now(),otpProvider=()=>import('../services/otp.js')}){
  const router=Router()
  router.use((req,res,next)=>{
    res.set('Cache-Control','private, no-store')
    if(!enabled)return res.status(404).json({error:'Taxa de Turismo ainda não disponível.'})
    next()
  })
  // Toda rota, inclusive config e documentos, exige autenticação e papel admin.
  router.use(authenticate,requireAdmin)
  const rpc=async(name,args)=>{
    const {data,error}=await db.rpc(name,args)
    if(error)throw error
    return data
  }
  const fail=(res,error)=>{
    const code=String(error?.code||'')
    if(code==='42501')return res.status(403).json({error:'Acesso indisponível. Confirme seu WhatsApp ou use a conta autorizada.',cliente:true})
    if(code==='23505')return res.status(409).json({error:'Pedido repetido ou etapa já concluída. Atualize antes de tentar novamente.',cliente:true})
    if(code==='22023')return res.status(400).json({error:'Confira os dados do pedido.',cliente:true})
    if(code==='P0002')return res.status(404).json({error:'Pedido não encontrado.',cliente:true})
    console.warn('[taxa-jeri-hml] consulta indisponível',code||'erro')
    return res.status(503).json({error:'A homologação está temporariamente indisponível.',cliente:true})
  }
  router.get('/config',(_req,res)=>res.json({mode:'homologacao',officialEmission:false,payments:false,prices:officialPrices(lists),lists:{
    countries:lists.countries,states:lists.states,cities:lists.cities,hotels:lists.hotels,motives:lists.motives
  }}))
  const contact=actor=>rpc('turiva_taxa_hml_contact',{p_actor:actor})
  router.get('/me',async(req,res)=>{
    try{
      const c=await contact(req.user.id)
      return res.json({verified:c.verified===true,phone:c.phone?'•••• '+c.phone.slice(-4):null})
    }catch(error){return fail(res,error)}
  })
  // Único envio real: código solicitado pelo próprio Admin, não avisos de demo.
  router.post('/me/whatsapp/request',async(req,res)=>{
    try{
      const c=await contact(req.user.id)
      if(!c.phone)return res.status(400).json({error:'Cadastre seu WhatsApp no Perfil.',cliente:true})
      if(c.verified)return res.json({verified:true})
      const {requestOtp}=await otpProvider()
      const r=await requestOtp({userId:req.user.id,channel:'whatsapp',destination:'+'+c.phone})
      if(!r.delivered)return res.status(503).json({error:'Código não enviado. Tente mais tarde.',cliente:true})
      return res.json({ok:true,retry_after:r.retry_after})
    }catch(error){if(error.status===429)return res.status(429).json({error:'Aguarde antes de solicitar outro código.',retry_after:error.retry_after,cliente:true});return fail(res,error)}
  })
  router.post('/me/whatsapp/verify',async(req,res)=>{
    try{
      const code=String(req.body?.code||'')
      if(!/^\d{6}$/.test(code))return res.status(400).json({error:'Informe os seis dígitos.',cliente:true})
      const c=await contact(req.user.id)
      if(!c.phone)return res.status(400).json({error:'Cadastre seu WhatsApp no Perfil.',cliente:true})
      const {verifyOtp}=await otpProvider()
      const r=await verifyOtp({userId:req.user.id,channel:'whatsapp',destination:'+'+c.phone,code,skipProfileVerification:true})
      if(!r.ok)return res.status(400).json({error:'Código incorreto ou expirado.',cliente:true})
      const actual=await contact(req.user.id)
      if(!actual.verified||actual.phone!==c.phone)return res.status(409).json({error:'O número mudou. Solicite outro código.',cliente:true})
      return res.json({verified:true,phone:'•••• '+actual.phone.slice(-4)})
    }catch(error){return fail(res,error)}
  })
  router.post('/pedidos',async(req,res)=>{
    try{
      const c=await contact(req.user.id)
      if(!c.verified||!c.phone)return res.status(403).json({error:'Confirme seu WhatsApp no Turiva antes de continuar.',cliente:true,needsWhatsapp:true})
      const phone=c.phone
      const prepared=prepararPedidoTaxa(req.body,lists,phone,now())
      if(prepared.error)return res.status(400).json({error:prepared.error,cliente:true})
      if(prepared.exemptOnly)return res.json({exemptOnly:true,message:'Todos os viajantes indicaram possível isenção. Nenhuma guia foi gerada.'})
      const id=cleanId(req.body?.id)||randomUUID()
      const snapshot=await rpc('turiva_taxa_hml_submit',{p_actor:req.user.id,p_order:id,p_arrival:prepared.arrival,p_departure:prepared.departure,p_visitors:prepared.visitors,p_count:prepared.count,p_excluded:prepared.excluded,p_consent:true})
      res.status(201).json({snapshot})
    }catch(error){return fail(res,error)}
  })
  router.get('/pedidos',async(req,res)=>{
    try{return res.json({orders:await rpc('turiva_taxa_hml_list',{p_actor:req.user.id,p_admin:false})})}catch(error){return fail(res,error)}
  })
  router.get('/documentos/:id/:kind',async(req,res)=>{
    if(!cleanId(req.params.id)||!['boleto','voucher'].includes(req.params.kind))return res.status(404).json({error:'Documento indisponível.'})
    try{
      const file=await rpc('turiva_taxa_hml_document',{p_actor:req.user.id,p_job:req.params.id,p_kind:req.params.kind})
      if(!file)return res.status(404).json({error:'Documento indisponível ou ainda não emitido.'})
      return res.json({file,mock:true})
    }catch(error){return fail(res,error)}
  })
  router.get('/admin/pedidos',async(req,res)=>{
    try{
      const orders=await rpc('turiva_taxa_hml_list',{p_actor:req.user.id,p_admin:true})
      // Texto de cada aviso simulado, para conferir a qualquer momento e não só ao clicar.
      return res.json({orders:(orders||[]).map(o=>({...o,mensagens:(o.notices||[]).map(tipo=>({tipo,texto:avisoTaxaJeri(tipo,o.id)}))}))})
    }catch(error){return fail(res,error)}
  })
  router.post('/admin/pedidos/:id/:action',async(req,res)=>{
    const id=cleanId(req.params.id)
    const kind={ 'simular-boleto':'boleto','simular-baixa':'voucher' }[req.params.action]
    if(!id||!kind)return res.status(404).json({error:'Ação indisponível.'})
    try{
      const orders=await rpc('turiva_taxa_hml_list',{p_actor:req.user.id,p_admin:true})
      const order=orders?.find(o=>o.id===id)
      if(!order)return res.status(404).json({error:'Pedido não encontrado.'})
      const expected=kind==='boleto'?'generate':'payment'
      if(!order.jobs?.length||order.jobs.some(j=>j.stage!==expected))return res.status(409).json({error:'Esta etapa já foi concluída ou ainda está indisponível.',cliente:true})
      const docs=await Promise.all(order.jobs.map(async j=>({id:j.id,content:await pdfDemo(j,kind,id)})))
      const snapshot=await rpc('turiva_taxa_hml_advance',{p_actor:req.user.id,p_order:id,p_kind:kind,p_documents:docs})
      return res.json({snapshot,notice:await simularEnvioTaxa(avisoTaxaJeri(kind,id))})
    }catch(error){return fail(res,error)}
  })
  return router
}
