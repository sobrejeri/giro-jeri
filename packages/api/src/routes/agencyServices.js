// Serviços próprios da agência.
//
// Operador (montado em /api/operator, já autenticado):
//   GET    /services          os meus serviços (todas as situações)
//   POST   /services          cadastra → nasce 'pending' e desligado
//   PATCH  /services/:id      edita; mudar nome/descrição/foto pede nova aprovação
//   DELETE /services/:id      arquiva (sai do ar)
// Admin (montado em /api/admin/agency-services, exige admin):
//   GET    /agency-services?status=pending
//   POST   /agency-services/:id/approve   liga o serviço (aparece no app e na loja)
//   POST   /agency-services/:id/reject    { note } — motivo aparece para a agência
//
// O serviço é um passeio "sob cotação" (tours.quote_only) com dono. Sem a
// migração 20261222130000 as rotas respondem 503 com aviso claro.
import { Router } from 'express';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { supabase } from '../supabase.js';
import { embarqueDe, embarquesDe } from '../lib/embarque.js';
import { servicoSchema, slugServico, servicoParaPainel, CAMPOS_REVISAO } from '../lib/servicoAgencia.js';
import { notifyUser } from '../services/notify.js';
import { semCotacao } from '../services/mensalidade.js';
import { tipoBloqueado } from '../services/escolhas.js';
import { TIPO_BLOQUEADO } from '../lib/tiposLiberados.js';

const CAMPOS = 'id, name, short_description, full_description, duration_hours, price_from_hint, cover_image_url, approval_status, approval_note, is_active, created_at, owner_operator_id';
const semMigracao = (e) => !!e && (e.code === '42703' || /owner_operator_id|approval_status|price_from_hint/.test(e.message || ''));
const AVISO = 'Os serviços próprios ainda não foram liberados no banco. Avise o administrador.';

export async function enviarFoto(operatorId, id, photo_data) {
  const m = photo_data.match(/^data:(image\/(jpeg|png|webp));base64,(.+)$/);
  if (!m) return { error: 'Foto inválida' };
  const buffer = Buffer.from(m[3], 'base64');
  if (buffer.byteLength > 3 * 1024 * 1024) return { error: 'Foto muito grande. Máximo 3 MB.' };
  const path = `servicos/${operatorId}/${id}.${m[2]}`;
  const { error } = await supabase.storage.from('avatars').upload(path, buffer, { contentType: m[1], upsert: true, cacheControl: '31536000' });
  if (error) return { error: 'Não foi possível enviar a foto: ' + error.message };
  const { data: { publicUrl } } = supabase.storage.from('avatars').getPublicUrl(path);
  return { url: `${publicUrl}?v=${Date.now()}` };
}

// A cobertura da agência é a fonte única para novos serviços. Sem região
// selecionada não é seguro usar um município arbitrário do site.
export async function regioesDaAgencia(operatorId, db = supabase) {
  const {data:u,error}=await db.from('users').select('region_ids').eq('id',operatorId).maybeSingle();
  if(error)throw error;
  const ids=[...new Set(Array.isArray(u?.region_ids)?u.region_ids:[])];
  if(!ids.length)return [];
  const {data,error:e}=await db.from('regions').select('id').in('id',ids).eq('is_active',true);
  if(e)throw e;
  const ativas=new Set((data||[]).map(r=>r.id));
  return ids.filter(id=>ativas.has(id));
}
export async function regiaoDaAgencia(operatorId) {
  return (await regioesDaAgencia(operatorId))[0]||null;
}

export async function avisarAdmins(titulo, corpo) {
  const { data: admins } = await supabase.from('users').select('id').eq('user_type', 'admin').eq('is_active', true);
  for (const a of admins || []) notifyUser({ userId: a.id, templateKey: 'agency_service', title: titulo, body: corpo });
}

export const operatorServices = Router();

operatorServices.get('/services', async (req, res, next) => {
  try {
    const { data, error } = await supabase.from('tours').select(CAMPOS).eq('owner_operator_id', req.user.id)
      .neq('approval_status', 'archived').order('created_at', { ascending: false });
    if (semMigracao(error)) return res.json({ available: false, services: [] });
    if (error) throw error;
    res.json({ available: true, services: (data || []).map(servicoParaPainel) });
  } catch (err) { next(err); }
});

