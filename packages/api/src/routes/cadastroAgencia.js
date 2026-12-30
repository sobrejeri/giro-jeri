// Cadastro de agência por link.
//   Público (/api/agencias/cadastro): confirma o WhatsApp, envia os dados e
//           acompanha a análise.
//   Admin   (/api/admin/cadastros): aprova (cria a conta), pede correção ou recusa.
import { lerRegioes } from '../services/regionPages.js';
import { fusoCompativel } from '../services/regionLocations.js';
import { Router } from 'express';
import { z } from 'zod';
import { supabase } from '../supabase.js';
import { assinarCadastro, cadastroSchema, lerCadastro, paraAgencia, situacaoDoCadastro } from '../lib/cadastroAgencia.js';
import { lerLoja } from '../lib/lojaAgencia.js';
import { TIPOS_LIBERAVEIS } from '../lib/tiposLiberados.js';
import { PACOTES, descontoAnual, diasGratis, emMeses, precoAnual, precoDoPacote } from '../lib/mensalidade.js';
import { normalizeToE164 } from '../lib/phone.js';
import { DIAS_PRIMEIRO_ACESSO, signResetToken } from '../lib/resetToken.js';
import { criarOperador, entraPeloDocumento } from '../services/acessoOperador.js';
import { avisar, conferirCodigo, enviarCodigo } from '../services/cadastroAgencia.js';
import { donoDoNumero } from '../services/numeroEmUso.js';
import { planosProntos, semTabela } from '../services/mensalidade.js';
import { comissaoDaTuriva } from '../services/comissaoTuriva.js';
import { sinalLiberado } from '../services/lojaPedidos.js';
import { sinalDaCasa, sinalLivre } from '../services/sinal.js';
import { notifyAdmins } from '../services/notify.js';
import { linkSenhaPainel } from '../services/whatsapp.js';
import { cooperativaPronta, ligarCooperativa } from '../services/cooperativa.js';
import { iniciarMensalidade } from './mensalidade.js';

const CHAVE_ABERTO = 'cadastro_agencias_aberto';
const TIPOS_PAINEL = ['operator', 'seller', 'agency', 'admin', 'finance', 'company'];
const EM_ABERTO = ['pendente', 'correcao'];
const INDISPONIVEL = { error: 'O cadastro de agências ainda não foi liberado no banco. Rode o comando no Supabase.' };
const digitos = (v) => String(v || '').replace(/\D/g, '');
const recusa = (res, status, error, campo) => res.status(status).json({ error, ...(campo ? { campo } : {}) });
// Rotas com o erro do banco traduzido quando falta a migração.
const rota = (fn) => async (req, res, next) => {
  try { await fn(req, res); } catch (e) {
    if (semTabela(e)) return res.status(503).json(INDISPONIVEL);
    if (e instanceof z.ZodError) return recusa(res, 400, e.issues[0]?.message || 'Confira os dados.', e.issues[0]?.path?.[0]);
    if (e.dono) return res.status(409).json({ error: e.message, code: 'numero_em_uso', tipo: e.dono });
    if (e.retry_after) return res.status(e.status).json({ error: e.message, retry_after: e.retry_after });
    next(e);
  }
};
const ajuste = async (chaves) => Object.fromEntries(((await supabase.from('system_settings').select('setting_key, setting_value').in('setting_key', chaves)).data || []).map((s) => [s.setting_key, s.setting_value]));
const aberto = async () => (await ajuste([CHAVE_ABERTO]))[CHAVE_ABERTO] !== 'false';
const FECHADO = 'Os cadastros estão fechados no momento. Fale com a Turiva.';

// Um WhatsApp, uma conta: número de cliente ou de agência não abre cadastro; a
// tela leva para o login dele, com o código a caminho.
const numeroEmUso = (dono) => Object.assign(new Error(dono.tipo === 'cliente' ? 'Este WhatsApp já é de uma conta de cliente na Turiva. Use o WhatsApp da agência.'
  : 'Este WhatsApp já tem uma conta no painel. Entre com o CNPJ ou CPF.'), { dono: dono.tipo });
