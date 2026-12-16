// Piloto privado sem transporte real: só exclui este registro da fila ativa.
export const PILOTO_PRIVADO_PIX_ID = '52f31b45-8774-421c-8e75-ac3afca1624d'
export const PILOTO_PRIVADO_PIX_CODIGO = 'HML-SINAL-R1PRIV0003'

export function reservaRealNoPainel(b) {
  return !!b && b.id !== PILOTO_PRIVADO_PIX_ID && b.booking_code !== PILOTO_PRIVADO_PIX_CODIGO
}
