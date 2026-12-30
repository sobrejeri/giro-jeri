// Lojas das agências no painel do admin (montado em /api/admin/agency-stores,
// exige admin). É aqui que a loja personalizada é liberada:
//   GET   /agency-stores       agências ativas e a situação da loja de cada uma
//   PATCH /agency-stores/:id   { personalizada: boolean }
//   PUT   /agency-stores/:id/servicos   { bloqueados: ['tour' | 'transfer' | 'rental'] }
import { Router } from 'express';
import { z } from 'zod';
import { supabase } from '../supabase.js';
import { lerLoja } from '../lib/lojaAgencia.js';
import { TIPOS_LIBERAVEIS, lerBloqueados } from '../lib/tiposLiberados.js';
import { esquecerExclusivos } from '../services/modalidades.js';
import { esquecerRegioesComServico } from '../services/regioesComServico.js';

export const adminStores = Router();
const resumo = (u) => {
  const l = lerLoja(u.store_settings);
  return { id: u.id, name: u.full_name, photo: u.profile_photo_url || null, slug: u.username || u.partner_slug || null,
    active: l.active, personalizada: l.personalizada, servicos_bloqueados: l.servicos_bloqueados };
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

// O que a agência pode fazer: passeios, translados e aluguel de veículos. Vale para os
// pedidos novos; o que ela já aceitou segue até o fim.
adminStores.put('/:id/servicos', async (req, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    const corpo = z.object({ bloqueados: z.array(z.enum(Object.keys(TIPOS_LIBERAVEIS))).max(3) }).strict().safeParse(req.body);
    if (!id.success || !corpo.success) return res.status(400).json({ error: 'Dados inválidos' });
    const servicos_bloqueados = lerBloqueados(corpo.data.bloqueados);
    if (servicos_bloqueados.length === 3) return res.status(400).json({ error: 'Deixe pelo menos um serviço liberado. Para parar a agência, desative a conta.' });
    const { data: atual, error } = await supabase.from('users').select(CAMPOS).eq('id', id.data).eq('user_type', 'operator').maybeSingle();
    if (error) throw error;
    if (!atual) return res.status(404).json({ error: 'Agência não encontrada' });
    if (atual.operator_segment === 'parking') return res.status(409).json({ error: 'Estacionamento não faz passeios, translados nem aluguel.' });
    const loja = lerLoja(atual.store_settings), store_settings = { ...loja, servicos_bloqueados };
    const { error: upErr } = await supabase.from('users').update({ store_settings, updated_at: new Date().toISOString() }).eq('id', id.data);
    if (upErr) throw upErr;
    esquecerExclusivos();
    esquecerRegioesComServico();
    await supabase.from('audit_logs').insert({
      user_id: req.user.id, entity_type: 'users', entity_id: id.data, action_type: 'update',
      old_values_json: { servicos_bloqueados: loja.servicos_bloqueados }, new_values_json: { acao: 'servicos_da_agencia', servicos_bloqueados },
    });
    res.json(resumo({ ...atual, store_settings }));
  } catch (err) { next(err); }
});
