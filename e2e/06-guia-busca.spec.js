import { test, expect, devices } from '@playwright/test'

const tourId = '00000000-0000-4000-8000-000000000097'
const articleId = '00000000-0000-4000-8000-000000000098'
const fixedSlug = 'pedra-furada'
const dynamic = {
  slug: 'enseada-homologacao', name: 'Enseada de homologação', region: 'regiao',
  municipality: 'Local de teste', type: 'Praia', summary: 'Texto de homologação.',
  sections: [{ title: 'Visita', text: 'Informação para o teste.' }, { title: 'História', text: 'Relato da comunidade.' }],
  is_published: true, source_url: 'https://example.org/referencia',
}
const post = { id: tourId, title: 'Notícia do ponto', destination_slug: fixedSlug, is_published: true }
const article = { id: articleId, category: 'historia', title: 'Memória da comunidade', body: 'Entrevista da comunidade.',
  source_url: 'https://example.org/entrevista', is_published: true }

async function publicEndpoints(page) {
  await page.route('https://**', request => request.abort())
  await page.route(url => ['127.0.0.1', 'localhost'].includes(url.hostname) && url.pathname.startsWith('/api/'), route => {
    const { pathname, searchParams } = new URL(route.request().url())
    const json = data => route.fulfill({ json: data })
    if (pathname === '/api/guide-destinations') {
      return json({ available: true, data: [dynamic, { ...dynamic, slug: 'ponto-oculto', name: 'Ponto oculto', is_published: false }] })
    }
    if (pathname === '/api/guide-content') {
      const slug = searchParams.get('destination')
      return json({ data: [
        { ...article, destination_slug: slug || dynamic.slug },
        { ...article, destination_slug: slug || dynamic.slug, id: tourId, title: 'Entrevista em rascunho', is_published: false },
      ] })
    }
    if (pathname === '/api/feed') return json([post])
    if (pathname === '/api/tours') return json([{ id: tourId, name: 'Passeio cadastrado', is_active: true, is_private_enabled: true }])
    if (pathname === '/api/guide-resources/' + dynamic.slug) return json({ media: [{ id: articleId, media_type: 'video', caption: 'Vídeo autorizado do destino', credit: '@autor', url: 'https://conteudo.turivabrasil.com/api/guide-resources/'+dynamic.slug+'/media/'+articleId }], tours: [{ id: tourId, name: 'Passeio cadastrado' }] })
    if (pathname === '/api/guide-resources/' + fixedSlug) return json({ media: [], tours: [] })
    if (pathname === '/api/guide-resources/itinerary/tours') return json({ tours: [{ id: tourId, name: 'Passeio cadastrado', stops: [dynamic.slug] }] })
    return json([])
  })
}

test.use({ serviceWorkers: 'block', launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } })

for (const [name, device] of [['desktop', devices['Desktop Chrome']], ['celular', devices['Pixel 5']]]) {
  test.describe('Busca regional no ' + name, () => {
    test.use({ viewport: device.viewport, isMobile: device.isMobile, hasTouch: device.hasTouch, userAgent: device.userAgent })

    test('filtra o ponto cadastrado, monta o roteiro e identifica os links do artigo e do passeio', async ({ page }) => {
      await publicEndpoints(page)
      await page.goto('/eventos/?aba=guia')
      const main = page.getByRole('main')
      const region = main.getByRole('combobox', { name: 'Pesquisar em' })
      await region.selectOption('destino:' + dynamic.slug)
      await expect(region.getByRole('option', { name: 'Ponto oculto' })).toHaveCount(0)
      const itinerary = page.locator('#meu-roteiro')
      // Desde 19/12 o roteiro começa recolhido em uma linha.
      await itinerary.getByRole('button', { name: /Meu roteiro/ }).click()
      await itinerary.getByRole('combobox').selectOption(dynamic.slug)
      await itinerary.getByRole('button', { name: 'Adicionar parada' }).click()
      const servicePath = '/passeios/?passeio=' + tourId
      await expect(itinerary.getByRole('link', { name: 'Passeio cadastrado' })).toHaveAttribute('href', servicePath)

      const question = main.getByRole('textbox', { name: 'Pergunta ou pesquisa turística' })
      await question.fill('memoria')
      await main.getByRole('button', { name: 'Buscar', exact: true }).click()
      const canonical = 'https://conteudo.turivabrasil.com/destinos/' + dynamic.slug + '/'
      await expect(main.getByRole('link', { name: 'Ler no destino' })).toHaveAttribute('href', canonical + '#conteudo-' + articleId)
      await expect(main.getByText('Entrevista em rascunho')).toHaveCount(0)
      await question.fill('passeio')
      await main.getByRole('button', { name: 'Buscar', exact: true }).click()
      await main.getByRole('button', { name: 'Passeios e roteiros' }).click()
      await expect(main.getByRole('link', { name: 'Ver passeio', exact: true })).toHaveAttribute('href', servicePath)
    })

    test('abre perfil dinâmico por link direto e mostra vídeo, crédito e artigo', async ({ page }) => {
      await publicEndpoints(page)
      await page.goto('/destinos/' + dynamic.slug + '/?utm_source=chatgpt.com')
      const main = page.getByRole('main')
      await expect(main.getByRole('heading', {name: dynamic.name, exact:true})).toBeVisible()
      await expect(main.getByRole('heading', {name:'Local não encontrado'})).toHaveCount(0)
      await expect(main.locator('#galeria-destino video')).toHaveAttribute('src','https://conteudo.turivabrasil.com/api/guide-resources/'+dynamic.slug+'/media/'+articleId)
      await expect(main.locator('#galeria-destino').getByText('@autor',{exact:true})).toBeVisible()
      await expect(main.getByRole('heading',{name:article.title})).toBeVisible()
      await expect(main.getByText('Entrevista em rascunho')).toHaveCount(0)
      await expect(page.locator('meta[name="robots"][content="noindex"]')).toHaveCount(0)
    })

    test('abre o artigo fixo por âncora e alcança o post com SEO desligado', async ({ page }) => {
      await publicEndpoints(page)
      await page.goto('/destinos/' + fixedSlug + '/#conteudo-' + articleId)
      await expect(page.locator('#conteudo-' + articleId)).toBeInViewport()
      const main = page.getByRole('main')
      await expect(main.getByRole('link', { name: 'Ver publicação' })).toHaveAttribute('href', '/eventos/#publicacao-' + tourId)
      // A busca interna saiu da página do destino (19/12): artigo e publicação ficam à vista.
      await expect(main.getByRole('searchbox', { name: 'Pesquisar neste destino' })).toHaveCount(0)
      await expect(main.getByRole('heading', { name: article.title })).toBeVisible()
      await expect(main.getByText(post.title).first()).toBeVisible()
      await page.goto('/destinos/ponto-oculto/')
      await expect(main.getByRole('heading', { name: 'Local não encontrado' })).toBeVisible()
      await expect(page.locator('meta[name="robots"][content="noindex"]')).toHaveCount(1)
    })
  })
}
