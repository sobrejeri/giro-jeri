// PDV da agência — montado em /api/operator/pdv (já autenticado como operador).
//
//   GET   /catalogo                 serviços para vender (próprios + vitrine + catálogo)
//   GET   /movimentos?periodo&data&q  lista do período + resumo
//   POST  /vendas                   venda com itens
//   POST  /vendas-livres            venda sem item do catálogo
//   POST  /despesas                 saída
//   PATCH /movimentos/:id           { status: 'paid' | 'cancelled' } — receber/pagar ou cancelar
//   GET   /movimentos/:id/recibo    dados + texto do recibo para WhatsApp
//   GET   /caixa                    caixa aberto (com valor esperado) ou null
//   POST  /caixa/abrir              { opening_amount }
//   POST  /caixa/fechar             { counted_amount, notes }
//   GET   /caixas                   fechamentos anteriores
//   GET   /clientes?q               clientes com total comprado e a receber
//   POST  /clientes                 cria
//   GET   /clientes/:id             ficha: dados, totais e histórico de compras
//   PATCH /clientes/:id             corrige nome, WhatsApp e observações
//
// Sem a migração 20261222140000 responde 503 com aviso claro.
import { Router } from 'express';
import { z } from 'zod';
import { supabase } from '../supabase.js';
import { catalogoPronto } from '../services/catalogoAgencia.js';
import { foraDaLoja } from '../services/lojaPedidos.js';
import {
  vendaSchema, vendaLivreSchema, despesaSchema, clienteSchema, totalItens, codigoRecibo,
  periodo, resumo, esperadoNoCaixa, textoRecibo, textoOS, executoresDe, diaDoTurno, ultimoCorte, corteDoCaixa, repassesDe, precisaFecharAuto, NOTA_FECHAMENTO_AUTO,
  variantesTelefone, mesmaPessoa, resumoCliente, compraDaFicha,
} from '../lib/pdv.js';

const router = Router();
const semTabela = (e) => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /pdv_(movimentos|caixas|clientes)/.test(e.message || ''));
const AVISO = 'O PDV ainda não foi liberado no banco. Avise o administrador.';
const erroZod = (res, parsed) => res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos' });
const CAMPOS_CLIENTE = 'id, name, phone, notes, created_at';
const MSG_CAIXA = 'Abra o caixa para fazer lançamentos.';
// Pix, cartão e "a receber/a pagar" não passam pela gaveta: não exigem caixa.
export const precisaDeCaixa = (m) => m.payment_method === 'dinheiro' && m.status === 'paid';
const MOV_BASE = 'id, caixa_id, cliente_id, customer_name, customer_phone, kind, description, items, service_date, total, payment_method, status, code, created_at, paid_at';
// A coluna `detalhes` (OS, executor, repasse) vem da migração 20261223090000;
// sem ela, o PDV segue funcionando sem esses dados.
let temDetalhes = null, conferidoEm = 0;
async function cols() {
  if (temDetalhes === null || Date.now() - conferidoEm > 300_000) {
    const { error } = await supabase.from('pdv_movimentos').select('detalhes').limit(1);
    temDetalhes = !(error && (error.code === '42703' || /detalhes/.test(error.message || '')));
    conferidoEm = Date.now();
  }
  return temDetalhes ? MOV_BASE + ', detalhes' : MOV_BASE;
}

async function caixaAberto(opId) {
  const { data, error } = await supabase.from('pdv_caixas').select('*').eq('operator_id', opId).is('closed_at', null).maybeSingle();
  if (error) throw error;
  // Passou das 00:59 desde que abriu: fecha sozinho (fim do turno).
  if (precisaFecharAuto(data)) { await fecharCaixaAutomatico(data); return null; }
  return data;
}

// O banco devolve no máximo 1000 linhas por consulta: busca em páginas para os
// totais nunca saírem cortados.
async function todos(montar) {
  const linhas = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await montar().order('id').range(de, de + 999);
    if (error) throw error;
    linhas.push(...(data || []));
    if ((data || []).length < 1000) return linhas;
  }
}

