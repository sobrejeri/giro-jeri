// Vendedores da agência — montado em /api/operator (já autenticado).
//
//   GET    /vendedores?de&ate             equipe com o desempenho no período
//   POST   /vendedores                    cadastra e manda o link de acesso
//   GET    /vendedores/:id?de&ate         ficha: resumo, vendas, turnos e comissão
//   PATCH  /vendedores/:id                dados, comissão, permissões e acesso (ativo, desativado, bloqueado)
//   POST   /vendedores/:id/acesso         link novo para criar a senha
//   DELETE /vendedores/:id                remove o acesso, mantém o histórico
//   POST   /vendedores/:id/comissoes      anota um pagamento de comissão
//   DELETE /vendedores/:id/comissoes/:pag desfaz a anotação
//   POST   /vendedores/reservas/:id       passa a reserva para outra pessoa
//   GET    /minhas-vendas?de&ate          o financeiro do próprio vendedor
//
// O vendedor só alcança /minhas-vendas (lista em lib/vendedores.js).
import { Router } from 'express';
import { z } from 'zod';
import { supabase } from '../supabase.js';
import { validateBrDoc } from '../lib/document.js';
import { normalizeToE164 } from '../lib/phone.js';
import { DIAS_PRIMEIRO_ACESSO, signResetToken } from '../lib/resetToken.js';
import { cidadesDoVendedor, lerPeriodo } from '../lib/vendedores.js';
import { regioesDaAgencia } from '../services/regionScope.js';
import { criarOperador } from '../services/acessoOperador.js';
import { cadastroEmAnalise, numeroDeVendedor } from '../services/numeroEmUso.js';
import { avisarAcessoVendedor, linkSenhaPainel } from '../services/whatsapp.js';
import { notifyUser } from '../services/notify.js';
import { desempenho, devolverParaAgencia, esquecerVendedores, extrato, limiteDaAgencia, nomesDasCidades, passarReserva, reservasEmAberto, vendasEmAberto, vendedoresProntos } from '../services/vendedores.js';
import { acordar, cadastroDosMotoristas, categoriaDaPessoa, categoriaParaGravar, categoriasDaCooperativa, cooperativaDe, escalar, frotaDaCooperativa, gravarMotorista, gravarVeiculos, vagaPrincipal } from '../services/cooperativa.js';
import { caixaAgora, fecharCaixaDoVendedor, fecharVencidos, turnosComResumo } from './pdv.js';

const router = Router();
const digitos = (v) => String(v || '').replace(/\D/g, '');
const NAO_ACHOU = 'Vendedor não encontrado.';
const INDISPONIVEL = 'O cadastro de vendedores ainda não foi liberado no banco. Avise a Turiva.';
const uuid = (v) => z.string().uuid().safeParse(v).success;
const recusa = (res, status, error, code) => res.status(status).json({ error, ...(code ? { code } : {}) });
const falhaZod = (res, p) => recusa(res, 400, p.error.issues[0]?.message || 'Confira os dados.');
const dinheiro = (max) => z.number().positive('Informe um valor maior que zero').max(max).transform((v) => Math.round(v * 100) / 100);
const pct = z.number().min(0, 'Percentual inválido').max(100, 'Percentual inválido').transform((v) => Math.round(v * 100) / 100);

// Só agência de passeios e translados. Admin e estacionamento ficam de fora.
const rota = (fn) => async (req, res, next) => {
  try {
    if (req.user.user_type !== 'operator') return recusa(res, 403, 'Só a agência cuida dos vendedores.');
    if (!(await vendedoresProntos())) return recusa(res, 503, INDISPONIVEL, 'indisponivel');
    return await fn(req, res);
  } catch (e) { return e.status ? recusa(res, e.status, e.message) : next(e); }
};
const lerDatas = (req) => {
  const p = lerPeriodo(req.query);
  if (p.erro) throw Object.assign(new Error(p.erro), { status: 400 });
  return p;
};
const auditar = (req, id, action_type, valores) => supabase.from('audit_logs').insert({ user_id: req.user.id, entity_type: 'vendedor', entity_id: id, action_type, new_values_json: valores })
  .then(({ error }) => { if (error) console.error('[vendedores] auditoria:', error.message); }, () => {});

