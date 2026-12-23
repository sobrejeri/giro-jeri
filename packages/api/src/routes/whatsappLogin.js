// ── routes/whatsappLogin.js ─────────────────────────────
// Entrada SÓ COM WHATSAPP (sem senha, sem e-mail):
//   POST /api/auth/whatsapp/start   { full_name, phone }      → manda o código
//   POST /api/auth/whatsapp/verify  { login_token, code }     → abre a sessão
//
// Serve dois momentos do turista:
//   1. Pedir cotação sem cadastro: monta o pedido, informa nome + WhatsApp,
//      confirma o código e o pedido sai já ligado à pessoa.
//   2. Voltar depois para acompanhar/pagar: entra com o mesmo WhatsApp.
//
// Regras:
//   • O CÓDIGO é obrigatório. Sem ele, qualquer um digitaria o número de outra
//     pessoa e veria/geraria pedidos no nome dela.
//   • Número já cadastrado (conta de turista) → entra NESSA conta; não cria outra.
//   • Operador, admin, agência e financeiro NÃO entram por aqui (login próprio).
//   • A conta nova só ganha usuário no Supabase Auth DEPOIS do código certo;
//     antes disso é só a linha em `users` (necessária para o otp_codes).
//   • Se o WhatsApp não entregar o código, não há atalho: pede para tentar de novo.

import crypto       from 'crypto';
import { Router }   from 'express';
import { z }        from 'zod';
import { createClient } from '@supabase/supabase-js';

import { supabase }          from '../supabase.js';
import { normalizeToE164 }   from '../lib/phone.js';
import { secretFor }         from '../lib/tokenSecret.js';
import { perfilAtivoParaLogin } from '../lib/loginAccess.js';
import { requestOtp, verifyOtp, maskDestination } from '../services/otp.js';

const router = Router();

// E-mail técnico do Supabase Auth para quem entrou só com WhatsApp (mesma ideia
// do <documento>@op.girojeri.app dos operadores). Nunca vai para users.email,
// então nenhum e-mail é enviado para ele.
export const DOMINIO_WHATSAPP = 'wa.girojeri.app';
export const emailTecnico = (e164) => `${String(e164).replace(/\D/g, '')}@${DOMINIO_WHATSAPP}`;

const PERFIL = 'id, auth_id, full_name, email, phone, phone_e164, user_type, profile_photo_url, document_number, is_active, email_verified, phone_verified, lang:language';
const PERFIL_SAIDA = ({ auth_id: _a, phone_e164: _p, lang: _l, ...resto }) => resto;

const startSchema = z.object({
  full_name: z.string().trim().min(2, 'Informe seu nome.').max(200),
  phone:     z.string().trim().min(8, 'Informe seu WhatsApp com DDD.').max(30),
  lang:      z.enum(['pt', 'en', 'es']).optional().default('pt'),
});

const verifySchema = z.object({
  login_token: z.string().min(10),
  code:        z.string().regex(/^\d{6}$/, 'O código tem 6 números.'),
});

// ── Token curto (15 min) que liga o "start" ao "verify" ───
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const SEGREDO = () => secretFor('whatsapp-login');

export function assinarLoginToken(payload, agora = Date.now()) {
  const claims = { purpose: 'whatsapp-login', exp: Math.floor(agora / 1000) + 15 * 60, ...payload };
  const corpo = b64url(Buffer.from(JSON.stringify(claims)));
  const sig = b64url(crypto.createHmac('sha256', SEGREDO()).update(corpo).digest());
  return `${corpo}.${sig}`;
}

