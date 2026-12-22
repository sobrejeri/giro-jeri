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
//
// Sem a migração 20261222140000 responde 503 com aviso claro.
import { Router } from 'express';
import { z } from 'zod';
import { supabase } from '../supabase.js';
import { lerLoja } from '../lib/lojaAgencia.js';
import {
  vendaSchema, vendaLivreSchema, despesaSchema, clienteSchema, totalItens, codigoRecibo,
  periodo, resumo, esperadoNoCaixa, textoRecibo, textoOS, executoresDe,
} from '../lib/pdv.js';

const router = Router();
const semTabela = (e) => !!e && (e.code === '42P01' || e.code === 'PGRST205' || /pdv_(movimentos|caixas|clientes)/.test(e.message || ''));
const AVISO = 'O PDV ainda não foi liberado no banco. Avise o administrador.';
const erroZod = (res, parsed) => res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos' });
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
  return data;
}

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
    }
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
    const { data: u } = await supabase.from('users').select('store_settings').eq('id', req.user.id).maybeSingle();
    const vitrine = lerLoja(u?.store_settings).tour_ids || [];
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
        origem: vitrine.includes(t.id) ? 'loja' : 'turiva', categoria: c?.name || 'Outros passeios', categoria_ordem: c?.sort_order ?? 999 });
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
    const { data: rotas } = await supabase.from('transfer_routes').select('id, origin_name, destination_name, default_price').eq('is_active', true);
    for (const r of rotas || []) if (!off.has('transfer:' + r.id)) servicos.push({ id: r.id, nome: `Transfer ${r.origin_name} → ${r.destination_name}`, preco: r.default_price != null ? Number(r.default_price) : null, grupo: 'Transfers' });
    // is_transport (089): false = serviço opcional (ex.: guia), não veículo.
    let { data: veiculos, error: vErr } = await supabase.from('vehicles').select('id, name, vehicle_type, seat_capacity, requires_opt_in, is_transport').eq('is_active', true).order('display_order');
    if (vErr) ({ data: veiculos } = await supabase.from('vehicles').select('id, name, vehicle_type, seat_capacity').eq('is_active', true));
    const meus = (veiculos || []).filter(v => v.requires_opt_in ? on.has('vehicle:' + v.id) : !off.has('vehicle:' + v.id));
    res.json({
      servicos,
      veiculos: meus.filter(v => v.is_transport !== false).map(v => ({ id: v.id, nome: v.name, lugares: v.seat_capacity })),
      opcionais: meus.filter(v => v.is_transport === false).map(v => ({ id: v.id, nome: v.name })),
    });
  } catch (err) { next(err); }
});

router.get('/movimentos', async (req, res, next) => {
  try {
    const tipo = ['diario', 'semanal', 'mensal'].includes(req.query.periodo) ? req.query.periodo : 'diario';
    const hoje = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
    const data = /^\d{4}-\d{2}-\d{2}$/.test(req.query.data || '') ? req.query.data : hoje;
    const { inicio, fim } = periodo(tipo, data);
    const { data: movs, error } = await supabase.from('pdv_movimentos').select(await cols()).eq('operator_id', req.user.id)
      .gte('created_at', inicio).lt('created_at', fim).order('created_at', { ascending: false }).limit(1000);
    if (semTabela(error)) return res.json({ available: false, movimentos: [], resumo: resumo([]) });
    if (error) throw error;
    // A receber/pagar de qualquer data também aparecem (não somem ao virar o dia).
    const { data: pend } = await supabase.from('pdv_movimentos').select(await cols()).eq('operator_id', req.user.id).eq('status', 'pending').lt('created_at', inicio).limit(500);
    const busca = String(req.query.q || '').trim().toLowerCase();
    const filtro = m => !busca || [m.customer_name, m.description, m.code, ...(m.items || []).map(i => i.name)].some(v => String(v || '').toLowerCase().includes(busca));
    const lista = [...(movs || []), ...(pend || [])].filter(filtro);
    res.json({ available: true, periodo: tipo, data, movimentos: lista, resumo: resumo(movs || []), pendentes_anteriores: (pend || []).length });
  } catch (err) { next(err); }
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
      const caixa = await caixaAberto(req.user.id); mudancas.caixa_id = caixa?.id || null;
      if (precisaDeCaixa({ payment_method: mudancas.payment_method || atual.payment_method, status: 'paid' }) && !caixa) return res.status(409).json({ error: MSG_CAIXA, code: 'caixa_fechado' });
    }
    const { data, error: upErr } = await supabase.from('pdv_movimentos').update(mudancas).eq('id', atual.id).eq('operator_id', req.user.id).select(await cols()).single();
    if (upErr) throw upErr;
    res.json(data);
  } catch (err) { next(err); }
});

router.get('/movimentos/:id/recibo', async (req, res, next) => {
  try {
    const { data, error } = await supabase.from('pdv_movimentos').select(await cols()).eq('id', req.params.id).eq('operator_id', req.user.id).maybeSingle();
    if (semTabela(error)) return res.status(503).json({ error: AVISO });
    if (error) throw error;
    if (!data || data.kind === 'despesa') return res.status(404).json({ error: 'Recibo não encontrado' });
    const ag = req.user.full_name || 'Agência';
    const execs = executoresDe(data).map(({ nome, telefone, indices }) => ({ nome, telefone, texto: textoOS(data, ag, 'executor', indices) }));
    res.json({ movimento: data, texto: textoRecibo(data, ag), os_executor: textoOS(data, ag, 'executor'), os_cliente: textoOS(data, ag, 'cliente'), os_impressa: textoOS(data, ag, 'impressa'), executores: execs });
  } catch (err) { next(err); }
});