// Lançamentos do caixa e o dinheiro esperado na gaveta. Erro de consulta sobe:
// fechar com valor errado seria pior do que não fechar.
async function contaDoCaixa(caixa) {
  const c = await cols();
  const base = () => supabase.from('pdv_movimentos').select(c).eq('operator_id', caixa.operator_id);
  const movs = await todos(() => base().eq('caixa_id', caixa.id));
  const comRepasse = temDetalhes ? await todos(() => base().contains('detalhes', { repasses_pagos: [{ caixa_id: caixa.id }] })) : [];
  return { movs, esperado: esperadoNoCaixa(caixa, movs, comRepasse) };
}

// Fecha um caixa esquecido aberto: horário = as 00:59 do turno em que foi usado,
// sem valor contado (ninguém contou a gaveta), com o esperado e uma nota.
export async function fecharCaixaAutomatico(caixa, agora = new Date()) {
  const { movs, esperado } = await contaDoCaixa(caixa);
  const { error } = await supabase.from('pdv_caixas').update({
    closed_at: corteDoCaixa(caixa, movs, agora).toISOString(), counted_amount: null,
    expected_amount: esperado, notes: NOTA_FECHAMENTO_AUTO,
  }).eq('id', caixa.id).is('closed_at', null);
  if (error) throw error;
}

// Varredura: fecha todos os caixas abertos antes do último corte das 00:59.
export async function fecharCaixasVencidos(agora = new Date()) {
  const { data, error } = await supabase.from('pdv_caixas').select('*').is('closed_at', null).lt('opened_at', ultimoCorte(agora).toISOString()).limit(500);
  if (error) { if (semTabela(error)) return 0; throw error; }
  let n = 0;
  // Um caixa com problema não impede os outros de fechar.
  for (const c of data || []) try { await fecharCaixaAutomatico(c, agora); n++; } catch (e) { console.error('[pdv] caixa não fechou:', c.id, e.message); }
  return n;
}

// Cliente da venda digitada à mão: acha pelo WhatsApp ou cadastra (com nome).
// É o que faz a compra aparecer na ficha. Nunca impede a venda.
async function clienteDaVenda(opId, { customer_name: nome, customer_phone: tel }) {
  const formas = variantesTelefone(tel);
  if (!formas.length) return null;
  try {
    const { data, error } = await supabase.from('pdv_clientes').select('id, name').eq('operator_id', opId).in('phone', formas).order('created_at').limit(50);
    if (error) throw error;
    const achado = (data || []).find(c => mesmaPessoa(c.name, nome));
    if (achado || !nome || nome.length < 2) return achado?.id || null;
    const { data: novo, error: eNovo } = await supabase.from('pdv_clientes').insert({ operator_id: opId, name: nome, phone: tel }).select('id, name, phone').single();
    if (eNovo) throw eNovo;
    await vincularVendas(opId, novo);
    return novo.id;
  } catch (e) { console.error('[pdv] venda sem vínculo com o cliente:', e.message); return null; }
}

// Vendas antigas com o mesmo WhatsApp (e nome) passam a contar na ficha.
async function vincularVendas(opId, cliente) {
  const formas = variantesTelefone(cliente.phone);
  if (!formas.length) return;
  const soltas = await todos(() => supabase.from('pdv_movimentos').select('id, customer_name').eq('operator_id', opId).is('cliente_id', null).neq('kind', 'despesa').in('customer_phone', formas));
  const ids = soltas.filter(m => mesmaPessoa(m.customer_name, cliente.name)).map(m => m.id);
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await supabase.from('pdv_movimentos').update({ cliente_id: cliente.id }).eq('operator_id', opId).is('cliente_id', null).in('id', ids.slice(i, i + 100));
    if (error) throw error;
  }
}

const registroRepasse = (r, forma, caixaId) => ({ indice: r.indice, valor: r.valor, forma, caixa_id: caixaId, em: new Date().toISOString() });