const REGRAS = 'user_id, operator_id, comissao_pct, desconto_max_pct, meta_mensal, pode_despesas, pode_cancelar, pausado_em, removido_em, created_at';
const PESSOA = 'id, full_name, phone, document_number, is_active, profile_photo_url, last_login_at, password_reset_version, region_ids';
// Desativado: entra só para consultar e fechar o caixa. Bloqueado: não entra.
// Nos dois casos (e no excluído) a agência assume o que estava em aberto.
const acessoDe = (v, u) => (v.removido_em ? 'removido' : !u?.is_active ? 'bloqueado' : v.pausado_em ? 'desativado' : 'ativo');
const num = (v) => (v === null || v === undefined ? null : Number(v));
// `regioes`: as cidades da agência. `cidades` null = atende todas.
const publico = (v, u, regioes, ficha) => ({
  id: v.user_id, nome: u?.full_name || 'Vendedor', telefone: u?.phone || null, cpf: u?.document_number || null, foto: u?.profile_photo_url || null,
  acesso: acessoDe(v, u), removido_em: v.removido_em, desde: v.created_at, ultimo_acesso: u?.last_login_at || null,
  comissao_pct: Number(v.comissao_pct) || 0, desconto_max_pct: num(v.desconto_max_pct), meta_mensal: num(v.meta_mensal), pode_despesas: v.pode_despesas, pode_cancelar: v.pode_cancelar,
  cidades: cidadesDoVendedor(u?.region_ids, regioes.map((r) => r.id)), ...(ficha ? { veiculos: [], categoria: null, com_veiculo: false, pix_key: null, pix_key_type: null, disponivel: true, ...ficha.get(v.user_id) } : {}),
});
// Cooperativa: os veículos e o Pix de cada motorista. Agência comum: null.
const fichas = async (operatorId) => ((await cooperativaDe(operatorId)) ? cadastroDosMotoristas(operatorId) : null);
const cidadesDaAgencia = async (operatorId) => nomesDasCidades([...(await regioesDaAgencia(supabase, { id: operatorId, user_type: 'operator' }))]);
// Escolha da agência: null = todas; lista = só estas, que precisam ser dela.
function lerCidades(escolha, regioes) {
  if (!escolha) return null;
  if (!escolha.every((id) => regioes.some((r) => r.id === id))) throw Object.assign(new Error('Escolha só cidades que a agência atende.'), { status: 409 });
  return [...new Set(escolha)];
}

async function equipe(operatorId) {
  const { data, error } = await supabase.from('agencia_vendedores').select(REGRAS).eq('operator_id', operatorId).order('created_at').limit(500);
  if (error) throw error;
  const ids = (data || []).map((v) => v.user_id), pessoas = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    const { data: us, error: e } = await supabase.from('users').select(PESSOA).in('id', ids.slice(i, i + 100));
    if (e) throw e;
    for (const u of us) pessoas.set(u.id, u);
  }
  return (data || []).map((v) => ({ v, u: pessoas.get(v.user_id) }));
}
async function umVendedor(req) {
  if (!uuid(req.params.id)) throw Object.assign(new Error(NAO_ACHOU), { status: 404 });
  const { data: v, error } = await supabase.from('agencia_vendedores').select(REGRAS).eq('user_id', req.params.id).eq('operator_id', req.user.id).maybeSingle();
  if (error) throw error;
  if (!v) throw Object.assign(new Error(NAO_ACHOU), { status: 404 });
  const { data: u, error: e2 } = await supabase.from('users').select(PESSOA).eq('id', v.user_id).maybeSingle();
  if (e2) throw e2;
  return { v, u };
}
async function conferirLimite(operatorId, menos = null) {
  const limite = await limiteDaAgencia(operatorId);
  if (limite === null) return;
  const ativos = (await equipe(operatorId)).filter(({ v, u }) => acessoDe(v, u) === 'ativo' && v.user_id !== menos).length;
  if (ativos >= limite) throw Object.assign(new Error(`O plano Essencial permite ${limite} vendedor ativo. No Completo, você cadastra quantos quiser.`), { status: 409 });
}

