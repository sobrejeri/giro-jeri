// Lojas das agências no painel do admin (montado em /api/admin/agency-stores,
// exige admin). É aqui que a loja personalizada é liberada:
//   GET   /agency-stores       agências ativas e a situação da loja de cada uma
//   PATCH /agency-stores/:id   { personalizada: boolean }
import { Router } from 'express';
import { z } from 'zod';
import { supabase } from '../supabase.js';
import { lerLoja } from '../lib/lojaAgencia.js';

export const adminStores = Router();
const resumo = (u) => {
  const l = lerLoja(u.store_settings);
  return { id: u.id, name: u.full_name, photo: u.profile_photo_url || null, slug: u.username || u.partner_slug || null,
    active: l.active, personalizada: l.personalizada, services: l.tour_ids?.length || 0 };
};
const CAMPOS = 'id, operator_segment, full_name, username, partner_slug, profile_photo_url, store_settings';

adminStores.get('/', async (req, res, next) => {
  try {
    const { data, error } = await supabase.from('users').select(CAMPOS)
      .eq('user_type', 'operator').eq('is_active', true).order('full_name', { ascending: true });
    if (error?.code === '42703') return res.json({ available: false, stores: [] });
    if (error) throw error;
    res.json({ available: true, stores: (data || []).filter((u) => u.operator_segment !== 'parking').map(resumo) });
  } catch (err) { next(err); }
});

adminStores.patch('/:id', async (req, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    const corpo = z.object({ personalizada: z.boolean() }).strict().safeParse(req.body);
    if (!id.success || !corpo.success) return res.status(400).json({ error: 'Dados inválidos' });
    const { data: atual, error } = await supabase.from('users').select(CAMPOS)
      .eq('id', id.data).eq('user_type', 'operator').maybeSingle();
    if (error) throw error;
    if (!atual) return res.status(404).json({ error: 'Agência não encontrada' });
    const store_settings = { ...lerLoja(atual.store_settings), personalizada: corpo.data.personalizada };
    const { error: upErr } = await supabase.from('users').update({ store_settings, updated_at: new Date().toISOString() }).eq('id', id.data);
    if (upErr) throw upErr;
    await supabase.from('audit_logs').insert({
      user_id: req.user.id, entity_type: 'users', entity_id: id.data, action_type: 'update',
      old_values_json: { personalizada: lerLoja(atual.store_settings).personalizada }, new_values_json: { acao: 'loja_personalizada', ...corpo.data },
    });
    res.json(resumo({ ...atual, store_settings }));
  } catch (err) { next(err); }
});
