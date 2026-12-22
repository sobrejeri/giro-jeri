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
import { servicoSchema, slugServico, servicoParaPainel, CAMPOS_REVISAO } from '../lib/servicoAgencia.js';
import { notifyUser } from '../services/notify.js';

const CAMPOS = 'id, name, short_description, full_description, duration_hours, price_from_hint, cover_image_url, approval_status, approval_note, is_active, created_at, owner_operator_id';
const semMigracao = (e) => !!e && (e.code === '42703' || /owner_operator_id|approval_status|price_from_hint/.test(e.message || ''));
const AVISO = 'Os serviços próprios ainda não foram liberados no banco. Avise o administrador.';

async function enviarFoto(operatorId, id, photo_data) {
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

async function regiaoDaAgencia(operatorId) {
  const { data: u } = await supabase.from('users').select('region_ids').eq('id', operatorId).maybeSingle();
  if (Array.isArray(u?.region_ids) && u.region_ids.length) return u.region_ids[0];
  const { data: r } = await supabase.from('regions').select('id').eq('is_active', true).order('created_at').limit(1).maybeSingle();
  return r?.id || null;
}

async function avisarAdmins(titulo, corpo) {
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
    const parsed = servicoSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos' });
    const { photo_data, price_from, ...campos } = parsed.data;
    const id = randomUUID();
    const region_id = await regiaoDaAgencia(req.user.id);
    if (!region_id) return res.status(409).json({ error: 'Nenhum município ativo para o serviço.' });
    let cover_image_url = null;
    if (photo_data) {
      const foto = await enviarFoto(req.user.id, id, photo_data);
      if (foto.error) return res.status(400).json({ error: foto.error });
      cover_image_url = foto.url;
    }
    const { data, error } = await supabase.from('tours').insert({
      id, region_id, slug: slugServico(campos.name, id), ...campos, cover_image_url,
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

adminServices.get('/', async (req, res, next) => {
  try {
    const status = ['pending', 'approved', 'rejected'].includes(req.query.status) ? req.query.status : 'pending';
    const { data, error } = await supabase.from('tours').select(CAMPOS).eq('approval_status', status)
      .not('owner_operator_id', 'is', null).order('created_at', { ascending: true });
    if (semMigracao(error)) return res.json({ available: false, services: [] });
    if (error) throw error;
    const donos = [...new Set((data || []).map(t => t.owner_operator_id))];
    const { data: ops } = donos.length ? await supabase.from('users').select('id, full_name, profile_photo_url').in('id', donos) : { data: [] };
    const porId = new Map((ops || []).map(o => [o.id, o]));
    res.json({ available: true, services: (data || []).map(t => ({ ...servicoParaPainel(t), agency: porId.get(t.owner_operator_id) || null })) });
  } catch (err) { next(err); }
});

async function decidir(req, res, next, aprovar) {
  try {
    const note = aprovar ? null : z.string().trim().min(3, 'Escreva o motivo para a agência').max(300).safeParse(req.body?.note);
    if (note && !note.success) return res.status(400).json({ error: note.error.issues[0].message });
    const { data, error } = await supabase.from('tours')
      .update({ approval_status: aprovar ? 'approved' : 'rejected', approval_note: aprovar ? null : note.data, is_active: aprovar, updated_at: new Date().toISOString() })
      .eq('id', req.params.id).not('owner_operator_id', 'is', null).in('approval_status', ['pending', 'approved', 'rejected'])
      .select(CAMPOS).maybeSingle();
    if (semMigracao(error)) return res.status(503).json({ error: 'Migração dos serviços de agência pendente.' });
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Serviço não encontrado' });
    notifyUser({
      userId: data.owner_operator_id, templateKey: 'agency_service',
      title: aprovar ? 'Serviço aprovado ✅' : 'Serviço recusado',
      body: aprovar ? `"${data.name}" já aparece no app e na sua loja.` : `"${data.name}" não foi aprovado: ${note.data}`,
    });
    res.json(servicoParaPainel(data));
  } catch (err) { next(err); }
}
adminServices.post('/:id/approve', (req, res, next) => decidir(req, res, next, true));
adminServices.post('/:id/reject', (req, res, next) => decidir(req, res, next, false));
