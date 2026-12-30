// Aluguel de veículos. A Turiva cadastra os modelos e o valor; a agência marca quais tem.
//
// Cliente (montado em /api/aluguel):
//   GET  /                    modelos da cidade (?regiao=) ou da loja (?loja=); com ?dia=&hora=&unidade=&quantidade= só os livres
//   GET  /:id                 o modelo, com o termo e o sinal (?regiao= ou ?loja=)
//   GET  /:id/agenda          dias e horários livres (?unidade=&quantidade=&dia=)
//   POST /reservas            pedido: vai para as agências com o modelo livre; nada é cobrado antes do aceite
//   POST /reservas/:id/termo  aceita o termo de responsabilidade → libera o código de entrega
// Agência (montado em /api/operator/aluguel, já autenticado; vendedor não entra). O aceite é
// o de todo pedido: POST /api/operator/bookings/:id/accept.
//   GET  /                    pedidos novos, agenda, catálogo com o que ela marcou, bloqueios e regras
//   PUT  /regras              cidade, local de retirada, horário e antecedência
//   PUT  /veiculos/:modelo    tem ou não tem, e quantos
//   POST /sugestoes           pede para a Turiva incluir um modelo
//   POST|DELETE /bloqueios    manutenção ou aluguel feito no balcão
//   POST /reservas/:id/entregar | /devolver
// Admin (montado em /api/admin/aluguel):
//   GET /  ·  POST|PUT|DELETE /modelos  ·  POST /modelos/:id/ativo  ·  PUT /termo
import { Router } from 'express';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { supabase } from '../supabase.js';
import { authenticate } from '../middleware/auth.js';
import { CNHS, MAX_DIAS, MAX_HORAS, TIPOS_ALUGUEL, livresNoPeriodo, problemaDoCondutor } from '../lib/aluguel.js';
import { SEM_SQL, aceitarAluguel, aceitarTermo, agendaAluguel, catalogoDoAdmin, detalheAluguel, falha, gravarTermo, painelAluguel, pedirAluguel, semAluguel, vitrineAluguel } from '../services/aluguel.js';
import { ehAluguel } from '../lib/tipoServico.js';
import { TIPO_BLOQUEADO } from '../lib/tiposLiberados.js';
import { escolheSinal, sinalLivre } from '../services/sinal.js';
import { tipoBloqueado } from '../services/escolhas.js';
import { avisarDevolucao, avisarEntrega } from '../services/avisosAluguel.js';
import { esquecerRegioesComServico } from '../services/regioesComServico.js';
import { avisarAdmins, enviarFoto, regioesDaAgencia } from './agencyServices.js';

const rota = (fn) => async (req, res, next) => {
  try { await fn(req, res, next); } catch (e) {
    if (e instanceof z.ZodError) return res.status(400).json({ error: e.issues[0]?.message || 'Dados inválidos' });
    if (semAluguel(e)) { console.error('[aluguel]', e.code, e.message); return res.status(503).json({ error: SEM_SQL }); }
    if (e.status && e.status < 500) return res.status(e.status).json({ error: e.message, ...(e.code ? { code: e.code } : {}) });
    next(e);
  }
};
const um = async (q) => { const { data, error } = await q; if (error) throw error; return data; };
const uuid = z.string().uuid('Endereço inválido');
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Escolha a hora');
const dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Escolha a data').refine((d) => !Number.isNaN(Date.parse(`${d}T12:00:00Z`)), 'Data inválida');
const unidade = z.enum(['hora', 'dia']);
const deOnde = (req) => ({ loja: req.query.loja ? String(req.query.loja) : null, regiao: uuid.safeParse(req.query.regiao).data || null });

