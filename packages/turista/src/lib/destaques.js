// Destaques do perfil: de quem são e o que abre ao tocar.

/** Fotos e vídeos do destaque. Sem nenhum, a capa vira a foto que abre. */
export function itensDoDestaque(destaque) {
  const itens = (destaque?.stories || []).filter((s) => s?.media_url)
  if (itens.length || !destaque?.cover_image_url) return itens
  return [{ id: `capa-${destaque.id}`, media_url: destaque.cover_image_url, media_type: 'image', soCapa: true }]
}

/** Capa do círculo: a escolhida ou a primeira foto. */
export const capaDoDestaque = (destaque) => destaque?.cover_image_url
  || (destaque?.stories || []).find((s) => s?.media_url && s.media_type !== 'video')?.media_url || null

/** Agências que aparecem na Descubra (o autor de cada publicação). */
export const agenciasDoFeed = (posts) => new Set((posts || [])
  .filter((p) => p?.author_type === 'operator' && p.created_by_user_id).map((p) => p.created_by_user_id))

/** Destaque da Turiva? O servidor informa; sem a informação, vale o autor. */
export const destaqueDaTuriva = (destaque, agencias = new Set()) => (typeof destaque?.da_turiva === 'boolean'
  ? destaque.da_turiva : !agencias.has(destaque?.created_by_user_id))
