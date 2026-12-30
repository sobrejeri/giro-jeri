// Mensalidade da agência.
//   Agência (/api/operator/mensalidade): situação, como pagar e "já paguei".
//   Admin   (/api/admin/mensalidades): iniciar, registrar pagamento, dar prazo.
// Dois jeitos de pagar: Pix automático (libera sozinho) ou a chave Pix, em que
// o admin confere e registra.
import { Router } from 'express';
import { z } from 'zod';
import { supabase } from '../supabase.js';
import { lerLoja } from '../lib/lojaAgencia.js';
import { ANO, PACOTES, PERIODOS, descontoAnual, precoAnual, precoDoPacote, situacao, hojeFortaleza, somarDias, vencimentoAoPagar, vendaEmAberto } from '../lib/mensalidade.js';
import { lerMensalidade, esquecer, planosProntos, semTabela } from '../services/mensalidade.js';
import { comissaoDaTuriva } from '../services/comissaoTuriva.js';
import { sinalLiberado } from '../services/lojaPedidos.js';
import { sinalLivre, sinalPadraoDe } from '../services/sinal.js';
import { gerarCobranca, statusCobranca, pixDisponivel } from '../services/mensalidadePix.js';
import { notifyAdmins, notifyUser } from '../services/notify.js';

const AJUSTES = { mensalidade_pix_chave: 'pix_chave', mensalidade_pix_nome: 'pix_nome', mensalidade_valor_padrao: 'valor_padrao', mensalidade_pix_automatico: 'pix_automatico',
  mensalidade_valor_essencial: 'valor_essencial', mensalidade_valor_completo: 'valor_completo',
  mensalidade_desconto_anual: 'desconto_anual', cadastro_dias_gratis: 'dias_gratis' };
async function ajustes(extra = []) {
  const { data } = await supabase.from('system_settings').select('setting_key, setting_value').in('setting_key', [...Object.keys(AJUSTES), ...extra]);
  return Object.fromEntries((data || []).map((s) => [AJUSTES[s.setting_key] || s.setting_key, s.setting_value || null]));
}
const uuid = z.string().uuid();
const pacoteSchema = z.enum(Object.keys(PACOTES));
const periodoSchema = z.enum(Object.keys(PERIODOS)).default('mensal');
const PLANOS_INDISPONIVEIS = { error: 'Os planos ainda não foram liberados no banco. Rode o comando no Supabase.' };
const INDISPONIVEL = { error: 'A mensalidade ainda não foi liberada no banco. Rode o comando no Supabase.' };

// Se a contagem falhar, conta como "tem": é melhor deixar a agência conferir do
// que esconder um serviço de um cliente.
async function servicosEmAberto(id) {
  const [r, v] = await Promise.all([
    supabase.from('bookings').select('service_type', { count: 'exact' }).eq('operator_id', id)
      .in('status_operational', ['assigned', 'awaiting_dispatch', 'confirmed', 'en_route', 'in_progress']),
    supabase.from('pdv_movimentos').select('*').eq('operator_id', id).neq('status', 'cancelled').neq('kind', 'despesa')
      .order('created_at', { ascending: false }).limit(1000),
  ]);
  if (r.error) console.error('[mensalidade] contagem de reservas falhou:', r.error.message);
  return { reservas: r.error ? 1 : r.count || 0, alugueis: (r.data || []).filter((b) => b.service_type === 'rental').length, vendas: (v.data || []).filter((m) => vendaEmAberto(m)).length };
}

export const operatorMensalidade = Router();

