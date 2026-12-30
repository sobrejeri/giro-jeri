import { Router } from 'express';
import { z }      from 'zod';
import { createClient } from '@supabase/supabase-js';
import { supabase }                          from '../supabase.js';
import { authenticate }                      from '../middleware/auth.js';
import { normalizeToE164 }                   from '../lib/phone.js';
import { contasDoNumero, contatoSolto, donoDoNumeroNovo, NUMERO_DE_OUTRA_CONTA, EM_ANALISE, cadastroEmAnalise } from '../services/numeroEmUso.js';
import { signSignupToken }                   from '../lib/signupToken.js';
import { signResetToken, verifyResetToken }  from '../lib/resetToken.js';
import { validateUsername, normalizeUsername } from '../lib/username.js';
import { notifyPasswordReset, linkPasswordReset, linkSenhaPainel } from '../services/whatsapp.js';
import { sendPasswordReset }                 from '../services/email.js';
import { requestOtp, maskDestination }       from '../services/otp.js';
import { notifyUser, getTemplate, notifyAdmins } from '../services/notify.js';
import { buildChannels }                     from './otp.js';
import { VENDEDOR_BLOQUEADO } from '../lib/vendedores.js';
import { nomesDasCidades } from '../services/vendedores.js';
import { cooperativaDe } from '../services/cooperativa.js';
import { bloqueiosDasAgencias } from '../services/escolhas.js';
import { perfilAtivoParaLogin } from '../lib/loginAccess.js';
import { contaDoOperador, entraPeloDocumento } from '../services/acessoOperador.js';

const router = Router();

// Contas que entram no painel (/operador e /admin). Conferido aqui, e não na
// consulta: antes da migração dos vendedores o banco não conhece 'seller'.
const PAINEL = ['operator', 'seller', 'admin'];
const doPainel = (u) => PAINEL.includes(u.user_type);

// Cria client scoped ao token do usuário (necessário quando SUPABASE_SERVICE_ROLE_KEY é anon key)
function userScopedClient(token) {
  return createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { autoRefreshToken: false, persistSession: false } }
  );
}

// Client DESCARTÁVEL só para o handshake de auth (signInWithPassword/
// refreshSession). NUNCA use o client global `supabase` para isso: o
// supabase-js guarda a sessão do usuário EM MEMÓRIA no client e passa a fazer
// TODAS as queries seguintes como aquele usuário (authenticated + RLS) até o
// restart — foi a causa dos "sumiços" intermitentes (lista de usuários só com
// o admin, CNPJ 'não encontrado', INSERT barrado por RLS) que saravam sozinhos
// a cada deploy.
function freshAuthClient() {
  return createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
}

// ── Schemas ───────────────────────────────────────────────
const registerSchema = z.object({
  full_name: z.string().min(2).max(200),
  username:  z.string().min(1),                           // obrigatório (login "só usuário")
  email:     z.string().email(),                          // obrigatório (conta/recibos)
  phone:     z.string().min(7).max(30).optional(),        // opcional, normalizado → E.164
  password:  z.string().min(6),                          // front valida min 8
  lang:      z.enum(['pt', 'en', 'es']).optional().default('pt'),
});

const loginSchema = z.object({
  email:    z.string().email().optional(),
  phone:    z.string().optional(),
  cnpj:     z.string().optional(),
  username: z.string().optional(),
  password: z.string().min(1),
});

// Conjunto mínimo de colunas do perfil — usado em login e register
const PROFILE_COLS = 'id, full_name, email, phone, user_type, profile_photo_url, document_number, is_active';

// Verificação de contato (OTP) no cadastro de turista.
// LIGADA por padrão (decisão do usuário, 23/07): o OTP valida a CRIAÇÃO da
// conta — o WhatsApp é obrigatório e a conta só ativa depois do código de 6
// dígitos. O login em si NÃO pede código (conta já verificada entra direto).
// Para DESLIGAR (ex.: enquanto o envio do Z-API não estiver 100%), defina
// SIGNUP_REQUIRE_VERIFICATION=false — aí a conta é criada e já entra logada.
// Depende de: migration 023 aplicada + envio de WhatsApp (Z-API) configurado.
const REQUIRE_SIGNUP_VERIFICATION = process.env.SIGNUP_REQUIRE_VERIFICATION !== 'false';

