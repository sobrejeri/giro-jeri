// Cooperativa — montado em /api/operator (já autenticado).
//
//   GET    /fila                        a fila de cada veículo, quem está sendo chamado e os serviços marcados
//   POST   /fila/disponivel             o motorista avisa se pode receber pedidos
//   POST   /fila/recusar/:vaga          o motorista passa o pedido para o próximo
//   POST   /cooperativa/disponivel/:id  o mesmo, feito pela cooperativa
//   POST   /cooperativa/escalar/:vaga   a cooperativa escolhe o motorista (ou devolve para a fila)
//   POST   /cooperativa/ordem           muda a posição de alguém, com o motivo
//   PUT    /cooperativa/regras          prazos e limites
//   GET    /cooperativa/historico       últimas mudanças de ordem e respostas
//   GET    /cooperativa/repasses                 quanto cada pessoa fez, tem a receber e já recebeu (?completo=1 traz os serviços)
//   GET    /cooperativa/repasses/:pessoa         os serviços e os pagamentos de uma pessoa
//   PUT    /cooperativa/repasses/regra           quanto do serviço é de quem fez
//   PUT    /cooperativa/repasses/valor           o valor de um serviço
//   POST   /cooperativa/repasses/pagar           registra um pagamento, com um ou vários serviços
//   POST   /cooperativa/repasses/desfazer        desfaz um pagamento
//   GET    /meus-repasses                        a pessoa da fila vê os dela
//
// O motorista só alcança /fila e /meus-repasses (lista em lib/vendedores.js).
import { Router } from 'express';
import { z } from 'zod';
import { supabase } from '../supabase.js';
import { cooperativaDe, escalar, esquecerCooperativas, gravarMotorista, recusar, reordenar, rodar, telaDaFila } from '../services/cooperativa.js';
import { equipeAtiva, nomesDe } from '../services/vendedores.js';
import { emMinutos } from '../lib/filaCooperativa.js';
import { lerPeriodo } from '../lib/vendedores.js';
import { definirValor, desfazerAcerto, mudarRegra, pagarServicos, repassesDaEquipe, repassesDaPessoa } from '../services/repassesCooperativa.js';
import { pagarRepassesDoBalcao } from './pdv.js';
import { notifyUser } from '../services/notify.js';

const router = Router();
const uuid = (v) => z.string().uuid().safeParse(v).success;
const erro = (status, message) => Object.assign(new Error(message), { status });

const rota = (fn, { soCooperativa = false } = {}) => async (req, res, next) => {
  try {
    const op = req.vendedor?.operator_id || req.user.id, coop = req.user.user_type === 'operator' ? await cooperativaDe(op) : null;
    if (!coop) throw erro(404, 'A fila é das cooperativas.');
    if (soCooperativa && req.vendedor) throw erro(403, 'Só a cooperativa faz isso.');
    res.set('Cache-Control', 'no-store');
    return await fn(req, res, op, coop);
  } catch (e) { return e.status ? res.status(e.status).json({ error: e.message, ...(e.code ? { code: e.code } : {}) }) : next(e); }
};
const ler = (schema, corpo) => { const p = schema.safeParse(corpo || {}); if (!p.success) throw erro(400, p.error.issues[0]?.message || 'Confira os dados.'); return p.data; };
const auditar = (op, id, valores) => supabase.from('audit_logs').insert({ user_id: op, entity_type: 'fila', entity_id: id, action_type: 'update', new_values_json: valores })
  .then(({ error }) => { if (error) console.error('[cooperativa] auditoria:', error.message); }, () => {});
const depois = (op) => rodar(op).catch((e) => console.error('[cooperativa] fila:', e?.message));

router.get('/fila', rota(async (req, res, op) => { res.json(await telaDaFila(op, req.vendedor?.id || null)); }));

