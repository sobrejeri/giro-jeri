const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const positive=n=>Number.isSafeInteger(n)&&n>0&&n<=2147483647;
const statusOrdem=['aguarda_embarque','em_andamento','concluido'];
const conflito=new Set(['agenda_conflitante','cancelamento_em_revisao','ordem_ja_emitida','motorista_indisponivel',
 'veiculo_indisponivel','embarque_necessario','fora_da_janela']);
export function criarAcaoOrdemSinalHml({configurar,rpc,acao}) {
 return async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  const cfg=configurar(),id=req.params?.id,u=req.user;
  if(cfg?.ambiente!=='homologacao_isolada'||id!==cfg.reservaId||!UUID.test(id??'')||
    !UUID.test(u?.id??'')||u.is_active!==true||u.user_type!=='admin')return res.status(404).json({estado:'indisponivel'});
  const args={p_reserva:id,p_ator:u.id},b=req.body;
  if(acao!=='ler'){
   if(!b||Array.isArray(b)||Object.keys(b).length!==2)return res.status(400).json({estado:'dados_invalidos'});
   if(acao==='gerar'){
    if(!positive(b.motorista)||!positive(b.veiculo))return res.status(400).json({estado:'dados_invalidos'});
    Object.assign(args,{p_motorista:b.motorista,p_veiculo:b.veiculo});
   }else if(acao==='executar'){
    if(!['embarque','conclusao'].includes(b.etapa)||b.observado!==true)return res.status(400).json({estado:'dados_invalidos'});
    Object.assign(args,{p_etapa:b.etapa,p_observado:true});
   }else return res.status(404).json({estado:'indisponivel'});
  }
  try{
   const r=await rpc(args);
   if(r?.estado==='indisponivel')return res.status(acao==='ler'?404:409).json({estado:r.estado});
   if(conflito.has(r?.estado))return res.status(409).json({estado:r.estado});
   if(acao==='ler'&&r?.estado==='sem_ordem')return res.status(200).json({estado:r.estado});
   if(acao==='executar'&&r?.estado==='registrado'&&r.etapa===args.p_etapa&&r.mensagemEnviada===false&&r.saldoConfirmado===false)
    return res.status(200).json({estado:r.estado,etapa:r.etapa,mensagemEnviada:false,saldoConfirmado:false});
   if(acao!=='executar'&&r?.estado==='ordem_simulada'&&positive(r.id)&&positive(r.sinalPagoCentavos)&&
      positive(r.saldoPresencialCentavos)&&r.mensagemEnviada===false&&
      (acao!=='ler'||(statusOrdem.includes(r.execucao)&&typeof r.saldoPresencialRegistrado==='boolean')))
    return res.status(200).json({estado:r.estado,id:r.id,sinalPagoCentavos:r.sinalPagoCentavos,saldoPresencialCentavos:r.saldoPresencialCentavos,
      mensagemEnviada:false,...(acao==='ler'?{execucao:r.execucao,saldoPresencialRegistrado:r.saldoPresencialRegistrado}:{})});
   return res.status(503).json({estado:'nao_confirmado'});
  }catch{return res.status(503).json({estado:'nao_confirmado'})}
 };
}