operatorMensalidade.get('/mensalidade', async (req, res, next) => {
  try {
    if (req.user.user_type !== 'operator') return res.json({ controlada: false, bloqueada: false });
    let linha;
    try { linha = await lerMensalidade(req.user.id); } catch (e) { if (semTabela(e)) return res.json({ controlada: false, bloqueada: false }); throw e; }
    const s = situacao(linha);
    // Vendedor só precisa saber se a agência está bloqueada e o que o plano libera.
    if (req.vendedor) return res.json({ vendedor: true, controlada: s.controlada, bloqueada: s.bloqueada, pacote: s.pacote || null });
    const a = await ajustes(['whatsapp_support_number']);
    // Sem cobrança: só o contato, para quem quiser a loja personalizada.
    if (!s.controlada) return res.json({ ...s, whatsapp: a.whatsapp_support_number || null });
    const { data: pagos } = await supabase.from('agencia_mensalidade_pagamentos').select('id, valor, dias, created_at')
      .eq('operator_id', req.user.id).is('cancelado_em', null).order('created_at', { ascending: false }).limit(6);
    // Vencida, o que já foi assumido precisa ser concluído: quantos faltam.
    const abertos = s.bloqueada ? await servicosEmAberto(req.user.id) : null;
    const valor = precoDoPacote(linha, a, s.pacote);
    // Os planos que a agência pode escolher ao pagar, já com a data de cada um.
    const desconto = descontoAnual(a), anual = (p) => { const v = precoAnual(p.valor, desconto); return v ? { anual: { valor: v, ...vencimentoAoPagar(linha, p.id, v, pagos?.[0], undefined, ANO) } } : {}; };
    const pacotes = s.plano === 'cortesia' || !(await planosProntos()) ? [] : Object.keys(PACOTES)
      .map((id) => ({ id, nome: PACOTES[id], valor: precoDoPacote(linha, a, id) }))
      .filter((p) => p.valor).map((p) => ({ ...p, ...vencimentoAoPagar(linha, p.id, p.valor, pagos?.[0]), ...anual(p) }));
    res.json({ ...s, valor, pacote_nome: PACOTES[s.pacote] || null, pacotes, comissao: await comissaoDaTuriva(req.user.id), escolhe_sinal: await sinalLiberado(), ...(await sinalLivre() ? { sinal_padrao: await sinalPadraoDe(req.user.id) } : {}), desconto_anual: desconto, pix: a.pix_chave ? { chave: a.pix_chave, nome: a.pix_nome } : null, pix_automatico: s.plano !== 'cortesia' && a.pix_automatico === 'true' && pixDisponivel() && !!(valor || pacotes.length), whatsapp: a.whatsapp_support_number || null, abertos, pagamentos: pagos || [] });
  } catch (err) { next(err); }
});

// Pix automático: gera o código e confere se caiu.
operatorMensalidade.post('/mensalidade/pix', async (req, res, next) => {
  try {
    if (req.user.user_type !== 'operator') return res.status(403).json({ error: 'Só a agência paga a mensalidade.' });
    const linha = await lerMensalidade(req.user.id), a = await ajustes();
    const pedido = pacoteSchema.nullish().safeParse(req.body?.pacote);
    const periodo = periodoSchema.safeParse(req.body?.periodo);
    if (!pedido.success || !periodo.success) return res.status(400).json({ error: 'Plano inválido' });
    if (pedido.data && !(await planosProntos())) return res.status(503).json(PLANOS_INDISPONIVEIS);
    const pacote = pedido.data || linha?.pacote || null, porMes = precoDoPacote(linha, a, pacote);
    // Por ano, só com plano escolhido.
    const porAno = periodo.data === 'anual', valor = porAno ? pacote && precoAnual(porMes, descontoAnual(a)) : porMes;
    if (!linha || linha.plano === 'cortesia' || !porMes) return res.status(409).json({ error: 'Sua agência não tem mensalidade para pagar.' });
    if (!valor) return res.status(409).json({ error: 'O pagamento por ano não está disponível. Atualize a tela.' });
    if (a.pix_automatico !== 'true' || !pixDisponivel()) return res.status(409).json({ error: 'O Pix automático está desligado. Use a chave Pix.' });
    res.json(await gerarCobranca({ user: req.user, valor, pacote, dias: PERIODOS[periodo.data] }));
  } catch (err) { next(semTabela(err) ? Object.assign(new Error('O Pix automático ainda não foi liberado. Use a chave Pix.'), { status: 503, cliente: true }) : err); }
});
operatorMensalidade.get('/mensalidade/pix/:id', async (req, res, next) => {
  try {
    if (!uuid.safeParse(req.params.id).success) return res.status(400).json({ error: 'Cobrança inválida' });
    const status = await statusCobranca(req.params.id, req.user.id);
    if (!status) return res.status(404).json({ error: 'Cobrança não encontrada' });
    res.json({ status });
  } catch (err) { next(err); }
});

