// Apresentação apenas: a API continua verificando a conta, o ID exato e a janela.
export function isSinalPixPrivado(b) {
 return b?.service_type==='transfer' && b?.booking_mode==='private' && /^HML-SINAL-R1PRIV[A-Z0-9]{4}$/.test(b?.booking_code??'')
}
