// ── partner.js ─────────────────────────────────────────
// Link direto por operador (/c/<slug> no app do turista). Leitura PÚBLICA
// do mínimo necessário para o selo "Reservando com X" — nunca expõe telefone,
// e-mail ou dados de recebimento. A atribuição real acontece no servidor, em
// /payments/request e /payments/cart-request (resolvendo o slug de novo lá).
import { Router } from 'express';
import { supabase } from '../supabase.js';
import rateLimit from 'express-rate-limit';
import { cnpjPublico } from '../lib/cnpjPublico.js';
import { lerLoja, lojaPublica } from '../lib/lojaAgencia.js';
import { agenciaBloqueada, semBloqueadas } from '../services/mensalidade.js';
import { garantirSlugParceiro } from '../services/partnerSlug.js';

export const partnerRouter = Router();
// Impede que alguém infle os números da loja num laço.
const limiteMovimento = rateLimit({ windowMs: 10 * 60 * 1000, max: 30, message: { error: 'Muitas requisições.' } });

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
  // Conta criada fora do cadastro pode ter hífen no @: o painel mostra esse endereço, então ele abre.
  if (!/^[a-z0-9](?:[a-z0-9._-]{1,28}[a-z0-9])$/.test(s)) return null;
  const { data, error } = await supabase.from('users').select('id, full_name, profile_photo_url, partner_slug')
    .eq('username', s).eq('user_type', 'operator').eq('is_active', true).maybeSingle();
  if (error && error.code !== '42703') throw error; // falha não é "loja não encontrada"
  if (!data) return null;
  // Agência nova ainda sem o código do link: cria aqui para a loja abrir.
  return { ...data, partner_slug: await garantirSlugParceiro(data) };
}

// Lojas no ar, para a prévia do link no WhatsApp (páginas geradas na
// publicação do site). Só o que a própria loja já mostra a qualquer visitante.
partnerRouter.get('/lojas/publicas', async (_req, res, next) => {
  try {
    const { data, error } = await supabase.from('users')
      .select('id, full_name, username, partner_slug, profile_photo_url, cover_photo_url, store_settings')
      .eq('user_type', 'operator').eq('is_active', true).not('store_settings', 'is', null).limit(1000);
    if (error) throw error;
    const abertas = (await semBloqueadas(data || [])).filter((u) => lerLoja(u.store_settings).active);
    res.set('Cache-Control', 'public, max-age=300').json(abertas.map((u) => {
      const l = lojaPublica(u.store_settings, u.cover_photo_url);
      return { slugs: [u.username, u.partner_slug].filter(Boolean), nome: l.nome || u.full_name, texto: l.bio, cidade: l.city, capa: l.cover_url, foto: u.profile_photo_url || null };
    }));
  } catch (err) { next(err); }
});

// Movimento da loja: só a contagem do dia, sem guardar quem visitou.
partnerRouter.post('/:slug/movimento', limiteMovimento, async (req, res) => {
  res.status(204).end();
  try {
    const p = await resolvePartner(req.params.slug) || await resolverEnderecoDaLoja(req.params.slug);
    if (p) await supabase.rpc('contar_movimento_loja', { p_operator: p.id, p_contato: req.body?.tipo === 'contato' });
  } catch (e) { console.error('[loja] contagem falhou:', e.message); }
});

partnerRouter.get('/:slug', async (req, res, next) => {
  try {
    // O @ da agência (/loja/<@>) ou o slug do link /c/.
    // A resposta sempre devolve o slug do link /c/: é ele que atribui a venda.
    const p = await resolvePartner(req.params.slug) || await resolverEnderecoDaLoja(req.params.slug);
    if (!p) return res.status(404).json({ error: 'Link de operador não encontrado' });
    // id público do operador (o mesmo do perfil /op/:id): a lojinha usa para
    // buscar os passeios dele.
    // Nome escolhido em "Minha loja": a loja já abre com ele, sem piscar o do cadastro.
    const [{ data: l }, { data: empresa }] = await Promise.all([
      supabase.from('users').select('store_settings').eq('id', p.id).maybeSingle(),
      // Consulta apenas documento empresarial; não lê o CPF de uma conta física.
      supabase.from('users').select('document_type, document_number').eq('id', p.id).eq('user_type', 'operator').eq('document_type', 'cnpj').maybeSingle(),
    ]);
    res.json({ id: p.id, slug: p.partner_slug, name: p.full_name, loja_nome: lerLoja(l?.store_settings).nome, photo: p.profile_photo_url || null, cnpj: cnpjPublico(empresa) });
  } catch (err) { next(err); }
});
