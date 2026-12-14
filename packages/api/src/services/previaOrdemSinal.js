import {planoPersistidoParaCheckout} from './planoSinalPersistido.js';
import {descreverSinalEmTeste} from './descreverSinalEmTeste.js';

export function criarPreviaOrdemSinal({ligado,lerPlano,lerProva}) {
  return async (req,res,next)=>{
    res.set('Cache-Control','no-store');
    if(!ligado() || req.user?.user_type!=='admin') return res.status(404).json({error:'Ordem indisponível'});
    const id=req.params.id??'';
    if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return res.status(400).json({error:'Reserva inválida'});
    try {
      const row=await lerPlano(id);
      if(!row || row.booking_id!==id) return res.status(404).json({error:'A reserva não tem plano de sinal confirmado'});
      const plano=planoPersistidoParaCheckout(row);
      const conciliacao=await lerProva?.(id,plano);
      const doc=descreverSinalEmTeste({plano,conciliacao,tentativaId:conciliacao?.tentativaId});
      if(!doc) throw new Error('Plano inconsistente');
      // Sem conciliação registrada, não afirma "pago" nem envia a ordem.
      return res.json({tipo:'previa_ordem_servico',...doc});
    } catch(e){return next(e)}
  };
}