// ── Cliente ─────────────────────────────────────────────────────────────────
export const aluguelPublico = Router();
aluguelPublico.get('/', rota(async (req, res) => {
  // Com data e hora, só o que está livre naquele período.
  const quando = req.query.dia ? z.object({ unidade, dia, hora, quantidade: z.coerce.number().int().min(1).max(MAX_DIAS) }).parse(req.query) : null;
  if (quando) res.set('Cache-Control', 'no-store');
  res.json({ veiculos: await vitrineAluguel({ ...deOnde(req), quando }) });
}));
aluguelPublico.get('/:id', rota(async (req, res) => {
  res.json(await detalheAluguel(uuid.parse(req.params.id), deOnde(req)));
}));
aluguelPublico.get('/:id/agenda', rota(async (req, res) => {
  const q = z.object({ unidade, quantidade: z.coerce.number().int().min(1).max(Math.max(MAX_DIAS, MAX_HORAS)), dia: dia.optional() }).parse({ unidade: req.query.unidade, quantidade: req.query.quantidade, dia: req.query.dia || undefined });
  res.set('Cache-Control', 'no-store').json(await agendaAluguel(uuid.parse(req.params.id), { ...q, ...deOnde(req) }));
}));
const pedido = z.object({ modelo_id: uuid, regiao: uuid.nullish(), loja: z.string().max(60).nullish(), unidade, dia, hora, quantidade: z.number().int().min(1).max(MAX_DIAS), total: z.number().positive() });
aluguelPublico.post('/reservas', authenticate, rota(async (req, res) => {
  if (req.vendedor) throw falha(403, 'Entre com uma conta de cliente para alugar.');
  res.status(201).json(await pedirAluguel({ ...pedido.parse(req.body || {}), cliente: req.user.id }));
}));
aluguelPublico.post('/reservas/:id/termo', authenticate, rota(async (req, res) => {
  if (req.body?.aceito !== true) throw falha(400, 'Leia o termo e marque que concorda.');
  res.json(await aceitarTermo(uuid.parse(req.params.id), req.user.id));
}));

// ── Agência ─────────────────────────────────────────────────────────────────
export const aluguelDaAgencia = Router();
aluguelDaAgencia.use((req, res, next) => (req.user.user_type === 'operator' ? next()
  : req.method === 'GET' ? res.json({ disponivel: false }) : res.status(409).json({ error: 'Entre com a conta da agência para cuidar dos aluguéis.' })));

aluguelDaAgencia.get('/', rota(async (req, res) => {
  try {
    const p = await painelAluguel(req.user.id);
    if (!await tipoBloqueado(req.user.id, 'rental')) return res.json({ disponivel: true, ...p });
    // Bloqueado no Admin: a tela só fica para concluir o que já estava em andamento.
    const emAberto = p.pedidos.length > 0 || p.reservas.some((r) => !r.devolvido_em);
    res.json(emAberto ? { disponivel: true, bloqueado: true, ...p, veiculos: p.veiculos.filter((v) => v.frota_id) } : { disponivel: false, bloqueado: true });
  }
  catch (e) { if (semAluguel(e)) return res.json({ disponivel: false }); throw e; }
}));

/** Aceite do pedido de aluguel: entra antes do aceite das corridas, que tem outras regras. */
export const aceitarSeAluguel = rota(async (req, res, next) => {
  const id = uuid.safeParse(req.params.id).data;
  const b = id && await um(supabase.from('bookings').select('id, service_type').eq('id', id).maybeSingle());
  if (!ehAluguel(b)) return next();
  if (req.vendedor || req.user.user_type !== 'operator') throw falha(403, 'O pedido de aluguel é aceito pela conta da agência.');
  await aceitarAluguel({ agencia: req.user.id, reserva: b.id });
  res.json({ ok: true, aluguel: true, booking: { id: b.id } });
});

const dinheiro = z.number({ invalid_type_error: 'Valor inválido' }).min(0).max(999999);
const regrasSchema = z.object({
  region_id: uuid, local_texto: z.string().trim().min(3, 'Diga onde o cliente retira o veículo').max(200), lat: z.number().min(-90).max(90).nullish(), lng: z.number().min(-180).max(180).nullish(),
  abre: hora, fecha: hora, antecedencia_min: z.number().int().min(60, 'A antecedência mínima é de 1 hora').max(10080), intervalo_min: z.number().int().min(0).max(1440),
}).refine((r) => r.abre < r.fecha, 'O horário de abrir precisa ser antes do de fechar');
// Sem a liberação da Turiva, ela só conclui os aluguéis que já aceitou.
const liberado = rota(async (req, _res, next) => { if (await tipoBloqueado(req.user.id, 'rental')) throw falha(403, TIPO_BLOQUEADO); next(); });
aluguelDaAgencia.put('/regras', liberado, rota(async (req, res) => {
  const r = regrasSchema.parse(req.body || {});
  if (!(await regioesDaAgencia(req.user.id)).includes(r.region_id)) throw falha(409, 'Escolha uma cidade que a sua agência atende. As cidades ficam em Meu Perfil.');
  const l = await um(supabase.from('aluguel_agencias').upsert({ ...r, operator_id: req.user.id, atualizado_em: new Date().toISOString() }).select('*').single());
  esquecerRegioesComServico();
  res.json(l);
}));

