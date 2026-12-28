// Um WhatsApp, uma conta. Diz de quem é um número antes de qualquer cadastro
// novo (cliente, agência pelo link ou conta criada pelo admin).
import { supabase } from '../supabase.js';
import { mesmoNumero, normalizeToE164 } from '../lib/phone.js';

const COLUNAS = 'id, full_name, user_type, auth_id, phone, phone_e164, phone_verified';

// Contato guardado por um pedido de código que nunca foi confirmado, ou por uma
// reserva manual: não é conta de ninguém e não trava o dono do número.
export const contatoSolto = (u) => !u.auth_id && !u.phone_verified && u.user_type === 'tourist';

// Contas antigas guardaram o número de vários jeitos ("(88) 99999-0002", sem o
// 55, sem o 9): busca pelo final e confere o número inteiro aqui.
export async function contasDoNumero(e164, { db = supabase, colunas = COLUNAS } = {}) {
  const fim = String(e164 || '').replace(/\D/g, '').slice(-8);
  if (fim.length < 8) return [];
  const [a, b] = await Promise.all([
    db.from('users').select(colunas).eq('phone_e164', e164).limit(5),
    db.from('users').select(colunas).ilike('phone', `%${fim.slice(0, 4)}%${fim.slice(4)}%`).limit(50),
  ]);
  if (a.error && a.error.code !== '42703') throw a.error;
  if (b.error) throw b.error;
  const contas = new Map();
  for (const u of [...(a.data || []), ...(b.data || []).filter((x) => mesmoNumero(x.phone, e164))]) if (!contas.has(u.id)) contas.set(u.id, u);
  return [...contas.values()];
}

// Conta de verdade com este número; a do painel aparece antes da de cliente.
export async function donoDoNumero(e164, db = supabase) {
  return resumo(await contasDoNumero(e164, { db }));
}
const resumo = (todas) => {
  const contas = todas.filter((u) => !contatoSolto(u)), u = contas.find((x) => x.user_type !== 'tourist') || contas[0];
  return u ? { id: u.id, nome: u.full_name, tipo: u.user_type === 'tourist' ? 'cliente' : 'painel' } : null;
};

export const NUMERO_DE_OUTRA_CONTA = 'Este WhatsApp já está em outra conta na Turiva. Use outro número.';
// Trocar o número no perfil. Quem salva o próprio número de novo não é barrado,
// nem contas antigas que já dividiam o mesmo WhatsApp.
export async function donoDoNumeroNovo(userId, phone, db = supabase) {
  const e164 = normalizeToE164(phone, 'BR');
  if (!e164) return null;
  const { data: eu, error } = await db.from('users').select('id, phone, phone_e164').eq('id', userId).maybeSingle();
  if (error && error.code !== '42703') throw error;
  if (eu && (mesmoNumero(eu.phone, e164) || eu.phone_e164 === e164)) return null;
  return resumo((await contasDoNumero(e164, { db })).filter((u) => u.id !== userId));
}

// Quem já é cliente pode virar vendedor com o mesmo WhatsApp. A conta de cliente é
// da pessoa e não passa para a agência: ficam os dois acessos, e a tela de entrar
// abre o painel e oferece a de cliente. O que não pode é outro acesso ao painel.
// phone_e164 é único no banco: havendo cliente, ele fica com o cliente.
export async function numeroDeVendedor(e164, userId = null, db = supabase) {
  const contas = (await contasDoNumero(e164, { db })).filter((u) => u.id !== userId && !contatoSolto(u));
  if (contas.some((u) => u.user_type !== 'tourist')) return { ocupado: true };
  const { error } = await db.from('users').update({ phone_e164: null }).eq('phone_e164', e164).eq('user_type', 'tourist').eq('phone_verified', false).is('auth_id', null);
  if (error && error.code !== '42703') throw error;
  return { ocupado: false, phone_e164: contas.length ? null : e164 };
}

// Cadastro de agência ainda em análise também segura o número: se ele virasse
// conta de cliente nesse meio tempo, a agência não poderia mais ser aprovada.
export async function cadastroEmAnalise(e164, db = supabase) {
  const { data, error } = await db.from('agencia_cadastros').select('id').eq('phone_e164', e164).in('status', ['pendente', 'correcao']).limit(1);
  return !error && data.length > 0;
}
export const EM_ANALISE = { error: 'Este WhatsApp está no cadastro de uma agência em análise. Use outro número ou aguarde a resposta.', code: 'cadastro_em_analise' };