async function registrar(req, res, linha) {
  try {
    const caixa = await caixaAberto(req.user.id);
    // Dinheiro vivo só com o caixa aberto: é ele que confere a gaveta no fechamento.
    // Lançamento só com o caixa aberto (pedido do dono: o caixa organiza o dia).
    if (!caixa) return res.status(409).json({ error: MSG_CAIXA, code: 'caixa_fechado' });
    await cols(); if (linha.detalhes && !temDetalhes) delete linha.detalhes;
    if (linha.cliente_id) {
      const { data: c } = await supabase.from('pdv_clientes').select('id, name, phone').eq('id', linha.cliente_id).eq('operator_id', req.user.id).maybeSingle();
      if (!c) return res.status(400).json({ error: 'Cliente não encontrado' });
      linha.customer_name = linha.customer_name || c.name; linha.customer_phone = linha.customer_phone || c.phone;
    } else if (linha.kind !== 'despesa') linha.cliente_id = await clienteDaVenda(req.user.id, linha);
    // Repasse já pago no ato: guarda de qual caixa saiu (em dinheiro, desconta da gaveta).
    const pagos = repassesDe(linha).filter(r => r.pago);
    if (temDetalhes && pagos.length) linha.detalhes = { ...(linha.detalhes || {}), repasses_pagos: pagos.map(r => registroRepasse(r, r.forma || 'pix', caixa.id)) };
    const { data, error } = await supabase.from('pdv_movimentos').insert({
      ...linha, operator_id: req.user.id, caixa_id: caixa?.id || null, code: codigoRecibo(),
      paid_at: linha.status === 'paid' ? new Date().toISOString() : null,
    }).select(await cols()).single();
    if (semTabela(error)) return res.status(503).json({ error: AVISO });
    if (error) throw error;
    res.status(201).json(data);
  } catch (e) {
    if (semTabela(e)) return res.status(503).json({ error: AVISO });
    throw e;
  }
}

router.get('/catalogo', async (req, res, next) => {
  try {
    const itens = [];
    const { data: proprios, error: pErr } = await supabase.from('tours').select('id, name, cover_image_url, price_from_hint')
      .eq('owner_operator_id', req.user.id).neq('approval_status', 'archived');
    if (!pErr) for (const t of proprios || []) itens.push({ id: t.id, name: t.name, cover_image_url: t.cover_image_url, price: t.price_from_hint != null ? Number(t.price_from_hint) : null, origem: 'proprio' });
    const fora = new Set((await foraDaLoja(req.user.id))?.passeios);
    // Catálogo da Turiva com a categoria de cada passeio (carrosséis por categoria no PDV).
    const COLS = 'id, name, cover_image_url, shared_price_per_person, category_id';
    const { data: tours, error } = await supabase.from('tours').select(COLS).eq('is_active', true).is('owner_operator_id', null).order('display_order');
    const lista = error ? (await supabase.from('tours').select(COLS).eq('is_active', true).order('display_order')).data : tours;
    const catIds = [...new Set((lista || []).map(t => t.category_id).filter(Boolean))];
    const { data: cats } = catIds.length ? await supabase.from('categories').select('id, name, sort_order').in('id', catIds) : { data: [] };
    const cat = new Map((cats || []).map(c => [c.id, c]));
    for (const t of lista || []) {
      const c = cat.get(t.category_id);
      itens.push({ id: t.id, name: t.name, cover_image_url: t.cover_image_url, price: t.shared_price_per_person != null ? Number(t.shared_price_per_person) : null,
        origem: fora.has(t.id) ? 'turiva' : 'loja', categoria: c?.name || 'Outros passeios', categoria_ordem: c?.sort_order ?? 999 });
    }
    for (const i of itens) if (i.origem === 'proprio') Object.assign(i, { categoria: 'Meus serviços', categoria_ordem: -1 });
    const ordem = { proprio: 0, loja: 1, turiva: 2 };
    res.json(itens.sort((a, b) => (a.categoria_ordem - b.categoria_ordem) || ordem[a.origem] - ordem[b.origem]));
  } catch (err) { next(err); }
});