// ── Equipe ─────────────────────────────────────────────────────────────────
router.get('/vendedores', rota(async (req, res) => {
  const p = lerDatas(req), [todos, regioes, ficha] = await Promise.all([equipe(req.user.id), cidadesDaAgencia(req.user.id), fichas(req.user.id)]);
  await fecharVencidos(req.user.id); // caixa de ontem não conta como aberto
  const r = await desempenho(req.user.id, todos.map(({ v }) => v.user_id), p), por = new Map(r.lista.map((x) => [x.id, x]));
  const { data: pedidos, error } = await supabase.from('pdv_movimentos').select('id, code, description, customer_name, total, status, seller_id, detalhes, created_at')
    .eq('operator_id', req.user.id).neq('status', 'cancelled').contains('detalhes', { cancelamento_pedido: {} }).order('created_at', { ascending: false }).limit(50);
  if (error) throw error;
  const abertas = await reservasEmAberto(todos.map(({ v }) => v.user_id));
  const nomes = new Map(todos.map(({ v, u }) => [v.user_id, u?.full_name]));
  for (const x of r.lista) if (x.caixa_aberto) x.caixa_aberto = await caixaAgora(x.caixa_aberto);
  const linhas = todos.map(({ v, u }) => ({ ...publico(v, u, regioes, ficha), ...por.get(v.user_id), em_aberto: abertas.filter((b) => b.seller_id === v.user_id).length }))
    // Removido só aparece se vendeu no período ou ainda tem comissão a receber.
    .filter((x) => !x.removido_em || x.vendas || x.pendentes || x.comissao_saldo?.saldo);
  res.set('Cache-Control', 'no-store').json({
    periodo: { de: p.de, ate: p.ate }, limite: await limiteDaAgencia(req.user.id), regioes, ...(ficha ? { cooperativa: (await cooperativaDe(req.user.id)).papel, frota: await frotaDaCooperativa(req.user.id), categorias: await categoriasDaCooperativa(req.user.id) } : {}), vendedores: linhas, total: r.total,
    cancelamentos: (pedidos || []).map((m) => ({ id: m.id, codigo: m.code, servico: m.description, cliente: m.customer_name, valor: Number(m.total), vendedor: nomes.get(m.seller_id) || 'Vendedor', motivo: m.detalhes.cancelamento_pedido.motivo || null, em: m.detalhes.cancelamento_pedido.em })),
  });
}));

const campos = {
  nome: z.string().trim().min(2, 'Informe o nome do vendedor.').max(200),
  telefone: z.string().trim().min(8, 'Informe o WhatsApp com DDD.').max(30),
  comissao_pct: pct,
  desconto_max_pct: pct.nullable(),
  meta_mensal: dinheiro(10_000_000).nullable(),
  pode_despesas: z.boolean(),
  pode_cancelar: z.boolean(),
  cidades: z.array(z.string().uuid('Cidade inválida.')).min(1, 'Escolha pelo menos uma cidade.').max(500).nullable(),
  // Só na cooperativa: as filas em que o motorista entra e o Pix do repasse.
  veiculos: z.array(z.object({ id: z.string().uuid(), texto: z.string().trim().max(120).default('') }).strict()).min(1, 'Escolha pelo menos um veículo ou serviço que essa pessoa faz.').max(100),
  categoria: z.string().trim().min(3, 'Escreva a categoria com pelo menos 3 letras.').max(40, 'A categoria pode ter até 40 letras.').nullable(), // vazio = a da cooperativa
  com_veiculo: z.boolean(),
  pix_key: z.string().trim().max(200).nullable(),
  pix_key_type: z.enum(['cpf', 'cnpj', 'email', 'phone', 'random_key']).nullable(),
};
const criarSchema = z.object({ ...campos, cpf: z.string().trim().max(20), comissao_pct: pct.default(0), desconto_max_pct: pct.nullable().default(null), meta_mensal: campos.meta_mensal.default(null), pode_despesas: z.boolean().default(true), pode_cancelar: z.boolean().default(false), cidades: campos.cidades.default(null),
  veiculos: campos.veiculos.optional(), categoria: campos.categoria.optional(), com_veiculo: campos.com_veiculo.optional(), pix_key: campos.pix_key.optional(), pix_key_type: campos.pix_key_type.optional() }).strict();