operatorMensalidade.post('/mensalidade/ja-paguei', async (req, res, next) => {
  try {
    if (req.user.user_type !== 'operator') return res.status(403).json({ error: 'Só a agência avisa o pagamento.' });
    // Um aviso a cada 6 horas: tocar de novo não enche o celular do admin.
    const agora = new Date().toISOString(), limite = new Date(Date.now() - 6 * 3600e3).toISOString();
    const pacote = pacoteSchema.safeParse(req.body?.pacote).data, periodo = periodoSchema.safeParse(req.body?.periodo).data || 'mensal', planos = await planosProntos();
    const { data, error } = await supabase.from('agencia_mensalidades').update({ avisou_pagamento_em: agora, ...(planos ? { pacote_pedido: pacote || null } : {}) })
      .eq('operator_id', req.user.id).or(`avisou_pagamento_em.is.null,avisou_pagamento_em.lt."${limite}"${planos && pacote ? `,pacote_pedido.is.null,pacote_pedido.neq.${pacote}` : ''}`).select('operator_id');
    if (error) throw error;
    // O período fica na auditoria: é de lá que o admin já abre o registro certo.
    if (data?.length) await anotar(req, req.user.id, 'mensalidade_avisou', { pacote: pacote || null, periodo });
    if (data?.length) notifyAdmins({ title: 'Mensalidade: agência avisou que pagou', body: `${req.user.full_name} informou o pagamento${pacote ? ` do plano ${PACOTES[pacote]}` : ''}${periodo === 'anual' ? ' por 1 ano' : ''}. Confira e registre em Mensalidade e lojas.` });
    res.json({ ok: true, avisou_pagamento_em: agora });
  } catch (err) { next(err); }
});

export const adminMensalidades = Router();
const dinheiro = z.number().positive().max(99999).refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Valor com mais de duas casas');
const inicioSchema = z.object({ plano: z.enum(['teste', 'mensal', 'cortesia']), dias: z.number().int().min(1).max(366).optional(), valor: dinheiro.nullable().optional(), pacote: pacoteSchema.nullable().optional() }).strict()
  .refine((d) => d.plano === 'cortesia' || d.dias, 'Informe os dias');
const pagamentoSchema = z.object({ valor: dinheiro, dias: z.number().int().min(1).max(366), forma: z.enum(['pix', 'cartao', 'dinheiro', 'outro']), observacao: z.string().trim().max(300).optional(), chave: uuid, pacote: pacoteSchema.optional() }).strict();
const trocaSchema = z.object({ pacote: pacoteSchema.nullable() }).strict();
const prazoSchema = z.object({ dias: z.number().int().min(1).max(60) }).strict();
const ajustesSchema = z.object({ pix_chave: z.string().trim().max(140), pix_nome: z.string().trim().max(80), valor_padrao: dinheiro.nullable(), valor_essencial: dinheiro.nullable().optional(), valor_completo: dinheiro.nullable().optional(), pix_automatico: z.boolean().optional(),
  desconto_anual: z.number().int().min(0, 'Desconto de 0 a 90%').max(90, 'Desconto de 0 a 90%').nullable().optional(), dias_gratis: z.number().int().min(0).max(366, 'No máximo 366 dias grátis').nullable().optional() }).strict();
