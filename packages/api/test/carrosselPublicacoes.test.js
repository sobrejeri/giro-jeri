// Publicação em carrossel (várias fotos e vídeos) e visualizações dos vídeos.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { MAX_MIDIAS, midiasSchema, comCapa, fotoDoAviso, semCarrossel } from '../src/lib/midiasPost.js'
import { midiasDoPost, ehCarrossel, temVideo, soVideo, camposDeMidia, mover, numeroCurto } from '../../shared/midias.mjs'
import { renderPublicPost } from '../src/routes/publicSeo.js'
const ler = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
const foto = (n) => ({ type: 'image', url: `https://m.example/${n}.jpg` })
const video = (n, poster) => ({ type: 'video', url: `https://m.example/${n}.mp4`, ...(poster ? { poster } : {}) })

test('a primeira mídia é a capa nos campos antigos', () => {
  assert.deepEqual(comCapa({ title: 'x', media: [foto(1), video(2)] }), { title: 'x', image_url: foto(1).url, video_url: null, media: [foto(1), video(2)] })
  assert.deepEqual(comCapa({ media: [video(1, 'https://m.example/c.jpg'), foto(2)] }), { image_url: 'https://m.example/c.jpg', video_url: video(1).url, media: [video(1, 'https://m.example/c.jpg'), foto(2)] })
})

test('uma mídia só não vira carrossel; sem mídia limpa a capa; sem o campo não mexe', () => {
  assert.deepEqual(comCapa({ media: [foto(1)] }), { image_url: foto(1).url, video_url: null, media: null })
  assert.deepEqual(comCapa({ media: [] }), { image_url: null, video_url: null, media: null })
  assert.deepEqual(comCapa({ title: 'só texto', image_url: 'a' }), { title: 'só texto', image_url: 'a' })
})

test('no máximo dez, só fotos e vídeos com endereço da internet', () => {
  assert.equal(MAX_MIDIAS, 10)
  assert.ok(midiasSchema.safeParse(Array.from({ length: 10 }, (_, i) => foto(i))).success)
  assert.ok(!midiasSchema.safeParse(Array.from({ length: 11 }, (_, i) => foto(i))).success)
  assert.ok(!midiasSchema.safeParse([{ type: 'image', url: 'javascript:alert(1)' }]).success)
  assert.ok(!midiasSchema.safeParse([{ type: 'audio', url: 'https://m.example/a' }]).success)
})

test('telas leem do mesmo jeito a publicação antiga e o carrossel', () => {
  assert.deepEqual(midiasDoPost({ image_url: 'a' }), [{ type: 'image', url: 'a' }])
  assert.deepEqual(midiasDoPost({ image_url: 'capa', video_url: 'v' }), [{ type: 'video', url: 'v', poster: 'capa' }])
  assert.deepEqual(midiasDoPost({}), [])
  const misto = { image_url: foto(1).url, media: [foto(1), video(2)] }
  assert.ok(ehCarrossel(misto) && temVideo(misto) && !soVideo(misto))
  assert.ok(soVideo({ video_url: 'v' }) && !ehCarrossel({ video_url: 'v' }))
  assert.ok(!soVideo({ image_url: 'a' }) && !soVideo({}))
})

test('o que a tela envia é o que o servidor guarda', () => {
  const e = camposDeMidia([{ ...foto(1), id: 3, previa: 'blob:x' }, { ...video(2), poster: undefined, pct: 100 }])
  assert.deepEqual(e, { image_url: foto(1).url, video_url: null, media: [foto(1), video(2)] })
  assert.deepEqual(comCapa(e), e)
})

test('mudar a ordem troca com o vizinho e não sai das pontas', () => {
  assert.deepEqual(mover(['a', 'b', 'c'], 2, -1), ['a', 'c', 'b'])
  assert.deepEqual(mover(['a', 'b'], 0, -1), ['a', 'b'])
  assert.deepEqual(mover(['a', 'b'], 1, 1), ['a', 'b'])
})