// ── POST /api/auth/register ────────────────────────────────
router.post('/register', async (req, res, next) => {
  try {
    const body = registerSchema.parse(req.body);

    // Valida o nome de usuário (obrigatório) com as mesmas regras do perfil.
    const { username: usernameLc, error: unameErr } = validateUsername(body.username);
    if (unameErr) return res.status(400).json({ error: unameErr });

    // Normaliza phone → E.164 se fornecido
    let phoneE164 = null;
    if (body.phone) {
      phoneE164 = normalizeToE164(body.phone, 'BR');
      if (!phoneE164) {
        return res.status(400).json({ error: 'Número de telefone inválido.' });
      }
    }
    // Ativação por código no WhatsApp: número passa a ser obrigatório.
    if (REQUIRE_SIGNUP_VERIFICATION && !phoneE164) {
      return res.status(400).json({ error: 'Informe seu WhatsApp — enviamos um código para ativar a conta.' });
    }
    // Telefone a gravar na coluna `phone`: usa o E.164 normalizado quando válido.
    const phoneToStore = phoneE164 || body.phone || null;

    // Checar duplicidade de e-mail e telefone ANTES de criar o Auth user.
    // Mensagem genérica anti-enumeração.
    const GENERIC_ERROR = 'Não foi possível concluir o cadastro. Tente fazer login.';

    // Um WhatsApp, uma conta: vale para cliente e para agência, com o número
    // salvo em qualquer formato. Contato que nunca foi confirmado (sem acesso e
    // sem número verificado) não é conta de ninguém: é reaproveitado.
    let contatoParaReusar = null;
    if (phoneE164) {
      const contas = await contasDoNumero(phoneE164);
      // A tela leva para o login certo, já com o código a caminho.
      const donas = contas.filter((u) => !contatoSolto(u));
      if (donas.length) return res.status(409).json({ error: GENERIC_ERROR, code: 'numero_em_uso', tipo: donas.some((u) => u.user_type === 'tourist') ? 'cliente' : 'painel' });
      if (await cadastroEmAnalise(phoneE164)) return res.status(409).json(EM_ANALISE);
      contatoParaReusar = contas[0]?.id || null;
    }

    const { data: dupEmail } = await supabase
      .from('users')
      .select('id')
      .eq('email', body.email)
      .maybeSingle();
    if (dupEmail) {
      return res.status(409).json({ error: GENERIC_ERROR });
    }

    // Usuário já em uso? (case-insensitive). 42703 = coluna ausente (migration
    // 061 pendente) → segue sem checar, para não travar o cadastro.
    try {
      const { data: dupUser, error: uErr } = await supabase
        .from('users').select('id').eq('username', usernameLc).maybeSingle();
      if (uErr && uErr.code !== '42703') throw uErr;
      if (dupUser) return res.status(409).json({ error: 'Este nome de usuário já está em uso.' });
    } catch (e) {
      if (e?.code !== '42703') throw e;
    }

    // Cria usuário no Supabase Auth. O e-mail já nasce confirmado nos dois
    // modos — com verificação ligada, quem ativa a conta é o CÓDIGO DO
    // WHATSAPP (gate em users.phone_verified, aplicado no login).
    const { data: authData, error: authError } = await supabase.auth.admin.createUser({
      email:         body.email,
      password:      body.password,
      email_confirm: true,
    });

    if (authError) {
      // Erros do Auth (e-mail já cadastrado no Auth, etc.) → genérico
      console.error('[register] authError:', authError.message);
      return res.status(409).json({ error: GENERIC_ERROR });
    }

    // Insere perfil. Sem verificação, gravamos apenas colunas garantidas pela
    // migration 001 (+ language) e já marcamos email_verified=true. Com
    // verificação, incluímos phone_e164 (migration 023) e deixamos pendente.
    const insertRow = {
      auth_id:        authData.user.id,
      full_name:      body.full_name,
      username:       usernameLc,
      email:          body.email,
      phone:          phoneToStore,
      user_type:      'tourist',
      email_verified: true, // e-mail não é gate; a ativação é pelo WhatsApp
      phone_verified: false,
      language:       body.lang,
    };
    // ATENÇÃO: phone_e164 é o MARCADOR de "aguardando código" (o gate do login
    // olha para ele). Não gravamos aqui: só depois de CONFIRMAR que o código
    // saiu no WhatsApp (mais abaixo). Se gravássemos antes, um Z-API fora do ar
    // deixaria a conta presa pedindo um código que nunca chega.

    // Contato solto do WhatsApp: a mesma linha vira a conta (nada é apagado).
    const gravarPerfil = (row) => (contatoParaReusar
      ? supabase.from('users').update({ ...row, phone_e164: null }).eq('id', contatoParaReusar)
      : supabase.from('users').insert(row));
    let { data: profile, error: profileError } = await gravarPerfil(insertRow)
      .select('id, full_name, username, email, phone, user_type, profile_photo_url, document_number, email_verified, phone_verified, lang:language')
      .single();

    // Migration 061 (coluna username) ainda não rodou → insere sem ela.
    if (profileError?.code === '42703') {
      const { username, ...rowNoUser } = insertRow;
      const retry = await gravarPerfil(rowNoUser)
        .select('id, full_name, email, phone, user_type, profile_photo_url, document_number, email_verified, phone_verified, lang:language')
        .single();
      profile = retry.data; profileError = retry.error;
    }

    if (profileError) {
      // Rollback: apaga o Auth user criado
      await supabase.auth.admin.deleteUser(authData.user.id);
      console.error('[register] profileError:', profileError.message);
      return res.status(400).json({ error: profileError.message });
    }

    // Boas-vindas: notificação na central (e push, se já houver inscrição).
    // Fire-and-forget — não atrasa nem quebra o cadastro.
    getTemplate('welcome').then((tpl) => {
      if (tpl?.enabled) notifyUser({ userId: profile.id, templateKey: 'welcome', title: tpl.title, body: tpl.body })
    }).catch(() => {})

    // Aviso interno pro admin: novo usuário cadastrado (estilo Hotmart).
    notifyAdmins({
      templateKey: 'admin_new_user',
      title:       'Novo cadastro 👤',
      body:        `${profile.full_name || 'Novo usuário'} criou uma conta na Turiva.`,
    }).catch(() => {})

    // ── Cadastro direto (sem OTP): abre a sessão e já entra logado ──────
    if (!REQUIRE_SIGNUP_VERIFICATION) {
      const { data: sess, error: sessErr } = await freshAuthClient().auth.signInWithPassword({
        email:    body.email,
        password: body.password,
      });
      if (sessErr || !sess?.session) {
        // Conta criada, mas não conseguimos abrir sessão — manda para o login.
        console.error('[register] signIn pós-cadastro falhou:', sessErr?.message);
        return res.status(201).json({ status: 'ok', next: 'login' });
      }
      return res.status(201).json({
        token:         sess.session.access_token,
        refresh_token: sess.session.refresh_token,
        user:          profile,
      });
    }

    // ── Verificação ligada: código de ativação vai pro WHATSAPP ─────────
    let delivered = false;
    try {
      const r = await requestOtp({
        userId:      profile.id,
        channel:     'whatsapp',
        destination: phoneE164,
        lang:        body.lang,
      });
      delivered = !!r?.delivered;
    } catch (otpErr) {
      console.error('[register] OTP whatsapp falhou:', otpErr.message);
    }

    // O código NÃO saiu (Z-API fora do ar / número sem WhatsApp). Ativar a conta
    // é melhor que deixar o cliente preso num código que nunca chega: entra
    // logado e o telefone fica como não verificado (o perfil mostra isso e
    // permite verificar depois). Fica registrado no log para o admin agir.
    if (!delivered) {
      console.error('[register] código NÃO entregue — conta ativada sem verificação. user=%s', profile.id);
      const { data: sess } = await freshAuthClient().auth.signInWithPassword({
        email:    body.email,
        password: body.password,
      });
      if (sess?.session) {
        return res.status(201).json({
          token:         sess.session.access_token,
          refresh_token: sess.session.refresh_token,
          user:          profile,
          warning:       'Não conseguimos enviar o código no WhatsApp agora. Sua conta foi criada — confirme o número depois no seu perfil.',
        });
      }
      return res.status(201).json({ status: 'ok', next: 'login' });
    }

    // Código entregue → marca a conta como "aguardando verificação" (phone_e164
    // é o marcador lido pelo gate do login). 42703 = migration 023 pendente:
    // segue sem o marcador (conta ativa) em vez de quebrar o cadastro.
    const { error: markErr } = await supabase
      .from('users').update({ phone_e164: phoneE164 }).eq('id', profile.id);
    if (markErr && markErr.code !== '42703') {
      console.error('[register] falha ao marcar phone_e164:', markErr.message);
    }

    // Monta signup_token (phone_required=true: só o WhatsApp destrava)
    const signup_token = signSignupToken({ user_id: profile.id, phone_required: true });

    // Retorna sem token de sessão — front usa signup_token para o wizard
    return res.status(201).json({
      status:       'verification_required',
      signup_token,
      channels: {
        whatsapp: {
          required:    true,
          verified:    false,
          destination: maskDestination('whatsapp', phoneE164),
        },
      },
      next: 'verify_whatsapp',
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: 'Dados inválidos', details: err.errors });
    }
    next(err);
  }
});

