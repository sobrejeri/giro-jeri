// Perfil no visual novo da Lojinha, só no celular (aprovado pelo dono em
// 12/11/2026). Desde 19/12/2026 vale para admin e operador; o turista tem o
// visual branco próprio. O PC não muda: as regras ficam no @media do CSS e a versão de
// PC é outro componente.

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const ler = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8')
const perfil = ler('../../turista/src/pages/Profile.jsx')
const css = ler('../../turista/src/pages/ToursVisual2026.css')

test('Perfil usa o escopo do visual novo e importa o CSS dele', () => {
  assert.match(perfil, /<div className="lg:hidden min-h-full pb-4 turiva-tours-visual2026 t2026-profile">/)
  assert.match(perfil, /from '\.\.\/components\/ProfilePostsFeed'\nimport '\.\/ToursVisual2026\.css'/, 'import fora de qualquer import { … } de várias linhas')
})

test('o comentário dentro do fragmento é de JSX (um // apareceria como texto na tela)', () => {
  const inicio = perfil.indexOf('turiva-tours-visual2026 t2026-profile">')
  const linhaSeguinte = perfil.slice(inicio).split('\n')[1]
  assert.match(linhaSeguinte, /^\s*\{\/\*.*\*\/\}\s*$/)
})

test('cabeçalho laranja que rola com a página e 1º cartão sobre a borda dele', () => {
  assert.match(perfil, /<header className="t2026-profile-header /)
  assert.match(perfil, /<main className="t2026-profile-main /)
  assert.match(css, /\.t2026-profile-header \{\s*position: relative;\s*top: auto;/, 'no celular não fica preso no topo')
  assert.match(css, /\.t2026-profile-header \{[^}]*linear-gradient\(122deg,#e84303 0%,#ff6400 58%,#ff8d11 100%\)/, 'mesmo laranja da Lojinha')
  assert.match(css, /\.t2026-profile-header h1 \{[^}]*color: white;/)
  assert.match(css, /\.t2026-profile-main > :first-child \{[^}]*margin-top: -32px;/, 'atravessa a borda, como o "Saindo de"')
  assert.match(css, /\.t2026-profile-main > button \{[^}]*border-radius: 22px;/, 'cards no padrão da Lojinha')
})

test('perfil do turista (19/12/2026): fundo branco, sem cartões, pontos em seção plana', () => {
  assert.match(perfil, /if \(!isCreator\) return \(/)
  assert.match(perfil, /lg:hidden min-h-\[calc\(100dvh-68px\)\] bg-white/)
  assert.match(perfil, /<section id="perfil-dados"/)
  assert.match(perfil, /function PontosCard\(\{ token \}\)[\s\S]*?<section className="px-4 py-4">/)
  assert.match(perfil, /aria-label="Atalhos"/)
})

test('tudo isso vale só no celular (o PC continua igual)', () => {
  const inicioMedia = css.indexOf('@media (max-width: 1023px)')
  assert.notEqual(inicioMedia, -1)
  for (const c of ['.t2026-profile-header', '.t2026-profile-main']) {
    assert.ok(css.indexOf(c) > inicioMedia, `${c} dentro do @media de celular`)
  }
})

test('perfil sem login não quebra (dados pessoais só com usuário logado)', () => {
  assert.match(perfil, /const dadosConteudo = !user \? null : \(/)
})

test('visitante vê o convite com o que a conta oferece e o botão de criar conta', () => {
  assert.match(perfil, /Sua viagem a Jeri<br \/>num só lugar/)
  assert.match(perfil, /Criar conta grátis/)
  assert.match(perfil, /Ganhe 1 ponto a cada R\$ 1 em reservas pagas\./)
})

test('minhas reservas no celular: cabeçalho branco, abas sublinhadas, cada reserva num cartão solto', () => {
  const bloco = css.slice(css.indexOf('/* Minhas reservas no celular (19/12/2026)'))
  assert.match(bloco, /\.t2026-bookings \.t2026-bookings-header \{[^}]*background: #fff;/)
  assert.match(bloco, /\.t2026-bookings-list > \* \{[^}]*border: 1px solid[^}]*border-radius: 18px;[^}]*\}/)
  assert.match(bloco, /span\.absolute \{ display: block;/)
})
