// Serviços próprios da agência: passeios "sob cotação" com dono, que só vão ao
// ar depois da aprovação do admin. Os pedidos de cotação deles vão só para a
// agência dona (ver tourQuotes.js).
import { z } from 'zod';

export const servicoSchema = z.object({
  name:              z.string().trim().min(3, 'Dê um nome ao serviço').max(120),
  short_description: z.string().trim().min(10, 'Descreva o serviço em uma frase').max(300),
  full_description:  z.string().trim().max(3000).optional().transform(v => v || null),
  duration_hours:    z.coerce.number().positive().max(240).nullable().optional(),
  price_from:        z.coerce.number().positive().max(100000).nullable().optional(),
  photo_data:        z.string().regex(/^data:image\/(jpeg|png|webp);base64,/, 'Foto inválida').optional(),
}).strict();

const base = (nome) => String(nome).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'servico';
export const slugServico = (nome, sufixo) => base(nome) + '-' + String(sufixo).replace(/[^a-z0-9]/gi, '').slice(0, 8).toLowerCase();

export const STATUS_SERVICO = { pending: 'Aguardando aprovação', approved: 'Aprovado', rejected: 'Recusado', archived: 'Arquivado' };

// Campos que, ao mudar, pedem nova aprovação.
export const CAMPOS_REVISAO = ['name', 'short_description', 'full_description', 'cover_image_url'];

export function servicoParaPainel(t) {
  return {
    id: t.id, name: t.name, short_description: t.short_description || '', full_description: t.full_description || '',
    duration_hours: t.duration_hours != null ? Number(t.duration_hours) : null,
    price_from: t.price_from_hint != null ? Number(t.price_from_hint) : null,
    cover_image_url: t.cover_image_url || null,
    status: t.approval_status || 'pending', approval_note: t.approval_note || null,
    is_active: t.is_active === true, created_at: t.created_at,
  };
}

// Quem pode ver/cotar um pedido de cotação: catálogo da Turiva = todos;
// serviço de agência = só a dona (e o admin).
export const podeVerCotacao = (dono, user) => !dono || user?.user_type === 'admin' || dono === user?.id;