// ── POST /api/auth/login ───────────────────────────────────
router.post('/login', async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);

    // Login por CNPJ: busca o e-mail sintético gerado pelo admin
    let authEmail = body.email;
    let authPhone = body.phone;
    let contaDoDocumento = null;

    // Login por nome de usuário: resolve o e-mail da conta e autentica normal.
    // Mensagem genérica (não revela se o usuário existe). Guardamos username
    // em minúsculas, então .eq() com o valor normalizado basta.
    if (body.username && !body.cnpj && !body.email) {
      const uname = normalizeUsername(body.username);
      if (uname) {
        const { data: uRow, error: uErr } = await supabase
          .from('users')
          .select('email')
          .eq('username', uname)
          .maybeSingle();
        // Coluna ausente (migration 061 pendente) → trata como "não existe".
        if (uErr && uErr.code === '42703') {
          return res.status(401).json({ error: 'Usuário ou senha incorretos' });
        }
        if (uErr) {
          return res.status(503).json({ error: 'Instabilidade momentânea no servidor. Tente novamente em alguns segundos.' });
        }
        if (!uRow?.email) {
          return res.status(401).json({ error: 'Usuário ou senha incorretos' });
        }
        authEmail = uRow.email;
        authPhone = undefined;
      }
    }

    if (body.cnpj) {
      // Documento do operador: CNPJ (operador) OU CPF (operador pessoa
      // física). Os dois usam o MESMO painel e o mesmo user_type 'operator' —
      // muda só o documento. O campo continua chamando `cnpj` no corpo por
      // compatibilidade com as versões já instaladas do app.
      //
      // Comparação robusta: em vez de .eq() exato (que quebra se o
      // document_number no banco tiver formatação/espaço/caractere oculto),
      // busca os candidatos e compara só os dígitos em memória.
      const docDigits = String(body.cnpj).replace(/\D/g, '');

      // Tamanho obrigatório: 11 (CPF) ou 14 (CNPJ). Sem isto, mandar "-"
      // gerava string vazia, que casava com QUALQUER operador/admin sem
      // document_number preenchido — o atacante mirava uma conta privilegiada
      // sem sequer saber o documento dela e ficava só tentando senha.
      if (docDigits.length !== 11 && docDigits.length !== 14) {
        return res.status(401).json({ error: 'Credenciais incorretas' });
      }

      // NÃO filtra por document_type: cadastros antigos podem ter o tipo
      // vazio/'CNPJ'/outro. O que identifica é o próprio número.
      const { data: candidates, error: lookupErr } = await supabase
        .from('users')
        .select('email, document_number, document_type, user_type, auth_id')
        .neq('user_type', 'tourist')
        .not('document_number', 'is', null);

      const opUser = (candidates || []).find(
        (u) => doPainel(u) && String(u.document_number || '').replace(/\D/g, '') === docDigits,
      );

      // Log sem PII: nunca registrar e-mail nem o documento completo.
      console.log('[login] doc=***%s candidatos=%d achou=%s err=%s',
        docDigits.slice(-4), candidates?.length || 0, opUser ? 'sim' : 'não',
        lookupErr ? `${lookupErr.code}:${lookupErr.message}` : 'null');

      // Erro de consulta (deploy/instabilidade) NÃO é "documento não existe" —
      // devolve 503 pedindo para tentar de novo, em vez de mensagem enganosa.
      if (lookupErr) {
        return res.status(503).json({ error: 'Instabilidade momentânea no servidor. Tente novamente em alguns segundos.' });
      }
      if (!opUser) {
        return res.status(401).json({ error: 'CNPJ/CPF não encontrado ou não autorizado' });
      }
      // Operador loga PELO DOCUMENTO: o e-mail de autenticação é o sintético
      // (<documento>@op.girojeri.app), reconstruído aqui — assim o e-mail do
      // PERFIL (users.email) pode ficar em branco ou ser o real, sem afetar o
      // acesso. Admin (login por documento, caso raro) usa o e-mail dele.
      authEmail = opUser.user_type !== 'admin'
        ? `${docDigits}@op.girojeri.app`
        : opUser.email;
      authPhone = undefined;
      contaDoDocumento = opUser;
    }

    // Autentica primeiro (valida senha antes de qualquer gate)
    let { data, error } = await freshAuthClient().auth.signInWithPassword({
      email:    authEmail,
      phone:    authPhone,
      password: body.password,
    });
    // Agência que trocou o e-mail no perfil quando isso também mudava o acesso:
    // a senha dela vale na conta ligada ao perfil, que ficou com o outro e-mail.
    if (error && contaDoDocumento?.auth_id) {
      const { data: au } = await supabase.auth.admin.getUserById(contaDoDocumento.auth_id);
      const real = au?.user?.email;
      if (real && real.toLowerCase() !== String(authEmail || '').toLowerCase())
        ({ data, error } = await freshAuthClient().auth.signInWithPassword({ email: real, password: body.password }));
    }

    if (error) return res.status(401).json({ error: 'Credenciais incorretas' });

    // Usa client scoped ao token do usuário para que RLS passe corretamente
    const sc = userScopedClient(data.session.access_token);

    // Vincula o auth_id do token ao perfil, de forma IDEMPOTENTE e à prova da
    // constraint UNIQUE(auth_id): se outra linha estiver segurando este auth_id
    // (resíduo de vínculo indevido), libera-a antes. Sem isso o UPDATE falha
    // calado, o auth_id fica inconsistente e o painel entra em loop de 401.
    const curarAuthId = async (rowId) => {
      try {
        await supabase.from('users').update({ auth_id: null }).eq('auth_id', data.user.id).neq('id', rowId);
        const { error: upErr } = await supabase.from('users').update({ auth_id: data.user.id }).eq('id', rowId);
        if (upErr) console.error('[login] heal auth_id falhou id=%s err=%s', rowId, upErr.message);
      } catch (e) { console.error('[login] heal auth_id exceção', e?.message); }
    };

    let profile = null;

    // Login por DOCUMENTO (operador/admin): resolve pelo número comparando só os
    // dígitos (o document_number pode estar salvo com máscara, então .eq() exato
    // falharia) e força o vínculo correto do auth_id.
    if (body.cnpj) {
      const docDigits = String(body.cnpj).replace(/\D/g, '');
      const { data: cands } = await supabase
        .from('users')
        .select(`${PROFILE_COLS}, auth_id, email_verified, phone_verified`)
        .neq('user_type', 'tourist')
        .not('document_number', 'is', null);
      const match = (cands || []).find(
        (u) => doPainel(u) && String(u.document_number || '').replace(/\D/g, '') === docDigits,
      );
      if (match) {
        profile = match;
        if (match.auth_id !== data.user.id) await curarAuthId(match.id);
      }
    }

    // Caminho padrão (e-mail/usuário/telefone): perfil pelo auth_id do token.
    if (!profile) {
      const { data: byAuth, error: pErr1 } = await sc
        .from('users')
        .select(`${PROFILE_COLS}, email_verified, phone_verified`)
        .eq('auth_id', data.user.id)
        .maybeSingle();
      if (pErr1) console.error('[login] auth_id lookup error', pErr1);
      if (byAuth) profile = byAuth;
    }

    const fallbackEmail = authEmail || data.user.email;
    if (!profile && fallbackEmail) {
      const { data: byEmail, error: pErr2 } = await sc
        .from('users')
        .select(`${PROFILE_COLS}, email_verified, phone_verified`)
        .eq('email', fallbackEmail)
        .maybeSingle();
      if (pErr2) console.error('[login] email lookup error', pErr2);
      if (byEmail) {
        profile = byEmail;
        await curarAuthId(byEmail.id);
      }
    }

    if (!profile) {
      // Auth válido, perfil ausente: não devolver e-mail, documento ou auth_id
      // ao navegador nem registrar PII nos logs de autenticação.
      console.error('[login] token válido sem perfil correspondente (tipo=%s)',
        body.cnpj ? 'documento' : body.email ? 'email' : body.username ? 'usuario' : 'outro');
      return res.status(401).json({ error: 'Perfil não encontrado. Entre em contato com a Turiva.' });
    }

    // Supabase Auth valida as credenciais, mas a suspensão existe em
    // public.users. Sem checar aqui, um operador bloqueado recebe token e o
    // frontend abre uma sessão que a próxima chamada /me imediatamente recusa.
    if (!perfilAtivoParaLogin(profile)) {
      if (profile.user_type === 'seller') return res.status(403).json({ error: VENDEDOR_BLOQUEADO });
      return res.status(403).json({ error: 'Conta suspensa ou inativa' });
    }

    // ── Gate de verificação (apenas tourists) ──────────────
    if (profile.user_type === 'tourist') {
      // phone_e164 (migration 023) NÃO está no PROFILE_COLS, então precisa ser
      // buscado à parte. Sem isto, profile.phone_e164 era sempre undefined e o
      // gate NUNCA disparava: uma conta criada e não verificada entrava
      // normalmente — o código do cadastro virava decoração.
      // Coluna ausente (42703) ou erro → trata como "sem marcador" (não trava
      // ninguém por causa de banco desatualizado/instabilidade).
      if (profile.phone_e164 === undefined) {
        const { data: vrow, error: vErr } = await supabase
          .from('users').select('phone_e164').eq('id', profile.id).maybeSingle();
        if (vErr && vErr.code !== '42703') {
          console.error('[login] leitura de phone_e164 falhou:', vErr.message);
        }
        profile.phone_e164 = vrow?.phone_e164 ?? null;
      }

      // Ativação pelo WhatsApp: quem tem phone_e164 pendente precisa do código.
      // Contas antigas (sem phone_e164) não são travadas retroativamente.
      const phonePending = profile.phone_e164 && !profile.phone_verified;
      const emailPending = !profile.phone_e164 && !profile.email_verified;

      if (emailPending || phonePending) {
        // Senha já validada acima — pode emitir signup_token sem risco
        const phone_required = !!(profile.phone_e164);
        const signup_token   = signSignupToken({ user_id: profile.id, phone_required });
        const channels       = buildChannels(profile, phone_required);
        const next           = phonePending ? 'verify_whatsapp' : 'verify_email';

        return res.status(403).json({
          status:       'verification_required',
          signup_token,
          channels,
          next,
        });
      }
    }

    // OTP é usado APENAS para validar o cadastro (ver gate de verificação acima
    // e o fluxo de /register). O login em si não pede 2º fator: conta já
    // verificada entra direto com usuário + senha.

    // Retorna sessão normal
    res.json({
      token:         data.session.access_token,
      refresh_token: data.session.refresh_token,
      user:          profile,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: 'Dados inválidos', details: err.errors });
    }
    next(err);
  }
});