async function doTelefone(phone) {
  const { data, error } = await supabase.from('agencia_cadastros').select('*').eq('phone_e164', phone).order('enviado_em', { ascending: false }).limit(10);
  if (error) throw error;
  return situacaoDoCadastro(data);
}
// Aprovada e ainda sem senha: quem confirmou o mesmo WhatsApp pode criar a sua.
async function respostaAgencia(c) {
  const r = paraAgencia(c);
  if (c?.status !== 'aprovado') return r;
  const { data: u } = c.user_id ? await supabase.from('users').select('id, phone, is_active, password_reset_version, last_login_at').eq('id', c.user_id).maybeSingle() : { data: null };
  const primeiro = u?.is_active && !u.password_reset_version && !u.last_login_at && digitos(u.phone) === digitos(c.phone_e164);
  return { ...r, ...(primeiro ? { senha: signResetToken(u.id, 0) } : {}) };
}

// Onde este WhatsApp está no cadastro. Só segue aqui quem não tem conta, ou foi
// aprovado e ainda precisa criar a senha.
async function seguir(phone) {
  const atual = await doTelefone(phone), cadastro = await respostaAgencia(atual), dono = cadastro?.senha ? null : await donoDoNumero(phone);
  if (dono) throw numeroEmUso(dono);
  return { atual, cadastro };
}

export const cadastroPublico = Router();

cadastroPublico.get('/', rota(async (_req, res) => {
  const { error } = await supabase.from('agencia_cadastros').select('id').limit(1);
  if (semTabela(error)) return res.json({ aberto: false, regioes: [], planos: [], login_codigo: true });
  const [abertoAgora, regioes, a, prontos, comissao, cooperativa] = await Promise.all([aberto(), lerRegioes(()=>supabase.from('regions').select('id,name,city,state,timezone,is_active,catalog_only').order('sort_order')),
    ajuste(['mensalidade_valor_essencial', 'mensalidade_valor_completo', 'mensalidade_desconto_anual', 'cadastro_dias_gratis', 'whatsapp_support_number']), planosProntos(), comissaoDaTuriva(), cooperativaPronta()]);
  const precos = { valor_essencial: a.mensalidade_valor_essencial, valor_completo: a.mensalidade_valor_completo }, desconto = descontoAnual({ desconto_anual: a.mensalidade_desconto_anual });
  // Só aparece plano com preço de verdade cadastrado pelo admin.
  const planos = prontos ? Object.keys(PACOTES).map((id) => ({ id, nome: PACOTES[id], valor: precoDoPacote(null, precos, id) })).filter((p) => p.valor).map((p) => ({ ...p, anual: precoAnual(p.valor, desconto) })) : [];
  res.json({ aberto: abertoAgora, cooperativa, regioes: (regioes || []).filter(r=>r.is_active||r.catalog_only).map(r=>({id:r.id,name:r.name,city:r.city,state:r.state,ativavel:r.is_active===true&&fusoCompativel(r.timezone||'America/Fortaleza')})), planos, comissao, escolhe_sinal: await sinalLiberado(), ...(await sinalLivre() ? { sinal_padrao: await sinalDaCasa() } : {}), desconto_anual: desconto, dias_gratis: prontos ? diasGratis({ dias_gratis: a.cadastro_dias_gratis }) : 0, whatsapp: a.whatsapp_support_number || null, login_codigo: true });
}));

