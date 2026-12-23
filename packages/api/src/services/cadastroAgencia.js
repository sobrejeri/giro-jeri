// Cadastro de agência: código do WhatsApp e avisos. A conta só nasce na aprovação.
import { supabase } from '../supabase.js';
import { generateCode, hashCode } from './otp.js';
import { avisarCadastroAgencia, checkPhoneExists, sendWhatsappOtp } from './whatsapp.js';

const ESPERA = 60, POR_HORA = 5, VALE_MIN = 10, TENTATIVAS = 5;
// Freio geral: ninguém usa o cadastro para disparar mensagem em massa.
const TETO_GERAL_HORA = 120;
const erro = (status, message, extra) => Object.assign(new Error(message), { status, cliente: true, ...extra });

export async function enviarCodigo(phone, db = supabase) {
  const agora = Date.now(), hora = new Date(agora - 3600e3).toISOString();
  const { data: recentes, error } = await db.from('agencia_cadastro_codigos').select('id, created_at').eq('phone_e164', phone)
    .gte('created_at', hora).order('created_at', { ascending: false });
  if (error) throw error;
  const falta = recentes?.[0] ? Math.ceil(ESPERA - (agora - Date.parse(recentes[0].created_at)) / 1000) : 0;
  if (falta > 0) throw erro(429, `Aguarde ${falta} segundos para pedir outro código.`, { retry_after: falta });
  if ((recentes || []).length >= POR_HORA) throw erro(429, 'Você pediu muitos códigos. Tente de novo em 1 hora.', { retry_after: 3600 });
  const { count, error: e2 } = await db.from('agencia_cadastro_codigos').select('id', { count: 'exact', head: true }).gte('created_at', hora);
  if (e2) throw e2;
  if (count >= TETO_GERAL_HORA) throw erro(429, 'Muitos cadastros neste momento. Tente de novo em alguns minutos.', { retry_after: 600 });

  const tem = await checkPhoneExists(phone);
  if (tem.checked && !tem.exists) throw erro(400, 'Este número não tem WhatsApp. Confira o DDD e o número.');

  const novo = new Date(agora).toISOString(), code = generateCode();
  await db.from('agencia_cadastro_codigos').update({ invalidated_at: novo }).eq('phone_e164', phone).is('consumed_at', null).is('invalidated_at', null);
  const { data: linha, error: e3 } = await db.from('agencia_cadastro_codigos')
    .insert({ phone_e164: phone, code_hash: hashCode(code), created_at: novo, expires_at: new Date(agora + VALE_MIN * 60e3).toISOString() }).select('id').single();
  if (e3) throw e3;
  const envio = await sendWhatsappOtp({ phone, code });
  if (!envio || envio.error || envio.skipped) {
    await db.from('agencia_cadastro_codigos').update({ invalidated_at: novo }).eq('id', linha.id);
    throw erro(503, 'Não conseguimos enviar o código agora. Tente de novo em instantes.');
  }
  // Código velho não serve para nada: não guarda número de quem desistiu.
  db.from('agencia_cadastro_codigos').delete().lt('created_at', new Date(agora - 2 * 864e5).toISOString()).then(() => {}, () => {});
  return { retry_after: ESPERA, expires_in: VALE_MIN * 60 };
}

export async function conferirCodigo(phone, code, db = supabase) {
  const { data: c, error } = await db.from('agencia_cadastro_codigos').select('id, code_hash, attempts').eq('phone_e164', phone)
    .is('consumed_at', null).is('invalidated_at', null).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  if (!c) throw erro(410, 'O código venceu. Peça um novo.');
  const certo = hashCode(code) === c.code_hash, n = c.attempts + 1, agora = new Date().toISOString();
  // A condição em `attempts` impede dois palpites ao mesmo tempo contarem como um.
  const { data: gravado, error: e2 } = await db.from('agencia_cadastro_codigos')
    .update(certo ? { consumed_at: agora } : { attempts: n, ...(n >= TENTATIVAS ? { invalidated_at: agora } : {}) })
    .eq('id', c.id).eq('attempts', c.attempts).is('consumed_at', null).is('invalidated_at', null).select('id').maybeSingle();
  if (e2) throw e2;
  if (!certo) throw erro(400, n >= TENTATIVAS ? 'Código incorreto. Peça um novo.' : `Código incorreto. ${TENTATIVAS - n === 1 ? 'Resta 1 tentativa' : `Restam ${TENTATIVAS - n} tentativas`}.`);
  if (!gravado) throw erro(410, 'O código venceu. Peça um novo.');
}

export const avisar = (tipo, cadastro, extra) => avisarCadastroAgencia(tipo, cadastro, extra)
  .catch((e) => { console.error('[cadastro-agencia] aviso falhou:', e?.message); return { sent: false }; });