const regrasDe = ({ comissao_pct, desconto_max_pct, meta_mensal, pode_despesas, pode_cancelar }) => Object.fromEntries(Object.entries({ comissao_pct, desconto_max_pct, meta_mensal, pode_despesas, pode_cancelar }).filter(([, v]) => v !== undefined));

async function enviarAcesso(req, u) {
  const token = signResetToken(u.id, u.password_reset_version || 0, DIAS_PRIMEIRO_ACESSO * 1440);
  const envio = await avisarAcessoVendedor({ nome: u.full_name, phone: u.phone, agencia: req.user.full_name, token, dias: DIAS_PRIMEIRO_ACESSO, cargo: await categoriaDaPessoa(req.user.id, u.id).catch(() => null) }).catch((e) => { console.error('[vendedores] WhatsApp:', e.message); return { sent: false }; });
  return { link: linkSenhaPainel(token), enviado: envio.sent === true };
}

// Confere e grava o que é só da cooperativa. `nova`: motorista recém-cadastrado.
async function conferirFicha(operatorId, d, nova) {
  if (!(await cooperativaDe(operatorId))) return null;
  if (nova && !d.veiculos) throw Object.assign(new Error('Escolha pelo menos um veículo ou serviço que essa pessoa faz.'), { status: 400 });
  if (d.pix_key && !d.pix_key_type) throw Object.assign(new Error('Escolha o tipo da chave Pix.'), { status: 400 });
  if (d.veiculos) {
    const frota = new Set([...(await frotaDaCooperativa(operatorId)).map((v) => v.id), 
      // O que ele já tinha continua valendo, mesmo que o veículo tenha sido desligado depois.
      ...(nova ? [] : (await cadastroDosMotoristas(operatorId)).get(d.id)?.veiculos.map((v) => v.id) || [])]);
    if (d.veiculos.some((v) => !frota.has(v.id))) throw Object.assign(new Error('Escolha só veículos e serviços ligados em Serviços, na aba Veículos.'), { status: 409 });
  }
  return async (id) => {
    const pix = d.pix_key === undefined ? {} : { pix_key: d.pix_key || null, pix_key_type: d.pix_key ? d.pix_key_type : null };
    if (d.categoria !== undefined) Object.assign(pix, await categoriaParaGravar(operatorId, d));
    if (nova || Object.keys(pix).length) await gravarMotorista(operatorId, id, pix);
    if (d.veiculos) await gravarVeiculos(operatorId, id, d.veiculos);
    acordar(operatorId);
  };
}