const foneSchema = z.object({ phone: z.string().trim().min(8, 'Informe o WhatsApp com DDD.').max(30) });
const fone = (body) => {
  const e164 = normalizeToE164(foneSchema.parse(body).phone, 'BR');
  if (!e164) throw Object.assign(new Error('Número inválido. Confira o DDD.'), { status: 400, cliente: true });
  return e164;
};
cadastroPublico.post('/codigo', rota(async (req, res) => {
  const phone = fone(req.body || {});
  // Fechado para gente nova; quem já tem pedido ainda consegue acompanhar.
  if (!(await seguir(phone)).atual && !(await aberto())) return recusa(res, 403, FECHADO);
  res.json({ ok: true, ...(await enviarCodigo(phone)) });
}));
cadastroPublico.post('/codigo/conferir', rota(async (req, res) => {
  const phone = fone(req.body || {}), { code } = z.object({ code: z.string().regex(/^\d{6}$/, 'O código tem 6 números.') }).parse({ code: req.body?.code });
  await conferirCodigo(phone, code);
  res.json({ token: assinarCadastro(phone), cadastro: (await seguir(phone)).cadastro });
}));

const comToken = (fn) => rota(async (req, res) => {
  const phone = lerCadastro(req.body?.token);
  if (!phone) return res.status(410).json({ error: 'Sua confirmação venceu. Confirme o WhatsApp de novo.', code: 'confirmar_de_novo' });
  await fn(req, res, phone);
});
cadastroPublico.post('/situacao', comToken(async (_req, res, phone) => res.json({ cadastro: (await seguir(phone)).cadastro })));

cadastroPublico.post('/enviar', comToken(async (req, res, phone) => {
  const { token: _t, ...corpo } = req.body;
  const { atual, cadastro } = await seguir(phone), d = cadastroSchema.parse(corpo);
  // Toque repetido, ou já resolvido: devolve como está.
  if (atual?.status === 'pendente' || atual?.status === 'aprovado') return res.json({ cadastro });
  if (atual?.status === 'recusado') return recusa(res, 403, 'Este cadastro não foi aprovado. Fale com a Turiva.');
  if (!atual && !(await aberto())) return recusa(res, 403, FECHADO);

  const { data: regioes, error: eR } = await supabase.from('regions').select('id,timezone').eq('is_active', true).in('id', d.region_ids);
  if (eR) throw eR;
  if ((regioes || []).length !== d.region_ids.length || (regioes||[]).some(r=>!fusoCompativel(r.timezone||'America/Fortaleza'))) return recusa(res, 400, 'Escolha as cidades da lista.', 'region_ids');
  const [docs, email, arroba] = await Promise.all([
    supabase.from('users').select('document_number, user_type').neq('user_type', 'tourist').not('document_number', 'is', null),
    supabase.from('users').select('id').ilike('email', d.email.replace(/[\\%_]/g, '\\$&')).limit(1),
    supabase.from('users').select('id').eq('username', d.username).limit(1),
  ]);
  for (const r of [docs, email, arroba]) if (r.error) throw r.error;
  if (docs.data.some((u) => digitos(u.document_number) === d.documento)) return recusa(res, 409, 'Já existe uma conta do painel com este CNPJ/CPF. Entre ou use “Esqueci minha senha”.', 'documento');
  if (email.data.length) return recusa(res, 409, 'Este e-mail já é de uma conta na Turiva. Use outro e-mail para a agência.', 'email');
  if (arroba.data.length) return recusa(res, 409, 'Este @ já está em uso. Escolha outro.', 'username');

  const agora = new Date().toISOString();
  const linha = { status: 'pendente', phone_e164: phone, agencia: d.agencia, responsavel: d.responsavel, document_type: d.documento.length === 11 ? 'cpf' : 'cnpj', document_number: d.documento,
    email: d.email, username: d.username, region_ids: d.region_ids, cadastur: d.cadastur, instagram: d.instagram, mensagem: d.mensagem, pacote: d.pacote, ...(d.cooperativa === undefined ? {} : { cooperativa: d.cooperativa }), aceite_em: agora, motivo: null, enviado_em: agora, updated_at: agora };
  const t = supabase.from('agencia_cadastros');
  const { data, error } = await (atual ? t.update(linha).eq('id', atual.id).eq('status', 'correcao') : t.insert(linha)).select('*').maybeSingle();
  if (error?.code === '23505') {
    if (/_doc/.test(error.message)) return recusa(res, 409, 'Já existe um cadastro em análise com este CNPJ/CPF.', 'documento');
    if (/_user/.test(error.message)) return recusa(res, 409, 'Este @ já está em uso. Escolha outro.', 'username');
    return res.json({ cadastro: await respostaAgencia(await doTelefone(phone)) }); // dois envios ao mesmo tempo
  }
  if (error) throw error;
  if (!data) return res.json({ cadastro: await respostaAgencia(await doTelefone(phone)) });
  notifyAdmins({ templateKey: 'admin_nova_agencia', title: atual ? 'Cadastro de agência corrigido' : 'Nova agência quer entrar 🏢', body: `${data.agencia} ${atual ? 'corrigiu e reenviou' : 'enviou'} o cadastro. Abra Cadastros para analisar.` });
  avisar('recebido', data);
  res.status(atual ? 200 : 201).json({ cadastro: paraAgencia(data) });
}));