const ler = (schema, corpo, res) => {
  const r = schema.safeParse(corpo || {});
  if (!r.success) res.status(400).json({ error: 'Confira os dados: ' + (r.error.issues[0]?.message || 'inválidos') });
  return r.success ? r.data : null;
};
const anotar = (req, id, acao, valores) => supabase.from('audit_logs').insert({ user_id: req.user.id, entity_type: 'agencia_mensalidades', entity_id: id, action_type: 'update', new_values_json: { acao, ...valores } });

adminMensalidades.param('id', (req, res, next, id) => (uuid.safeParse(id).success ? next() : res.status(400).json({ error: 'Agência inválida' })));

// Quem avisou que pagou: por mês ou por ano? Falhou a leitura, o admin escolhe.
async function periodosAvisados(linhas) {
  const ids = linhas.filter((l) => l.avisou_pagamento_em).map((l) => l.operator_id);
  if (!ids.length) return {};
  const { data, error } = await supabase.from('audit_logs').select('entity_id, new_values_json').eq('entity_type', 'agencia_mensalidades').in('entity_id', ids)
    .eq('new_values_json->>acao', 'mensalidade_avisou').order('created_at', { ascending: true }).limit(1000);
  if (error) console.error('[mensalidade] período avisado:', error.message);
  return Object.fromEntries((data || []).map((x) => [x.entity_id, x.new_values_json?.periodo]));
}

adminMensalidades.get('/', async (_req, res, next) => {
  try {
    const { data, error } = await supabase.from('agencia_mensalidades').select('*');
    if (semTabela(error)) return res.json({ available: false, agencias: {}, recebido_mes: 0, ajustes: {} });
    if (error) throw error;
    const mes = hojeFortaleza().slice(0, 7) + '-01T03:00:00Z'; // meia-noite em Fortaleza
    const { data: pagos, error: pErr } = await supabase.from('agencia_mensalidade_pagamentos').select('valor').is('cancelado_em', null).gte('created_at', mes);
    if (pErr) throw pErr;
    const avisados = await periodosAvisados(data || []);
    res.json({ available: true, anual: true, agencias: Object.fromEntries((data || []).map((l) => [l.operator_id, { ...situacao(l), pacote_pedido: l.pacote_pedido || null, periodo_pedido: avisados[l.operator_id] || null }])),
      planos_prontos: await planosProntos(), pix_disponivel: pixDisponivel(), recebido_mes: (pagos || []).reduce((t, p) => t + Math.round(Number(p.valor) * 100), 0) / 100, ajustes: await ajustes() });
  } catch (err) { next(err); }
});

adminMensalidades.put('/ajustes', async (req, res, next) => {
  try {
    const d = ler(ajustesSchema, req.body, res); if (!d) return;
    const { error } = await supabase.from('system_settings').upsert(Object.entries(AJUSTES).filter(([, campo]) => d[campo] !== undefined).map(([k, campo]) => ({ setting_key: k, setting_value: d[campo] == null ? '' : String(d[campo]), updated_by_user_id: req.user.id })), { onConflict: 'setting_key' });
    if (error) throw error;
    await anotar(req, null, 'mensalidade_ajustes', d);
    res.json(await ajustes());
  } catch (err) { next(err); }
});

adminMensalidades.get('/:id/pagamentos', async (req, res, next) => {
  try {
    const { data, error } = await supabase.from('agencia_mensalidade_pagamentos').select(`id, valor, dias, forma, observacao, vence_em, created_at, cancelado_em${(await planosProntos()) ? ', pacote' : ''}`)
      .eq('operator_id', req.params.id).order('created_at', { ascending: false }).limit(24);
    if (error) throw error;
    res.json(data || []);
  } catch (err) { next(err); }
});

// A loja personalizada acompanha o plano: liga ao iniciar e volta para a básica
// ao parar de cobrar. Depois o admin ainda pode mudar a chave na lista.
async function ligarPersonalizada(id, personalizada) {
  const { data, error } = await supabase.from('users').select('store_settings').eq('id', id).maybeSingle();
  if (error) throw error;
  const { error: e2 } = await supabase.from('users').update({ store_settings: { ...lerLoja(data?.store_settings), personalizada } }).eq('id', id);
  if (e2) throw e2;
}