// Opções do lançamento: serviços que a agência executa (passeios e rotas ativos
// para ela + serviços próprios) e os veículos com que trabalha.
router.get('/opcoes', async (req, res, next) => {
  try {
    const { data: prefs } = await supabase.from('operator_service_preferences').select('entity_type, entity_id, is_active').eq('operator_id', req.user.id);
    const off = new Set((prefs || []).filter(p => p.is_active === false).map(p => p.entity_type + ':' + p.entity_id));
    const on = new Set((prefs || []).filter(p => p.is_active === true).map(p => p.entity_type + ':' + p.entity_id));
    const servicos = [];
    const { data: proprios } = await supabase.from('tours').select('id, name, price_from_hint').eq('owner_operator_id', req.user.id).neq('approval_status', 'archived');
    for (const t of proprios || []) servicos.push({ id: t.id, nome: t.name, preco: t.price_from_hint != null ? Number(t.price_from_hint) : null, grupo: 'Meus serviços' });
    let { data: tours, error: tErr } = await supabase.from('tours').select('id, name, shared_price_per_person').eq('is_active', true).is('owner_operator_id', null).order('display_order');
    if (tErr) ({ data: tours } = await supabase.from('tours').select('id, name, shared_price_per_person').eq('is_active', true).order('display_order'));
    for (const t of tours || []) if (!off.has('tour:' + t.id)) servicos.push({ id: t.id, nome: t.name, preco: t.shared_price_per_person != null ? Number(t.shared_price_per_person) : null, grupo: 'Passeios' });
    // Rotas e veículos: catálogo da Turiva + o que esta agência criou (nunca o de outra).
    const meu = (q) => (temCatalogo ? q.or(`owner_operator_id.is.null,owner_operator_id.eq.${req.user.id}`) : q);
    const temCatalogo = await catalogoPronto();
    const { data: rotas } = await meu(supabase.from('transfer_routes').select('*').eq('is_active', true));
    for (const r of (rotas || []).filter((x) => x.owner_operator_id)) servicos.push({ id: r.id, nome: `Transfer ${r.origin_name} → ${r.destination_name}`, preco: Number(r.default_price) || null, grupo: 'Meus serviços' });
    for (const r of (rotas || []).filter((x) => !x.owner_operator_id)) if (!off.has('transfer:' + r.id)) servicos.push({ id: r.id, nome: `Transfer ${r.origin_name} → ${r.destination_name}`, preco: r.default_price != null ? Number(r.default_price) : null, grupo: 'Transfers' });
    // is_transport (089): false = serviço opcional (ex.: guia), não veículo.
    let { data: veiculos, error: vErr } = await meu(supabase.from('vehicles').select('id, name, vehicle_type, seat_capacity, requires_opt_in, is_transport').eq('is_active', true)).order('display_order');
    if (vErr) ({ data: veiculos } = await meu(supabase.from('vehicles').select('id, name, vehicle_type, seat_capacity').eq('is_active', true)));
    const meus = (veiculos || []).filter(v => v.requires_opt_in ? on.has('vehicle:' + v.id) : !off.has('vehicle:' + v.id));
    res.json({
      servicos,
      veiculos: meus.filter(v => v.is_transport !== false).map(v => ({ id: v.id, nome: v.name, lugares: v.seat_capacity })),
      opcionais: meus.filter(v => v.is_transport === false).map(v => ({ id: v.id, nome: v.name })),
    });
  } catch (err) { next(err); }
});

const recentes = (a, b) => String(b.paid_at || b.created_at).localeCompare(String(a.paid_at || a.created_at));

router.get('/movimentos', async (req, res, next) => {
  try {
    // Lançamentos de um turno (caixa) específico.
    if (/^[0-9a-f-]{36}$/i.test(req.query.caixa_id || '')) {
      const c = await cols();
      const movs = await todos(() => supabase.from('pdv_movimentos').select(c).eq('operator_id', req.user.id).eq('caixa_id', req.query.caixa_id));
      return res.json({ available: true, movimentos: movs.sort(recentes), resumo: resumo(movs) });
    }
    const tipo = ['diario', 'semanal', 'mensal'].includes(req.query.periodo) ? req.query.periodo : 'diario';
    const hoje = diaDoTurno();
    const data = /^\d{4}-\d{2}-\d{2}$/.test(req.query.data || '') ? req.query.data : hoje;
    const { inicio, fim } = periodo(tipo, data);
    // O que foi pago conta no dia em que o dinheiro entrou/saiu (igual ao turno);
    // o pendente ou cancelado, no dia em que foi lançado.
    const c = await cols();
    const base = () => supabase.from('pdv_movimentos').select(c).eq('operator_id', req.user.id);
    const pagos = await todos(() => base().eq('status', 'paid').gte('paid_at', inicio).lt('paid_at', fim));
    const outros = await todos(() => base().neq('status', 'paid').gte('created_at', inicio).lt('created_at', fim));
    const movs = [...pagos, ...outros];
    // A receber/pagar de qualquer data também aparecem (não somem ao virar o dia).
    const pend = await todos(() => base().eq('status', 'pending').lt('created_at', inicio));
    // Repasses que ainda não foram pagos ao motorista, de qualquer data.
    const ativos = () => base().neq('status', 'cancelled');
    const comPendente = [
      ...await todos(() => ativos().contains('items', JSON.stringify([{ repasse: { pago: false } }]))),
      ...(temDetalhes ? await todos(() => ativos().contains('detalhes', { repasse: { pago: false } })) : []),
    ];
    const repassesPendentes = comPendente.sort(recentes).flatMap(m => repassesDe(m).filter(r => !r.pago).map(r => ({ ...r, movimento_id: m.id, code: m.code, criado_em: m.created_at, cliente_pagou: m.status === 'paid' })));
    const busca = String(req.query.q || '').trim().toLowerCase();
    const filtro = m => !busca || [m.customer_name, m.description, m.code, ...(m.items || []).map(i => i.name)].some(v => String(v || '').toLowerCase().includes(busca));
    const lista = [...movs, ...pend].filter(filtro).sort(recentes);
    res.json({ available: true, periodo: tipo, data, movimentos: lista, resumo: resumo(movs), pendentes_anteriores: pend.length, repasses_pendentes: repassesPendentes });
  } catch (err) {
    if (semTabela(err)) return res.json({ available: false, movimentos: [], resumo: resumo([]) });
    next(err);
  }
});