test('aviso aos clientes leva a capa ou a primeira foto', () => {
  assert.equal(fotoDoAviso({ image_url: 'a' }), 'a')
  assert.equal(fotoDoAviso({ media: [video(1), foto(2)] }), foto(2).url)
  assert.equal(fotoDoAviso({ video_url: 'v' }), null)
})

test('banco sem a atualização é reconhecido; outros erros não', () => {
  assert.ok(semCarrossel({ code: 'PGRST204' }) && semCarrossel({ code: 'PGRST202' }))
  assert.ok(!semCarrossel(null) && !semCarrossel({ code: '23505' }))
})

test('link compartilhado mostra todas as mídias, com o texto protegido', () => {
  const post = { id: '11111111-1111-4111-8111-111111111111', title: 'Pôr do sol "lindo"', image_url: foto(1).url, media: [foto(1), video(2), { type: 'image', url: 'javascript:1' }, foto(4)] }
  const html = renderPublicPost(post)
  assert.match(html, /class="media varias"/)
  assert.ok(html.includes(video(2).url) && html.includes(foto(4).url) && !html.includes('javascript:1'))
  assert.match(html, /Arraste para o lado: 3 fotos e vídeos/)
  assert.doesNotMatch(renderPublicPost({ ...post, media: null }), /varias" tabindex|Arraste/)
})

test('SQL: até dez mídias; visualização só de vídeo no ar, sem guardar quem assistiu e fechada ao público', () => {
  const sql = ler('../../../supabase/migrations/20270101100000_turiva_carrossel_e_visualizacoes.sql')
  assert.match(sql, /BETWEEN 2 AND 10/)
  assert.match(sql, /view_count = view_count \+ 1\s+WHERE id = p_post AND is_published/)
  assert.doesNotMatch(sql, /post_views|viewer/)
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.turiva_registrar_visualizacao\(uuid\) FROM PUBLIC, anon, authenticated/)
})

test('cada vez que toca 3 segundos conta; sair e voltar conta mais uma', () => {
  const uso = ler('../../turista/src/hooks/useVisualizacao.js')
  assert.match(uso, /const SEGUNDOS = 3/)
  assert.match(uso, /addEventListener\('playing', tocar\)/)
  assert.match(uso, /const sair = \(\) => \{ parar\(\); if \(!comControles && !el\.dataset\.atras\) \{ tocado = 0; contou = false \} \}/)
  assert.match(uso, /addEventListener\('pause', sair\)/)
  assert.doesNotMatch(uso, /localStorage/)
  for (const t of ['pages/Feed.jsx', 'components/ReelsViewer.jsx']) assert.match(ler('../../turista/src/' + t), /useVisualizacao\(/)
})

test('vídeo deitado não abre em tela cheia', () => {
  assert.match(ler('../../turista/src/pages/Feed.jsx'), /onOpenReels && !videoDeitado/)
  assert.match(ler('../../turista/src/components/ReelsViewer.jsx'), /!deitado\(p\.video_url\)/)
})

test('os três painéis usam o mesmo editor e números curtos', () => {
  for (const t of ['turista/src/components/FeedPublisher.jsx', 'operador/src/components/PublicarFeed.jsx', 'admin/src/components/CriarPublicacao.jsx', 'admin/src/pages/Feed.jsx']) assert.match(ler('../../' + t), /<EditorMidias m=/, t)
  assert.equal(numeroCurto(950), '950')
  assert.match(numeroCurto(1234), /^1,2\smil$/)
})

test('carrossel sempre em quadrado, preenchendo tudo, sem bordas nem fundos', () => {
  const c = ler('../../turista/src/components/CarrosselMidias.jsx')
  assert.doesNotMatch(c, /object-contain|blur/)
  assert.match(ler('../../turista/src/pages/Feed.jsx'), /aspectRatio: String\(carrossel \? 1 : proporcao\)/)
  assert.match(renderPublicPost({ id: '11111111-1111-4111-8111-111111111111', title: 'x', image_url: foto(1).url, media: [foto(1), foto(2)] }), /\.media\.varias>\*\{[^}]*aspect-ratio:1;object-fit:cover/)
})