// ── GET /api/auth/me ───────────────────────────────────────
router.get('/me', authenticate, async (req, res, next) => {
  try {
    const ME_BASE = `id, full_name, email, phone, user_type, profile_photo_url,
               birth_date, document_type, document_number, preferred_region_id,
               nationality, gender, language, affiliate_code,
               emergency_contact_name, emergency_contact_phone,
               pix_key_type, pix_key, bank_name, bank_agency,
               bank_account_number, bank_account_type, bank_document`;
    // Colunas de migrations recentes (057/058/061) — tolera banco desatualizado.
    let { data: profile, error } = await supabase
      .from('users')
      .select(`${ME_BASE}, emergency_contact_email, whatsapp_valid, username, operator_segment`)
      .eq('id', req.user.id)
      .single();
    if (error?.code === '42703') {
      const retry = await supabase.from('users').select(ME_BASE).eq('id', req.user.id).single();
      profile = retry.data; error = retry.error;
    }
    if (error) return res.status(500).json({ error: error.message });

    // Garante um @ para QUALQUER usuário (turista ou operador): se não tiver,
    // gera a partir do nome. Assim o @ já aparece no perfil e nos comentários.
    if (profile && !profile.username) {
      try {
        const { garantirUsername } = await import('../services/usernameService.js');
        const gerado = await garantirUsername(req.user.id);
        if (gerado) profile.username = gerado;
      } catch { /* melhor-esforço */ }
    }

    const { data: cover } = await supabase
      .from('users').select('cover_photo_url').eq('id', req.user.id).maybeSingle();
    if (cover && 'cover_photo_url' in cover) profile.cover_photo_url = cover.cover_photo_url;

    if (profile.user_type === 'operator' ) { const c = await cooperativaDe(profile.id); if (c) profile.cooperativa = c.papel;
      // Tipos de serviço que a Turiva não liberou: o painel esconde o que não é dela.
      const semTipo = await bloqueiosDasAgencias([profile.id]).then((m) => m.get(profile.id), () => null); if (semTipo) profile.servicos_bloqueados = [...semTipo]; }
    // Vendedor: em nome de qual agência ele trabalha e o que pode fazer.
    if (req.vendedor) {
      const { comissao_pct, desconto_max_pct, meta_mensal, pode_despesas, pode_cancelar, pausado, cidades, motorista } = req.vendedor;
      const { data: ag } = await supabase.from('users').select('id, full_name, profile_photo_url, operator_segment').eq('id', req.vendedor.operator_id).maybeSingle();
      Object.assign(profile, { agencia: ag ? { id: ag.id, nome: ag.full_name, foto: ag.profile_photo_url || null } : null, operator_segment: ag?.operator_segment || null,
        vendedor: { comissao_pct, desconto_max_pct, meta_mensal, pode_despesas, pode_cancelar, pausado, ...(motorista ? { motorista } : {}), cidades: cidades && (await nomesDasCidades(cidades)).map((c) => c.nome) } });
      // A agência vê na ficha quando a pessoa abriu o painel pela última vez.
      await supabase.from('users').update({ last_login_at: new Date().toISOString() }).eq('id', req.vendedor.id);
    }

    res.json({ user: profile });
  } catch (err) { next(err); }
});