const sim = z.object({ disponivel: z.boolean() }).strict();
async function mudarDisponivel(op, id, disponivel, motivo) {
  if (!(await equipeAtiva(op)).some((m) => m.id === id)) throw erro(404, 'Pessoa não encontrada na equipe.');
  await gravarMotorista(op, id, { disponivel, faltas: 0, motivo: disponivel ? null : motivo, desde: disponivel ? null : new Date().toISOString() });
}
router.post('/fila/disponivel', rota(async (req, res, op) => {
  if (!req.vendedor) throw erro(403, 'Só quem está na fila muda a própria disponibilidade.');
  const { disponivel } = ler(sim, req.body);
  await mudarDisponivel(op, req.vendedor.id, disponivel, 'motorista');
  await depois(op);
  res.json({ ok: true, disponivel });
}));
router.post('/fila/recusar/:vaga', rota(async (req, res, op) => {
  if (!req.vendedor) throw erro(403, 'Só quem foi chamado pode recusar.');
  const r = uuid(req.params.vaga) ? await recusar(op, req.params.vaga, req.vendedor.id) : null;
  if (!r) throw erro(409, 'Este pedido já saiu da sua tela. Atualize a lista.');
  await depois(op);
  res.json({ ok: true, ...r });
}));

router.post('/cooperativa/disponivel/:id', rota(async (req, res, op) => {
  const { disponivel } = ler(sim, req.body);
  await mudarDisponivel(op, req.params.id, disponivel, 'cooperativa');
  await auditar(op, req.params.id, { disponivel });
  await depois(op);
  res.json({ ok: true, disponivel });
}, { soCooperativa: true }));

router.post('/cooperativa/escalar/:vaga', rota(async (req, res, op) => {
  const { motorista_id } = ler(z.object({ motorista_id: z.string().uuid().nullable() }).strict(), req.body);
  if (!uuid(req.params.vaga)) throw erro(404, 'Serviço não encontrado.');
  const { v, m } = await escalar(op, req.params.vaga, motorista_id);
  await auditar(op, motorista_id || v.driver_id, { escalado: !!motorista_id, reserva: v.reserva.booking_code });
  await depois(op);
  res.json({ ok: true, motorista: m ? { id: m.id, nome: m.nome } : null });
}, { soCooperativa: true }));

router.post('/cooperativa/ordem', rota(async (req, res, op) => {
  const d = ler(z.object({ veiculo_id: z.string().uuid(), motorista_id: z.string().uuid(), posicao: z.number().int().min(1).max(500), motivo: z.string().trim().min(3, 'Escreva o motivo da mudança.').max(200) }).strict(), req.body);
  const r = await reordenar(op, d.veiculo_id, d.motorista_id, d.posicao);
  if (r.de !== r.para) await auditar(op, d.motorista_id, { veiculo_id: d.veiculo_id, de: r.de, para: r.para, motivo: d.motivo });
  await depois(op);
  res.json({ ok: true, de: r.de, para: r.para });
}, { soCooperativa: true }));

const regras = z.object({
  minutos_aceite: z.number().int().min(1, 'O prazo para aceitar vai de 1 a 15 minutos.').max(15, 'O prazo para aceitar vai de 1 a 15 minutos.'),
  minutos_pagamento: z.number().int().min(10, 'O prazo do pagamento vai de 10 minutos a 24 horas.').max(1440, 'O prazo do pagamento vai de 10 minutos a 24 horas.'),
  recusas_max: z.number().int().min(0).max(20), faltas_max: z.number().int().min(0).max(20),
}).partial().strict().refine((v) => Object.keys(v).length > 0, 'Nada para alterar.');
router.put('/cooperativa/regras', rota(async (req, res, op) => {
  const d = ler(regras, req.body), antes = await cooperativaDe(op);
  const { error } = await supabase.from('cooperativas').update({ ...d, updated_at: new Date().toISOString() }).eq('operator_id', op);
  if (error) throw error;
  esquecerCooperativas();
  if (Object.keys(d).some((k) => Number(antes[k]) !== d[k])) await auditar(op, op, { regras: d }); // salvar sem mudar nada não vira histórico
  await depois(op);
  const { minutos_aceite, minutos_pagamento, recusas_max, faltas_max } = await cooperativaDe(op);
  res.json({ minutos_aceite, minutos_pagamento, recusas_max, faltas_max });
}, { soCooperativa: true }));