router.post('/vendas', async (req, res, next) => {
  const p = vendaSchema.safeParse(req.body || {}); if (!p.success) return erroZod(res, p);
  const { items, ...resto } = p.data;
  registrar(req, res, { ...resto, kind: 'venda', items, total: totalItens(items), description: items.map(i => `${i.qty}x ${i.name}`).join(', ').slice(0, 300) }).catch(next);
});
router.post('/vendas-livres', async (req, res, next) => {
  const p = vendaLivreSchema.safeParse(req.body || {}); if (!p.success) return erroZod(res, p);
  registrar(req, res, { ...p.data, kind: 'venda_livre' }).catch(next);
});
router.post('/despesas', async (req, res, next) => {
  const p = despesaSchema.safeParse(req.body || {}); if (!p.success) return erroZod(res, p);
  registrar(req, res, { ...p.data, kind: 'despesa' }).catch(next);
});

router.patch('/movimentos/:id', async (req, res, next) => {
  try {
    const p = z.object({ status: z.enum(['paid', 'cancelled']), payment_method: z.enum(['pix', 'cartao', 'dinheiro', 'outro']).optional() }).strict().safeParse(req.body || {});
    if (!p.success) return erroZod(res, p);
    const { data: atual, error } = await supabase.from('pdv_movimentos').select(await cols()).eq('id', req.params.id).eq('operator_id', req.user.id).maybeSingle();
    if (semTabela(error)) return res.status(503).json({ error: AVISO });
    if (error) throw error;
    if (!atual) return res.status(404).json({ error: 'Movimento não encontrado' });
    if (atual.status === 'cancelled') return res.status(409).json({ error: 'Este movimento já foi cancelado.' });
    if (p.data.status === 'paid' && atual.status !== 'pending') return res.status(409).json({ error: 'Este movimento já está pago.' });
    const mudancas = { status: p.data.status };
    if (p.data.status === 'paid') {
      mudancas.paid_at = new Date().toISOString();
      if (p.data.payment_method) mudancas.payment_method = p.data.payment_method;
      // Recebido agora: entra no caixa aberto de agora.
      // Sem caixa aberto não registra: o valor ficaria fora de todos os turnos.
      const caixa = await caixaAberto(req.user.id);
      if (!caixa) return res.status(409).json({ error: MSG_CAIXA, code: 'caixa_fechado' });
      mudancas.caixa_id = caixa.id;
    } else {
      // Turno fechado não muda mais: cancelar alteraria um caixa já conferido.
      const caixas = [atual.status === 'paid' ? atual.caixa_id : null, ...(atual.detalhes?.repasses_pagos || []).map(r => r.caixa_id)].filter(Boolean);
      if (caixas.length) {
        await caixaAberto(req.user.id); // fecha antes o que já venceu
        const { data: fechados, error: cErr } = await supabase.from('pdv_caixas').select('id').in('id', caixas).not('closed_at', 'is', null);
        if (cErr) throw cErr;
        if (fechados?.length) return res.status(409).json({ error: 'O turno deste lançamento já foi fechado e não pode mudar. Se devolveu o dinheiro, registre uma despesa de devolução no turno atual.', code: 'turno_fechado' });
      }
    }
    const { data, error: upErr } = await supabase.from('pdv_movimentos').update(mudancas).eq('id', atual.id).eq('operator_id', req.user.id).select(await cols()).single();
    if (upErr) throw upErr;
    res.json(data);
  } catch (err) { next(err); }
});

