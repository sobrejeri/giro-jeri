// Perfis na versão de PC alinhados ao celular (19/12/2026).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const ler = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
const desk = ler('../../turista/src/pages/ProfileDesktop.jsx')
const pub = ler('../../turista/src/pages/PerfilPublico.jsx')

test('perfil do turista no PC: sem capa e sem número inventado', () => {
  assert.doesNotMatch(desk, /Alterar capa/)
  assert.doesNotMatch(desk, /value: 0,\s+label: t\('profile\.stats\.reviews'\)/)
  assert.match(desk, /label: trocarMarca\('Pontos Turiva'\)/)
})

test('perfil sem login no PC tem o convite e o botão de criar conta', () => {
  assert.match(desk, /Sua viagem a Jeri num só lugar/)
  assert.match(desk, /Criar conta grátis/)
})

test('perfil público no PC no formato do Instagram (foto grande e coluna larga)', () => {
  assert.match(pub, /lg:max-w-\[935px\]/)
  assert.match(pub, /lg:w-\[150px\] lg:h-\[150px\]/)
  assert.match(pub, /<header className="lg:hidden/)
})

test('PC: o conteúdo para de crescer e fica centralizado; a vitrine usa mais largura e a foto do início vai de ponta a ponta', () => {
  const layout = ler('../../turista/src/components/layout/Layout.jsx')
  assert.match(layout, /lg:mx-auto ' \+ \(pathname === '\/' \? '' : vitrine \? 'lg:max-w-\[1760px\]' : 'lg:max-w-\[1440px\]'\)/)
})