// ── Admin ───────────────────────────────────────────────────────────────────
export const cadastroAdmin = Router();
const uuid = z.string().uuid();
cadastroAdmin.param('id', (req, res, next, id) => (uuid.safeParse(id).success ? next() : recusa(res, 400, 'Cadastro inválido')));
const anotar = (req, id, acao, valores) => supabase.from('audit_logs').insert({ user_id: req.user.id, entity_type: 'agencia_cadastros', entity_id: id, action_type: 'update', new_values_json: { acao, ...valores } });

cadastroAdmin.get('/', rota(async (req, res) => {
  const { status } = z.object({ status: z.enum(['pendente', 'correcao', 'aprovado', 'recusado']).catch('pendente') }).parse(req.query);
  const contar = (s) => supabase.from('agencia_cadastros').select('id', { count: 'exact', head: true }).eq('status', s);
  const { data, error } = await supabase.from('agencia_cadastros').select('*').eq('status', status).order('enviado_em', { ascending: status === 'pendente' }).limit(200);
  if (semTabela(error)) return res.json({ available: false, aberto: false, itens: [], total: {} });
  if (error) throw error;
  const [p, c, a, r, regioes, abertoAgora, contas] = await Promise.all([contar('pendente'), contar('correcao'), contar('aprovado'), contar('recusado'), lerRegioes(()=>supabase.from('regions').select('id, name')), aberto(),
    supabase.from('users').select('id, last_login_at, password_reset_version, is_active').in('id', data.map((x) => x.user_id).filter(Boolean))]);
  // Número que já é de outra conta: o admin vê antes de tentar aprovar.
  const donos = new Map(await Promise.all(data.filter((x) => EM_ABERTO.includes(x.status)).slice(0, 50).map(async (x) => [x.id, await donoDoNumero(x.phone_e164)])));
  const nome = new Map((regioes || []).map((x) => [x.id, x.name])), conta = new Map((contas.data || []).map((x) => [x.id, x]));
  res.json({ available: true, escolhe_servicos: true, aberto: abertoAgora, total: { pendente: p.count || 0, correcao: c.count || 0, aprovado: a.count || 0, recusado: r.count || 0 },
    itens: data.map(({ revisado_por: _r, ...x }) => { const u = conta.get(x.user_id); return { ...x, regioes: (x.region_ids || []).map((i) => nome.get(i)).filter(Boolean), ...(donos.get(x.id) ? { numero_em_uso: donos.get(x.id) } : {}), ...(x.status === 'aprovado' ? { conta: u ? (u.password_reset_version || u.last_login_at ? 'ativa' : 'sem_senha') : 'apagada' } : {}) }; }) });
}));

cadastroAdmin.put('/aberto', rota(async (req, res) => {
  const { aberto: v } = z.object({ aberto: z.boolean() }).strict().parse(req.body);
  const { error } = await supabase.from('system_settings').upsert({ setting_key: CHAVE_ABERTO, setting_value: String(v) }, { onConflict: 'setting_key' });
  if (error) throw error;
  await anotar(req, null, 'aberto', { aberto: v });
  res.json({ aberto: v });
}));

