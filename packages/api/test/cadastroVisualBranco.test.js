// Tela de entrar/cadastrar no celular com fundo branco (19/12/2026).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const auth = readFileSync(new URL('../../turista/src/pages/Auth.jsx', import.meta.url), 'utf8')

test('fundo branco e título que acompanha a aba', () => {
  assert.match(auth, /min-h-screen flex flex-col lg:flex-row bg-white/)
  assert.match(auth, /tab === 'register' \? 'Crie sua conta'/)
  assert.match(auth, /É com ele que você entra no app\./)
})

test('o aceite dos termos continua obrigatório para criar a conta', () => {
  assert.match(auth, /disabled=\{loading \|\| !aceito\}/)
  assert.match(auth, /Política de Cancelamento/)
})