// Paga ao motorista/executor um repasse que ficou pendente. Em dinheiro, sai da
// gaveta do caixa aberto agora, mesmo que a venda seja de outro turno.
router.post('/movimentos/:id/repasse-pago', async (req, res, next) => {
  try {
    const p = z.object({ indice: z.number().int().min(0).nullable(), forma: z.enum(['pix', 'dinheiro']) }).strict().safeParse(req.body || {});
    if (!p.success) return erroZod(res, p);
    const caixa = await caixaAberto(req.user.id);
    if (!caixa) return res.status(409).json({ error: MSG_CAIXA, code: 'caixa_fechado' });
    const { data: m, error } = await supabase.from('pdv_movimentos').select(await cols()).eq('id', req.params.id).eq('operator_id', req.user.id).maybeSingle();
    if (error) throw error;
    if (!temDetalhes) return res.status(503).json({ error: AVISO });
    const r = m && m.status !== 'cancelled' && repassesDe(m).find(x => x.indice === p.data.indice);
    if (!r) return res.status(404).json({ error: 'Repasse não encontrado' });
    if (r.pago) return res.status(409).json({ error: 'Este repasse já está pago.' });
    const feito = { pago: true, forma: p.data.forma };
    const detalhes = { ...(m.detalhes || {}), repasses_pagos: [...(m.detalhes?.repasses_pagos || []), registroRepasse(r, p.data.forma, caixa.id)] };
    if (r.indice === null) detalhes.repasse = { ...detalhes.repasse, ...feito };
    const items = r.indice === null ? m.items : m.items.map((i, k) => k === r.indice ? { ...i, repasse: { ...i.repasse, ...feito } } : i);
    const { data, error: upErr } = await supabase.from('pdv_movimentos').update({ items, detalhes }).eq('id', m.id).eq('operator_id', req.user.id).select(await cols()).single();
    if (upErr) throw upErr;
    res.json(data);
  } catch (err) {
    if (semTabela(err)) return res.status(503).json({ error: AVISO });
    next(err);
  }
});

router.get('/movimentos/:id/recibo', async (req, res, next) => {
  try {
    const { data, error } = await supabase.from('pdv_movimentos').select(await cols()).eq('id', req.params.id).eq('operator_id', req.user.id).maybeSingle();
    if (semTabela(error)) return res.status(503).json({ error: AVISO });
    if (error) throw error;
    if (!data || data.kind === 'despesa') return res.status(404).json({ error: 'Recibo não encontrado' });
    const ag = req.user.full_name || 'Agência';
    const execs = executoresDe(data).map(({ nome, telefone, indices }) => ({ nome, telefone, texto: textoOS(data, ag, 'executor', indices) }));
    res.json({ movimento: data, repasses: repassesDe(data), texto: textoRecibo(data, ag), os_executor: textoOS(data, ag, 'executor'), os_cliente: textoOS(data, ag, 'cliente'), os_impressa: textoOS(data, ag, 'impressa'), executores: execs });
  } catch (err) { next(err); }
});

router.get('/caixa', async (req, res, next) => {
  try {
    const caixa = await caixaAberto(req.user.id);
    if (!caixa) return res.json({ available: true, caixa: null });
    const { movs, esperado } = await contaDoCaixa(caixa);
    res.json({ available: true, caixa: { ...caixa, expected_amount: esperado, lancamentos: movs.length, resumo: resumo(movs) } });
  } catch (err) {
    if (semTabela(err)) return res.json({ available: false, caixa: null });
    next(err);
  }
});