// Iniciar ou trocar o plano (teste, mensal ou cortesia sem vencimento).
// Usado também ao aprovar o cadastro de uma agência. Erro de regra volta em `erro`.
export async function iniciarMensalidade(req, id, d) {
  const falha = (status, erro) => ({ status, erro });
  const { data: u, error: uErr } = await supabase.from('users').select('id, operator_segment').eq('id', id).eq('user_type', 'operator').maybeSingle();
  if (uErr) throw uErr;
  if (u?.operator_segment === 'parking') return falha(409, 'A mensalidade é só para agências de passeio.');
  if (!u) return falha(404, 'Agência não encontrada');
  let antes = null;
  try { antes = await lerMensalidade(u.id); } catch (e) { if (semTabela(e)) return falha(503, INDISPONIVEL.error); throw e; }
  if (d.pacote && !(await planosProntos())) return falha(503, PLANOS_INDISPONIVEIS.error);
  const linha = { operator_id: u.id, plano: d.plano, ...(d.pacote !== undefined && await planosProntos() ? { pacote: d.pacote, pacote_pedido: null } : {}), valor: d.valor ?? null, vence_em: d.plano === 'cortesia' ? null : somarDias(hojeFortaleza(), d.dias),
    avisou_pagamento_em: null, ultimo_aviso: null, updated_at: new Date().toISOString() };
  const { data, error } = await supabase.from('agencia_mensalidades').upsert(linha, { onConflict: 'operator_id' }).select('*').single();
  if (semTabela(error)) return falha(503, INDISPONIVEL.error);
  if (error) throw error;
  if (!antes) await ligarPersonalizada(u.id, true);
  esquecer(u.id); await anotar(req, u.id, 'mensalidade_plano', d);
  return { situacao: situacao(data) };
}
adminMensalidades.put('/:id', async (req, res, next) => {
  try {
    const d = ler(inicioSchema, req.body, res); if (!d) return;
    const r = await iniciarMensalidade(req, req.params.id, d);
    if (r.erro) return res.status(r.status).json({ error: r.erro });
    res.json(r.situacao);
  } catch (err) { next(err); }
});

// Mudar só o plano: o vencimento continua o mesmo e o valor volta para a tabela.
adminMensalidades.put('/:id/pacote', async (req, res, next) => {
  try {
    const d = ler(trocaSchema, req.body, res); if (!d) return;
    if (!(await planosProntos())) return res.status(503).json(PLANOS_INDISPONIVEIS);
    const id = req.params.id, antes = await lerMensalidade(id);
    if (!antes) return res.status(409).json({ error: 'Inicie a mensalidade desta agência primeiro.' });
    if ((antes.pacote || null) === d.pacote) return res.json(situacao(antes));
    const { data, error } = await supabase.from('agencia_mensalidades').update({ pacote: d.pacote, pacote_pedido: null, valor: null, updated_at: new Date().toISOString() }).eq('operator_id', id).select('*').single();
    if (error) throw error;
    esquecer(id); await anotar(req, id, 'mensalidade_pacote', { ...d, antes: antes.pacote || null });
    if (d.pacote) notifyUser({ userId: id, title: `Seu plano agora é o ${PACOTES[d.pacote]}`, body: d.pacote === 'completo' ? 'Você pode trabalhar com cotação, e a Turiva não cobra comissão do que você vende na sua loja.' : 'Sua loja trabalha com valores fixos. Pedidos de cotação que já estavam com você continuam até o fim.', onlyApps: ['operador'], url: '/plano' });
    res.json(situacao(data));
  } catch (err) { next(err); }
});

