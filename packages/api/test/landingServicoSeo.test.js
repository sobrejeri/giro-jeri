// Página pública do serviço (conteudo.turivabrasil.com) mais vendedora (18/12/2026).
import { test } from 'node:test'
import assert from 'node:assert/strict'
process.env.SUPABASE_URL ||= 'http://localhost'
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'teste'
const { catalogItem, renderCatalogItem } = await import('../src/routes/catalogSeo.js')

const row = { id: 'aa58ebd5-7379-4cac-83c8-fe71467c89f3', origin_name: 'Fortaleza', destination_name: 'Jericoacoara', cover_image_url: 'https://example.com/r.jpg',
  description: 'INFORMAÇÕES DO SERVIÇO:\n• Duração da viagem: Aproximadamente 4h30 (cerca de 300 km).\n• Veículos disponíveis: Carros 4x4 (Hilux, SW4).\n• Valor não incluso taxa de entrada na vila.',
  transfers: { name: 'Transfer privativo' } }

test('organiza o texto do admin: etiquetas, lista com ícone e aviso destacado', () => {
  const html = renderCatalogItem(catalogItem('transfers', row))
  assert.match(html, /≈ 4h30 \(cerca de 300 km\)/)
  assert.match(html, /<strong>Veículos disponíveis:<\/strong> Carros 4x4/)
  assert.match(html, /<li class="aviso">/)
  assert.equal((html.match(/<h[23]>Informações do serviço<\/h[23]>/gi) || []).length, 1, 'título não repete na página')
})

test('chamadas para reservar e WhatsApp oficial, sem script e sem preço inventado', () => {
  const html = renderCatalogItem(catalogItem('transfers', row))
  assert.match(html, /href="https:\/\/turivabrasil\.com\/transfers\/\?rota=aa58ebd5/)
  assert.match(html, /https:\/\/wa\.me\/5588981581999\?text=/)
  assert.match(html, /class="barra"/)
  assert.doesNotMatch(html, /<script|R\$/)
})
