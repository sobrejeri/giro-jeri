// Núcleo do piloto excepcional de R$ 1. Não é rota; não lê nem descobre segredos.
// Depende de claim durável, consulta de controle REAL e gravação da associação antes do QR.
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const NUM=/^[0-9]{1,32}$/;
export function criarEmissorPilotoReal({lerControleReal,reivindicar,emitirPix,vincular,config,diagnostico=()=>{},now=Date.now}){
  return async ({reservaId,adminId,tentativaId})=>{
    const cfg=config();
    if(cfg?.modo!=='um_pix_privado_100'||cfg?.reservaId!==reservaId||cfg?.adminId!==adminId||
      ![reservaId,adminId,tentativaId].every(x=>typeof x==='string'&&uuid.test(x))||
      !NUM.test(String(cfg?.recebedorId??''))||!NUM.test(String(cfg?.controleRealId??'')))
      return {estado:'indisponivel'};
    // Controle existente na mesma aplicação/vendedor. Nunca usa transação teste como credencial.
    let controle;
    try{controle=await lerControleReal(cfg.controleRealId);}catch{return {estado:'controle_inconclusivo'};}
    if(controle?.live_mode!==true||String(controle?.id)!==String(cfg.controleRealId)||
      String(controle?.collector_id)!==String(cfg.recebedorId)||controle.currency_id!=='BRL')
      return {estado:'controle_inconclusivo'};
    let r;
    try{r=await reivindicar({reservaId,adminId,tentativaId});}catch{return {estado:'em_revisao'};}
    if(r?.estado==='ja_reservada')return {estado:'ja_reservada'};
    const venceu=Date.parse(r?.vence_em??'');
    if(r?.estado!=='reivindicada'||r.reserva_id!==reservaId||r.tentativa_id!==tentativaId||
      r.comprador_id!==cfg.compradorId||r.valor_centavos!==100||!Number.isFinite(venceu)||
      venceu<=now()+30*60_000||venceu>now()+31*60_000)return {estado:'indisponivel'};
    const referencia='sinal-piloto-real:'+tentativaId;
    try{
      const p=await emitirPix({amount:1,referencia,venceEm:r.vence_em,chaveIdempotencia:tentativaId,compradorId:r.comprador_id});
      if(p?.live_mode!==true||p?.status!=='pending'||p.transaction_amount!==1||p.currency_id!=='BRL'||
        p.external_reference!==referencia||p.payment_method_id!=='pix'||p.payment_type_id!=='bank_transfer'||
        String(p.collector_id)!==String(cfg.recebedorId)||!NUM.test(String(p.id??''))||
        Date.parse(p.date_of_expiration??'')!==venceu||typeof p.qr_code!=='string'||!p.qr_code.trim())
        return {estado:'em_revisao'};
      const v=await vincular({reservaId,tentativaId,gatewayId:String(p.id),referencia,venceu});
      if(v!==true)return {estado:'em_revisao'};
      return {estado:'pix_privado_gerado',codigo:p.qr_code};
    }catch{diagnostico({etapa:'resposta_pix_inconclusiva'});return {estado:'em_revisao'};}
  };
}

// Um aviso autenticado é somente gatilho. É a consulta do ID vinculado que prova o sinal.
export function criarConciliadorPilotoReal({lerTentativaVinculada,buscarPagamento,gravarProva,recebedorId,now=Date.now}){
 return async ({id,notificacaoAutenticada,consultaTitularAutorizada})=>{
  if((notificacaoAutenticada!==true&&consultaTitularAutorizada!==true)||typeof id!=='string'||!NUM.test(id)||!NUM.test(String(recebedorId??'')))
    return {estado:'indisponivel'};
  let t,p;
  try{
    t=await lerTentativaVinculada(id);
    if(t?.gatewayId!==id||!uuid.test(t?.reservaId??'')||!uuid.test(t?.tentativaId??'')||
      t.valorCentavos!==100||!Number.isSafeInteger(t.venceMs))return {estado:'indisponivel'};
    p=await buscarPagamento(id);
  }catch{return {estado:'em_revisao'};}
  if(p?.live_mode!==true||p.currency_id!=='BRL'||String(p.id)!==id||String(p.collector_id)!==String(recebedorId)||
    p.payment_method_id!=='pix'||p.payment_type_id!=='bank_transfer'||p.transaction_amount!==1||
    p.external_reference!=='sinal-piloto-real:'+t.tentativaId||Number(p.transaction_amount_refunded??0)!==0)
      return {estado:'em_revisao'};
  if(p.status==='pending')return {estado:'pendente'};
  const aprovado=Date.parse(p.date_approved??'');
  if(p.status!=='approved'||!Number.isFinite(aprovado)||aprovado>t.venceMs||aprovado>now())return {estado:'em_revisao'};
  try{
    const result=await gravarProva({...t,aprovadoEm:new Date(aprovado).toISOString()});
    return {estado:result===true?'sinal_real_confirmado':'em_revisao'};
  }catch{return {estado:'em_revisao'};}
 };
}