operatorServices.post('/services', async (req, res, next) => {
  try {
    if (req.user.user_type === 'operator' && await tipoBloqueado(req.user.id, 'tour')) return res.status(403).json({ error: TIPO_BLOQUEADO });
    if (await semCotacao(req.user)) return res.status(409).json({ error: 'Este tipo de serviço é sob cotação, do plano Completo. Cadastre com valor fixo em Serviços.' });
    const parsed = servicoSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos' });
    const { photo_data, price_from, ...campos } = parsed.data;
    const id = randomUUID();
    const region_ids = await regioesDaAgencia(req.user.id), region_id = region_ids[0];
    if (!region_id) return res.status(409).json({ error: 'Nenhum município ativo para o serviço.' });
    let cover_image_url = null;
    if (photo_data) {
      const foto = await enviarFoto(req.user.id, id, photo_data);
      if (foto.error) return res.status(400).json({ error: foto.error });
      cover_image_url = foto.url;
    }
    const { data, error } = await supabase.from('tours').insert({
      id, region_id, region_ids, slug: slugServico(campos.name, id), ...campos, cover_image_url,
      price_from_hint: price_from ?? null, quote_only: true, is_private_enabled: false, is_shared_enabled: false,
      is_active: false, owner_operator_id: req.user.id, approval_status: 'pending', display_order: 900,
    }).select(CAMPOS).single();
    if (semMigracao(error)) return res.status(503).json({ error: AVISO });
    if (error) throw error;
    avisarAdmins('Novo serviço para aprovar', `${req.user.full_name || 'Uma agência'} cadastrou "${data.name}".`);
    res.status(201).json(servicoParaPainel(data));
  } catch (err) { next(err); }
});

operatorServices.patch('/services/:id', async (req, res, next) => {
  try {
    const parsed = servicoSchema.partial().safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos' });
    const { data: atual, error } = await supabase.from('tours').select(CAMPOS).eq('id', req.params.id).eq('owner_operator_id', req.user.id).maybeSingle();
    if (semMigracao(error)) return res.status(503).json({ error: AVISO });
    if (error) throw error;
    if (!atual || atual.approval_status === 'archived') return res.status(404).json({ error: 'Serviço não encontrado' });
    const { photo_data, price_from, ...campos } = parsed.data;
    const mudancas = { ...campos };
    if (price_from !== undefined) mudancas.price_from_hint = price_from;
    if (photo_data) {
      const foto = await enviarFoto(req.user.id, atual.id, photo_data);
      if (foto.error) return res.status(400).json({ error: foto.error });
      mudancas.cover_image_url = foto.url;
    }
    // Texto ou foto novos voltam para a fila do admin (sai do ar até aprovar).
    const revisar = CAMPOS_REVISAO.some(k => k in mudancas && mudancas[k] !== atual[k]);
    if (revisar) Object.assign(mudancas, { approval_status: 'pending', approval_note: null, is_active: false });
    const { data, error: upErr } = await supabase.from('tours').update({ ...mudancas, updated_at: new Date().toISOString() })
      .eq('id', atual.id).eq('owner_operator_id', req.user.id).select(CAMPOS).single();
    if (upErr) throw upErr;
    if (revisar) avisarAdmins('Serviço alterado para aprovar', `${req.user.full_name || 'Uma agência'} alterou "${data.name}".`);
    res.json(servicoParaPainel(data));
  } catch (err) { next(err); }
});