router.post('/vendedores', rota(async (req, res) => {
  const p = criarSchema.safeParse(req.body || {});
  if (!p.success) return falhaZod(res, p);
  const { data: ag } = await supabase.from('users').select('operator_segment').eq('id', req.user.id).maybeSingle();
  if (ag?.operator_segment === 'parking') return recusa(res, 403, 'Vendedores são para agências de passeios e translados.');
  const cpf = digitos(p.data.cpf), erroCpf = validateBrDoc('cpf', cpf), fone = normalizeToE164(p.data.telefone, 'BR');
  if (erroCpf) return recusa(res, 400, erroCpf);
  if (!fone) return recusa(res, 400, 'WhatsApp inválido. Confira o DDD.');
  await conferirLimite(req.user.id);
  const gravarFicha = await conferirFicha(req.user.id, p.data, true);
  const regioes = await cidadesDaAgencia(req.user.id), region_ids = lerCidades(p.data.cidades, regioes);

  // Um CPF e um WhatsApp, um acesso ao painel. Quem já é cliente pode ser vendedor.
  const { data: docs, error: eD } = await supabase.from('users').select('id, document_number').in('user_type', ['operator', 'seller', 'company', 'admin']).not('document_number', 'is', null);
  if (eD) throw eD;
  if (docs.some((u) => digitos(u.document_number) === cpf)) return recusa(res, 409, 'Este CPF já tem acesso ao painel.');
  const numero = await numeroDeVendedor(fone);
  if (numero.ocupado) return recusa(res, 409, 'Este WhatsApp já está em outra conta do painel. Use outro número.');
  if (await cadastroEmAnalise(fone)) return recusa(res, 409, 'Este WhatsApp está no cadastro de uma agência em análise. Use outro número.');

  const conta = await criarOperador({ tipo: 'seller', perfil: { full_name: p.data.nome, phone: fone, phone_e164: numero.phone_e164, document_number: cpf, document_type: 'cpf', region_ids } })
    .catch((e) => { throw e.status ? Object.assign(e, { message: 'Este CPF já tem um acesso. Fale com a Turiva.' }) : e; });
  const { data: v, error } = await supabase.from('agencia_vendedores').insert({ user_id: conta.id, operator_id: req.user.id, ...regrasDe(p.data) }).select(REGRAS).single();
  if (error) { await apagarConta(conta.id); throw error; }
  esquecerVendedores();
  await gravarFicha?.(conta.id);
  await auditar(req, conta.id, 'create', { nome: p.data.nome, cidades: region_ids, ...regrasDe(p.data) });
  const { data: u } = await supabase.from('users').select(PESSOA).eq('id', conta.id).maybeSingle();
  res.status(201).json({ vendedor: publico(v, u, regioes, await fichas(req.user.id)), regioes, ...(await enviarAcesso(req, u)) });
}));
async function apagarConta(id) {
  const { data } = await supabase.from('users').select('auth_id').eq('id', id).maybeSingle();
  await supabase.from('users').delete().eq('id', id);
  if (data?.auth_id) await supabase.auth.admin.deleteUser(data.auth_id).catch(() => {});
}