async function lerUm(id) {
  const { data, error } = await supabase.from('agencia_cadastros').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
}
const aprovarSchema = z.object({ teste: z.object({ dias: z.number().int().min(1).max(366), pacote: z.enum(Object.keys(PACOTES)).nullable() }).strict().nullable(),
  // O que a agência não vai fazer (passeios, translados, aluguel). Pelo menos um fica.
  bloqueados: z.array(z.enum(Object.keys(TIPOS_LIBERAVEIS))).max(2).optional() }).strict();
cadastroAdmin.post('/:id/aprovar', rota(async (req, res) => {
  const { teste, bloqueados } = aprovarSchema.parse(req.body), agora = new Date().toISOString(), antes = await lerUm(req.params.id);
  if (!antes) return recusa(res, 404, 'Cadastro não encontrado.');
  // Reserva a aprovação antes de criar a conta: dois toques não criam duas. Se o
  // servidor cair no meio, dá para aprovar de novo depois de 2 minutos.
  let livre = supabase.from('agencia_cadastros').update({ status: 'aprovado', revisado_por: req.user.id, revisado_em: agora, updated_at: agora }).eq('id', antes.id).is('user_id', null);
  livre = antes.status === 'aprovado' ? livre.eq('status', 'aprovado').lt('revisado_em', new Date(Date.now() - 120e3).toISOString()) : livre.eq('status', antes.status);
  const { data: c, error } = await livre.select('*').maybeSingle();
  if (error) throw error;
  if (!c) return recusa(res, 409, antes.user_id || antes.status === 'aprovado' ? 'Este cadastro já foi aprovado.' : 'Este cadastro acabou de mudar. Atualize a lista.');
  const devolver = () => supabase.from('agencia_cadastros').update({ status: antes.status, revisado_por: antes.revisado_por, revisado_em: antes.revisado_em }).eq('id', c.id).is('user_id', null);

  let conta;
  const avisos = [];
  try {
    const livreEm = async (coluna, valor) => { const r = await supabase.from('users').select('id').eq(coluna, valor).limit(1); if (r.error) throw r.error; return !r.data.length; };
    const { data: docs, error: eD } = await supabase.from('users').select('document_number, user_type').neq('user_type', 'tourist').not('document_number', 'is', null);
    if (eD) throw eD;
    if (docs.some((u) => digitos(u.document_number) === c.document_number)) throw Object.assign(new Error('Já existe uma conta do painel com este CNPJ/CPF.'), { status: 409 });
    if (!(await livreEm('email', c.email))) throw Object.assign(new Error('O e-mail do cadastro já está em outra conta. Peça correção para a agência trocar.'), { status: 409 });
    const dono = await donoDoNumero(c.phone_e164);
    if (dono) throw Object.assign(new Error(`Este WhatsApp já é da conta ${dono.tipo === 'cliente' ? 'de cliente' : 'do painel'} “${dono.nome}”. Recuse este cadastro e peça outro com o WhatsApp da agência.`), { status: 409 });
    // Contato que nunca confirmou o código solta o número: quem confirmou foi a agência.
    await supabase.from('users').update({ phone_e164: null }).eq('phone_e164', c.phone_e164).eq('user_type', 'tourist').eq('phone_verified', false).is('auth_id', null);
    const [foneLivre, arrobaLivre] = await Promise.all([livreEm('phone_e164', c.phone_e164), livreEm('username', c.username)]);
    if (!arrobaLivre) avisos.push(`O @${c.username} foi usado por outra conta. A agência escolhe um novo em Minha loja.`);
    const whats = digitos(c.phone_e164);
    conta = await criarOperador({ perfil: { full_name: c.agencia, email: c.email, phone: c.phone_e164, document_number: c.document_number, document_type: c.document_type, region_ids: c.region_ids,
      ...(arrobaLivre ? { username: c.username } : {}), ...(foneLivre ? { phone_e164: c.phone_e164, phone_verified: true, phone_verified_at: c.enviado_em } : {}),
      store_settings: { ...lerLoja({ whatsapp: /^\d{12,13}$/.test(whats) ? whats : null, instagram: c.instagram, servicos_bloqueados: bloqueados }), active: false } } });
    const { error: eV } = await supabase.from('agencia_cadastros').update({ user_id: conta.id }).eq('id', c.id);
    if (eV) throw eV;
  } catch (e) { if (!conta) await devolver(); throw e; }

  // Daqui em diante a conta existe: falha vira aviso, não desfaz a aprovação.
  let gratis = null;
  if (c.cooperativa) await ligarCooperativa(conta.id, c.cooperativa).catch(() => avisos.push('A fila da cooperativa não foi ligada. Abra Usuários e empresas e marque a conta como cooperativa.'));
  if (teste) {
    const r = await iniciarMensalidade(req, conta.id, { plano: 'teste', dias: teste.dias, pacote: teste.pacote ?? undefined }).catch((e) => ({ erro: e.message }));
    if (r.erro) avisos.push('O período de teste não foi iniciado. Abra Mensalidade e lojas para iniciar.');
    else if (teste.pacote) gratis = { tempo: emMeses(teste.dias), plano: PACOTES[teste.pacote], ate: r.situacao.vence_em.split('-').reverse().join('/') };
  }
  const token = signResetToken(conta.id, 0, DIAS_PRIMEIRO_ACESSO * 1440);
  const envio = await avisar('aprovado', c, { token, dias: DIAS_PRIMEIRO_ACESSO, gratis });
  if (!envio.sent) avisos.push('O WhatsApp não saiu. Copie o link e envie para a agência.');
  await anotar(req, c.id, 'aprovado', { user_id: conta.id, teste, ...(bloqueados?.length ? { bloqueados } : {}) });
  res.json({ ok: true, user_id: conta.id, link: linkSenhaPainel(token), avisos });
}));

