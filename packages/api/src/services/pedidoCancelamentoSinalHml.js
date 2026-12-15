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
      const e=r.encaminhamento;
      if(e!==undefined&&(!MOTIVOS.has(e?.motivo)||typeof e.decididoEm!=='string'||!Number.isFinite(Date.parse(e.decididoEm))))
        return res.status(503).json(erro);
      return res.status(200).json({estado:'em_revisao',solicitadoEm:r.solicitadoEm,
        ...(e?{encaminhamento:{motivo:e.motivo,decididoEm:e.decididoEm}}:{})});
    }catch{return res.status(503).json(erro)}
  };
}

const MOTIVOS=new Set(['conferir_pagamento','conferir_execucao','conferir_politica']);
export function criarEncaminhamentoCancelamentoSinalHml({configurar=()=>null, encaminhar}={}) {
  return async (req,res)=>{
    res.set('Cache-Control','private, no-store');
    const cfg=configurar(), id=req.params?.id, u=req.user;
    if(cfg?.ambiente!=='homologacao_isolada'||!UUID.test(id??'')||id!==cfg.reservaId||
       !UUID.test(u?.id??'')||u.is_active!==true||u.user_type!=='admin'){
      return res.status(404).json(erro);
    }
    const motivo=req.body?.motivo;
    if(!MOTIVOS.has(motivo))return res.status(400).json({error:'Selecione um motivo de revisão válido.'});
    try {
      const r=await encaminhar({p_reserva:id,p_admin:u.id,p_motivo:motivo});
      if(r?.estado==='indisponivel')return res.status(404).json(erro);
      if(r?.estado==='ja_encaminhado')return res.status(409).json({error:'O pedido já foi encaminhado.'});
      if(r?.estado!=='encaminhado'||r.motivo!==motivo||typeof r.decididoEm!=='string'||!Number.isFinite(Date.parse(r.decididoEm)))
        return res.status(503).json(erro);
      return res.status(200).json({estado:'encaminhado',motivo,decididoEm:r.decididoEm,cancelamentoConfirmado:false,estornoConfirmado:false});
    }catch{return res.status(503).json(erro)}
  };
}

export function criarRegistroSaldoPresencialSinalHml({configurar=()=>null,registrar}={}) {
  return async (req,res)=>{
    res.set('Cache-Control','private, no-store');
    const cfg=configurar(), id=req.params?.id, u=req.user;
    if(cfg?.ambiente!=='homologacao_isolada'||!UUID.test(id??'')||id!==cfg.reservaId||
      !UUID.test(u?.id??'')||u.is_active!==true||u.user_type!=='admin')return res.status(404).json(erro);
    const body=req.body;
    if(!body||Array.isArray(body)||Object.keys(body).length!==2||body.conferido!==true||
      !Number.isSafeInteger(body.valorCentavos)||body.valorCentavos<=0||body.valorCentavos>2147483647)
      return res.status(400).json({error:'Valor em centavos e conferência explícita são obrigatórios.'});
    try{
      const r=await registrar({p_reserva:id,p_ator:u.id,p_valor:body.valorCentavos,p_conferido:true});
      if(r?.estado==='indisponivel')return res.status(404).json(erro);
      if(['cancelamento_em_revisao','embarque_necessario','valor_ou_ordem_invalido'].includes(r?.estado))
        return res.status(409).json({estado:r.estado});
      if(r?.estado!=='confirmado_presencial'||r.valorCentavos!==body.valorCentavos||r.gatewayAlterado!==false||
        typeof r.conferidoEm!=='string'||!Number.isFinite(Date.parse(r.conferidoEm)))
        return res.status(503).json({error:'Registro presencial não confirmado.'});
      return res.status(200).json({estado:r.estado,valorCentavos:r.valorCentavos,conferidoEm:r.conferidoEm,gatewayAlterado:false});
    }catch{return res.status(503).json({error:'Registro presencial não confirmado.'})}
  };
}
