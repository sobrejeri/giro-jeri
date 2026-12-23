// Código do link da agência (/c/<slug>), usado também para atribuir a venda.
// A migration 054 só criou o código de quem já existia; aqui ele nasce para as
// agências novas. Sempre tem hífen, então nunca se confunde com um @.
import { supabase } from '../supabase.js';

export function slugParceiro(nome, id, tamanho = 4) {
  const base = String(nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50).replace(/-+$/, '') || 'agencia';
  return `${base}-${String(id).replace(/-/g, '').slice(0, tamanho)}`;
}

// Devolve o código, criando se faltar. Melhor esforço: null se não der.
export async function garantirSlugParceiro(user, db = supabase) {
  if (user?.partner_slug) return user.partner_slug;
  if (!user?.id) return null;
  for (const tamanho of [4, 8, 16]) {
    const novo = slugParceiro(user.full_name, user.id, tamanho);
    const { data, error } = await db.from('users').update({ partner_slug: novo })
      .eq('id', user.id).is('partner_slug', null).select('partner_slug').maybeSingle();
    if (!error && data) return data.partner_slug;
    if (error?.code === '23505') continue; // já usado por outra agência
    if (error) return null;
    // Nada gravado: outro acesso criou primeiro.
    const { data: atual } = await db.from('users').select('partner_slug').eq('id', user.id).maybeSingle();
    return atual?.partner_slug || null;
  }
  return null;
}
