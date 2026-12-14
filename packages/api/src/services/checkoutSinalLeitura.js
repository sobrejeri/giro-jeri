import { planoPersistidoParaCheckout } from './planoSinalPersistido.js';
export function criarCheckoutSinalLeitura({ lerReservaDoTitular, lerPlano, ligado, lerProva }) {
  return async (req,res,next) => {
    res.set('Cache-Control','no-store');
    if (!ligado()) return res.status(404).json({error:'Prévia indisponível'});
    if (!req.user?.id) return res.status(401).json({error:'Entre na sua conta'});
    const id=req.params.id ?? '';
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return res.status(400).json({error:'Reserva inválida'});
    try {
      const reserva=await lerReservaDoTitular(id,req.user.id);
      if (!reserva || reserva.user_id !== req.user.id) return res.status(404).json({error:'Reserva não encontrada nesta conta'});
      const row=await lerPlano(id);
      if (!row) return res.json({modo:'legado'});
      if (row.booking_id !== id || reserva.order_group_id) throw new Error('Plano inconsistente');
      const plano=planoPersistidoParaCheckout(row);
      const prova=await lerProva?.(id,plano);
      return res.json({modo:'sinal_preview', cobrancaHabilitada:false, moeda:'BRL',
        totalCentavos:plano.totalCentavos, sinalCentavos:plano.sinalOnlineCentavos,
        saldoCentavos:plano.saldoPresencialCentavos, momento:plano.momento,
        ...(prova?.estado==='sinal_pago_em_teste'?{sinalConfirmadoEmTeste:true}:{}),
        metodosPlanejados:['pix','credit_card'], gateway:'mercado_pago'});
    } catch (e) { return next(e); }
  };
}
