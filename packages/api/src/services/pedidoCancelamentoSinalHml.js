const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const erro={error:'Pedido de cancelamento indisponível.'};

// Não montado em produção. Registrar pedido não cancela, despacha ou estorna.
export function criarPedidoCancelamentoSinalHml({configurar=()=>null, registrar}={}) {
  return async (req,res)=>{
    res.set('Cache-Control','private, no-store');
    const cfg=configurar();
    const id=req.params?.id,u=req.user;
    if(cfg?.ambiente!=='homologacao_isolada'||!UUID.test(id??'')||id!==cfg.reservaId||
       !UUID.test(u?.id??'')||u.is_active!==true||!['tourist','admin'].includes(u.user_type)){
      return res.status(404).json(erro);
    }
    try{
      const r=await registrar({p_reserva:id,p_ator:u.id});
      if(r?.estado==='indisponivel')return res.status(404).json(erro);
      if(r?.estado!=='em_revisao'||typeof r.solicitadoEm!=='string'||!Number.isFinite(Date.parse(r.solicitadoEm))){
        return res.status(503).json(erro);
      }
      return res.status(202).json({estado:'em_revisao',solicitadoEm:r.solicitadoEm,
        cancelamentoConfirmado:false,estornoConfirmado:false});
    }catch{return res.status(503).json(erro)}
  };
}

export function criarLeituraAdminCancelamentoSinalHml({configurar=()=>null, ler}={}) {
  return async (req,res)=>{
    res.set('Cache-Control','private, no-store');
    const cfg=configurar(), id=req.params?.id, u=req.user;
    if(cfg?.ambiente!=='homologacao_isolada'||!UUID.test(id??'')||id!==cfg.reservaId||
       !UUID.test(u?.id??'')||u.is_active!==true||u.user_type!=='admin'){
      return res.status(404).json(erro);
    }
    try{
      const r=await ler({p_reserva:id,p_admin:u.id});
      if(r?.estado==='indisponivel')return res.status(404).json(erro);
      if(r?.estado==='sem_pedido')return res.status(200).json({estado:'sem_pedido'});
      if(r?.estado!=='em_revisao'||typeof r.solicitadoEm!=='string'||!Number.isFinite(Date.parse(r.solicitadoEm)))return res.status(503).json(erro);
      return res.status(200).json({estado:'em_revisao',solicitadoEm:r.solicitadoEm});
    }catch{return res.status(503).json(erro)}
  };
}