// Login com Google removido: o app autentica só por usuário/e-mail + senha
// (e ativação por WhatsApp). O OAuth do Google dependia de um projeto do Google
// Cloud que saiu do ar por faturamento — tiramos a dependência de propósito.

// ── POST /api/auth/forgot-password ────────────────────────
// Item 3: identifica o usuário por e-mail OU telefone e envia o link de reset
// por WhatsApp (com fallback para e-mail se não houver telefone). Resposta
// SEMPRE genérica (não revela se a conta existe).
const forgotSchema = z.object({
  email:        z.string().optional(),
  phone:        z.string().optional(),
  identifier:   z.string().optional(),   // e-mail ou telefone num campo só
  redirect_url: z.string().url().optional(),
});

router.post('/forgot-password', async (req, res, next) => {
  try {
    const { email, phone, identifier } = forgotSchema.parse(req.body);
    const raw = (identifier || email || phone || '').trim();
    if (!raw) return res.status(400).json({ error: 'Informe seu @, e-mail, documento ou telefone.' });

    // Reconhece QUALQUER identificador das telas de login: @username ou e-mail
    // (turista) e CPF/CNPJ (operador), além de telefone. Resposta sempre
    // genérica no fim (anti-enumeração) — não revela se a conta existe.
    // Sem password_reset_version aqui: a versão (uso único) é lida à parte, de
    // forma tolerante à migration 122 ausente — senão TODA busca abaixo falharia
    // (42703) e ninguém receberia link antes de a migration ser aplicada.
    const SEL = 'id, full_name, username, email, phone, document_number, user_type';
    const digits = raw.replace(/\D/g, '');
    let user = null;

    if (raw.startsWith('@')) {
      // @handle explícito
      const handle = normalizeUsername(raw.slice(1));
      if (handle) {
        const { data } = await supabase.from('users').select(SEL).eq('username', handle).maybeSingle();
        user = data;
      }
    } else if (raw.includes('@')) {
      // e-mail
      const { data } = await supabase.from('users').select(SEL).ilike('email', raw).maybeSingle();
      user = data;
    } else {
      // CPF (11) ou CNPJ (14): o documento pode estar gravado com máscara, então
      // comparamos só os dígitos em memória (mesmo caminho do login do operador).
      if (digits.length === 11 || digits.length === 14) {
        const { data } = await supabase.from('users').select(SEL).not('document_number', 'is', null);
        // O mesmo CPF pode estar na conta de turista da pessoa: por documento,
        // quem entra é o painel.
        const mesmos = (data || []).filter((u) => String(u.document_number || '').replace(/\D/g, '') === digits);
        user = mesmos.find(entraPeloDocumento) || mesmos[0] || null;
      }
      // Telefone — também cobre o número de 11 dígitos que, na verdade, era um
      // celular BR (DDD + 9) e não um CPF: só tenta aqui se o documento não bateu.
      if (!user && digits.length >= 8) {
        const e164 = normalizeToE164(raw) || raw;
        const { data } = await supabase.from('users').select(SEL)
          .or(`phone.eq.${e164},phone.eq.${digits}`).limit(5);
        // Cliente que também é vendedor: pelo telefone, a senha é a de cliente (a do
        // painel é pedida pelo documento).
        user = data?.find((u) => u.user_type === 'tourist') || data?.[0] || null;
      }
      // Handle digitado sem o @ (texto puro, sem dígitos).
      if (!user && !/\d/.test(raw)) {
        const handle = normalizeUsername(raw);
        if (handle) {
          const { data } = await supabase.from('users').select(SEL).eq('username', handle).maybeSingle();
          user = data;
        }
      }
    }

    // Achou a conta → tenta entregar o link. O ADMIN só entra no circuito se o
    // WhatsApp não sair (sem telefone ou Z-API desligada).
    if (user) {
      // Versão de reset (uso único), tolerante à coluna ausente → 0.
      const { data: vRow } = await supabase.from('users')
        .select('password_reset_version').eq('id', user.id).maybeSingle();
      const token = signResetToken(user.id, vRow?.password_reset_version ?? 0);
      const painel = entraPeloDocumento(user);
      const link  = painel ? linkSenhaPainel(token) : linkPasswordReset(token);

      // 1) WhatsApp é o canal principal. Aguardamos para saber se SAIU — é isso
      //    que decide se o admin precisa enviar manualmente.
      let delivered = false;
      if (user.phone) {
        try {
          const r = await notifyPasswordReset(user.phone, token, { painel });
          delivered = r?.sent === true;
        } catch (err) {
          console.error('[reset] whatsapp falhou:', err?.message);
        }
      }

      // 2) Sem WhatsApp, tenta e-mail com o MESMO link (hoje no-op sem provedor).
      if (!delivered && user.email) {
        sendPasswordReset({ to: user.email, url: link })
          .then((r) => { if (r?.skipped) console.warn('[reset] conta %s sem provedor de e-mail — nada enviado.', user.id); })
          .catch((err) => console.error('[reset] email falhou:', err?.message));
      }

      // 3) SEMPRE avisa os ADMINs da solicitação — aparece no sininho (PWA) e
      //    no card do Dashboard. A mensagem diz se o link já saiu por WhatsApp
      //    ou se o admin precisa enviar manualmente pelo painel de Usuários.
      //    NÃO embute o token: o admin gera um link novo no painel.
      const quem = user.full_name
        || (user.username ? '@' + user.username : null)
        || user.email
        || (user.document_number ? `documento ${user.document_number}` : null)
        || user.id;
      await notifyAdmins({
        templateKey: 'admin_reset_request',
        title: 'Redefinição de senha solicitada 🔐',
        body: delivered
          ? `${quem} pediu para redefinir a senha — o link já foi enviado por WhatsApp.`
          : `${quem} pediu para redefinir a senha e NÃO há WhatsApp para receber o link. Envie manualmente pelo painel de Usuários.`,
      });
    }
    // Resposta SEMPRE idêntica, exista a conta ou não (anti-enumeração).
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: 'Dados inválidos' });
    next(err);
  }
});

