// Pix automático da mensalidade: gera a cobrança na conta da Turiva no Mercado
// Pago e, aprovada, registra o pagamento sozinho. O aviso do Mercado Pago, a
// tela da agência e o relógio do servidor chegam todos a `conferirCobranca`,
// que só acredita no que o próprio Mercado Pago responde.
import { supabase } from '../supabase.js';
import { ANO, MES, PACOTES } from '../lib/mensalidade.js';
import { esquecer, semTabela } from './mensalidade.js';

export const REF = 'mensalidade:';
const cent = (v) => Math.round(Number(v) * 100);
const gateway = () => import('./mercadoPago.js');
export const pixDisponivel = () => !!(process.env.MERCADO_PAGO_ACCESS_TOKEN || process.env.MP_ACCESS_TOKEN);
const publica = (c) => ({ id: c.id, valor: Number(c.valor), dias: c.dias, status: c.status, pix_code: c.pix_code, qr_base64: c.qr_base64, expira_em: c.expira_em });

export async function gerarCobranca({ user, valor, pacote = null, dias = MES, db = supabase, mp }) {
  // Tocar de novo devolve o mesmo código enquanto ele vale.
  const daqui = new Date(Date.now() + 3 * 60e3).toISOString();
  let q = db.from('agencia_mensalidade_cobrancas').select('*').eq('operator_id', user.id)
    .eq('status', 'pendente').eq('valor', valor).eq('dias', dias).gt('expira_em', daqui).not('pix_code', 'is', null);
  if (pacote) q = q.eq('pacote', pacote);
  const { data: aberta, error } = await q.order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  if (aberta && (aberta.pacote || null) === pacote) return publica(aberta);
  const { data: nova, error: e2 } = await db.from('agencia_mensalidade_cobrancas').insert({ operator_id: user.id, valor, dias, ...(pacote ? { pacote } : {}) }).select('*').single();
  if (e2) throw e2;
  try {
    const { createPixPayment } = mp || await gateway();
    const pix = await createPixPayment({ amount: valor, description: pacote ? `Plano ${PACOTES[pacote]}${dias === ANO ? ' anual' : ''} do painel Turiva` : 'Mensalidade do painel Turiva', payerEmail: user.email, payerName: user.full_name, externalRef: REF + nova.id });
    if (!pix?.pix_code) throw new Error('O Mercado Pago não devolveu o código Pix.');
    const { data, error: e3 } = await db.from('agencia_mensalidade_cobrancas')
      .update({ mp_id: pix.mp_id, pix_code: pix.pix_code, qr_base64: pix.qr_base64, expira_em: pix.expires_at }).eq('id', nova.id).select('*').single();
    if (e3) throw e3;
    return publica(data);
  } catch (e) {
    await db.from('agencia_mensalidade_cobrancas').update({ status: 'expirado' }).eq('id', nova.id);
    throw e;
  }
}

