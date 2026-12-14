// Até existir o checkout de sinal, reserva com plano não pode cair no legado.
export async function bloquearCheckoutIntegral({ db, reservas, res }) {
  const ids = [...new Set(reservas.map(r=>r.id))];
  if (!ids.length || ids.some(id=>typeof id !== 'string' || !id)) {
    res.status(503).json({error:'Não foi possível conferir o modelo de pagamento.'});
    return true;
  }
  try {
    const {data,error} = await db.from('booking_sinal_plans').select('booking_id').in('booking_id',ids).limit(1);
    if (error || !Array.isArray(data)) throw new Error('Não foi possível verificar plano');
    if (data.length) {
      res.status(409).json({error:'Esta reserva usa sinal online. A cobrança integral não está disponível.', code:'sinal_checkout_integral_bloqueado'});
      return true;
    }
    return false;
  } catch {
    res.status(503).json({error:'Não foi possível conferir o modelo de pagamento. Tente novamente.'});
    return true;
  }
}