operatorServices.delete('/services/:id', async (req, res, next) => {
  try {
    const { data, error } = await supabase.from('tours').update({ approval_status: 'archived', is_active: false, updated_at: new Date().toISOString() })
      .eq('id', req.params.id).eq('owner_operator_id', req.user.id).select('id').maybeSingle();
    if (semMigracao(error)) return res.status(503).json({ error: AVISO });
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Serviço não encontrado' });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

export const adminServices = Router();

// O que a agência cria passa por aqui: passeio, rota e veículo. Cada um guarda a
// situação na própria tabela; rota e veículo dependem da migração 20261225100000.
const TIPOS = {
  passeio: { tabela: 'tours', campos: '*', nome: (t) => t.name, cartao: (t) => ({ ...servicoParaPainel(t), quote_only: t.quote_only === true, preco_pessoa: t.is_shared_enabled && t.shared_price_per_person != null ? Number(t.shared_price_per_person) : null, includes_text: t.includes_text || null, excludes_text: t.excludes_text || null, embarque: embarqueDe(t), outros_embarques: embarquesDe(t).slice(1) }) },
  rota: { tabela: 'transfer_routes', campos: '*', nome: (r) => `${r.origin_name} → ${r.destination_name}`,
    cartao: (r) => ({ id: r.id, name: `${r.origin_name} → ${r.destination_name}`, origin_name: r.origin_name, destination_name: r.destination_name, short_description: r.description || 'Translado', cover_image_url: r.cover_image_url || null, quote_only: r.quote_only === true,
      price_from: Number(r.default_price) || null, status: r.approval_status, approval_note: r.approval_note, is_active: r.is_active, created_at: r.created_at }) },
  veiculo: { tabela: 'vehicles', campos: '*', nome: (v) => v.name,
    cartao: (v) => ({ id: v.id, name: v.name, short_description: [v.is_transport === false ? 'Serviço opcional' : `${v.seat_capacity} lugares`, v.description].filter(Boolean).join(' · '),
      cover_image_url: v.image_url || null, status: v.approval_status, approval_note: v.approval_note, is_active: v.is_active, created_at: v.created_at }) },
};

adminServices.get('/', async (req, res, next) => {
  try {
    const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
    const listas = await Promise.all(Object.entries(TIPOS).map(async ([tipo, t]) => {
      const { data, error } = await supabase.from(t.tabela).select(t.campos).eq('approval_status', status)
        .not('owner_operator_id', 'is', null).order('created_at', { ascending: true });
      if (semMigracao(error)) return tipo === 'passeio' ? null : [];
      if (error) throw error;
      return (data || []).map((x) => ({ dono: x.owner_operator_id, ...t.cartao(x), tipo }));
    }));
    if (!listas[0]) return res.json({ available: false, services: [] });
    const todos = listas.flat().sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    const donos = [...new Set(todos.map((t) => t.dono))];
    const { data: ops } = donos.length ? await supabase.from('users').select('id, full_name, profile_photo_url').in('id', donos) : { data: [] };
    const porId = new Map((ops || []).map(o => [o.id, o]));
    // Preço por veículo, para o admin conferir antes de aprovar.
    const ids = todos.filter((t) => t.tipo !== 'veiculo').map((t) => t.id);
    const { data: regras } = ids.length ? await supabase.from('vehicle_pricing_rules').select('service_id, base_price, vehicles ( name, approval_status )').eq('is_active', true).in('service_id', ids) : { data: [] };
    res.json({ available: true, services: todos.map(({ dono, ...t }) => ({ ...t, agency: porId.get(dono) || null,
      precos: (regras || []).filter((r) => r.service_id === t.id).map((r) => ({ nome: r.vehicles?.name || 'Veículo', preco: Number(r.base_price), pendente: r.vehicles?.approval_status === 'pending' })) })) });
  } catch (err) { next(err); }
});

// Passeio ou rota com preço só em veículo fora do ar entraria na loja sem nada
// para o cliente escolher. Devolve o que o admin precisa fazer antes.
async function faltaVeiculo(tipo, id) {
  if (tipo === 'veiculo') return null;
  const { data: s, error } = await supabase.from(TIPOS[tipo].tabela).select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!s || s.quote_only || s.is_shared_enabled) return null;
  const { data: regras, error: e } = await supabase.from('vehicle_pricing_rules').select('vehicles ( * )')
    .eq('service_type', tipo === 'rota' ? 'transfer' : 'tour').eq('service_id', id).eq('is_active', true);
  if (e) throw e;
  const carros = (regras || []).map((r) => r.vehicles).filter((v) => v && v.is_transport !== false);
  if (carros.some((v) => v.is_active)) return null;
  const espera = carros.filter((v) => v.approval_status === 'pending').map((v) => `"${v.name}"`);
  return espera.length ? `Aprove antes o veículo ${espera.join(' ou ')}. Sem ele, o cliente não tem o que reservar aqui.`
    : 'Nenhum veículo deste serviço está no ar. Recuse e peça à agência para escolher outro.';
}

async function decidir(req, res, next, aprovar) {
  try {
    const tipo = req.body?.tipo || 'passeio', t = TIPOS[tipo];
    if (!t) return res.status(400).json({ error: 'Tipo inválido' });
    const falta = aprovar ? await faltaVeiculo(tipo, req.params.id) : null;
    if (falta) return res.status(409).json({ error: falta });
    const note = aprovar ? null : z.string().trim().min(3, 'Escreva o motivo para a agência').max(300).safeParse(req.body?.note);
    if (note && !note.success) return res.status(400).json({ error: note.error.issues[0].message });
    const { data, error } = await supabase.from(t.tabela)
      .update({ approval_status: aprovar ? 'approved' : 'rejected', approval_note: aprovar ? null : note.data, is_active: aprovar, updated_at: new Date().toISOString() })
      .eq('id', req.params.id).not('owner_operator_id', 'is', null).in('approval_status', ['pending', 'approved', 'rejected'])
      .select(t.campos).maybeSingle();
    if (semMigracao(error)) return res.status(503).json({ error: 'Migração dos serviços de agência pendente.' });
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Serviço não encontrado' });
    const nome = t.nome(data);
    notifyUser({
      userId: data.owner_operator_id, templateKey: 'agency_service',
      title: aprovar ? 'Aprovado ✅' : 'Não aprovado',
      body: aprovar ? `"${nome}" ${data.quote_only && t.tabela === 'tours' ? 'já aparece no app e na sua loja' : t.tabela === 'vehicles' ? 'já pode ser usado nos seus serviços' : 'já aparece na sua loja'}.` : `"${nome}" não foi aprovado: ${note.data}`,
    });
    res.json(t.cartao(data));
  } catch (err) { next(err); }
}
adminServices.post('/:id/approve', (req, res, next) => decidir(req, res, next, true));
adminServices.post('/:id/reject', (req, res, next) => decidir(req, res, next, false));

// Pausar e reativar são diferentes de recusar/aprovar. A aprovação, autoria e
// histórico ficam intactos; o botão não pode ativar um serviço ainda não aprovado.
export async function alterarAtivoServicoAgencia({ id, tipo, ativo, db = supabase,
  validarVeiculo = faltaVeiculo, restrito = semCotacao } = {}) {
  const schema = z.object({ id: z.string().uuid(), tipo: z.enum(['passeio', 'rota', 'veiculo']), ativo: z.boolean() }).strict();
  const entrada = schema.safeParse({ id, tipo, ativo });
  if (!entrada.success) return { status: 400, body: { error: 'Serviço ou estado inválido.' } };
  const t = TIPOS[tipo];
  const { data: atual, error } = await db.from(t.tabela).select('*').eq('id', id)
    .not('owner_operator_id', 'is', null).eq('approval_status', 'approved').maybeSingle();
  if (error) throw error;
  if (!atual) return { status: 409, body: { error: 'Somente um serviço aprovado pode ser ativado ou desativado.' } };
  if (ativo) {
    if (atual.quote_only && await restrito(atual.owner_operator_id, db))
      return { status: 409, body: { error: 'Serviço sob cotação exige o plano Completo.' } };
    const falta = await validarVeiculo(tipo, id);
    if (falta) return { status: 409, body: { error: falta } };
  }
  const { data, error: e } = await db.from(t.tabela).update({ is_active: ativo }).eq('id', id)
    .eq('owner_operator_id', atual.owner_operator_id).eq('approval_status', 'approved').select(t.campos).maybeSingle();
  if (e) throw e;
  if (!data) return { status: 409, body: { error: 'A situação do serviço mudou. Atualize a lista e tente novamente.' } };
  return { status: 200, body: { id: data.id, is_active: data.is_active } };
}

adminServices.post('/:id/ativo', async (req, res, next) => {
  try {
    const r = await alterarAtivoServicoAgencia({ id: req.params.id, tipo: req.body?.tipo, ativo: req.body?.ativo });
    res.status(r.status).json(r.body);
  } catch (err) { next(err); }
});




// Edição administrativa usa os mesmos validadores do cadastro da agência.
// Importação tardia evita ciclo agencyCatalog -> agencyServices (foto/regiões).
for (const [metodo, handler] of [['get','lerEdicaoAdmin'],['put','salvarEdicaoAdmin']]) {
  adminServices[metodo]('/:id/edit', async (req,res,next)=>{
    try { const mod=await import('./agencyCatalog.js'); await mod[handler](req,res); }
    catch(e){next(e);}
  });
}
