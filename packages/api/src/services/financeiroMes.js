// Fechamento financeiro do admin: o que entra num mês (ou período) além das
// comissões das reservas. Mensalidades das agências, dinheiro que só passa pela
// Turiva e sinais de reservas canceladas. Só leitura.
import { supabase } from '../supabase.js';
import { hojeFortaleza, precoDoPacote, situacao, somarDias } from '../lib/mensalidade.js';
import { semTabela } from './mensalidade.js';
import { fracaoDoPix, paginas, porIds, reservasDeSinal } from './razaoSinal.js';

const cent = (v) => Math.round(Number(v || 0) * 100);
const reais = (c) => Math.round(c) / 100;
const noIntervalo = (q, coluna, { de, ate }) => { q = q.gte(coluna, de); return ate ? q.lt(coluna, ate) : q; };

// Lançamentos do razão no intervalo. O banco devolve no máximo 1000 linhas por
// vez: sem ler por partes, um mês cheio fecharia com valor a menos.
export const lerRazao = ({ campos, tipos = null, regiaoId = null, db = supabase, ...i }) => paginas(() => {
  let q = noIntervalo(db.from('financial_ledger').select(campos), 'created_at', i);
  if (tipos) q = q.in('entry_type', tipos);
  if (regiaoId) q = q.eq('region_id', regiaoId);
  return q.order('id');
});

// Comissão de divulgador (tabela própria). Cancelada não é paga, então não conta.
export const afiliadosDoPeriodo = ({ db = supabase, ...i }) => paginas(() =>
  noIntervalo(db.from('commissions').select('booking_id, commission_amount, payout_status, created_at')
    .not('affiliate_id', 'is', null).neq('payout_status', 'cancelled'), 'created_at', i).order('id'));

/**
 * Mensalidades recebidas no intervalo, pela data em que o pagamento foi
 * registrado. A taxa só existe no Pix automático (conta da Turiva no Mercado
 * Pago) e usa o mesmo percentual das reservas.
 */
export async function mensalidadesDoPeriodo({ db = supabase, ...i }) {
  let pagos;
  try {
    pagos = await paginas(() => noIntervalo(db.from('agencia_mensalidade_pagamentos').select('*').is('cancelado_em', null), 'created_at', i).order('created_at').order('id'));
  } catch (e) { if (semTabela(e)) return { recebido: 0, taxas: 0, pagamentos: [] }; throw e; }
  if (!pagos.length) return { recebido: 0, taxas: 0, pagamentos: [] };
  const [auto, donos, pct] = await Promise.all([
    porIds(pagos.map((p) => p.chave).filter(Boolean), (l) => db.from('agencia_mensalidade_cobrancas').select('id').in('id', l)).catch((e) => { if (semTabela(e)) return []; throw e; }),
    porIds([...new Set(pagos.map((p) => p.operator_id))], (l) => db.from('users').select('id, full_name, user_type, profile_photo_url').in('id', l)),
    db.from('system_settings').select('setting_value').eq('setting_key', 'gateway_fee_pct_pix').maybeSingle(),
  ]);
  const automaticos = new Set(auto.map((c) => c.id)), dono = new Map(donos.map((u) => [u.id, u])), fracao = fracaoDoPix(pct.data?.setting_value);
  const lista = pagos.map((p) => {
    const automatico = automaticos.has(p.chave), u = dono.get(p.operator_id);
    return { id: p.id, operator_id: p.operator_id, agencia: u?.full_name || 'Agência', photo: u?.profile_photo_url || null, pacote: p.pacote || null,
      valor: Number(p.valor), taxa: automatico ? reais(cent(p.valor) * fracao) : 0, dias: p.dias, forma: p.forma, automatico, data: p.created_at };
  });
  const soma = (campo) => reais(lista.reduce((t, p) => t + cent(p[campo]), 0));
  return { recebido: soma('valor'), taxas: soma('taxa'), pagamentos: lista };
}

/**
 * Como estão as mensalidades HOJE: agências por plano, o que ainda vence até o fim
 * do mês e o que está atrasado. É um retrato do momento; por isso só aparece no
 * mês atual.
 */
