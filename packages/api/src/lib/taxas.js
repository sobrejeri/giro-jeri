// Como uma venda é dividida. Todas as taxas são % do VALOR TOTAL da reserva, nunca
// do sinal: numa reserva de R$ 1.000 com sinal de 15%, uma taxa de 5% são R$ 50, e
// os outros R$ 100 do sinal são da agência. O resto é pago no embarque, direto a
// quem faz o serviço. Regra pura, usada pelo servidor e pela tela do Admin.

// Quanto o cliente paga online no site oficial. A loja do plano Completo pode pedir
// outra porcentagem (lib/lojaAgencia.js), e lá não há comissão.
export const SINAL_PADRAO = 15;

const numero = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** Texto do campo ("5", "7,5") → número; vazio ou inválido = null. */
export const lerPct = (t) => {
  const s = String(t ?? '').trim().replace('%', '').replace(',', '.');
  return /^\d{1,3}(\.\d{1,2})?$/.test(s) ? Number(s) : null;
};
export const textoPct = (v) => `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
/** Parte da agência no sinal, em % do total. */
export const pctDaAgencia = (turiva, sinal = SINAL_PADRAO) => Math.max(0, Math.round((sinal - turiva) * 100) / 100);

/** A mesma conta do servidor, em reais, para o exemplo na tela. */
export function dividir(total, turiva, { sinal = SINAL_PADRAO, pix = 0, afiliado = 0 } = {}) {
  const c = Math.round(total * 100), parte = (pct) => Math.round(c * pct / 100);
  const entrada = parte(sinal), daTuriva = Math.min(parte(turiva), entrada);
  const r = (x) => x / 100;
  return { total: r(c), sinal: r(entrada), turiva: r(daTuriva), agencia: r(entrada - daTuriva), embarque: r(c - entrada),
    pix: r(Math.round(entrada * pix)), afiliado: r(parte(afiliado)) };
}

/**
 * Taxa que vale para uma agência, na mesma ordem da conta das reservas
 * (`pctDaPlataforma`): acordo com ela, tipo de serviço e, por fim, o padrão.
 * Sem `agenciaId`, a taxa de quem não tem acordo. null = não sabemos.
 */
export function taxaDe({ padrao, categorias, agencias } = {}, agenciaId = null) {
  const propria = numero(agencias?.[agenciaId]);
  if (propria != null) return { propria: true, min: propria, max: propria };
  const pcts = (categorias?.length ? categorias.map((c) => numero(c.pct) ?? numero(padrao)) : [numero(padrao)]);
  if (pcts.includes(null)) return null;
  return { propria: false, min: Math.min(...pcts), max: Math.max(...pcts) };
}
