// O que mostrar embaixo do total, no detalhe da reserva. São três origens do
// mesmo dinheiro (cotação fechada no WhatsApp, sinal combinado no WhatsApp e o
// Pix do próprio app) e só uma vale por reserva: aqui viram a mesma lista.
// `ok` = já entrou. Nada é dito "confirmado" sem a origem dizer.
export function linhasDeValor({ saldoWhats, externo, plano, encerrada = false } = {}) {
  if (saldoWhats) {
    if (encerrada) return []
    const { sinal_centavos: sinal, saldo_centavos: saldo, saldo_recebido: recebido } = saldoWhats
    return [
      { chave: saldo > 0 ? 'sinalPago' : 'tudoPago', centavos: sinal, ok: true },
      saldo > 0 ? { chave: recebido ? 'saldoRecebido' : 'saldoDireto', centavos: saldo, ok: !!recebido } : { chave: 'nadaAPagar', ok: true },
    ]
  }
  if (externo?.dados && ['pendente', 'confirmado'].includes(externo.estado)) {
    const pago = externo.estado === 'confirmado'
    if (encerrada && !pago) return []
    return [
      { chave: pago ? 'sinalPago' : 'sinalPendente', centavos: externo.dados.sinal, ok: pago },
      ...(encerrada ? [] : [{ chave: 'saldoDireto', centavos: externo.dados.saldo, ok: false }]),
    ]
  }
  if (externo?.estado !== 'interno' || !plano) return []
  const inteiro = plano.saldo === 0, fim = encerrada || plano.cancelada
  const linhas = [{ chave: plano.pago ? (inteiro ? 'tudoPago' : 'sinalPago') : (inteiro ? 'totalPendente' : 'sinalPendente'), centavos: plano.sinal, ok: !!plano.pago }]
  if (fim) return plano.pago ? linhas : []
  linhas.push(inteiro ? { chave: 'nadaAPagar', ok: !!plano.pago } : { chave: plano.recebido ? 'saldoPago' : 'saldoNoEmbarque', centavos: plano.saldo, ok: !!plano.recebido })
  return linhas
}