// O sinal deste modelo: mesma regra dos outros serviços (plano Completo ou cooperativa).
async function gravarSinal(agencia, id, pct) {
  if (pct === undefined || !await sinalLivre() || !await escolheSinal(agencia)) return;
  const linha = { operator_id: agencia, service_type: 'rental', service_id: id };
  await um(pct == null ? supabase.from('agencia_sinais').delete().match(linha).select('service_id')
    : supabase.from('agencia_sinais').upsert({ ...linha, sinal_pct: pct, updated_at: new Date().toISOString() }, { onConflict: 'operator_id,service_type,service_id' }).select('service_id'));
}
const tenho = z.object({ ativo: z.boolean(), quantidade: z.number().int().min(1, 'Informe quantos você tem').max(500), sinal_pct: z.number().min(1).max(100).nullish() });
aluguelDaAgencia.put('/veiculos/:id', liberado, rota(async (req, res) => {
  const d = tenho.parse(req.body || {}), modelo_id = uuid.parse(req.params.id);
  const m = await um(supabase.from('aluguel_modelos').select('id, is_active, arquivado_em').eq('id', modelo_id).maybeSingle());
  if (!m || (d.ativo && (!m.is_active || m.arquivado_em))) throw falha(404, 'Este modelo não está mais no catálogo da Turiva.');
  const f = await um(supabase.from('aluguel_frota').upsert({ operator_id: req.user.id, modelo_id, quantidade: d.quantidade, is_active: d.ativo, updated_at: new Date().toISOString() }, { onConflict: 'operator_id,modelo_id' }).select('*').single());
  await gravarSinal(req.user.id, modelo_id, d.sinal_pct);
  esquecerRegioesComServico();
  res.json(f);
}));
aluguelDaAgencia.post('/sugestoes', liberado, rota(async (req, res) => {
  const { texto } = z.object({ texto: z.string().trim().min(3, 'Escreva qual veículo você tem').max(200) }).parse(req.body || {});
  await avisarAdmins('Veículo para incluir no aluguel', `${req.user.full_name || 'Uma agência'} pediu: ${texto}`);
  res.json({ ok: true });
}));

const minhaFrota = (id, agencia) => um(supabase.from('aluguel_frota').select('id, quantidade').eq('id', id).eq('operator_id', agencia).maybeSingle());
const bloqueio = z.object({ frota_id: uuid, dia_inicio: dia, hora_inicio: hora, dia_fim: dia, hora_fim: hora, unidades: z.number().int().min(1).max(500).default(1), motivo: z.string().trim().max(120).nullish() });
aluguelDaAgencia.post('/bloqueios', rota(async (req, res) => {
  const b = bloqueio.parse(req.body || {}), inicio = `${b.dia_inicio}T${b.hora_inicio}:00-03:00`, fim = `${b.dia_fim}T${b.hora_fim}:00-03:00`;
  if (Date.parse(fim) <= Date.parse(inicio)) throw falha(400, 'O fim precisa ser depois do começo.');
  if (Date.parse(fim) <= Date.now()) throw falha(400, 'Este período já passou.');
  const f = await minhaFrota(b.frota_id, req.user.id);
  if (!f) throw falha(404, 'Veículo não encontrado');
  const usos = await um(supabase.rpc('turiva_aluguel_usos', { p_frotas: [f.id] })), livres = livresNoPeriodo(f.quantidade, usos, inicio, fim, 0);
  if (livres < b.unidades) throw falha(409, livres ? `Só há ${livres} livre${livres > 1 ? 's' : ''} neste período.` : 'Este veículo já está reservado neste período.');
  res.status(201).json(await um(supabase.from('aluguel_bloqueios').insert({ frota_id: f.id, inicio, fim, unidades: b.unidades, motivo: b.motivo || null, criado_por: req.user.id }).select('*').single()));
}));
aluguelDaAgencia.delete('/bloqueios/:id', rota(async (req, res) => {
  const b = await um(supabase.from('aluguel_bloqueios').select('id, frota_id').eq('id', uuid.parse(req.params.id)).maybeSingle());
  if (!b || !await minhaFrota(b.frota_id, req.user.id)) throw falha(404, 'Bloqueio não encontrado');
  await um(supabase.from('aluguel_bloqueios').delete().eq('id', b.id).select('id'));
  res.json({ ok: true });
}));