export async function situacaoDasMensalidades({ db = supabase, hoje = hojeFortaleza() } = {}) {
  const { data, error } = await db.from('agencia_mensalidades').select('*');
  if (error) { if (semTabela(error)) return null; throw error; }
  const [ajustes, contas] = await Promise.all([
    db.from('system_settings').select('setting_key, setting_value').in('setting_key', ['mensalidade_valor_padrao', 'mensalidade_valor_essencial', 'mensalidade_valor_completo']),
    porIds((data || []).map((m) => m.operator_id), (l) => db.from('users').select('id, full_name, is_active').in('id', l)),
  ]);
  if (ajustes.error) throw ajustes.error;
  const tabela = Object.fromEntries((ajustes.data || []).map((s) => [s.setting_key.replace('mensalidade_', ''), s.setting_value]));
  const conta = new Map(contas.map((u) => [u.id, u]));
  const inicio = hoje.slice(0, 7) + '-01', fim = somarDias(somarDias(inicio, 32).slice(0, 7) + '-01', -1);
  const s = { fim_do_mes: fim, planos: { essencial: 0, completo: 0, sem_plano: 0 }, em_teste: 0, cortesia: 0, testes_vencidos: 0,
    a_receber: 0, atrasado: 0, a_receber_lista: [], atrasadas: [], sem_preco: 0 };
  for (const linha of data || []) {
    const u = conta.get(linha.operator_id);
    if (!u || u.is_active === false) continue;
    const m = situacao(linha, hoje);
    s.planos[m.pacote || 'sem_plano'] += 1;
    if (m.plano === 'cortesia') { s.cortesia += 1; continue; }
    if (m.plano === 'teste') { s[m.bloqueada ? 'testes_vencidos' : 'em_teste'] += 1; continue; }
    if (!m.vence_em || m.vence_em > fim) continue;
    const valor = precoDoPacote(linha, tabela, m.pacote);
    if (!valor) { s.sem_preco += 1; continue; }
    const item = { operator_id: linha.operator_id, agencia: u.full_name, pacote: m.pacote, vence_em: m.vence_em, valor };
    if (m.bloqueada) { s.atrasado += cent(valor); s.atrasadas.push(item); } else { s.a_receber += cent(valor); s.a_receber_lista.push(item); }
  }
  s.a_receber = reais(s.a_receber); s.atrasado = reais(s.atrasado);
  for (const k of ['a_receber_lista', 'atrasadas']) s[k].sort((a, b) => a.vence_em.localeCompare(b.vence_em));
  return s;
}

/**
 * Parte das agências que entrou na conta da Turiva junto com estas reservas, pela
 * mesma tabela da tela Repasses: quanto já saiu e quanto falta passar.
 */
export async function repassesDasReservas(ids, db = supabase) {
  const linhas = ids.length ? await porIds(ids, (l) => db.from('booking_payouts').select('booking_id, amount, status').eq('kind', 'commission').neq('status', 'cancelled').in('booking_id', l)) : [];
  const soma = (f) => linhas.filter(f).reduce((t, p) => t + cent(p.amount), 0);
  const pago = soma((p) => p.status === 'paid'), total = soma(() => true);
  return { total: reais(total), repassado: reais(pago), falta: reais(total - pago) };
}

/** Sinais de reservas canceladas: entraram na conta, mas ficam fora do ganho. */
export async function sinaisCancelados({ de, ate, regiaoId = null, aoFalhar, db = supabase }) {
  const rs = await reservasDeSinal({ desde: de, ate, regiaoId, canceladas: true, aoFalhar, db });
  if (!rs.length) return { qtd: 0, recebido: 0, devolvido: 0 };
  let devolucoes = [];
  try { devolucoes = await porIds(rs.map((r) => r.booking.id), (l) => db.from('turiva_reembolsos_manuais').select('booking_id, valor_centavos').in('booking_id', l)); } catch (e) { if (!semTabela(e)) throw e; }
  return { qtd: rs.length, recebido: reais(rs.reduce((t, r) => t + r.sinal, 0)), devolvido: reais(devolucoes.reduce((t, d) => t + Number(d.valor_centavos), 0)) };
}