export function lerLoginToken(token, agora = Date.now()) {
  const [corpo, sig] = String(token || '').split('.');
  if (!corpo || !sig) return null;
  const esperado = b64url(crypto.createHmac('sha256', SEGREDO()).update(corpo).digest());
  if (sig.length !== esperado.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(esperado))) return null;
  try {
    const c = JSON.parse(Buffer.from(corpo.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    if (c.purpose !== 'whatsapp-login' || !c.user_id || c.exp < Math.floor(agora / 1000)) return null;
    return c;
  } catch { return null; }
}

// Variações com que o número pode estar salvo em contas antigas.
export function variacoesTelefone(e164) {
  const d = String(e164 || '').replace(/\D/g, '');
  const semPais = d.startsWith('55') ? d.slice(2) : d;
  return [...new Set([e164, d, `+${d}`, semPais].filter(Boolean))];
}

// Conta pelo número: primeiro phone_e164 (verificado vence), depois `phone`.
async function contaPeloTelefone(e164) {
  const achados = [];
  const { data: porE164, error: e1 } = await supabase.from('users').select(PERFIL).eq('phone_e164', e164).limit(5);
  if (e1 && e1.code !== '42703') throw e1;
  achados.push(...(porE164 || []));
  const { data: porPhone, error: e2 } = await supabase.from('users').select(PERFIL).in('phone', variacoesTelefone(e164)).limit(5);
  if (e2) throw e2;
  for (const u of porPhone || []) if (!achados.some((a) => a.id === u.id)) achados.push(u);
  if (!achados.length) return null;
  // Quem tem agência pode usar o mesmo número como cliente: aqui entra o cliente.
  // Depois, preferência para conta com acesso (auth_id) e telefone confirmado.
  achados.sort((a, b) => (Number(b.user_type === 'tourist') - Number(a.user_type === 'tourist'))
    || (Number(!!b.auth_id) - Number(!!a.auth_id)) || (Number(!!b.phone_verified) - Number(!!a.phone_verified)))
  return achados[0];
}

// Um número digitado, mas ainda não verificado, não é uma credencial
// para entrar em conta existente. Contatos criados neste mesmo fluxo não
// têm e-mail, login ou histórico de autenticação antes do primeiro código.
export function telefonePodeEntrar(conta, e164) {
  if (!conta || !e164 || normalizeToE164(conta.phone_e164 || conta.phone, 'BR') !== e164) return false;
  return conta.phone_verified === true || (!conta.auth_id && !conta.email && !conta.email_verified);
}

const usarOutroLogin = res => res.status(403).json({
  error: 'Entre pelo seu acesso habitual e confirme este WhatsApp no perfil antes de usá-lo para login.',
});

const authLimpo = () => createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } },
);

// Abre a sessão do Supabase sem senha: link mágico gerado pelo servidor (não
// envia e-mail) e trocado na hora pela sessão.
async function abrirSessao(emailAuth) {
  const { data: link, error: linkErr } = await supabase.auth.admin.generateLink({ type: 'magiclink', email: emailAuth });
  if (linkErr || !link?.properties?.hashed_token) throw new Error(`generateLink: ${linkErr?.message || 'sem token'}`);
  const cliente = authLimpo();
  let { data, error } = await cliente.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: 'magiclink' });
  if (error || !data?.session) {
    ({ data, error } = await cliente.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: 'email' }));
  }
  if (error || !data?.session) throw new Error(`verifyOtp: ${error?.message || 'sem sessão'}`);
  return data.session;
}

// ── POST /start ───────────────────────────────────────────
router.post('/start', async (req, res, next) => {
  try {
    const body = startSchema.parse(req.body);
    const e164 = normalizeToE164(body.phone, 'BR');
    if (!e164) return res.status(400).json({ error: 'Número de WhatsApp inválido. Confira o DDD.' });

    let conta = await contaPeloTelefone(e164);
    if (conta && conta.user_type !== 'tourist') {
      return res.status(403).json({ error: 'Este número é de uma conta de parceiro. Entre pelo login com senha.' });
    }
    if (conta && !perfilAtivoParaLogin(conta)) {
      return res.status(403).json({ error: 'Conta suspensa ou inativa. Fale com a Turiva.' });
    }

    // Número novo: guarda só o contato. A conta de acesso nasce no código certo.
    if (!conta) {
      const { data: nova, error: novaErr } = await supabase.from('users').insert({
        full_name:      body.full_name,
        phone:          e164,
        phone_e164:     e164,
        user_type:      'tourist',
        email_verified: false,
        phone_verified: false,
        language:       body.lang,
      }).select(PERFIL).single();
      if (novaErr) {
        // Corrida (dois toques seguidos): a outra requisição criou primeiro.
        if (novaErr.code === '23505') conta = await contaPeloTelefone(e164);
        if (!conta) throw novaErr;
      } else {
        conta = nova;
      }
    }

    if (conta.user_type !== 'tourist' || !perfilAtivoParaLogin(conta)) return usarOutroLogin(res);
    if (!telefonePodeEntrar(conta, e164)) return usarOutroLogin(res);

    let envio;
    try {
      envio = await requestOtp({ userId: conta.id, channel: 'whatsapp', destination: e164, lang: body.lang });
    } catch (e) {
      if (e.status === 429) return res.status(429).json({ error: e.message, retry_after: e.retry_after });
      throw e;
    }
    if (!envio?.delivered) {
      console.error('[whatsapp-login] código não entregue user=%s', conta.id);
      return res.status(503).json({ error: 'Não conseguimos enviar o código no WhatsApp agora. Confira o número e tente de novo em instantes.' });
    }

    return res.json({
      ok:          true,
      login_token: assinarLoginToken({ user_id: conta.id, e164, nome: body.full_name }),
      destination: maskDestination('whatsapp', e164),
      expires_in:  envio.expires_in,
      retry_after: envio.retry_after,
    });
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.errors?.[0]?.message || 'Dados inválidos' });
    next(err);
  }
});