// O que aconteceu na fila: mudanças de ordem (com o motivo) e as respostas de cada chamada.
router.get('/cooperativa/historico', rota(async (req, res, op) => {
  const [{ data: logs, error }, { data: vagas, error: e2 }] = await Promise.all([
    supabase.from('audit_logs').select('id, entity_id, new_values_json, created_at').eq('user_id', op).eq('entity_type', 'fila').order('created_at', { ascending: false }).limit(60),
    supabase.from('cooperativa_vagas').select('id, booking_id, vehicle_id').eq('operator_id', op).order('created_at', { ascending: false }).limit(60)]);
  if (error || e2) throw error || e2;
  const ids = (vagas || []).map((v) => v.id), { data: chamadas, error: e3 } = ids.length ? await supabase.from('cooperativa_chamadas').select('*').in('vaga_id', ids).not('resposta', 'is', null).order('chamado_em', { ascending: false }).limit(100) : { data: [] };
  if (e3) throw e3;
  const da = new Map((vagas || []).map((v) => [v.id, v])), veics = [...new Set([...(vagas || []).map((v) => v.vehicle_id), ...chamadas.map((c) => c.vehicle_id), ...(logs || []).map((l) => l.new_values_json?.veiculo_id)].filter(Boolean))], bks = [...new Set((vagas || []).map((v) => v.booking_id).filter(Boolean))];
  const [nomes, { data: vs }, { data: bs }] = await Promise.all([nomesDe([...chamadas.map((c) => c.driver_id), ...(logs || []).map((l) => l.entity_id)]),
    veics.length ? supabase.from('vehicles').select('id, name').in('id', veics) : { data: [] }, bks.length ? supabase.from('bookings').select('id, booking_code').in('id', bks) : { data: [] }]);
  const veic = new Map((vs || []).map((v) => [v.id, v.name])), cod = new Map((bs || []).map((b) => [b.id, b.booking_code])), quem = (id) => nomes.get(id)?.nome || 'Alguém da equipe';
  const mudou = (l) => { const x = l.new_values_json || {};
    if (x.regras) return `Regras alteradas${x.regras.minutos_aceite ? `: ${emMinutos(x.regras.minutos_aceite)} para aceitar` : ''}`;
    if (x.para) return `${quem(l.entity_id)} foi da ${x.de}ª para a ${x.para}ª posição em ${veic.get(x.veiculo_id) || 'uma fila'}. Motivo: ${x.motivo}`;
    if ('escalado' in x) return x.escalado ? `${quem(l.entity_id)} assumiu a reserva ${x.reserva}, por escolha da cooperativa` : `A reserva ${x.reserva} voltou para a fila`;
    return `${quem(l.entity_id)} ficou ${x.disponivel ? 'disponível' : 'indisponível'}, pela cooperativa`; };
  const FEZ = { aceitou: 'aceitou', recusou: 'não vai fazer', sem_resposta: 'não respondeu a tempo' };
  res.json({ itens: [...(logs || []).map((l) => ({ id: l.id, em: l.created_at, tipo: 'cooperativa', texto: mudou(l) })),
    ...chamadas.map((c) => ({ id: `${c.vaga_id}${c.driver_id}`, em: c.respondida_em || c.vence_em, tipo: c.resposta, texto: `${quem(c.driver_id)} ${FEZ[c.resposta]}: ${da.get(c.vaga_id)?.booking_id ? `reserva ${cod.get(da.get(c.vaga_id).booking_id) || ''}` : 'cotação'}${veic.get(c.vehicle_id) ? `, ${veic.get(c.vehicle_id)}` : ''}` }))]
    .sort((a, b) => String(b.em).localeCompare(String(a.em))).slice(0, 60) });
}, { soCooperativa: true }));

// ── Repasses ────────────────────────────────────────────────────────────────
const datas = (req) => { const p = lerPeriodo(req.query); if (p.erro) throw erro(400, p.erro); return p; };
const registrar = (op, pessoa, valores) => supabase.from('audit_logs').insert({ user_id: op, entity_type: 'repasse_cooperativa', entity_id: uuid(pessoa) ? pessoa : op, action_type: 'update', new_values_json: valores })
  .then(({ error }) => { if (error) console.error('[repasses] auditoria:', error.message); }, () => {});
