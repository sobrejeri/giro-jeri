// Lojinha da agência (/loja/<slug> no app do turista). As configurações ficam
// em users.store_settings (JSONB). O WhatsApp só é exposto quando a própria
// agência o cadastra aqui e liga a loja: o telefone do cadastro nunca sai.
import { z } from 'zod';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const CORES_LOJA = ['#e35400', '#0e7c86', '#1d4ed8', '#7c3aed', '#be185d', '#15803d', '#111827'];

const texto = (max) => z.string().trim().max(max).transform(v => v || null).nullable().optional();
export const lojaSchema = z.object({
  active:    z.boolean().optional(),
  whatsapp:  z.string().trim().transform(v => { const d = v.replace(/\D/g, ''); return d.length === 10 || d.length === 11 ? '55' + d : d }).refine(v => v === '' || (v.length >= 12 && v.length <= 13), 'WhatsApp inválido: use DDD e número').transform(v => v || null).nullable().optional(),
  bio:       texto(280),
  city:      texto(60),
  instagram: z.string().trim().max(100).transform(v => v.replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/\/.*$/, ''))
    .refine(v => v === '' || /^[a-z0-9._]{1,30}$/i.test(v), 'Instagram inválido').transform(v => v || null).nullable().optional(),
  color:     z.enum(CORES_LOJA).nullable().optional(),
  // Passeios da Turiva que a agência ativou na vitrine (só vitrine: não muda
  // quais pedidos ela recebe).
  tour_ids:  z.array(z.string().uuid()).max(60).transform(a => [...new Set(a)]).optional(),
}).strict();

// Normaliza o que veio do banco (pode ser null, de versão antiga, etc.).
export function lerLoja(raw) {
  const s = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
  const whatsapp = typeof s.whatsapp === 'string' && /^\d{12,13}$/.test(s.whatsapp) ? s.whatsapp : null;
  return {
    active: s.active === true && !!whatsapp,
    // Loja completa com a marca da agência. Só o admin libera (não está no
    // lojaSchema: a agência não consegue ligar sozinha).
    personalizada: s.personalizada === true,
    whatsapp,
    bio: str(s.bio, 280),
    city: str(s.city, 60),
    instagram: typeof s.instagram === 'string' && /^[a-z0-9._]{1,30}$/i.test(s.instagram) ? s.instagram : null,
    color: CORES_LOJA.includes(s.color) ? s.color : null,
    // null = ainda não escolheu (a vitrine segue os passeios do perfil).
    tour_ids: Array.isArray(s.tour_ids) ? s.tour_ids.filter(id => typeof id === 'string' && UUID.test(id)).slice(0, 60) : null,
  };
}

// Versão pública: sem loja ligada, nada de contato.
export function lojaPublica(raw, coverUrl) {
  const l = lerLoja(raw);
  const cover_url = typeof coverUrl === 'string' && /^https:\/\//.test(coverUrl) ? coverUrl : null;
  const { tour_ids, ...publico } = l; // eslint-disable-line no-unused-vars
  if (!l.active) return { active: false, personalizada: false, color: l.color, cover_url, bio: l.bio, city: l.city, instagram: null, whatsapp: null };
  return { ...publico, cover_url };
}

// O que o cartão da loja personalizada mostra além do nome e da foto. Só o que
// já é público no catálogo.
export const detalhesVitrine = (t) => ({
  short_description: t.short_description || null,
  duration_hours:    t.duration_hours ?? null,
  difficulty_level:  t.difficulty_level || null,
  max_people:        t.max_people ?? null,
});
