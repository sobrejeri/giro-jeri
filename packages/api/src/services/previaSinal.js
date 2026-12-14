import { calcularSinalPresencial } from './sinalPresencial.js';
// Apenas simulação administrativa. Não recebe preço ou prestador do browser.
export function criarPreviaSinal({ lerReserva, ligado }) {
  return async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!ligado() || req.user?.user_type !== 'admin') return res.status(404).json({ error: 'Prévia indisponível' });
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(req.params.id ?? '')) {
      return res.status(400).json({ error: 'Reserva inválida' });
    }
    try {
      const b = await lerReserva(req.params.id);
      if (!b || b.status_commercial !== 'awaiting_acceptance' || b.order_group_id || !['tour','transfer'].includes(b.service_type)) {
        return res.status(404).json({ error: 'Prévia disponível só para solicitações avulsas de preço fechado' });
      }
      const partes = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(b.total_amount));
      const centavos = partes ? Number(BigInt(partes[1])*100n + BigInt((partes[2] ?? '').padEnd(2,'0'))) : 0;
      if (!Number.isSafeInteger(centavos) || centavos < 4) return res.status(422).json({ error: 'Preço ainda não definido para simulação' });
      const p = calcularSinalPresencial([{ id:b.id, totalCentavos:centavos, prestadorId:'simulacao-sem-despacho', momento:'embarque' }]);
      return res.json({ simulacao:true, totalCentavos:p.totalCentavos, sinalOnlineCentavos:p.sinalOnlineCentavos,
        saldoPresencialCentavos:p.saldoPresencialCentavos, taxaBps:p.taxaBps });
    } catch (e) { return next(e); }
  };
}