// Devolve o status atual. Pode ser chamada quantas vezes for: o registro usa o
// id da cobrança como chave e nunca soma os dias duas vezes.
export async function conferirCobranca(c, { db = supabase, mp, avisar, avisarAdmin } = {}) {
  if (c.status !== 'pendente' || !c.mp_id) return c.status;
  const pg = await (mp || await gateway()).getMpPaymentCompleto(c.mp_id);
  if (!pg) return 'pendente'; // Mercado Pago fora do ar: tenta depois
  const marcar = async (status, extra = {}) => {
    const { data, error } = await db.from('agencia_mensalidade_cobrancas').update({ status, ...extra }).eq('id', c.id).eq('status', 'pendente').select('id');
    if (error) throw error;
    return data?.length > 0;
  };
  if (['cancelled', 'rejected'].includes(pg.status)) { await marcar('expirado'); return 'expirado'; }
  if (pg.status !== 'approved') return 'pendente';
  const revisar = async (motivo) => {
    if (await marcar('revisar')) avisarAdmin?.({ title: 'Mensalidade: confira um Pix', body: `Um Pix de R$ ${Number(c.valor).toFixed(2).replace('.', ',')} caiu, mas não liberou sozinho (${motivo}). Confira em Mensalidade e lojas.` });
    return 'revisar';
  };
  if (pg.external_reference !== REF + c.id || cent(pg.transaction_amount) !== cent(c.valor)) return revisar('os dados não batem');
  const { data: vence, error } = await db.rpc('registrar_mensalidade', { p_operator: c.operator_id, p_valor: c.valor, p_dias: c.dias, p_forma: 'pix', p_observacao: 'Pix automático', p_admin: null, p_chave: c.id, ...(c.pacote ? { p_pacote: c.pacote } : {}) });
  if (/mensalidade_nao_iniciada/.test(error?.message || '')) return revisar('a cobrança desta agência foi encerrada');
  if (error) throw error;
  esquecer(c.operator_id);
  if (await marcar('pago', { pago_em: new Date().toISOString() })) {
    avisar?.({ userId: c.operator_id, title: 'Pagamento confirmado ✅', body: `${c.pacote ? `Plano ${PACOTES[c.pacote]} ativo` : 'Mensalidade em dia'} até ${String(vence).split('-').reverse().join('/')}. Bom trabalho!`, onlyApps: ['operador'], url: '/dashboard' });
  }
  return 'pago';
}
const avisos = async () => { const n = await import('./notify.js'); return { avisar: n.notifyUser, avisarAdmin: n.notifyAdmins }; };

// Aviso do Mercado Pago. true = era de uma mensalidade e já foi tratado.
export async function avisoMensalidade(mpId, opcoes = {}) {
  const db = opcoes.db || supabase;
  const { data, error } = await db.from('agencia_mensalidade_cobrancas').select('*').eq('mp_id', String(mpId)).maybeSingle();
  if (semTabela(error)) return false;
  if (error) throw error;
  if (!data) return false;
  const o = { ...(await avisos()), ...opcoes, db };
  if (data.status !== 'pago') { await conferirCobranca(data, o); return true; }
  // Devolvido depois de liberar: quem decide o que fazer é o admin.
  const pg = await (o.mp || await gateway()).getMpPaymentCompleto(data.mp_id);
  if (['refunded', 'charged_back'].includes(pg?.status)) {
    const { data: mudou } = await db.from('agencia_mensalidade_cobrancas').update({ status: 'revisar' }).eq('id', data.id).eq('status', 'pago').select('id');
    if (mudou?.length) o.avisarAdmin?.({ title: 'Mensalidade: Pix devolvido', body: `Um Pix de R$ ${Number(data.valor).toFixed(2).replace('.', ',')} foi devolvido pelo Mercado Pago. Se for o caso, desfaça o pagamento em Mensalidade e lojas.` });
  }
  return true;
}

export async function statusCobranca(id, operatorId, opcoes = {}) {
  const db = opcoes.db || supabase;
  const { data, error } = await db.from('agencia_mensalidade_cobrancas').select('*').eq('id', id).eq('operator_id', operatorId).maybeSingle();
  if (error) throw error;
  return data ? conferirCobranca(data, { ...(await avisos()), ...opcoes, db }) : null;
}

// Rede de segurança: se o aviso não chegou e a agência fechou a tela.
export async function conferirPendentes(opcoes = {}) {
  const db = opcoes.db || supabase;
  const { data, error } = await db.from('agencia_mensalidade_cobrancas').select('*').eq('status', 'pendente').not('mp_id', 'is', null).order('created_at', { ascending: false }).limit(50);
  if (semTabela(error)) return 0;
  if (error) throw error;
  const av = { ...(await avisos()), ...opcoes, db };
  for (const c of data || []) {
    try {
      const s = await conferirCobranca(c, av);
      // Código vencido há mais de um dia e sem pagamento: para de perguntar.
      if (s === 'pendente' && c.expira_em && Date.parse(c.expira_em) < Date.now() - 86400e3) await db.from('agencia_mensalidade_cobrancas').update({ status: 'expirado' }).eq('id', c.id).eq('status', 'pendente');
    } catch (e) { console.error('[mensalidade] conferência do Pix %s falhou: %s', c.id, e.message); }
  }
  return data?.length || 0;
}
