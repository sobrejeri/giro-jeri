import {planoPersistidoParaCheckout} from './planoSinalPersistido.js';
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const urlsReais=new Set(['poqiioyadddbuxcohwjy','qadkqjfmmnxvovyyhqxw']);
export function configuracaoAceiteSinal(env) {
  if(env.TURIVA_SINAL_CONFIRMACAO_HML!=='true') return null;
  const ref=env.TURIVA_SINAL_SUPABASE_REF_HML;
  if(!/^[a-z0-9]{20}$/.test(ref??'') || urlsReais.has(ref) ||
    env.SUPABASE_URL?.replace(/\/$/,'')!==`https://${ref}.supabase.co` ||
    !uuid.test(env.TURIVA_SINAL_RESERVA_FIXTURE??'') ||
    !/^[a-z0-9_-]{3,60}$/i.test(env.TURIVA_SINAL_PRESTADOR_FIXTURE??'')) return null;
  return {bookingId:env.TURIVA_SINAL_RESERVA_FIXTURE,prestador:env.TURIVA_SINAL_PRESTADOR_FIXTURE,
    momento:'embarque',taxaBps:1500,antecedenciaMin:1440,maxParcelas:1};
}
export function criarConfirmacaoSinalHml({getConfig,gravar}) {
  return async(req,res,next)=>{
    res.set('Cache-Control','no-store');
    const cfg=getConfig();
    if(!cfg || req.user?.user_type!=='admin' || !uuid.test(req.user.id??'') || req.params.id!==cfg.bookingId)
      return res.status(404).json({error:'Confirmação de teste indisponível'});
    if(req.body?.disponibilidadeConferida!==true || !Number.isSafeInteger(req.body.totalVistoCentavos) ||
       req.body.totalVistoCentavos<=0) return res.status(422).json({error:'Confira a disponibilidade e o preço da reserva de teste'});
    try {
      const row=await gravar({
        p_booking_id:cfg.bookingId,p_admin_id:req.user.id,p_prestador_ref:cfg.prestador,p_momento:cfg.momento,
        p_total_visto_centavos:req.body.totalVistoCentavos,p_taxa_bps:cfg.taxaBps,p_antecedencia_min:cfg.antecedenciaMin,p_max_parcelas:cfg.maxParcelas,
      });
      const p=planoPersistidoParaCheckout(Array.isArray(row) && row.length===1 ? row[0] : row);
      if(!p || p.bookingId!==cfg.bookingId) throw new Error('Plano de teste inconsistente');
      return res.json({simulacao:true,checkoutLiberado:false,totalCentavos:p.totalCentavos,
        sinalCentavos:p.sinalOnlineCentavos,saldoCentavos:p.saldoPresencialCentavos});
    } catch(e) {
      if(['22023','23505','23514'].includes(e?.code)) return res.status(409).json({error:'Reserva ou valor mudou. Atualize e confira antes de confirmar.'});
      return next(e);
    }
  };
}