// ── POST /api/auth/reset-password ─────────────────────────
// Valida o token do link (WhatsApp) e troca a senha via admin.
router.post('/reset-password', async (req, res, next) => {
  try {
    const { token, new_password } = req.body || {};
    if (!token) return res.status(400).json({ error: 'Link inválido.' });
    if (!new_password || String(new_password).length < 8) {
      return res.status(400).json({ error: 'A senha deve ter pelo menos 8 caracteres.' });
    }
    let claims;
    try { claims = verifyResetToken(token); }
    catch (e) { return res.status(e.status || 400).json({ error: e.message }); }

    // Tolerante à migration 122 (password_reset_version) ainda não aplicada: sem
    // a coluna, a consulta falhava (42703) e caía em "Conta não encontrada".
    let profile = null;
    let hasVersionCol = true;
    {
      const full = await supabase.from('users')
        .select('id, auth_id, email, user_type, document_number, is_active, last_login_at, password_reset_version').eq('id', claims.user_id).maybeSingle();
      if (full.error?.code === '42703') {
        hasVersionCol = false;
        const base = await supabase.from('users').select('id, auth_id, email, user_type, document_number, is_active').eq('id', claims.user_id).maybeSingle();
        profile = base.data;
      } else {
        profile = full.data;
      }
    }
    if (!profile?.id) return res.status(404).json({ error: 'Conta não encontrada.' });

    // Uso único (só quando a coluna existe): o token carrega a versão vigente.
    // Token legado (v=null) ou sem a coluna pula a checagem.
    if (hasVersionCol && claims.v != null && claims.v !== (profile.password_reset_version ?? 0)) {
      return res.status(410).json({ error: 'Este link já foi usado. Peça um novo.' });
    }

    // Resolve a conta de auth pelo e-mail do perfil e CRIA o login se não
    // existir — destrava quem veio do Google e ficou sem senha (mesmo padrão do
    // reset do admin). O token já provou que o pedido é para este usuário.
    let authId = profile.auth_id;
    const profileEmail = String(profile.email || '').trim().toLowerCase();
    const painel = entraPeloDocumento(profile);
    if (painel) {
      // Operador entra pelo CPF/CNPJ: a senha é a da conta do documento, nunca a
      // do e-mail de contato (senão a tela dizia "senha trocada" e ele não entrava).
      authId = await contaDoOperador(profile, new_password);
    } else if (profileEmail) {
      let authUser = null;
      try {
        const { data: list } = await supabase.auth.admin.listUsers({ perPage: 1000 });
        authUser = (list?.users || []).find((u) => String(u.email || '').toLowerCase() === profileEmail) || null;
      } catch { /* listagem indisponível → usa o auth_id atual */ }
      if (authUser) {
        authId = authUser.id;
        if (profile.auth_id !== authUser.id) {
          await supabase.from('users').update({ auth_id: authUser.id }).eq('id', profile.id);
        }
      } else {
        const { data: created, error: cErr } = await supabase.auth.admin.createUser({
          email: profileEmail, password: new_password, email_confirm: true,
        });
        if (cErr) return res.status(400).json({ error: cErr.message });
        authId = created.user.id;
        await supabase.from('users').update({ auth_id: authId }).eq('id', profile.id);
      }
    }
    if (!authId) return res.status(404).json({ error: 'Conta não encontrada.' });

    const { error } = await supabase.auth.admin.updateUserById(authId, { password: new_password });
    if (error) throw error;
    // Invalida o link usado, incrementando a versão de reset (só se a coluna existir).
    if (hasVersionCol) {
      await supabase.from('users')
        .update({ password_reset_version: (profile.password_reset_version ?? 0) + 1 })
        .eq('id', profile.id);
    }
    res.json({ ok: true, ...(painel ? { entrar_com: String(profile.document_number).replace(/\D/g, ''), primeiro_acesso: 'last_login_at' in profile && !profile.last_login_at } : {}) });
  } catch (err) { next(err); }
});

// ── POST /api/auth/reset-info ─────────────────────────────
// Identifica a conta de um token de reset — para a página de redefinição mostrar
// PARA QUEM é a senha e evitar o usuário atualizar a conta errada. Devolve só
// nome + @ + e-mail MASCARADO (nada sensível). Mesma validação do token (expira
// em 30 min, escopo por propósito). Tolerante à coluna username ausente.
router.post('/reset-info', async (req, res, next) => {
  try {
    const { token } = req.body || {};
    if (!token) return res.status(400).json({ error: 'Link inválido.' });
    let claims;
    try { claims = verifyResetToken(token); }
    catch (e) { return res.status(e.status || 400).json({ error: e.message }); }

    let profile = null;
    const full = await supabase.from('users')
      .select('full_name, email, username, profile_photo_url, password_reset_version').eq('id', claims.user_id).maybeSingle();
    if (full.error?.code === '42703') {
      const base = await supabase.from('users').select('full_name, email, profile_photo_url').eq('id', claims.user_id).maybeSingle();
      profile = base.data;
    } else {
      profile = full.data;
    }
    if (!profile) return res.status(404).json({ error: 'Conta não encontrada.' });

    // Segundos restantes do link (para a barra de contagem na página). O token
    // vale 30 min; aqui devolvemos quanto falta AGORA.
    const expiresIn = claims.exp ? Math.max(0, claims.exp - Math.floor(Date.now() / 1000)) : null;

    res.json({
      name:       profile.full_name || null,
      username:   profile.username || null,
      email:      profile.email ? maskDestination('email', profile.email) : null,
      photo:      profile.profile_photo_url || null,
      expires_in: expiresIn,
      usado:      claims.v != null && profile.password_reset_version != null && claims.v !== profile.password_reset_version,
    });
  } catch (err) { next(err); }
});

// ── POST /api/auth/refresh ─────────────────────────────────
router.post('/refresh', async (req, res, next) => {
  try {
    const { refresh_token } = req.body;
    if (!refresh_token) {
      return res.status(400).json({ error: 'refresh_token obrigatório' });
    }

    const { data, error } = await freshAuthClient().auth.refreshSession({ refresh_token });
    if (error || !data.session) {
      return res.status(401).json({ error: 'Sessão expirada. Faça login novamente.' });
    }

    const { data: profile } = await supabase
      .from('users')
      .select(PROFILE_COLS)
      .eq('auth_id', data.user.id)
      .maybeSingle();

    res.json({
      token:         data.session.access_token,
      refresh_token: data.session.refresh_token,
      user:          profile,
    });
  } catch (err) { next(err); }
});