// ── POST /verify ──────────────────────────────────────────
router.post('/verify', async (req, res, next) => {
  try {
    const body = verifySchema.parse(req.body);
    const claims = lerLoginToken(body.login_token);
    if (!claims) return res.status(410).json({ error: 'O código expirou. Peça um novo.' });

    const { data: conta, error: contaErr } = await supabase.from('users').select(PERFIL).eq('id', claims.user_id).single();
    if (contaErr || !conta) return res.status(404).json({ error: 'Conta não encontrada. Peça um novo código.' });
    if (conta.user_type !== 'tourist' || !perfilAtivoParaLogin(conta) || !telefonePodeEntrar(conta, claims.e164)) {
      return usarOutroLogin(res);
    }
    const r = await verifyOtp({ userId: claims.user_id, channel: 'whatsapp', code: body.code,
      destination: claims.e164, skipProfileVerification: true });
    if (!r.ok) {
      if (r.reason === 'expired') return res.status(410).json({ error: 'O código expirou. Peça um novo.' });
      return res.status(400).json({
        error: r.attempts_left ? `Código incorreto. Restam ${r.attempts_left} tentativa(s).` : 'Código incorreto. Peça um novo.',
        attempts_left: r.attempts_left,
      });
    }

    // E-mail que o Supabase Auth usa para esta conta.
    let emailAuth = null;
    let authId = conta.auth_id;
    if (authId) {
      const { data: au } = await supabase.auth.admin.getUserById(authId);
      emailAuth = au?.user?.email || null;
      if (!emailAuth) {
        // Conta antiga só com telefone no Auth: ganha o e-mail técnico.
        emailAuth = emailTecnico(claims.e164);
        const { error: upErr } = await supabase.auth.admin.updateUserById(authId, { email: emailAuth, email_confirm: true });
        if (upErr) throw new Error(`updateUserById: ${upErr.message}`);
      }
    } else {
      emailAuth = emailTecnico(claims.e164);
      const { data: criado, error: criarErr } = await supabase.auth.admin.createUser({
        email: emailAuth, email_confirm: true,
        user_metadata: { full_name: conta.full_name, origem: 'whatsapp' },
      });
      if (criarErr) {
        // Nunca retire o acesso de outro perfil para resolver um conflito.
        return res.status(409).json({ error: 'Já existe um acesso para este número. Fale com a Turiva para recuperar a conta.' });
      } else {
        authId = criado.user.id;
      }

    }

    const agora = new Date().toISOString();
    const marcar = { auth_id: authId, phone_e164: claims.e164, phone_verified: true, phone_verified_at: agora, last_login_at: agora };
    let update = supabase.from('users').update(marcar).eq('id', conta.id).eq('user_type','tourist');
    for (const campo of ['auth_id', 'email', 'phone', 'phone_e164', 'phone_verified', 'is_active']) {
      update = conta[campo] == null ? update.is(campo, null) : update.eq(campo, conta[campo]);
    }
    const { data: atual, error: upPerfilErr } = await update.select(PERFIL).maybeSingle();
    if (upPerfilErr || !atual) return res.status(409).json({ error: 'Não foi possível confirmar o vínculo deste WhatsApp. Use seu acesso habitual.' });
    const sessao = await abrirSessao(emailAuth);

    return res.json({
      token:         sessao.access_token,
      refresh_token: sessao.refresh_token,
      user:          PERFIL_SAIDA(atual),
      new_account:   !conta.auth_id,
    });
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.errors?.[0]?.message || 'Dados inválidos' });
    console.error('[whatsapp-login] verify falhou:', err.message);
    next(err);
  }
});

export default router;
