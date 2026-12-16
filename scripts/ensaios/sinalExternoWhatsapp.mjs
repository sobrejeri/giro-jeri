// Ensaio puro das regras de autorização. Não é importado pela API.
export function avaliarSinalExterno(opts) {
  const { admin, canalCotacao, aceite, reservado, status, metodo, totalCentavos,
    contaCorreta, gatewayJaUsado, canalJaEscolhido, expirado, referencia, jaUsada,
    valorCentavos, comprovado, pedido } = opts
  const recusar = motivo => ({ estado: motivo, podeDespachar: false })
  if (!admin || canalCotacao !== 'whatsapp' || !aceite || !reservado
      || !['pix_externo','cartao_externo_1x'].includes(metodo))
    return recusar('fora_do_escopo')
  if (!Number.isSafeInteger(totalCentavos) || totalCentavos < 2) return recusar('valor_invalido')
  const sinal = Number((BigInt(totalCentavos) * 15n + 50n) / 100n)
  if (sinal < 1 || sinal >= totalCentavos) return recusar('valor_invalido')
  if (gatewayJaUsado || (canalJaEscolhido && canalJaEscolhido !== metodo))
    return recusar('revisar_cobranca_anterior')
  if (expirado || status === 'cancelada' || status === 'concluida') return recusar('revisao')
  if (status !== 'aguardando_sinal') return recusar('estado_invalido')
  const base = { sinal, saldo: totalCentavos - sinal }
  if (pedido === 'preparar') return { ...base, estado: 'sinal_combinado_pelo_whatsapp', bloquearCheckout: true, podeDespachar: false }
  if (pedido !== 'confirmar' || canalJaEscolhido !== metodo) return recusar('selecione_o_canal_antes')
  if (!contaCorreta || !comprovado || !referencia || jaUsada || valorCentavos !== sinal)
    return { ...base, ...recusar('revisao'), bloquearCheckout: true }
  return { ...base, estado: 'sinal_confirmado', bloquearCheckout: true, podeDespachar: true }
}