router.post('/caixa/abrir', async (req, res, next) => {
  try {
    const p = z.object({ opening_amount: z.coerce.number().min(0).max(1_000_000) }).strict().safeParse(req.body || {});
    if (!p.success) return erroZod(res, p);
    await caixaAberto(req.user.id); // fecha o de ontem, se ficou aberto, antes de abrir o novo
    const { data, error } = await supabase.from('pdv_caixas').insert({ operator_id: req.user.id, opening_amount: Math.round(p.data.opening_amount * 100) / 100 }).select('*').single();
    if (semTabela(error)) return res.status(503).json({ error: AVISO });
    if (error?.code === '23505') return res.status(409).json({ error: 'Já existe um caixa aberto.' });
    if (error) throw error;
    res.status(201).json({ ...data, expected_amount: Number(data.opening_amount) });
  } catch (err) {
    if (semTabela(err)) return res.status(503).json({ error: AVISO });
    next(err);
  }
});

router.post('/caixa/fechar', async (req, res, next) => {
  try {
    const p = z.object({ counted_amount: z.coerce.number().min(0).max(1_000_000), notes: z.string().trim().max(500).optional() }).strict().safeParse(req.body || {});
    if (!p.success) return erroZod(res, p);
    const caixa = await caixaAberto(req.user.id);
    if (!caixa) return res.status(409).json({ error: 'Nenhum caixa aberto. Se passou das 00:59, ele fechou sozinho: informe a contagem em Extrato › Turnos.' });
    const { movs, esperado } = await contaDoCaixa(caixa);
    const { data, error } = await supabase.from('pdv_caixas').update({
      closed_at: new Date().toISOString(), counted_amount: Math.round(p.data.counted_amount * 100) / 100,
      expected_amount: esperado, notes: p.data.notes || null,
    }).eq('id', caixa.id).is('closed_at', null).select('*').single();
    if (error) throw error;
    res.json({ ...data, resumo: resumo(movs) });
  } catch (err) {
    if (semTabela(err)) return res.status(503).json({ error: AVISO });
    next(err);
  }
});

router.get('/caixas', async (req, res, next) => {
  try {
    await caixaAberto(req.user.id); // fecha o vencido (00:59) antes de listar
    const { data, error } = await supabase.from('pdv_caixas').select('*').eq('operator_id', req.user.id).not('closed_at', 'is', null).order('closed_at', { ascending: false }).limit(60);
    if (semTabela(error)) return res.json([]);
    if (error) throw error;
    // Relatório de turnos: o resumo de cada caixa (vendas por forma, gastos,
    // repasses, líquido) e se fechou sozinho às 00:59.
    const ids = (data || []).map(c => c.id);
    const c = await cols();
    const movs = ids.length ? await todos(() => supabase.from('pdv_movimentos').select(c).eq('operator_id', req.user.id).in('caixa_id', ids)) : [];
    const por = new Map(); for (const m of movs) { if (!por.has(m.caixa_id)) por.set(m.caixa_id, []); por.get(m.caixa_id).push(m); }
    res.json((data || []).map(c => ({ ...c, automatico: String(c.notes || '').startsWith(NOTA_FECHAMENTO_AUTO), lancamentos: (por.get(c.id) || []).length, resumo: resumo(por.get(c.id) || []) })));
  } catch (err) {
    if (semTabela(err)) return res.json([]);
    next(err);
  }
});

// Contagem da gaveta feita depois, para o caixa que fechou sozinho.
router.post('/caixas/:id/contagem', async (req, res, next) => {
  try {
    const p = z.object({ counted_amount: z.coerce.number().min(0).max(1_000_000) }).strict().safeParse(req.body || {});
    if (!p.success) return erroZod(res, p);
    const { data, error } = await supabase.from('pdv_caixas').update({ counted_amount: Math.round(p.data.counted_amount * 100) / 100 })
      .eq('id', req.params.id).eq('operator_id', req.user.id).not('closed_at', 'is', null).is('counted_amount', null).select('*').maybeSingle();
    if (semTabela(error)) return res.status(503).json({ error: AVISO });
    if (error) throw error;
    if (!data) return res.status(409).json({ error: 'Este turno já tem contagem ou não foi encontrado.' });
    res.json(data);
  } catch (err) { next(err); }
});

