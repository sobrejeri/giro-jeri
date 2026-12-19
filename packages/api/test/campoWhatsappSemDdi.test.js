// Campo de WhatsApp: o código do país fica só no botão ao lado (19/12/2026).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const ler = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
const campo = ler('../../turista/src/components/PhoneInput.jsx')

test('o exemplo dentro do campo não repete o +55', () => {
  for (const loc of ['pt', 'en', 'es']) {
    const json = ler(`../../turista/src/i18n/locales/${loc}.json`)
    assert.doesNotMatch(json, /"(whatsapp|phone)Placeholder": "\+55/, loc)
  }
  assert.match(campo, /placeholder && !placeholder\.includes\('\+'\)/)
})

test('formata (88) 99999-9999 e tira o código do país repetido ao colar', () => {
  assert.match(campo, /function formatarBR\(d\)/)
  assert.match(campo, /if \(d\.startsWith\(country\[1\]\)\) d = d\.slice\(country\[1\]\.length\)/)
  assert.match(campo, /autoComplete="tel-national"/)
})