const editarSchema = z.object({ ...campos, acesso: z.enum(['ativo', 'desativado', 'bloqueado']) }).partial().strict().refine((v) => Object.keys(v).length > 0, 'Nada para alterar.');
router.patch('/vendedores/:id', rota(async (req, res) => {
  const p = editarSchema.safeParse(req.body || {});
  if (!p.success) return falhaZod(res, p);
  const { v, u } = await umVendedor(req);
  if (v.removido_em) return recusa(res, 409, 'Este vendedor foi removido.');
  const gravarFicha = await conferirFicha(req.user.id, { ...p.data, id: u.id }, false);
  const pessoa = {}, regras = regrasDe(p.data), regioes = await cidadesDaAgencia(req.user.id);
  if (p.data.cidades !== undefined) pessoa.region_ids = lerCidades(p.data.cidades, regioes);
  if (p.data.nome) pessoa.full_name = p.data.nome;
  if (p.data.telefone) {
    const fone = normalizeToE164(p.data.telefone, 'BR');
    if (!fone) return recusa(res, 400, 'WhatsApp inválido. Confira o DDD.');
    if (fone !== u.phone) {
      const numero = await numeroDeVendedor(fone, u.id);
      if (numero.ocupado) return recusa(res, 409, 'Este WhatsApp já está em outra conta do painel. Use outro número.');
      if (await cadastroEmAnalise(fone)) return recusa(res, 409, 'Este WhatsApp está no cadastro de uma agência em análise. Use outro número.');
      Object.assign(pessoa, { phone: fone, phone_e164: numero.phone_e164, phone_verified: false });
    }
  }
  const { acesso } = p.data, mudou = acesso && acesso !== acessoDe(v, u);
  if (mudou) {
    if (acesso === 'ativo') await conferirLimite(req.user.id, u.id);
    pessoa.is_active = acesso !== 'bloqueado';
    regras.pausado_em = acesso === 'desativado' ? new Date().toISOString() : null;
  }
  if (Object.keys(pessoa).length) { const { error } = await supabase.from('users').update({ ...pessoa, updated_at: new Date().toISOString() }).eq('id', u.id).eq('user_type', 'seller'); if (error) throw error; }
  if (Object.keys(regras).length) { const { error } = await supabase.from('agencia_vendedores').update({ ...regras, updated_at: new Date().toISOString() }).eq('user_id', u.id).eq('operator_id', req.user.id); if (error) throw error; }
  esquecerVendedores();
  await gravarFicha?.(u.id);
  // Primeiro tira o acesso, depois devolve: nada novo entra no meio.
  const devolvidas = mudou && acesso !== 'ativo' ? await devolverParaAgencia(u.id) : 0;
  const caixaFechado = mudou && acesso === 'bloqueado' ? await fecharCaixaDoVendedor(req.user.id, u.id, 'Fechado ao bloquear o vendedor') : false;
  if (mudou && acesso !== 'bloqueado') notifyUser({ userId: u.id, templateKey: 'vendedor_acesso', title: acesso === 'ativo' ? 'Você está ativo' : 'Você foi desativado', body: acesso === 'ativo' ? 'A agência liberou pedidos novos e vendas para você.' : 'A agência assumiu os seus atendimentos em aberto. Se o seu caixa estiver aberto, feche hoje.', onlyApps: ['operador'] });
  await auditar(req, u.id, 'update', p.data);
  const depois = await umVendedor(req);
  acordar(req.user.id);
  res.json({ vendedor: publico(depois.v, depois.u, regioes, await fichas(req.user.id)), devolvidas, caixa_fechado: caixaFechado, vendas_em_aberto: (await vendasEmAberto(req.user.id, u.id)).length });
}));

router.post('/vendedores/:id/acesso', rota(async (req, res) => {
  const { v, u } = await umVendedor(req);
  if (v.removido_em || !u?.is_active) return recusa(res, 409, 'Libere o acesso do vendedor antes de enviar o link.');
  await auditar(req, u.id, 'update', { link_de_acesso: 'reenviado' });
  res.json(await enviarAcesso(req, u));
}));

// Remove o acesso. O nome fica nas vendas; CPF e WhatsApp são liberados.
router.delete('/vendedores/:id', rota(async (req, res) => {
  const { v, u } = await umVendedor(req);
  if (v.removido_em) return recusa(res, 409, 'Este vendedor já foi removido.');
  const { data: conta } = await supabase.from('users').select('auth_id').eq('id', u.id).maybeSingle();
  const agora = new Date().toISOString();
  // O banco exige um contato na conta: fica um e-mail técnico, que não recebe nada.
  const { error } = await supabase.from('users').update({ is_active: false, email: `${u.id}@removido.invalid`, document_number: null, phone: null, phone_e164: null, phone_verified: false, auth_id: null, updated_at: agora }).eq('id', u.id).eq('user_type', 'seller');
  if (error) throw error;
  const { error: e2 } = await supabase.from('agencia_vendedores').update({ removido_em: agora, updated_at: agora }).eq('user_id', u.id).eq('operator_id', req.user.id);
  if (e2) throw e2;
  if (conta?.auth_id) await supabase.auth.admin.deleteUser(conta.auth_id).catch((e) => console.error('[vendedores] acesso não apagado:', e?.message));
  esquecerVendedores();
  if (await cooperativaDe(req.user.id)) { await gravarVeiculos(req.user.id, u.id, []); acordar(req.user.id); }
  const devolvidas = await devolverParaAgencia(u.id), caixaFechado = await fecharCaixaDoVendedor(req.user.id, u.id, 'Fechado ao excluir o vendedor');
  await auditar(req, u.id, 'delete', { nome: u.full_name, devolvidas });
  res.json({ ok: true, devolvidas, caixa_fechado: caixaFechado, vendas_em_aberto: (await vendasEmAberto(req.user.id, u.id)).length });
}));

