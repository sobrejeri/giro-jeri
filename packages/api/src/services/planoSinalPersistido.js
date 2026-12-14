// Mapper de uma linha lida pelo servidor; não consulta gateway nem muda estado.
export function planoPersistidoParaCheckout(row) {
  if (!row) return null;  // Reserva antiga: manter o modelo atual.
  const num = v => {
    if (typeof v !== 'number' && !(typeof v === 'string' && /^\d+$/.test(v))) throw new Error('Centavos inválidos');
    const n = Number(v);
    if (!Number.isSafeInteger(n)) throw new Error('Centavos inválidos');
    return n;
  };
  const totalCentavos=num(row.total_centavos), sinalOnlineCentavos=num(row.sinal_centavos), saldoPresencialCentavos=num(row.saldo_centavos);
  if (row.currency !== 'BRL' || row.gateway !== 'mercado_pago' ||
      sinalOnlineCentavos <= 0 || saldoPresencialCentavos <= 0 || totalCentavos - sinalOnlineCentavos !== saldoPresencialCentavos) {
    throw new Error('Plano de sinal inválido');
  }
  return { modelo:'sinal_online_saldo_presencial', bookingId:row.booking_id, totalCentavos, sinalOnlineCentavos, saldoPresencialCentavos,
    maxParcelas:row.max_parcelas, taxaBps:row.taxa_bps, antecedenciaMin:row.antecedencia_min, momento:row.presencial_momento };
}