const NAO = {
  negado: [404, 'Aluguel não encontrado.'], nao_paga: [409, 'O cliente ainda não pagou o sinal.'], em_revisao: [409, 'Há um pedido de cancelamento em análise. Espere a decisão da Turiva.'],
  sem_termo: [409, 'O cliente ainda não aceitou o termo de responsabilidade. Peça para abrir a reserva no celular e aceitar.'],
  codigo_errado: [422, 'Código incorreto. Peça ao cliente o código que aparece na reserva, depois do termo.'], aguarde: [429, 'Muitas tentativas. Espere 10 minutos e tente de novo.'],
  ja_entregue: [409, 'Este veículo já foi entregue.'], nao_entregue: [409, 'Registre a entrega antes da devolução.'], ja_devolvido: [409, 'A devolução já foi registrada.'],
  falta_saldo: [409, 'Confirme que recebeu o saldo antes de encerrar.'],
};
const conferir = (estado) => { if (estado !== 'ok') { const [status, texto] = NAO[estado] || [409, 'Não foi possível registrar. Atualize a tela e tente de novo.']; throw falha(status, texto, { code: estado }); } };
const vistoria = { km: z.number().int().min(0).max(9999999).nullish(), combustivel: z.enum(['reserva', '1/4', '1/2', '3/4', 'cheio']).nullish(), obs: z.string().trim().max(800).nullish() };
const entregaSchema = z.object({
  codigo: z.string().trim().regex(/^\d{4}$/, 'O código tem 4 números'), conferido: z.literal(true, { errorMap: () => ({ message: 'Confirme que conferiu os documentos' }) }), recebeu: z.boolean().default(false),
  condutor: z.object({ nome: z.string().trim().max(120), documento: z.string().trim().max(30), categoria: z.string().trim().max(5).nullish(), validade: dia.nullish() }),
  caucao: dinheiro.nullish(), ...vistoria,
});
const reservaMinha = async (req) => {
  const r = await um(supabase.from('aluguel_reservas').select('booking_id, fim, condicoes').eq('booking_id', uuid.parse(req.params.id)).eq('operator_id', req.user.id).maybeSingle());
  if (!r) throw falha(404, 'Aluguel não encontrado.');
  return r;
};
aluguelDaAgencia.post('/reservas/:id/entregar', rota(async (req, res) => {
  const d = entregaSchema.parse(req.body || {}), r = await reservaMinha(req), condutor = { ...d.condutor, documento: r.condicoes?.cnh === 'nenhuma' ? d.condutor.documento : d.condutor.documento.replace(/\D/g, ''), categoria: d.condutor.categoria?.toUpperCase() || null };
  const falta = problemaDoCondutor(condutor, { cnh: r.condicoes?.cnh || 'B', fim: r.fim });
  if (falta) throw falha(400, falta);
  conferir(await um(supabase.rpc('turiva_aluguel_entregar', { p_agencia: req.user.id, p_ator: req.user.id, p_reserva: r.booking_id,
    p: { codigo: d.codigo, recebeu: d.recebeu, condutor, entrega: { km: d.km ?? null, combustivel: d.combustivel ?? null, caucao: d.caucao ?? null, obs: d.obs || null } } })));
  avisarEntrega(r.booking_id).catch((e) => console.error('[aluguel] aviso de entrega:', e.message));
  res.json({ ok: true });
}));
const devolucaoSchema = z.object({ recebeu: z.boolean().default(false), extras: dinheiro.nullish(), caucao_devolvida: z.boolean().nullish(), ...vistoria });
aluguelDaAgencia.post('/reservas/:id/devolver', rota(async (req, res) => {
  const d = devolucaoSchema.parse(req.body || {}), r = await reservaMinha(req);
  conferir(await um(supabase.rpc('turiva_aluguel_devolver', { p_agencia: req.user.id, p_ator: req.user.id, p_reserva: r.booking_id,
    p: { recebeu: d.recebeu, devolucao: { km: d.km ?? null, combustivel: d.combustivel ?? null, extras: d.extras ?? null, caucao_devolvida: d.caucao_devolvida ?? null, obs: d.obs || null } } })));
  avisarDevolucao(r.booking_id).catch((e) => console.error('[aluguel] aviso de devolução:', e.message));
  res.json({ ok: true });
}));

// ── Admin ───────────────────────────────────────────────────────────────────
export const aluguelDoAdmin = Router();
aluguelDoAdmin.get('/', rota(async (req, res) => {
  try { res.json({ disponivel: true, ...await catalogoDoAdmin() }); }
  catch (e) { if (semAluguel(e)) return res.json({ disponivel: false, modelos: [] }); throw e; }
}));