// ── Ficha e relatório ──────────────────────────────────────────────────────
async function relatorio(operatorId, id, p) {
  await fecharVencidos(operatorId);
  const r = await desempenho(operatorId, [id], p), aberto = r.lista[0].caixa_aberto;
  const { data: pagos, error } = await supabase.from('vendedor_comissao_pagamentos').select('id, valor, forma, nota, created_at').eq('operator_id', operatorId).eq('seller_id', id).is('cancelado_em', null).order('created_at', { ascending: false }).limit(100);
  if (error) throw error;
  const vendas = await extrato(r);
  return {
    periodo: { de: p.de, ate: p.ate }, resumo: { ...r.lista[0], caixa_aberto: aberto && (await caixaAgora(aberto)) }, vendas: vendas.slice(0, 300), vendas_total: vendas.length,
    caixas: await turnosComResumo(operatorId, r.caixas.sort((a, b) => String(b.closed_at).localeCompare(String(a.closed_at))).slice(0, 60)), pagamentos: pagos.map((x) => ({ ...x, valor: Number(x.valor) })),
  };
}
// Vendido no mês corrente, para comparar com a meta (não muda com o filtro).
async function doMes(operatorId, id) {
  const hoje = lerPeriodo({}).de;
  return (await desempenho(operatorId, [id], lerPeriodo({ de: hoje.slice(0, 8) + '01', ate: hoje }))).lista[0].vendido;
}

router.get('/vendedores/:id', rota(async (req, res) => {
  const p = lerDatas(req), { v, u } = await umVendedor(req);
  const [regioes, ficha, r, mes, abertas, balcao] = await Promise.all([cidadesDaAgencia(req.user.id), fichas(req.user.id), relatorio(req.user.id, v.user_id, p), v.meta_mensal ? doMes(req.user.id, v.user_id) : null, reservasEmAberto([v.user_id]), vendasEmAberto(req.user.id, v.user_id)]);
  res.set('Cache-Control', 'no-store').json({ vendedor: publico(v, u, regioes, ficha), regioes, ...(ficha ? { cooperativa: (await cooperativaDe(req.user.id)).papel, frota: await frotaDaCooperativa(req.user.id), categorias: await categoriasDaCooperativa(req.user.id) } : {}), em_aberto: abertas.length, vendas_em_aberto: balcao, vendido_no_mes: mes, ...r });
}));

router.get('/minhas-vendas', rota(async (req, res) => {
  if (!req.vendedor) return recusa(res, 404, NAO_ACHOU);
  const p = lerDatas(req), { id, operator_id, comissao_pct, meta_mensal } = req.vendedor;
  const [r, mes] = await Promise.all([relatorio(operator_id, id, p), meta_mensal ? doMes(operator_id, id) : null]);
  res.set('Cache-Control', 'no-store').json({ vendedor: { id, comissao_pct, meta_mensal }, vendido_no_mes: mes, ...r });
}));

