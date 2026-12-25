// Mídias da publicação em carrossel. A lista só é guardada quando há mais de
// uma; a primeira é sempre a capa (image_url/video_url), que as grades, os
// links e as páginas públicas já usam.
import { z } from 'zod';

export const MAX_MIDIAS = 10;
const endereco = z.string().max(3000).regex(/^https?:\/\//, 'Endereço da mídia inválido');
export const midiasSchema = z.array(z.object({
  type:   z.enum(['image', 'video']),
  url:    endereco,
  poster: endereco.nullable().optional(),
})).max(MAX_MIDIAS, `Até ${MAX_MIDIAS} fotos e vídeos por publicação`);

/** Banco sem a atualização do carrossel (coluna ou função ausente). */
export const semCarrossel = (e) => ['42703', 'PGRST204', '42883', 'PGRST202', '42P01', 'PGRST205'].includes(e?.code);

/** Acerta capa e lista a partir de `media`; sem `media`, devolve como veio. */
export function comCapa({ media, ...resto }) {
  if (media === undefined) return resto;
  const lista = (media || []).map(({ type, url, poster }) => ({ type, url, ...(type === 'video' && poster ? { poster } : {}) }));
  const capa = lista[0];
  return {
    ...resto,
    image_url: !capa ? null : capa.type === 'image' ? capa.url : (capa.poster || null),
    video_url: capa?.type === 'video' ? capa.url : null,
    media: lista.length > 1 ? lista : null,
  };
}

/** Foto que representa a publicação no aviso: a capa ou a primeira foto. */
export const fotoDoAviso = (p) => p?.image_url || (Array.isArray(p?.media) ? p.media.find((m) => m.type === 'image')?.url : null) || null;
