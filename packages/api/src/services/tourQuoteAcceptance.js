const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const outcomes = {
  not_found: [404, 'Cotação não encontrada ou não disponível.'],
  expired: [400, 'Esta cotação expirou. Solicite uma nova.'],
  unavailable: [409, 'O passeio ou a cotação não está mais disponível. Solicite uma nova cotação.'],
  too_late: [409, 'O prazo de antecedência ou o limite para o mesmo dia passou (horário de Fortaleza). Solicite uma nova cotação.'],
  outside_window: [409, 'O horário está fora da janela do passeio. Solicite uma nova cotação.'],
  manual_review: [409, 'Não foi possível prosseguir com esta reserva. Entre em contato com a operação.'],
};

export function createTourQuoteAcceptance(db) {
  return async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      if (!idPattern.test(req.params.id || '') || !idPattern.test(req.user?.id || ''))
        return res.status(404).json({ error: outcomes.not_found[1] });
      const { data, error } = await db.rpc('accept_tour_quote', { p_quote_id: req.params.id, p_buyer_id: req.user.id });
      if (error) throw error;
      if (Object.hasOwn(outcomes,data?.state)) {
        const [status, message] = outcomes[data.state];
        return res.status(status).json({ error: message });
      }
      if (!['accepted','already_accepted'].includes(data?.state) || !idPattern.test(data.booking_id || '') || !data.booking_code)
        return res.status(503).json({ error: 'Não foi possível confirmar a cotação agora. Tente novamente.' });
      return res.json({
        message: 'Cotação aceita! Consulte sua reserva.',
        quoted_price: data.quoted_price, quote_id: req.params.id, booking_id: data.booking_id, booking_code: data.booking_code,
      });
    } catch (error) { next(error); }
  };
}
