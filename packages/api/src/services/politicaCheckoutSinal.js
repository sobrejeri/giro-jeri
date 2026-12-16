// A emissão por sinal usa /pix-sinal/:id. O /intent é somente o fluxo
// integral legado de passeios e translados; não pode servir de fallback.
export function bloquearCobrancaIntegral(_req,res) {
  return res.status(409).json({
    code:'pagamento_integral_bloqueado',
    error:'A Turiva cobra apenas o sinal online. Confira a opção de sinal em Minhas Reservas. Não use um Pix já emitido pelo valor integral.',
  })
}
