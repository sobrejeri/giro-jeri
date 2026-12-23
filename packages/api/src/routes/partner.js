// ── partner.js ─────────────────────────────────────────
// Link direto por operador (/c/<slug> no app do turista). Leitura PÚBLICA
// do mínimo necessário para o selo "Reservando com X" — nunca expõe telefone,
// e-mail ou dados de recebimento. A atribuição real acontece no servidor, em
// /payments/request e /payments/cart-request (resolvendo o slug de novo lá).
import { Router } from 'express';
import { supabase } from '../supabase.js';
import { agenciaBloqueada } from '../services/mensalidade.js';
import { garantirSlugParceiro } from '../services/partnerSlug.js';

export const partnerRouter = Router();

// Resolve um slug para os dados públicos do operador ativo.
export async function resolvePartner(slug) {
  if (!slug || typeof slug !== 'string') return null;
  const { data } = await supabase
    .from('users')
    .select('id, full_name, profile_photo_url, partner_slug')
    .eq('partner_slug', slug.toLowerCase().trim())
    .eq('user_type', 'operator')
    .eq('is_active', true)
    .maybeSingle();
  return data || null;
}

// Quem recebe a venda do link. Agência com a mensalidade vencida não atende:
// a reserva segue para a fila geral, e o cliente não fica sem ninguém.
export async function parceiroDaVenda(slug) {
  const p = await resolvePartner(slug);
  return p && !(await agenciaBloqueada(p.id)) ? p : null;
}

// Endereço da lojinha: o @ da agência (turivabrasil.com/loja/<@>).
async function resolverEnderecoDaLoja(slug) {
  const s = String(slug || '').toLowerCase().trim().replace(/^@/, '');
  if (!/^[a-z0-9](?:[a-z0-9._]{1,28}[a-z0-9])$/.test(s)) return null;
  const { data, error } = await supabase.from('users').select('id, full_name, profile_photo_url, partner_slug')
    .eq('username', s).eq('user_type', 'operator').eq('is_active', true).maybeSingle();
  if (error || !data) return null;
  // Agência nova ainda sem o código do link: cria aqui para a loja abrir.
  return { ...data, partner_slug: await garantirSlugParceiro(data) };
}

partnerRouter.get('/:slug', async (req, res, next) => {
  try {
    // O @ da agência (/loja/<@>) ou o slug do link /c/.
    // A resposta sempre devolve o slug do link /c/: é ele que atribui a venda.
    const p = await resolvePartner(req.params.slug) || await resolverEnderecoDaLoja(req.params.slug);
    if (!p) return res.status(404).json({ error: 'Link de operador não encontrado' });
    // id público do operador (o mesmo do perfil /op/:id): a lojinha usa para
    // buscar os passeios dele.
    res.json({ id: p.id, slug: p.partner_slug, name: p.full_name, photo: p.profile_photo_url || null });
  } catch (err) { next(err); }
});