const brl = (v) => `R$ ${Math.abs(v).toFixed(2).replace('.', ',')}`;
const chave = z.string().trim().min(3).max(90), PESSOA = z.string().regex(/^(fora-[0-9a-f]{16}|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i, 'Pessoa não encontrada.');

router.get('/cooperativa/repasses', rota(async (req, res, op) => { res.json(await repassesDaEquipe(op, datas(req), { completo: req.query.completo === '1' })); }, { soCooperativa: true }));
router.get('/cooperativa/repasses/:pessoa', rota(async (req, res, op) => {
  if (!PESSOA.safeParse(req.params.pessoa).success) throw erro(404, 'Pessoa não encontrada na equipe.');
  res.json(await repassesDaPessoa(op, req.params.pessoa, datas(req)));
}, { soCooperativa: true }));
router.get('/meus-repasses', rota(async (req, res, op) => {
  if (!req.vendedor) throw erro(404, 'Esta tela é de quem está na fila.');
  res.json(await repassesDaPessoa(op, req.vendedor.id, datas(req), { paraEla: true }));
}));

const pct = z.number({ invalid_type_error: 'Informe o percentual.' }).min(0, 'O percentual vai de 0 a 100.').max(100, 'O percentual vai de 0 a 100.').transform((v) => Math.round(v * 100) / 100);
router.put('/cooperativa/repasses/regra', rota(async (req, res, op) => {
  const r = await mudarRegra(op, ler(z.object({ pessoa_pct: pct.nullable() }).strict(), req.body));
  await registrar(op, op, { pessoa_pct: r.pessoa_pct });
  res.json(r);
}, { soCooperativa: true }));
const valor = z.number({ invalid_type_error: 'Informe o valor.' }).min(0, 'Informe o valor.').max(1_000_000).transform((v) => Math.round(v * 100) / 100);
router.put('/cooperativa/repasses/valor', rota(async (req, res, op) => {
  const d = ler(z.object({ chave, valor: valor.nullable() }).strict(), req.body), s = await definirValor(op, d.chave, d.valor);
  await registrar(op, s.pessoa, { codigo: s.codigo, valor: d.valor });
  res.json({ ok: true });
}, { soCooperativa: true }));
router.post('/cooperativa/repasses/pagar', rota(async (req, res, op) => {
  const d = ler(z.object({ pessoa: PESSOA, itens: z.array(chave).min(1, 'Escolha pelo menos um serviço.').max(300), forma: z.enum(['pix', 'dinheiro', 'outro'], { errorMap: () => ({ message: 'Escolha como foi pago.' }) }), nota: z.string().trim().max(300).optional(), total: z.number() }).strict(), req.body);
  const r = await pagarServicos(op, d, (lista, mais) => pagarRepassesDoBalcao(req, lista, d.forma === 'outro' ? 'pix' : d.forma, mais));
  await registrar(op, d.pessoa, { pago: r.valor, forma: d.forma, servicos: r.servicos.map((s) => s.codigo), acerto: r.acerto });
  if (uuid(d.pessoa)) notifyUser({ userId: d.pessoa, templateKey: 'vendedor_comissao', title: r.valor >= 0 ? 'Repasse pago' : 'Acerto registrado', body: `A cooperativa registrou ${r.valor >= 0 ? `o pagamento de ${brl(r.valor)}` : `o recebimento de ${brl(r.valor)} seu`}, de ${r.servicos.length === 1 ? '1 serviço' : `${r.servicos.length} serviços`}. Veja no Financeiro.`, onlyApps: ['operador'] });
  res.status(201).json({ acerto: r.acerto, em: r.em, valor: r.valor, servicos: r.servicos.length });
}, { soCooperativa: true }));
router.post('/cooperativa/repasses/desfazer', rota(async (req, res, op) => {
  const { acerto } = ler(z.object({ acerto: chave }).strict(), req.body), r = await desfazerAcerto(op, acerto);
  await registrar(op, r.pessoa, { desfeito: r.valor, acerto });
  res.json({ ok: true, ficaram: r.ficaram });
}, { soCooperativa: true }));

export default router;
