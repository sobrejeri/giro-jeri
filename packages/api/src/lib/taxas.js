// Como uma venda é dividida. Todas as taxas são % do VALOR TOTAL da reserva, nunca
// do sinal. O sinal é a soma das duas partes, com qualquer valor: numa reserva de
// R$ 1.000, Turiva 5% e agência 10% dão um sinal de 15%, ou R$ 150. O resto é pago no
// embarque, direto a quem faz o serviço. Regra pura, usada pelo servidor e pelas telas.

// Só o ponto de partida: vale enquanto o Admin não define outro (services/sinal.js).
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
 * (`pctDaPlataforma` e, para o sinal, a função do banco): acordo com ela, tipo de
 * serviço e, por fim, o padrão. `min` e `max`: a parte da Turiva; `sinal` e `agencia`,
 * as outras duas. Sem `agenciaId`, a de quem não tem acordo. null = não sabemos.
 */
export function taxaDe({ padrao, sinal, categorias, agencias, sinais } = {}, agenciaId = null) {
  const daTuriva = numero(agencias?.[agenciaId]), doSinal = numero(sinais?.[agenciaId]);
  const linhas = (categorias?.length ? categorias : [{}]).map((c) => {
    const turiva = daTuriva ?? numero(c.pct) ?? numero(padrao);
    return { turiva, sinal: Math.max(doSinal ?? numero(c.sinal) ?? numero(sinal) ?? SINAL_PADRAO, turiva) };
  });
  if (linhas.some((l) => l.turiva == null)) return null;
  const faixa = (de) => ({ min: Math.min(...linhas.map(de)), max: Math.max(...linhas.map(de)) });
  return { propria: daTuriva != null || doSinal != null, ...faixa((l) => l.turiva), sinal: faixa((l) => l.sinal), agencia: faixa((l) => pctDaAgencia(l.turiva, l.sinal)) };
}