// ── Comissão paga ──────────────────────────────────────────────────────────
const pagarSchema = z.object({ valor: dinheiro(10_000_000), forma: z.enum(['pix', 'dinheiro', 'outro']), nota: z.string().trim().max(300).nullable().optional() }).strict();
router.post('/vendedores/:id/comissoes', rota(async (req, res) => {
  const p = pagarSchema.safeParse(req.body || {});
  if (!p.success) return falhaZod(res, p);
  const { v, u } = await umVendedor(req);
  const { comissao_saldo: s } = (await desempenho(req.user.id, [v.user_id], lerPeriodo({}))).lista[0];
  if (p.data.valor > s.saldo + 0.001) return recusa(res, 409, s.saldo > 0 ? `O saldo de comissão é R$ ${s.saldo.toFixed(2).replace('.', ',')}.` : 'Este vendedor não tem comissão a receber.');
  const { data, error } = await supabase.from('vendedor_comissao_pagamentos').insert({ operator_id: req.user.id, seller_id: v.user_id, valor: p.data.valor, forma: p.data.forma, nota: p.data.nota || null }).select('id, valor, forma, nota, created_at').single();
  if (error) throw error;
  await auditar(req, v.user_id, 'create', { comissao_paga: p.data.valor, forma: p.data.forma });
  if (u?.is_active) notifyUser({ userId: v.user_id, templateKey: 'vendedor_comissao', title: 'Comissão paga', body: `${req.user.full_name} registrou o pagamento de R$ ${p.data.valor.toFixed(2).replace('.', ',')} da sua comissão.`, onlyApps: ['operador'] });
  res.status(201).json({ ...data, valor: Number(data.valor) });
}));
router.delete('/vendedores/:id/comissoes/:pag', rota(async (req, res) => {
  const { v } = await umVendedor(req);
  if (!uuid(req.params.pag)) return recusa(res, 404, 'Pagamento não encontrado.');
  const { data, error } = await supabase.from('vendedor_comissao_pagamentos').update({ cancelado_em: new Date().toISOString() }).eq('id', req.params.pag).eq('operator_id', req.user.id).eq('seller_id', v.user_id).is('cancelado_em', null).select('id, valor').maybeSingle();
  if (error) throw error;
  if (!data) return recusa(res, 404, 'Pagamento não encontrado.');
  await auditar(req, v.user_id, 'cancel', { comissao_paga: Number(data.valor) });
  res.json({ ok: true });
}));

// ── Passar a reserva para outra pessoa ─────────────────────────────────────
router.post('/vendedores/reservas/:id', rota(async (req, res) => {
  const p = z.object({ vendedor_id: z.string().uuid().nullable() }).strict().safeParse(req.body || {});
  if (!p.success) return falhaZod(res, p);
  if (!uuid(req.params.id)) return recusa(res, 404, 'Reserva não encontrada.');
  const { data: b, error } = await supabase.from('bookings').select('id, booking_code, service_type, status_commercial, status_operational').eq('id', req.params.id).eq('operator_id', req.user.id).maybeSingle();
  if (error) throw error;
  if (!b || b.status_commercial === 'awaiting_acceptance') return recusa(res, 404, 'Aceite a reserva antes de passar para um vendedor.');
  if (b.status_operational === 'completed' || b.status_operational === 'cancelled' || ['cancelled', 'refunded', 'expired'].includes(b.status_commercial)) return recusa(res, 409, 'Reserva encerrada não muda de vendedor.');
  // Cooperativa: a troca é na fila. Sem ninguém escolhido, a fila chama o próximo.
  const vaga = await vagaPrincipal(req.user.id, b.id);
  if (vaga) {
    const { m } = await escalar(req.user.id, vaga.id, p.data.vendedor_id);
    await auditar(req, b.id, 'update', { reserva: b.booking_code, atende: p.data.vendedor_id || 'fila' });
    acordar(req.user.id);
    return res.json({ ok: true, vendedor: m ? { id: m.id, nome: m.nome, foto: m.foto || null } : null });
  }
  if (!p.data.vendedor_id) {
    await passarReserva(b, null);
    await auditar(req, b.id, 'update', { reserva: b.booking_code, atende: 'agencia' });
    return res.json({ ok: true, vendedor: null });
  }
  const { v, u } = await umVendedor({ user: req.user, params: { id: p.data.vendedor_id } });
  if (acessoDe(v, u) !== 'ativo') return recusa(res, 409, 'Ative este vendedor antes de passar a reserva.');
  await passarReserva(b, { id: v.user_id, operator_id: req.user.id, comissao_pct: v.comissao_pct });
  await auditar(req, b.id, 'update', { reserva: b.booking_code, atende: v.user_id });
  notifyUser({ userId: v.user_id, bookingId: b.id, templateKey: 'vendedor_reserva', title: 'Nova reserva para você', body: `A agência passou a reserva ${b.booking_code} para você atender.`, onlyApps: ['operador'] });
  return res.json({ ok: true, vendedor: { id: v.user_id, nome: u.full_name, foto: u.profile_photo_url || null } });
}));

export default router;
