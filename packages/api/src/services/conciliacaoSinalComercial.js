import { referenciaSinalComercial } from './contratoSinalComercial.js';
// Server-only. Invoke after webhook authentication, or from a private reconciliation job.
const id = value => typeof value === 'string' && /^[1-9][0-9]{0,19}$/.test(value)
  ? value : Number.isSafeInteger(value) && value > 0 ? String(value) : null;
function cents(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const parts = /^(0|[1-9][0-9]{0,11})(?:\.([0-9]{1,2}))?$/.exec(String(value));
  if (!parts) return null;
  return Number(parts[1]) * 100 + Number((parts[2] ?? '').padEnd(2, '0'));
}
const instant = value => typeof value === 'string' && /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  ? Date.parse(value) : NaN;
const state = estado => ({ estado });

export function criarConsultaPagamentoMp({ accessToken, fetchImpl = globalThis.fetch }) {
  if (typeof accessToken !== 'string' || !accessToken.trim()) throw new Error('Mercado Pago não configurado');
  return async pagamento => {
    if (!id(pagamento)) return null;
    const response = await fetchImpl('https://api.mercadopago.com/v1/payments/' + pagamento, {
      method: 'GET', headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' },
      redirect: 'error', signal: AbortSignal.timeout(6000)
    });
    if (!response.ok) throw new Error('Consulta indisponível');
    return response.json();
  };
}

export async function conciliarSinalComercial(pagamento, {
  obterTentativa, consultarPagamento, registrarProva, liveMode, agora = Date.now()
}) {
  const mp = id(pagamento);
  if (!mp || typeof liveMode !== 'boolean') return state('fora_de_escopo');
  const tentativa = await obterTentativa(mp);
  if (!tentativa || id(tentativa.pagamento_mp) !== mp || !id(tentativa.recebedor_mp)
    || tentativa.live_mode !== liveMode || !referenciaSinalComercial.test(tentativa.referencia)
    || !Number.isSafeInteger(Number(tentativa.valor_centavos)) || Number(tentativa.valor_centavos) <= 0)
    return state('fora_de_escopo');
  let p;
  try { p = await consultarPagamento(mp); } catch { return state('consulta_indisponivel'); }
  const metodo = tentativa.metodo === 'pix'
    ? p?.payment_method_id === 'pix' && p?.payment_type_id === 'bank_transfer'
    : tentativa.metodo === 'credito_1x' && p?.payment_type_id === 'credit_card' && p?.installments === 1;
  if (!p || id(p.id) !== mp || id(p.collector_id) !== id(tentativa.recebedor_mp)
    || p.external_reference !== tentativa.referencia || p.live_mode !== liveMode
    || p.currency_id !== 'BRL' || cents(p.transaction_amount) !== Number(tentativa.valor_centavos)
    || !metodo) return state('revisao');
  if (['pending', 'in_process', 'authorized'].includes(p.status)) return state('pendente');
  const aprovado = instant(p.date_approved);
  const inicio = instant(tentativa.criado_em);
  const fim = instant(tentativa.limite_pgto_em);
  const reembolsado = p.transaction_amount_refunded ?? (Array.isArray(p.refunds) && !p.refunds.length ? 0 : null);
  if (p.status !== 'approved' || cents(reembolsado) !== 0
    || (p.refunds != null && (!Array.isArray(p.refunds) || p.refunds.length))
    || ![aprovado, inicio, fim, agora].every(Number.isFinite)
    || aprovado < inicio || aprovado >= fim || aprovado > agora) return state('revisao');
  const prova = await registrarProva({
    p_pagamento: mp, p_recebedor: id(p.collector_id), p_referencia: p.external_reference,
    p_live_mode: p.live_mode, p_metodo: tentativa.metodo, p_valor: cents(p.transaction_amount),
    p_aprovado: new Date(aprovado).toISOString()
  });
  return tentativa.reserva ? { ...prova, reserva: tentativa.reserva } : prova;
}

export function criarConciliadorSinalComercial({ supabase, accessToken, liveMode, fetchImpl }) {
  if (typeof liveMode !== 'boolean') throw new Error('Modo do Mercado Pago não configurado');
  const consultarPagamento = criarConsultaPagamentoMp({ accessToken, fetchImpl });
  async function rpc(nome, args) {
    const { data, error } = await supabase.rpc(nome, args);
    if (error) throw new Error('Conciliação indisponível');
    return data;
  }
  return pagamento => conciliarSinalComercial(pagamento, {
    liveMode, consultarPagamento,
    obterTentativa: mp => rpc('ler_tentativa_sinal_comercial', { p_pagamento: mp }),
    registrarProva: args => rpc('registrar_prova_sinal_comercial', args)
  });
}

 // Apenas prévia: o despacho ainda exige promoção atômica da agenda.
 export function criarPreviaOperacionalSinal({ conciliar, lerPrevia }) {
   return async ({ reserva, admin, pagamento }) => {
     const prova = await conciliar(pagamento);
     if (!['confirmado','ja_confirmado'].includes(prova?.estado) || prova.reserva !== reserva)
       return {estado:'sinal_requer_conferencia',despachoAutorizado:false};
     return {...await lerPrevia({p_reserva:reserva,p_admin:admin}),despachoAutorizado:false};
   };
 }