// Link novo para quem foi aprovado e ainda não criou a senha.
cadastroAdmin.post('/:id/link', rota(async (req, res) => {
  const c = await lerUm(req.params.id);
  const { data: u } = c?.user_id ? await supabase.from('users').select('id, user_type, document_number, is_active, password_reset_version').eq('id', c.user_id).maybeSingle() : { data: null };
  if (!u?.is_active || !entraPeloDocumento(u)) return recusa(res, 404, 'A conta desta agência não está ativa.');
  const token = signResetToken(u.id, u.password_reset_version || 0, DIAS_PRIMEIRO_ACESSO * 1440);
  const envio = await avisar('aprovado', c, { token, dias: DIAS_PRIMEIRO_ACESSO });
  await anotar(req, c.id, 'link', {});
  res.json({ ok: true, link: linkSenhaPainel(token), avisos: envio.sent ? [] : ['O WhatsApp não saiu. Copie o link e envie para a agência.'] });
}));

const motivoSchema = (min) => z.object({ motivo: z.string().trim().max(500).default('').refine((v) => v.length >= min, 'Escreva o que a agência precisa corrigir.') }).strict();
const decidir = (status, de, min) => rota(async (req, res) => {
  const { motivo } = motivoSchema(min).parse(req.body || {}), agora = new Date().toISOString();
  const { data, error } = await supabase.from('agencia_cadastros').update({ status, motivo: motivo || null, revisado_por: req.user.id, revisado_em: agora, updated_at: agora })
    .eq('id', req.params.id).in('status', de).select('*').maybeSingle();
  if (error?.code === '23505') return recusa(res, 409, 'Já existe outro cadastro em aberto com estes dados.');
  if (error) throw error;
  if (!data) return recusa(res, 409, 'Este cadastro já foi analisado. Atualize a lista.');
  const envio = await avisar(status, data);
  await anotar(req, data.id, status, { motivo });
  res.json({ ok: true, avisos: envio.sent ? [] : ['O WhatsApp não saiu. Avise a agência por outro caminho.'] });
});
cadastroAdmin.post('/:id/correcao', decidir('correcao', ['pendente', 'recusado'], 5));
cadastroAdmin.post('/:id/recusar', decidir('recusado', EM_ABERTO, 0));
