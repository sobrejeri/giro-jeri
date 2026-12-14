// Adaptador puro do sinal por cartão; nenhuma chamada ao gateway acontece aqui.
// O chamador futuro precisa carregar tentativa e plano imutáveis do banco,
// autenticar o comprador e verificar titularidade, agenda e expiração.
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function centavos(valor) {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(valor));
  if (!m) return null;
  const n = Number(BigInt(m[1]) * 100n + BigInt((m[2] || '').padEnd(2,'0')));
  return Number.isSafeInteger(n) ? n : null;
}
function conferir({ plano, tentativa }) {
  if (
    plano?.modelo !== 'sinal_online_saldo_presencial' ||
    ![plano.totalCentavos,plano.sinalOnlineCentavos,plano.saldoPresencialCentavos].every(Number.isSafeInteger) ||
    plano.sinalOnlineCentavos < 1 || plano.saldoPresencialCentavos < 1 ||
    plano.totalCentavos - plano.sinalOnlineCentavos !== plano.saldoPresencialCentavos ||
    !uuid.test(plano.bookingId ?? '') || !uuid.test(tentativa?.id ?? '') ||
    tentativa.bookingId !== plano.bookingId || tentativa.gateway !== 'mercado_pago' ||
    tentativa.metodo !== 'credit_card' || tentativa.valorCentavos !== plano.sinalOnlineCentavos ||
    tentativa.moeda !== 'BRL' || !/^\d+$/.test(String(tentativa.recebedorId ?? '')) ||
    !Number.isSafeInteger(tentativa.parcelas) || tentativa.parcelas < 1 ||
    !Number.isSafeInteger(plano.maxParcelas) || plano.maxParcelas < tentativa.parcelas || plano.maxParcelas > 12
  ) throw new Error('Tentativa de sinal não corresponde ao plano confirmado');
}
export function prepararCartaoSinalMP({ plano, tentativa }) {
  conferir({plano,tentativa});
  const amount = plano.sinalOnlineCentavos / 100;
  if (centavos(amount) !== plano.sinalOnlineCentavos) throw new RangeError('Valor fora da precisão do gateway');
  // Campos compatíveis com createCardPayment. Nunca passar token de vendedor,
  // applicationFee, saldo presencial ou dados de cartão neste objeto.
  return { amount, installments:tentativa.parcelas, externalRef:`sinal:${tentativa.id}`,
    idempotencyKey:tentativa.id, description:'Turiva - sinal de reserva' };
}
// Entrada: resposta consultada pelo servidor na conta da plataforma, nunca
// dados enviados pelo navegador ou apenas o corpo de uma notificação.
export function conferirCartaoSinalMP({ plano, tentativa, pagamento }) {
  const p = prepararCartaoSinalMP({ plano, tentativa });
  if (!pagamento?.id || (tentativa.gatewayPaymentId && String(tentativa.gatewayPaymentId) !== String(pagamento.id)) ||
      pagamento.external_reference !== p.externalRef || pagamento.currency_id !== 'BRL' ||
      pagamento.payment_type_id !== 'credit_card' || pagamento.installments !== p.installments ||
      String(pagamento.collector_id ?? '') !== String(tentativa.recebedorId) ||
      centavos(pagamento.transaction_amount) !== plano.sinalOnlineCentavos) return 'incompativel';
  if (pagamento.status === 'approved' && centavos(pagamento.transaction_amount_refunded ?? 0) === 0) return 'sinal_aprovado';
  if (['pending','in_process','authorized'].includes(pagamento.status)) return 'pendente';
  return 'revisao';
}