adminMensalidades.post('/:id/pagamentos', async (req, res, next) => {
  try {
    const d = ler(pagamentoSchema, req.body, res); if (!d) return;
    const id = req.params.id;
    if (d.pacote && !(await planosProntos())) return res.status(503).json(PLANOS_INDISPONIVEIS);
    const { data: vence, error } = await supabase.rpc('registrar_mensalidade', { p_operator: id, p_valor: d.valor, p_dias: d.dias, p_forma: d.forma, p_observacao: d.observacao || null, p_admin: req.user.id, p_chave: d.chave, ...(d.pacote ? { p_pacote: d.pacote } : {}) });
    if (/mensalidade_nao_iniciada/.test(error?.message || '')) return res.status(409).json({ error: 'Inicie a mensalidade desta agência primeiro.' });
    if (error) throw error;
    esquecer(id); await anotar(req, id, 'mensalidade_pagamento', d);
    notifyUser({ userId: id, title: 'Pagamento confirmado ✅', body: `${d.pacote ? `Plano ${PACOTES[d.pacote]} ativo` : 'Mensalidade em dia'} até ${String(vence).split('-').reverse().join('/')}. Bom trabalho!`, onlyApps: ['operador'], url: '/dashboard' });
    res.json(situacao(await lerMensalidade(id)));
  } catch (err) { next(err); }
});

// Pagamento registrado por engano: só o último pode ser desfeito.
adminMensalidades.post('/:id/pagamentos/:pagamento/desfazer', async (req, res, next) => {
  try {
    const { id, pagamento } = req.params;
    if (!uuid.safeParse(pagamento).success) return res.status(400).json({ error: 'Pagamento inválido' });
    const { error } = await supabase.rpc('desfazer_mensalidade', { p_operator: id, p_pagamento: pagamento, p_admin: req.user.id });
    if (/mensalidade_so_ultimo/.test(error?.message || '')) return res.status(409).json({ error: 'Só dá para desfazer o último pagamento.' });
    if (/mensalidade_nao_iniciada/.test(error?.message || '')) return res.status(409).json({ error: 'Esta agência está sem cobrança.' });
    if (error) throw error;
    esquecer(id); await anotar(req, id, 'mensalidade_desfeita', { pagamento });
    res.json(situacao(await lerMensalidade(id)));
  } catch (err) { next(err); }
});

// Mais prazo sem pagamento. Se já venceu, conta a partir de hoje.
adminMensalidades.post('/:id/prazo', async (req, res, next) => {
  try {
    const d = ler(prazoSchema, req.body, res); if (!d) return;
    const id = req.params.id, atual = await lerMensalidade(id);
    if (!atual?.vence_em) return res.status(409).json({ error: 'Esta agência não tem vencimento.' });
    const hoje = hojeFortaleza(), vence_em = somarDias(atual.vence_em > hoje ? atual.vence_em : hoje, d.dias);
    // Só grava se ninguém mexeu no meio (dois cliques não somam duas vezes).
    const { data, error } = await supabase.from('agencia_mensalidades').update({ vence_em, ultimo_aviso: null, updated_at: new Date().toISOString() })
      .eq('operator_id', id).eq('vence_em', atual.vence_em).select('*');
    if (error) throw error;
    if (!data?.length) return res.status(409).json({ error: 'O vencimento acabou de mudar. Confira e tente de novo.' });
    esquecer(id); await anotar(req, id, 'mensalidade_prazo', { ...d, vence_em });
    res.json(situacao(data[0]));
  } catch (err) { next(err); }
});

// Parar de cobrar: some o contador; o histórico de pagamentos fica.
adminMensalidades.delete('/:id', async (req, res, next) => {
  try {
    const { error } = await supabase.from('agencia_mensalidades').delete().eq('operator_id', req.params.id);
    if (error) throw error;
    await ligarPersonalizada(req.params.id, false);
    esquecer(req.params.id); await anotar(req, req.params.id, 'mensalidade_encerrada', {});
    res.json({ controlada: false, bloqueada: false });
  } catch (err) { next(err); }
});