router.get('/caixa', async (req, res, next) => {
  try {
    const caixa = await caixaAberto(req.user.id);
    if (!caixa) return res.json({ available: true, caixa: null });
    const { data: movs } = await supabase.from('pdv_movimentos').select('caixa_id, kind, total, payment_method, status').eq('caixa_id', caixa.id).eq('operator_id', req.user.id);
    res.json({ available: true, caixa: { ...caixa, expected_amount: esperadoNoCaixa(caixa, movs || []), resumo: resumo(movs || []) } });
  } catch (err) {
    if (semTabela(err)) return res.json({ available: false, caixa: null });
    next(err);
  }
});

router.post('/caixa/abrir', async (req, res, next) => {
  try {
    const p = z.object({ opening_amount: z.coerce.number().min(0).max(1_000_000) }).strict().safeParse(req.body || {});
    if (!p.success) return erroZod(res, p);
    const { data, error } = await supabase.from('pdv_caixas').insert({ operator_id: req.user.id, opening_amount: Math.round(p.data.opening_amount * 100) / 100 }).select('*').single();
    if (semTabela(error)) return res.status(503).json({ error: AVISO });
    if (error?.code === '23505') return res.status(409).json({ error: 'Já existe um caixa aberto.' });
    if (error) throw error;
    res.status(201).json({ ...data, expected_amount: Number(data.opening_amount) });
  } catch (err) { next(err); }
});

router.post('/caixa/fechar', async (req, res, next) => {
  try {
    const p = z.object({ counted_amount: z.coerce.number().min(0).max(1_000_000), notes: z.string().trim().max(500).optional() }).strict().safeParse(req.body || {});
    if (!p.success) return erroZod(res, p);
    const caixa = await caixaAberto(req.user.id);
    if (!caixa) return res.status(409).json({ error: 'Nenhum caixa aberto.' });
    const { data: movs } = await supabase.from('pdv_movimentos').select('caixa_id, kind, total, payment_method, status').eq('caixa_id', caixa.id).eq('operator_id', req.user.id);
    const { data, error } = await supabase.from('pdv_caixas').update({
      closed_at: new Date().toISOString(), counted_amount: Math.round(p.data.counted_amount * 100) / 100,
      expected_amount: esperadoNoCaixa(caixa, movs || []), notes: p.data.notes || null,
    }).eq('id', caixa.id).is('closed_at', null).select('*').single();
    if (error) throw error;
    res.json({ ...data, resumo: resumo(movs || []) });
  } catch (err) {
    if (semTabela(err)) return res.status(503).json({ error: AVISO });
    next(err);
  }
});

router.get('/caixas', async (req, res, next) => {
  try {
    const { data, error } = await supabase.from('pdv_caixas').select('*').eq('operator_id', req.user.id).not('closed_at', 'is', null).order('closed_at', { ascending: false }).limit(60);
    if (semTabela(error)) return res.json([]);
    if (error) throw error;
    res.json(data || []);
  } catch (err) { next(err); }
});

router.get('/clientes', async (req, res, next) => {
  try {
    let q = supabase.from('pdv_clientes').select('id, name, phone, notes, created_at').eq('operator_id', req.user.id).order('name').limit(500);
    const busca = String(req.query.q || '').trim().slice(0, 80);
    if (busca) {
      const nome = busca.replace(/[%,()*]/g, ''), digitos = busca.replace(/\D/g, '');
      q = digitos.length >= 3 ? q.or(`name.ilike.%${nome}%,phone.ilike.%${digitos}%`) : q.ilike('name', `%${nome}%`);
    }
    const { data, error } = await q;
    if (semTabela(error)) return res.json({ available: false, clientes: [], total_a_receber: 0 });
    if (error) throw error;
    const ids = (data || []).map(c => c.id);
    const { data: movs } = ids.length ? await supabase.from('pdv_movimentos').select('cliente_id, total, status, kind').eq('operator_id', req.user.id).in('cliente_id', ids).neq('kind', 'despesa') : { data: [] };
    const soma = new Map();
    for (const m of movs || []) {
      if (m.status === 'cancelled') continue;
      const s = soma.get(m.cliente_id) || { comprado: 0, a_receber: 0, compras: 0 };
      if (m.status === 'pending') s.a_receber += Number(m.total); else s.comprado += Number(m.total);
      s.compras += 1; soma.set(m.cliente_id, s);
    }
    const clientes = (data || []).map(c => ({ ...c, ...(soma.get(c.id) || { comprado: 0, a_receber: 0, compras: 0 }) }));
    res.json({ available: true, clientes, total_a_receber: Math.round(clientes.reduce((s, c) => s + c.a_receber, 0) * 100) / 100 });
  } catch (err) { next(err); }
});

router.post('/clientes', async (req, res, next) => {
  try {
    const p = clienteSchema.safeParse(req.body || {}); if (!p.success) return erroZod(res, p);
    const { data, error } = await supabase.from('pdv_clientes').insert({ ...p.data, operator_id: req.user.id }).select('id, name, phone, notes, created_at').single();
    if (semTabela(error)) return res.status(503).json({ error: AVISO });
    if (error) throw error;
    res.status(201).json({ ...data, comprado: 0, a_receber: 0, compras: 0 });
  } catch (err) { next(err); }
});

export default router;

