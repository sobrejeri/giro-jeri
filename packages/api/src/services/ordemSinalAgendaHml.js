const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const positive=n=>Number.isSafeInteger(n)&&n>0;
const bloqueios=new Set(['agenda_sem_garantia','cancelamento_em_revisao','sinal_comercial_nao_confirmado','indisponivel']);
export function criarAcaoOrdemSinalAgendaHml({configurar,pagamento,conciliar,emitir,ler,gerar}){
 return async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  const u=req.user,id=req.params?.id,cfg=configurar();
  if(cfg?.ambiente!=='homologacao_isolada'||id!==cfg.reservaId||!UUID.test(id??'')||
     !UUID.test(u?.id??'')||u.is_active!==true||u.user_type!=='admin')
    return res.status(404).json({estado:'indisponivel'});
  if(gerar&&(!req.body||Array.isArray(req.body)||Object.keys(req.body).length!==0))
    return res.status(400).json({estado:'dados_invalidos'});
  const args={p_reserva:id,p_admin:u.id};
  try {
    if(gerar){
      const c=await conciliar(pagamento);
      if(!['confirmado','ja_confirmado'].includes(c?.estado)||c.reserva!==id)
        return res.status(409).json({estado:'sinal_requer_conferencia'});
      const o=await emitir({...args,p_pagamento:pagamento});
      if(bloqueios.has(o?.estado))return res.status(409).json({estado:o.estado});
      if(!['ordem_emitida','ordem_ja_emitida'].includes(o?.estado)||!positive(o.ordemId))throw Error();
    }
    const o=await ler(args);
    if(!gerar&&o?.estado==='sem_ordem')return res.json({estado:'sem_ordem'});
    if(o?.estado!=='ordem_emitida'||![o.ordemId,o.sinalCentavos,o.saldoCentavos].every(positive))throw Error();
    return res.json({estado:o.estado,ordemId:o.ordemId,sinalCentavos:o.sinalCentavos,saldoCentavos:o.saldoCentavos,
      saldoPresencialCobrado:false,mensagemEnviada:false});
  }catch{return res.status(503).json({estado:'nao_confirmado'});}
 };
}