const especial = z.object({ nome: z.string().trim().min(2, 'Dê um nome ao valor especial').max(40), de: dia.nullish(), ate: dia.nullish(), dias_semana: z.array(z.number().int().min(0).max(6)).max(7).default([]), preco_hora: dinheiro.nullish(), preco_dia: dinheiro.nullish() })
  .refine((e) => e.de || e.ate || e.dias_semana.length, 'Escolha os dias ou as datas do valor especial').refine((e) => !e.de || !e.ate || e.de <= e.ate, 'No valor especial, a data final vem depois da inicial')
  .refine((e) => e.preco_hora > 0 || e.preco_dia > 0, 'Informe o valor especial');
const modeloSchema = z.object({
  nome: z.string().trim().min(2, 'Escreva o nome do veículo').max(80), tipo: z.enum(Object.keys(TIPOS_ALUGUEL)), descricao: z.string().trim().max(1500).nullish(), regras: z.string().trim().max(1500).nullish(),
  lugares: z.number().int().min(1).max(60), cambio: z.enum(['manual', 'automatico']).nullish(), cnh: z.enum(Object.keys(CNHS)), idade_min: z.number().int().min(16).max(80),
  preco_hora: dinheiro.nullish(), min_horas: z.number().int().min(1).max(12).default(1), preco_dia: dinheiro.nullish(),
  faixas: z.array(z.object({ dias: z.number().int().min(2).max(MAX_DIAS), preco: z.number().positive() })).max(6).default([]), especiais: z.array(especial).max(20).default([]),
  caucao: dinheiro.default(0), km_dia: z.number().int().positive().nullish(), fotos: z.array(z.string()).max(6, 'São até 6 fotos').default([]), regioes: z.array(uuid).max(200).default([]),
}).refine((v) => v.preco_hora > 0 || v.preco_dia > 0, 'Informe o valor por hora ou por dia');

// Foto nova chega como data URL; as que já estavam, como endereço.
async function fotosProntas(id, fotos, antigas = []) {
  const prontas = [];
  for (const f of fotos) {
    if (antigas.includes(f)) { prontas.push(f); continue; }
    const r = await enviarFoto('turiva', `aluguel-${id}-${randomUUID().slice(0, 8)}`, f);
    if (r.error) throw falha(400, r.error);
    prontas.push(r.url);
  }
  return prontas;
}
async function salvarModelo(req, atual = null) {
  const v = modeloSchema.parse(req.body || {}), id = atual?.id || randomUUID();
  const linha = { ...v, preco_hora: v.preco_hora || null, preco_dia: v.preco_dia || null, descricao: v.descricao || null, regras: v.regras || null, cambio: v.cambio || null, km_dia: v.km_dia || null,
    faixas: [...v.faixas].sort((a, b) => a.dias - b.dias), fotos: await fotosProntas(id, v.fotos, atual?.fotos || []), updated_at: new Date().toISOString() };
  const salvo = await um((atual ? supabase.from('aluguel_modelos').update(linha).eq('id', id) : supabase.from('aluguel_modelos').insert({ id, ...linha })).select('*').single());
  esquecerRegioesComServico();
  return salvo;
}
const modelo = async (req) => {
  const v = await um(supabase.from('aluguel_modelos').select('*').eq('id', uuid.parse(req.params.id)).is('arquivado_em', null).maybeSingle());
  if (!v) throw falha(404, 'Modelo não encontrado');
  return v;
};
const mudar = async (id, linha) => { const v = await um(supabase.from('aluguel_modelos').update({ ...linha, updated_at: new Date().toISOString() }).eq('id', id).select('id, is_active').single()); esquecerRegioesComServico(); return v; };
aluguelDoAdmin.post('/modelos', rota(async (req, res) => { res.status(201).json(await salvarModelo(req)); }));
aluguelDoAdmin.put('/modelos/:id', rota(async (req, res) => { res.json(await salvarModelo(req, await modelo(req))); }));
aluguelDoAdmin.post('/modelos/:id/ativo', rota(async (req, res) => { res.json(await mudar((await modelo(req)).id, { is_active: req.body?.ativo === true })); }));
// Sai do catálogo sem apagar: as reservas já feitas continuam com o modelo.
aluguelDoAdmin.delete('/modelos/:id', rota(async (req, res) => { await mudar((await modelo(req)).id, { is_active: false, arquivado_em: new Date().toISOString() }); res.json({ ok: true }); }));
aluguelDoAdmin.put('/termo', rota(async (req, res) => {
  const { termo } = z.object({ termo: z.string().trim().max(8000).nullish() }).parse(req.body || {});
  await gravarTermo(termo);
  res.json({ ok: true });
}));
