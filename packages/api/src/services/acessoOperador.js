// Conta de acesso (login) do operador. Ele entra pelo CPF/CNPJ, e por trás disso
// existe um e-mail técnico <documento>@op.girojeri.app. O e-mail do PERFIL é só
// contato: trocar a senha da conta errada deixava o operador sem entrar.
import crypto from 'crypto';
import { supabase } from '../supabase.js';

const soDigitos = (v) => String(v || '').replace(/\D/g, '');
export const emailDeAcesso = (documento) => `${soDigitos(documento)}@op.girojeri.app`;
// Agência e vendedor entram no painel pelo documento.
export const entraPeloDocumento = (u) => ['operator', 'seller'].includes(u?.user_type) && [11, 14].includes(soDigitos(u.document_number).length);

async function acharPorEmail(email, db) {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const l = data?.users || [], achado = l.find((u) => String(u.email || '').toLowerCase() === email);
    if (achado || l.length < 1000) return achado || null;
  }
  return null;
}

// Devolve o id da conta que o login por documento usa, criando ou consertando o
// vínculo quando preciso. A senha é trocada por quem chamou.
export async function contaDoOperador(alvo, senha, db = supabase) {
  const email = emailDeAcesso(alvo.document_number);
  let conta = null;
  if (alvo.auth_id) {
    const { data } = await db.auth.admin.getUserById(alvo.auth_id);
    if (String(data?.user?.email || '').toLowerCase() === email) conta = data.user;
  }
  conta ||= await acharPorEmail(email, db);
  if (!conta && alvo.auth_id) {
    // Conta antiga ligada a outro e-mail: passa a ser a do documento.
    const { data, error } = await db.auth.admin.updateUserById(alvo.auth_id, { email, email_confirm: true });
    if (!error) conta = data.user;
  }
  if (!conta) {
    const { data, error } = await db.auth.admin.createUser({ email, password: senha, email_confirm: true });
    if (error) throw Object.assign(new Error(error.message), { status: 400 });
    conta = data.user;
  }
  if (alvo.auth_id !== conta.id) {
    // auth_id é único: solta de quem estiver segurando por engano.
    await db.from('users').update({ auth_id: null }).eq('auth_id', conta.id).neq('id', alvo.id);
    const { error } = await db.from('users').update({ auth_id: conta.id }).eq('id', alvo.id);
    if (error) throw error;
  }
  return conta.id;
}

// Cria a conta do painel da agência aprovada. A senha nasce aleatória: quem
// define é a agência, pelo link de primeiro acesso.
export async function criarOperador({ perfil, tipo = 'operator' }, db = supabase) {
  const { data: auth, error } = await db.auth.admin.createUser({ email: emailDeAcesso(perfil.document_number), password: crypto.randomBytes(24).toString('base64url'), email_confirm: true });
  if (error) throw Object.assign(new Error(error.message), { status: 409 });
  const { data, error: e2 } = await db.from('users').insert({ ...perfil, auth_id: auth.user.id, user_type: tipo }).select('id, full_name, username, phone').single();
  if (e2) { await db.auth.admin.deleteUser(auth.user.id); throw e2; }
  return data;
}
