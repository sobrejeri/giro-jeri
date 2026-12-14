// Orquestração interna de homologação. Não recebe prova, agenda ou status do navegador.
import {criarConciliadorSinal} from './conciliarSinalHomologacao.js';
const revisão=motivo=>({estado:'revisao',motivo});
export function criarRegistroProvaSinalHml({buscarPagamentoDoTeste,recebedorId,lerAgenda,gravarProva,lerVinculo,now=Date.now}){
  return async ({reserva,tentativa,plano})=>{
    if(!reserva?.id||reserva.id!==plano?.bookingId||reserva.id!==tentativa?.bookingId||
       reserva.service_type!=='transfer'||reserva.booking_mode!=='private'||
       reserva.status_commercial!=='awaiting_payment'||reserva.order_group_id||
       !/^HML-SINAL-[A-Z0-9]{6,24}$/.test(reserva.booking_code??''))
      return revisão('reserva_de_teste_incompativel');
    let vinculo;
    try{vinculo=await lerVinculo(tentativa.id);}catch{return revisão('vinculo_inconclusivo');}
    const {idExterno,aprovadoAteMs}=vinculo??{};
    if(!/^[0-9]{1,32}$/.test(String(idExterno??''))||!Number.isSafeInteger(aprovadoAteMs))
      return revisão('vinculo_nao_registrado');
    let retorno;
    const conciliar=criarConciliadorSinal({recebedorId,buscarPagamentoDoTeste:async id=>{
      retorno=await buscarPagamentoDoTeste(id);return retorno;
    }});
    // A confirmação do provedor vem antes de permitir qualquer registro. Pendente só retorna estado.
    const r=await conciliar({tentativa,plano,idExterno,aprovadoAteMs,agendaProtegida:true});
    if(r.estado!=='sinal_pago_em_teste')return r;
    const aprovadoMs=Date.parse(retorno?.date_approved??'');
    if(!Number.isSafeInteger(aprovadoMs)||aprovadoMs>now())return revisão('data_de_aprovacao_invalida');
    let agenda;
    try{agenda=await lerAgenda(reserva.id,reserva.user_id);}catch{return revisão('agenda_inconclusiva');}
    const fim=Date.parse(agenda?.protegida_ate??'');
    if(agenda?.estado!=='protegida'||agenda.booking_id!==reserva.id||
       !Number.isSafeInteger(fim)||fim<=now()||aprovadoAteMs>fim)
      return revisão('agenda_fora_da_janela');
    const prova={tentativa_id:r.tentativaId,referencia_mp:String(idExterno),aprovado_em:new Date(aprovadoMs).toISOString(),modo_real:false};
    let gravada;
    try{gravada=await gravarProva(prova,{bookingId:reserva.id,buyerId:reserva.user_id,
      aprovadoAte:new Date(aprovadoAteMs).toISOString()});}catch{return revisão('prova_nao_registrada');}
    if(gravada?.tentativa_id!==prova.tentativa_id||gravada.referencia_mp!==prova.referencia_mp||
       gravada.modo_real!==false||(gravada.aprovado_em instanceof Date?gravada.aprovado_em.getTime():Date.parse(gravada.aprovado_em??''))!==aprovadoMs)
      return revisão('prova_divergente');
    return r;
  };
}

export function criarGravadorProvaSinalHml({db}){
  return async (prova,escopo)=>{
    const {data,error}=await db.rpc('registrar_prova_sinal_hml',{
      p_booking_id:escopo.bookingId,p_buyer_id:escopo.buyerId,p_tentativa_id:prova.tentativa_id,
      p_referencia_mp:prova.referencia_mp,p_aprovado_em:prova.aprovado_em,p_limite_aprovacao:escopo.aprovadoAte,
    });
    if(error)throw error;
    return Array.isArray(data)&&data.length===1?data[0]:data;
  };
}
