// Quem publicou e o que a publicação é. Na Descubra há posts da Turiva e das
// agências: cada perfil mostra só os seus.

// Sem autor conhecido (publicação antiga), é da Turiva.
export const deAgencia = (post) => !!post?.author_type && post.author_type !== 'admin'
export const postsDaTuriva = (posts) => (posts || []).filter((p) => !deAgencia(p))

export const ehPromo = (post) => post?.kind === 'promo'
/** Evento é o que tem data ou horário marcado; foto e vídeo do dia a dia, não. */
export const ehEvento = (post) => !!post && !ehPromo(post) && !!(post.event_date || post.event_time)

/** Lugar da publicação: o informado, o destino vinculado ou a cidade da agência. */
export const localDoPost = (post) => post?.location || post?.destination_name || (deAgencia(post) ? post.author_city : '') || ''

/** Linha abaixo do nome: "Evento · Preá", "Salvador" ou nada. */
export const legendaDoPost = (post, t) => [
  ehPromo(post) ? t('feedPg.promoLabel') : ehEvento(post) ? t('feedPg.eventLabel') : '',
  localDoPost(post),
].filter(Boolean).join(' · ')