// ── PATCH /api/auth/me ─────────────────────────────────────
const updateProfileSchema = z.object({
  full_name:               z.string().min(2).max(200).optional(),
  username:                z.string().max(30).optional().nullable(),
  phone:                   z.string().min(10).max(30).optional(),
  birth_date:              z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  document_type:           z.enum(['cpf', 'cnpj', 'passport', 'rg', 'cnh', 'other']).optional().nullable(),
  document_number:         z.string().max(30).optional().nullable(),
  nationality:             z.string().max(100).optional().nullable(),
  gender:                  z.enum(['male', 'female', 'non_binary', 'prefer_not_to_say']).optional().nullable(),
  emergency_contact_name:  z.string().max(200).optional().nullable(),
  emergency_contact_phone: z.string().max(30).optional().nullable(),
  emergency_contact_email: z.string().email().max(200).optional().nullable().or(z.literal('')),
  language:                z.string().max(10).optional(),
  profile_photo_url:       z.string().max(3_000_000).optional().nullable(),
  pix_key_type:            z.enum(['cpf', 'cnpj', 'email', 'phone', 'random_key']).optional().nullable(),
  pix_key:                 z.string().max(200).optional().nullable(),
  bank_name:               z.string().max(100).optional().nullable(),
  bank_agency:             z.string().max(20).optional().nullable(),
  bank_account_number:     z.string().max(30).optional().nullable(),
  bank_account_type:       z.enum(['corrente', 'poupanca']).optional().nullable(),
  bank_document:           z.string().max(30).optional().nullable(),
});

router.patch('/me', authenticate, async (req, res, next) => {
  try {
    const body = updateProfileSchema.parse(req.body);
    if (body.phone && await donoDoNumeroNovo(req.user.id, body.phone)) return res.status(409).json({ error: NUMERO_DE_OUTRA_CONTA });

    // Nome de usuário: valida formato e unicidade (case-insensitive). String
    // vazia → limpa (null). Guardado em minúsculas para o login por username.
    if (body.username !== undefined) {
      if (body.username === null || body.username.trim() === '') {
        body.username = null;
      } else {
        const { data: atualU } = await supabase
          .from('users').select('username, username_changes').eq('id', req.user.id).maybeSingle();
        const { prepararTrocaUsername } = await import('../services/usernameService.js');
        const r = await prepararTrocaUsername({
          userId: req.user.id, novoRaw: body.username,
          atual: atualU?.username || null, changesAtuais: atualU?.username_changes || [],
        });
        if (r.error) return res.status(r.status || 400).json({ error: r.error });
        body.username = r.username;
        if (r.changes) body.username_changes = r.changes;
      }
    }

    // CPF/CNPJ: guarda só os dígitos pra o login (que busca por dígitos) bater.
    // Sem isso, salvar "86.981.608/0001-60" quebra o login por CNPJ.
    if (body.document_number) {
      if (body.document_type === 'cpf' || body.document_type === 'cnpj') {
        body.document_number = body.document_number.replace(/\D/g, '');
      } else if (body.document_type === 'passport') {
        body.document_number = body.document_number.trim().toUpperCase();
      }
      // CPF/CNPJ: dígitos verificadores (mod 11). Passaporte: formato.
      const { validateBrDoc } = await import('../lib/document.js');
      const docErr = validateBrDoc(body.document_type, body.document_number);
      if (docErr) return res.status(400).json({ error: docErr });
    }
    if (body.emergency_contact_email === '') body.emergency_contact_email = null;
    if (body.bank_document) {
      body.bank_document = body.bank_document.replace(/\D/g, '');
    }

    let { data: updated, error } = await supabase
      .from('users')
      .update({ ...body, updated_at: new Date().toISOString() })
      .eq('id', req.user.id)
      .select(`id, full_name, email, phone, user_type, profile_photo_url,
               document_number, birth_date, language, preferred_region_id,
               pix_key_type, pix_key, bank_name, bank_agency,
               bank_account_number, bank_account_type, bank_document`)
      .single();

    // username_changes pode não existir (migration 120 pendente) → regrava sem
    // ela; a troca acontece, só o histórico do limite não é guardado.
    if (error && (error.code === '42703' || error.code === 'PGRST204') && 'username_changes' in body) {
      const { username_changes, ...semHist } = body; // eslint-disable-line no-unused-vars
      ({ data: updated, error } = await supabase
        .from('users')
        .update({ ...semHist, updated_at: new Date().toISOString() })
        .eq('id', req.user.id)
        .select(`id, full_name, email, phone, user_type, profile_photo_url,
                 document_number, birth_date, language, preferred_region_id,
                 pix_key_type, pix_key, bank_name, bank_agency,
                 bank_account_number, bank_account_type, bank_document`)
        .single());
    }

    if (error) {
      // Corrida de unicidade do username (índice único) — mensagem amigável.
      if (error.code === '23505') {
        return res.status(409).json({ error: 'Este nome de usuário já está em uso.' });
      }
      // Coluna username ausente (migration 061 pendente) ao definir/limpar.
      if (error.code === '42703' && 'username' in body) {
        return res.status(400).json({ error: 'Recurso indisponível: aplique a migration 061 (coluna username) no banco.' });
      }
      return res.status(400).json({ error: error.message });
    }

    // Telefone mudou → rechecagem automática do WhatsApp (fire-and-forget).
    // A plataforma depende de mensagens automáticas; o status fica no perfil.
    if (body.phone !== undefined) {
      recheckWhatsapp(req.user.id, body.phone).catch((err) =>
        console.error('[whatsapp] rechecagem pós-update falhou:', err.message));
    }

    res.json({ user: updated });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: 'Dados inválidos', details: err.errors });
    }
    next(err);
  }
});

// Checa no Z-API se o telefone tem WhatsApp e persiste o resultado no perfil.
// Erros de coluna (migration 057 pendente) são engolidos — nunca quebra fluxo.
async function recheckWhatsapp(userId, phone) {
  const { checkPhoneExists } = await import('../services/whatsapp.js');
  const r = await checkPhoneExists(phone);
  if (!r.checked) return r;
  const { error } = await supabase
    .from('users')
    .update({ whatsapp_valid: r.exists, whatsapp_checked_at: new Date().toISOString() })
    .eq('id', userId);
  if (error && error.code !== '42703') throw error;
  return r;
}

// ── POST /api/auth/check-whatsapp ────────────────────────
// Checagem avulsa (não persiste): usada p/ validar QUALQUER número no app —
// ex.: telefone do contato de emergência — sem enviar mensagem.
router.post('/check-whatsapp', authenticate, async (req, res, next) => {
  try {
    const phone = String(req.body?.phone || '').trim();
    if (phone.replace(/\D/g, '').length < 10) {
      return res.status(400).json({ error: 'Informe um telefone válido com DDD.' });
    }
    const { checkPhoneExists } = await import('../services/whatsapp.js');
    const r = await checkPhoneExists(phone);
    if (!r.checked) {
      return res.status(503).json({ error: 'Verificação indisponível no momento. Tente mais tarde.' });
    }
    res.json({ phone, exists: r.exists });
  } catch (err) { next(err); }
});