router.get('/clientes', async (req, res, next) => {
  try {
    let q = supabase.from('pdv_clientes').select(CAMPOS_CLIENTE).eq('operator_id', req.user.id).order('name').limit(500);
    const busca = String(req.query.q || '').trim().slice(0, 80);
    if (busca) {
      const nome = busca.replace(/[%,()*]/g, ''), digitos = busca.replace(/\D/g, '');
      q = digitos.length >= 3 ? q.or(`name.ilike.%${nome}%,phone.ilike.%${digitos}%`) : q.ilike('name', `%${nome}%`);
    }
    const { data, error } = await q;
    if (semTabela(error)) return res.json({ available: false, clientes: [], total_a_receber: 0 });
    if (error) throw error;
    // Em blocos: muitos clientes numa consulta só estouram o tamanho do endereço.
    const ids = (data || []).map(c => c.id), blocos = [];
    for (let i = 0; i < ids.length; i += 100) blocos.push(ids.slice(i, i + 100));
    const movs = (await Promise.all(blocos.map(b => todos(() => supabase.from('pdv_movimentos').select('id, cliente_id, total, status, kind, created_at').eq('operator_id', req.user.id).in('cliente_id', b).neq('kind', 'despesa'))))).flat();
    const por = new Map(); for (const m of movs) { if (!por.has(m.cliente_id)) por.set(m.cliente_id, []); por.get(m.cliente_id).push(m); }
    const clientes = (data || []).map(c => ({ ...c, ...resumoCliente(por.get(c.id) || []) }));
    res.json({ available: true, clientes, total_a_receber: Math.round(clientes.reduce((s, c) => s + c.a_receber, 0) * 100) / 100 });
  } catch (err) { next(err); }
});

router.post('/clientes', async (req, res, next) => {
  try {
    const p = clienteSchema.safeParse(req.body || {}); if (!p.success) return erroZod(res, p);
    const { data, error } = await supabase.from('pdv_clientes').insert({ ...p.data, operator_id: req.user.id }).select(CAMPOS_CLIENTE).single();
    if (semTabela(error)) return res.status(503).json({ error: AVISO });
    if (error) throw error;
    // Já cadastrado: se o vínculo falhar, a próxima edição tenta de novo.
    await vincularVendas(req.user.id, data).catch(e => console.error('[pdv] vendas antigas não vinculadas:', e.message));
    res.status(201).json({ ...data, comprado: 0, a_receber: 0, compras: 0 });
  } catch (err) { next(err); }
});

const NAO_ACHOU = 'Cliente não encontrado';
const ehId = (v) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);

async function ficha(opId, cliente) {
  const c = await cols();
  const movs = (await todos(() => supabase.from('pdv_movimentos').select(c).eq('operator_id', opId).eq('cliente_id', cliente.id).neq('kind', 'despesa')))
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return { cliente, resumo: resumoCliente(movs), cpf: movs.find(m => m.status !== 'cancelled' && m.detalhes?.cliente_cpf)?.detalhes.cliente_cpf || null, compras: movs.map(compraDaFicha) };
}

router.get('/clientes/:id', async (req, res, next) => {
  try {
    if (!ehId(req.params.id)) return res.status(404).json({ error: NAO_ACHOU });
    const { data, error } = await supabase.from('pdv_clientes').select(CAMPOS_CLIENTE).eq('id', req.params.id).eq('operator_id', req.user.id).maybeSingle();
    if (semTabela(error)) return res.status(503).json({ error: AVISO });
    if (error) throw error;
    if (!data) return res.status(404).json({ error: NAO_ACHOU });
    res.json(await ficha(req.user.id, data));
  } catch (err) { next(err); }
});

router.patch('/clientes/:id', async (req, res, next) => {
  try {
    if (!ehId(req.params.id)) return res.status(404).json({ error: NAO_ACHOU });
    const p = clienteSchema.safeParse(req.body || {}); if (!p.success) return erroZod(res, p);
    const { data, error } = await supabase.from('pdv_clientes').update({ ...p.data, updated_at: new Date().toISOString() }).eq('id', req.params.id).eq('operator_id', req.user.id).select(CAMPOS_CLIENTE).maybeSingle();
    if (semTabela(error)) return res.status(503).json({ error: AVISO });
    if (error) throw error;
    if (!data) return res.status(404).json({ error: NAO_ACHOU });
    await vincularVendas(req.user.id, data);
    // Recibo, OS e extrato usam o nome e o WhatsApp corrigidos. Valores não mudam.
    const { error: eMov } = await supabase.from('pdv_movimentos').update({ customer_name: data.name, customer_phone: data.phone }).eq('operator_id', req.user.id).eq('cliente_id', data.id);
    if (eMov) throw eMov;
    res.json(await ficha(req.user.id, data));
  } catch (err) { next(err); }
});

export default router;

