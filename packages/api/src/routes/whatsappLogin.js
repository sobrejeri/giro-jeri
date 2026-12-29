// ── routes/whatsappLogin.js ─────────────────────────────
// Entrada SÓ COM WHATSAPP (sem senha, sem e-mail):
//   POST /api/auth/whatsapp/start   { full_name, phone }      → manda o código
//   POST /api/auth/whatsapp/verify  { login_token, code }     → abre a sessão
//   POST /api/auth/whatsapp/documento { login_token, documento } → 1ª vez no painel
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
//   • Agência e vendedor entram pelo login do painel (`painel: true`) ou pela tela
//     de entrar do site (`entrada: true`): a sessão que sai é a do painel. Admin,
//     empresa e financeiro continuam com a senha.
//   • Número que outra pessoa cadastrou (o admin ou a agência) e ainda não foi
//     confirmado: depois do código certo, pede o CNPJ/CPF do painel uma única vez.
//     Assim um número digitado errado no cadastro não abre a agência a um estranho.
//   • Número de um lado digitado no outro: a resposta diz qual (`code`), e a tela
//     leva para o login certo.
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
import { VENDEDOR_BLOQUEADO } from '../lib/vendedores.js';
import { perfilAtivoParaLogin } from '../lib/loginAccess.js';
import { requestOtp, verifyOtp, maskDestination } from '../services/otp.js';
import { EM_ANALISE, cadastroEmAnalise, contasDoNumero, contatoSolto } from '../services/numeroEmUso.js';
import { notifyAdmins } from '../services/notify.js';

const router = Router();

// E-mail técnico do Supabase Auth para quem entrou só com WhatsApp (mesma ideia
// do <documento>@op.girojeri.app dos operadores). Nunca vai para users.email,
// então nenhum e-mail é enviado para ele.
export const DOMINIO_WHATSAPP = 'wa.girojeri.app';
export const emailTecnico = (e164) => `${String(e164).replace(/\D/g, '')}@${DOMINIO_WHATSAPP}`;

// Quem entra no painel com o código: a agência e os vendedores dela.
const PAINEL = ['operator', 'seller'];

const PERFIL = 'id, auth_id, full_name, email, phone, phone_e164, user_type, profile_photo_url, document_number, is_active, email_verified, phone_verified, lang:language';
const PERFIL_SAIDA = ({ auth_id: _a, phone_e164: _p, lang: _l, ...resto }) => resto;

