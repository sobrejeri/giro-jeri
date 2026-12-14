import {criarRegistroProvaSinalHml} from './src/services/registrarProvaSinalHml.js';
import {criarLeitorPagamentoMpHml} from './src/services/leitorPagamentoMpHml.js';
// Lê exclusivamente os dois pagamentos de teste autorizados, sem POST ao provedor.
// A reserva, a janela histórica e as provas ficam em memória; não consulta Supabase.
export async function conferirEvidenciasMpSinal({credencial,recebedorId,controleCartaoId,controlePixId,fetchImpl}){
 const fora=motivo=>({ok:false,motivo});
 if(![recebedorId,controleCartaoId,controlePixId].every(s=>typeof s==='string'&&/^\d{1,32}$/.test(s))||
    controleCartaoId===controlePixId||typeof credencial!=='string'||credencial.length<15)return fora('controles_invalidos');
 const ler=criarLeitorPagamentoMpHml({token:credencial,fetchImpl});
 const res={};
 for(const [metodo,id] of [['credit_card',controleCartaoId],['pix',controlePixId]]){
  let p;try{p=await ler(id);}catch{return fora('consulta_inconclusiva');}
  const tentativaId=/^sinal:([0-9a-f-]{36})$/i.exec(p?.external_reference??'')?.[1];
  if(!tentativaId||p.live_mode!==false||String(p.id)!==id||String(p.collector_id)!==recebedorId||
     p.currency_id!=='BRL'||p.transaction_amount!==67.5)return fora('evidencia_fora_do_teste');
  if(metodo==='pix'&&!['pending','in_process','authorized'].includes(p.status))return fora('pix_nao_esta_pendente');
  const agora=metodo==='credit_card'?Date.parse(p.date_approved??'')+1000:Date.now();
  if(!Number.isFinite(agora))return fora('data_aprovacao_ausente');
  const bookingId=metodo==='pix'?'10000000-0000-4000-8000-000000000002':'10000000-0000-4000-8000-000000000001';
  const provas=new Map();
  const registrar=criarRegistroProvaSinalHml({recebedorId,now:()=>agora,lerVinculo:async()=>({idExterno:id,aprovadoAteMs:agora+30000}),
    buscarPagamentoDoTeste:async idConsultado=>idConsultado===id?p:null,
    lerAgenda:async()=>({estado:'protegida',booking_id:bookingId,protegida_ate:new Date(agora+60000).toISOString()}),
    gravarProva:async prova=>{if(!provas.has(prova.tentativa_id))provas.set(prova.tentativa_id,prova);return provas.get(prova.tentativa_id);}});
  const entrada={
    reserva:{id:bookingId,booking_code:'HML-SINAL-PROVA01',service_type:'transfer',booking_mode:'private',
      status_commercial:'awaiting_payment',user_id:'fixture'},
    tentativa:{id:tentativaId,bookingId,metodo,ambiente:'homologacao',gateway:'mercado_pago',moeda:'BRL',valorCentavos:6750,parcelas:1},
    plano:{bookingId,modelo:'sinal_online_saldo_presencial',sinalOnlineCentavos:6750},
  };
  const primeira=await registrar(entrada),segunda=await registrar(entrada);
  res[metodo]={decisao:segunda.estado,provas:provas.size,estavel:primeira.estado===segunda.estado};
 }
 return {ok:res.credit_card?.decisao==='sinal_pago_em_teste'&&res.credit_card?.provas===1&&res.credit_card.estavel&&
   res.pix?.decisao==='pendente'&&res.pix?.provas===0&&res.pix.estavel,reserva:'somente_ficticia',...res};
}