// ── POST /api/auth/me/verify-whatsapp ────────────────────
// Botão "Verificar WhatsApp" do perfil: checa o número cadastrado (sem enviar
// mensagem) e devolve o status. 200 sempre que a checagem rodou.
router.post('/me/verify-whatsapp', authenticate, async (req, res, next) => {
  try {
    const { data: u } = await supabase
      .from('users').select('phone').eq('id', req.user.id).maybeSingle();
    if (!u?.phone) {
      return res.status(400).json({ error: 'Cadastre um telefone no perfil antes de verificar.' });
    }
    const r = await recheckWhatsapp(req.user.id, u.phone);
    if (!r.checked) {
      return res.status(503).json({ error: 'Verificação indisponível no momento (canal WhatsApp não configurado). Tente mais tarde.' });
    }
    res.json({ phone: u.phone, whatsapp_valid: r.exists });
  } catch (err) { next(err); }
});

// ── GET /api/auth/me/whatsapp-status ─────────────────────
// Status persistido (para o perfil exibir sem rechecar toda hora).
router.get('/me/whatsapp-status', authenticate, async (req, res, next) => {
  try {
    let { data: u, error } = await supabase
      .from('users')
      .select('phone, whatsapp_valid, whatsapp_checked_at')
      .eq('id', req.user.id)
      .maybeSingle();
    if (error?.code === '42703') {
      // Migration 057 pendente — devolve só o telefone, sem status.
      const retry = await supabase.from('users').select('phone').eq('id', req.user.id).maybeSingle();
      u = { ...retry.data, whatsapp_valid: null, whatsapp_checked_at: null };
    } else if (error) throw error;
    res.json(u || {});
  } catch (err) { next(err); }
});

// Sobe o arquivo no bucket 'avatars'. Se o bucket ainda não existir (causa
// comum de "não consigo atualizar a foto"), cria como público e tenta de novo.
async function uploadAvatar(path, buffer, mimeType) {
  const bucket = () => supabase.storage.from('avatars');
  // cacheControl longo: a URL salva já leva ?v=timestamp, então trocar a foto
  // muda a URL — cachear por 1 ano corta o re-download (egress) sem servir foto
  // velha. Vale para todos os uploads deste arquivo.
  const UP = { contentType: mimeType, upsert: true, cacheControl: '31536000' };
  let { error } = await bucket().upload(path, buffer, UP);
  if (error && /bucket.*not.*found|not.*found.*bucket|does not exist/i.test(error.message || '')) {
    const { error: createErr } = await supabase.storage.createBucket('avatars', {
      public: true, fileSizeLimit: '10MB',
    });
    // "already exists" não é erro real (corrida entre requests).
    if (createErr && !/already exists/i.test(createErr.message || '')) return createErr;
    ({ error } = await bucket().upload(path, buffer, UP));
  }
  return error;
}

// ── GET /api/auth/me/loyalty — saldo e extrato de pontos ──
router.get('/me/loyalty', authenticate, async (req, res) => {
  try {
    const { saldoEExtrato } = await import('../services/loyalty.js');
    const data = await saldoEExtrato(req.user.id);
    res.json(data);
  } catch {
    res.json({ saldo: 0, itens: [] });
  }
});

// ── POST /api/auth/me/photo ───────────────────────────────
router.post('/me/photo', authenticate, async (req, res, next) => {
  try {
    const { photo_data } = req.body;
    if (!photo_data || typeof photo_data !== 'string') {
      return res.status(400).json({ error: 'Dados de imagem ausentes' });
    }

    const match = photo_data.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
    if (!match) {
      return res.status(400).json({ error: 'Formato inválido. Use JPEG, PNG ou WebP.' });
    }

    const [, mimeType, b64] = match;
    const buffer = Buffer.from(b64, 'base64');

    if (buffer.byteLength > 2 * 1024 * 1024) {
      return res.status(413).json({ error: 'Imagem muito grande. Máximo 2 MB.' });
    }

    const ext  = mimeType.split('/')[1];
    const path = `${req.user.id}.${ext}`;

    const uploadError = await uploadAvatar(path, buffer, mimeType);
    if (uploadError) {
      console.error('[auth] upload avatar falhou:', uploadError.message);
      return res.status(500).json({ error: `Não foi possível enviar a foto: ${uploadError.message}` });
    }

    const { data: { publicUrl } } = supabase.storage.from('avatars').getPublicUrl(path);
    const versionedUrl = `${publicUrl}?v=${Date.now()}`;

    const { error: updateError } = await supabase
      .from('users')
      .update({ profile_photo_url: versionedUrl, updated_at: new Date().toISOString() })
      .eq('id', req.user.id);

    if (updateError) return res.status(500).json({ error: 'Não foi possível salvar a foto de perfil.' });
    res.json({ url: versionedUrl });
  } catch (err) { next(err); }
});

// ── POST /api/auth/me/cover ───────────────────────────────
router.post('/me/cover', authenticate, async (req, res, next) => {
  try {
    const { photo_data } = req.body;
    if (!photo_data || typeof photo_data !== 'string') {
      return res.status(400).json({ error: 'Dados de imagem ausentes' });
    }

    const match = photo_data.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
    if (!match) {
      return res.status(400).json({ error: 'Formato inválido. Use JPEG, PNG ou WebP.' });
    }

    const [, mimeType, b64] = match;
    const buffer = Buffer.from(b64, 'base64');

    // Capa é maior que o avatar (redimensionada a 1600px no app) — 5 MB cobre
    // com folga; antes o teto de 2 MB podia recusar uma capa válida.
    if (buffer.byteLength > 5 * 1024 * 1024) {
      return res.status(413).json({ error: 'Imagem muito grande. Máximo 5 MB.' });
    }

    const ext  = mimeType.split('/')[1];
    const path = `cover-${req.user.id}.${ext}`;

    const uploadError = await uploadAvatar(path, buffer, mimeType);
    if (uploadError) {
      console.error('[auth] upload capa falhou:', uploadError.message);
      return res.status(500).json({ error: `Não foi possível enviar a capa: ${uploadError.message}` });
    }

    const { data: { publicUrl } } = supabase.storage.from('avatars').getPublicUrl(path);
    const versionedUrl = `${publicUrl}?v=${Date.now()}`;

    const { error: updError } = await supabase
      .from('users')
      .update({ cover_photo_url: versionedUrl, updated_at: new Date().toISOString() })
      .eq('id', req.user.id);

    if (updError) {
      return res.status(500).json({
        error: 'Não foi possível salvar a capa. Verifique se a migration 015 (coluna cover_photo_url) foi aplicada no banco.',
      });
    }

    res.json({ url: versionedUrl });
  } catch (err) { next(err); }
});

// ── POST /api/auth/logout ──────────────────────────────────
router.post('/logout', authenticate, async (req, res, next) => {
  try {
    const token = req.headers.authorization?.split(' ')[1];
    await supabase.auth.admin.signOut(token);
    res.json({ message: 'Sessão encerrada' });
  } catch (err) { next(err); }
});

export default router;