const startSchema = z.object({
  full_name: z.string().trim().min(2, 'Informe seu nome.').max(200).optional(), // só para conta nova
  phone:     z.string().trim().min(8, 'Informe seu WhatsApp com DDD.').max(30),
  lang:      z.enum(['pt', 'en', 'es']).optional().default('pt'),
  painel:    z.boolean().optional().default(false),
  entrada:   z.boolean().optional().default(false), // tela de entrar do site: serve também à agência
  cliente:   z.boolean().optional().default(false), // mesmo número nos dois lados: quis a conta de cliente
  confirma:  z.boolean().optional().default(false), // a tela sabe pedir o CNPJ/CPF na 1ª vez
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

// Conta pelo número, em qualquer formato em que ele tenha sido salvo.
async function contaPeloTelefone(e164) {
  const achados = await contasDoNumero(e164, { colunas: PERFIL });
  if (!achados.length) return null;
  // Contato que nunca confirmou o código fica por último: com o número já em uma
  // agência, ele não pode virar uma segunda conta. Depois, o cliente antes do
  // painel (pares antigos), e a conta com acesso e telefone confirmado.
  achados.sort((a, b) => (Number(contatoSolto(a)) - Number(contatoSolto(b)))
    || (Number(b.user_type === 'tourist') - Number(a.user_type === 'tourist'))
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

// Conta do painel que tem este número, mesmo que ele ainda não esteja confirmado.
const documentoDe = (u) => { const d = String(u?.document_number || '').replace(/\D/g, ''); return [11, 14].includes(d.length) ? d : ''; };
export const podeConfirmar = (u, e164) => !!u?.auth_id && u.phone_verified !== true && !!documentoDe(u) && normalizeToE164(u.phone_e164 || u.phone, 'BR') === e164;
export function acessoDoPainel(contas, e164) {
  const donas = contas.filter((u) => PAINEL.includes(u.user_type) && u.auth_id && perfilAtivoParaLogin(u));
  return donas.find((u) => telefonePodeEntrar(u, e164)) || donas.find((u) => podeConfirmar(u, e164)) || null;
}

const usarOutroLogin = res => res.status(403).json({
  error: 'Este WhatsApp já tem conta, mas o número ainda não foi confirmado. Entre com a sua senha.', code: 'use_senha',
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

// Manda o código e devolve o token que liga ao /verify.
async function mandarCodigo(res, conta, e164, { lang, ...claims }, extra = {}) {
  const login_token = assinarLoginToken({ user_id: conta.id, e164, ...claims }), destination = maskDestination('whatsapp', e164);
  let envio;
  try {
    envio = await requestOtp({ userId: conta.id, channel: 'whatsapp', destination: e164, lang });
  } catch (e) {
    // Pediu há menos de um minuto: o código que chegou ainda vale, a tela já o recebe.
    // Se aquele já foi usado, não há código a digitar: a tela mostra o aviso.
    if (e.status === 429) return res.status(429).json({ error: e.message, retry_after: e.retry_after, ...(e.retry_after <= 60 && !e.usado ? { login_token, destination, ...extra } : {}) });
    throw e;
  }
  if (!envio?.delivered) {
    console.error('[whatsapp-login] código não entregue user=%s', conta.id);
    return res.status(503).json({ error: 'Não conseguimos enviar o código no WhatsApp agora. Confira o número e tente de novo em instantes.' });
  }
  return res.json({ ok: true, login_token, destination, expires_in: envio.expires_in, retry_after: envio.retry_after, ...extra });
}

// Login do painel: só conta de agência, ativa e com este número confirmado.
async function comecarNoPainel(res, e164, lang, confirma) {
  const contas = (await contasDoNumero(e164, { colunas: PERFIL })).filter((u) => !contatoSolto(u)), agencias = contas.filter((u) => PAINEL.includes(u.user_type));
  const conta = agencias.find((u) => u.auth_id && telefonePodeEntrar(u, e164)) || agencias[0];
  if (!conta && contas.some((u) => u.user_type === 'tourist')) return res.status(403).json({ error: 'Este WhatsApp é de uma conta de cliente.', code: 'conta_cliente' });
  if (!conta && !contas.length) return res.status(404).json({ error: 'Não encontramos uma agência com este WhatsApp.', code: 'sem_conta' });
  if (conta && !perfilAtivoParaLogin(conta)) return res.status(403).json({ error: conta.user_type === 'seller' ? VENDEDOR_BLOQUEADO : 'Conta suspensa ou inativa. Fale com a Turiva.' });
  const primeira = confirma && agencias.find((u) => podeConfirmar(u, e164) && perfilAtivoParaLogin(u));
  if (primeira && !telefonePodeEntrar(conta, e164)) return mandarCodigo(res, primeira, e164, { lang, painel: true, confirmar: true });
  if (!conta?.auth_id || !telefonePodeEntrar(conta, e164)) return usarOutroLogin(res);
  return mandarCodigo(res, conta, e164, { lang, painel: true });
}

// ── POST /start ───────────────────────────────────────────
router.post('/start', async (req, res, next) => {
  try {
    const body = startSchema.parse(req.body);
    const e164 = normalizeToE164(body.phone, 'BR');
    if (!e164) return res.status(400).json({ error: 'Número de WhatsApp inválido. Confira o DDD.' });
    if (body.painel) return await comecarNoPainel(res, e164, body.lang, body.confirma);
    // Tela de entrar do site: agência ou vendedor recebe o código ali mesmo e, com
    // ele, vai para o painel. Se o número também tem conta de cliente, a tela avisa.
    if (body.entrada && !body.cliente) {
      const contas = await contasDoNumero(e164, { colunas: PERFIL }), dona = acessoDoPainel(contas, e164);
      if (dona) return await mandarCodigo(res, dona, e164, { lang: body.lang, painel: true, confirmar: dona.phone_verified !== true },
        { painel: true, tambem_cliente: contas.some((u) => u.user_type === 'tourist' && u.auth_id && telefonePodeEntrar(u, e164)) });
    }

    let conta = await contaPeloTelefone(e164);
    if (conta && conta.user_type !== 'tourist') {
      return res.status(403).json(PAINEL.includes(conta.user_type) ? { error: 'Este WhatsApp é de uma agência. Entre pelo painel.', code: 'conta_painel' }
        : { error: 'Este número é de uma conta de parceiro. Entre pelo login com senha.' });
    }
    if (conta && !perfilAtivoParaLogin(conta)) {
      return res.status(403).json({ error: 'Conta suspensa ou inativa. Fale com a Turiva.' });
    }
    if ((!conta || contatoSolto(conta)) && await cadastroEmAnalise(e164)) return res.status(403).json(EM_ANALISE);

    // Número novo: guarda só o contato. A conta de acesso nasce no código certo.
    if (!conta) {
      if (!body.full_name) return res.status(400).json({ error: 'Informe seu nome.', code: 'sem_conta' });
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
    return await mandarCodigo(res, conta, e164, { lang: body.lang, nome: body.full_name });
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
    // `agencia`: conta do painel (a agência ou um vendedor dela).
    const agencia = claims.painel === true, tipo = conta.user_type;
    const confirmar = agencia && claims.confirmar === true && podeConfirmar(conta, claims.e164);
    if (!(agencia ? PAINEL : ['tourist']).includes(tipo) || !perfilAtivoParaLogin(conta) || !(confirmar || telefonePodeEntrar(conta, claims.e164)) || (agencia && !conta.auth_id)) {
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

    // Código certo, número nunca confirmado: falta dizer de qual agência é.
    if (confirmar) return res.json({ falta_documento: true, login_token: assinarLoginToken({ user_id: conta.id, e164: claims.e164, etapa: 'documento' }) });

    return await entrar(res, conta, claims.e164, { agencia });
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.errors?.[0]?.message || 'Dados inválidos' });
    console.error('[whatsapp-login] verify falhou:', err.message);
    next(err);
  }
});

// ── POST /documento ───────────────────────────────────────
// Só vale com o token que o /verify entrega depois do código certo.
router.post('/documento', async (req, res, next) => {
  try {
    const claims = lerLoginToken(req.body?.login_token), numero = String(req.body?.documento || '').replace(/\D/g, '').slice(0, 20);
    if (claims?.etapa !== 'documento') return res.status(410).json({ error: 'O tempo acabou. Peça um novo código.' });
    const { data: conta, error } = await supabase.from('users').select(PERFIL).eq('id', claims.user_id).maybeSingle();
    if (error) throw error;
    if (!conta || !PAINEL.includes(conta.user_type) || !perfilAtivoParaLogin(conta) || !podeConfirmar(conta, claims.e164)) return usarOutroLogin(res);
    if (!numero || numero !== documentoDe(conta)) return res.status(400).json({ error: 'Este CNPJ ou CPF não é o do cadastro deste WhatsApp. Confira e tente de novo.' });
    return await entrar(res, conta, claims.e164, { agencia: true, confirmado: true });
  } catch (err) {
    console.error('[whatsapp-login] documento falhou:', err.message);
    next(err);
  }
});

// Código (e documento, quando precisa) conferidos: marca o perfil e abre a sessão.
async function entrar(res, conta, e164, { agencia = false, confirmado = false } = {}) {
  const tipo = conta.user_type;
  // E-mail que o Supabase Auth usa para esta conta.
  let emailAuth = null;
  let authId = conta.auth_id;
  if (authId) {
    const { data: au } = await supabase.auth.admin.getUserById(authId);
    emailAuth = au?.user?.email || null;
    // O acesso da agência não é tocado aqui: ele continua valendo com a senha.
    if (!emailAuth && agencia) return usarOutroLogin(res);
    if (!emailAuth) {
      // Conta antiga só com telefone no Auth: ganha o e-mail técnico.
      emailAuth = emailTecnico(e164);
      const { error: upErr } = await supabase.auth.admin.updateUserById(authId, { email: emailAuth, email_confirm: true });
      if (upErr) throw new Error(`updateUserById: ${upErr.message}`);
    }
  } else {
    emailAuth = emailTecnico(e164);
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
  const marcar = agencia ? { last_login_at: agora, ...(confirmado ? { phone_verified: true, phone_verified_at: agora } : {}) } : { auth_id: authId, phone_e164: e164, phone_verified: true, phone_verified_at: agora, last_login_at: agora };
  let update = supabase.from('users').update(marcar).eq('id', conta.id).eq('user_type', tipo);
  for (const campo of ['auth_id', 'email', 'phone', 'phone_e164', 'phone_verified', 'is_active']) {
    update = conta[campo] == null ? update.is(campo, null) : update.eq(campo, conta[campo]);
  }
  const { data: atual, error: upPerfilErr } = await update.select(PERFIL).maybeSingle();
  if (upPerfilErr || !atual) return res.status(409).json({ error: 'Não foi possível confirmar o vínculo deste WhatsApp. Use seu acesso habitual.' });
  // Só o primeiro vínculo confirmado por código é um novo cadastro.
  // O compare-and-set acima impede aviso duplicado em duas verificações
  // concorrentes. O push não depende de a sessão conseguir abrir em seguida.
  if (!agencia && !conta.auth_id) {
    notifyAdmins({ templateKey: 'admin_new_user', title: 'Novo cadastro 👤',
      body: 'Um novo turista confirmou o WhatsApp e criou uma conta na Turiva.' }).catch(() => {});
  }
  const sessao = await abrirSessao(emailAuth);

  return res.json({
    token:         sessao.access_token,
    refresh_token: sessao.refresh_token,
    user:          PERFIL_SAIDA(atual),
    new_account:   !conta.auth_id,
  });
}

export default router;
