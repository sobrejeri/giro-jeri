// Atribuição de venda direta por link de operador (/c/<slug>).
// Guardada em localStorage para sobreviver à navegação; expira em 7 dias.
import { lojaAberta } from './lojaAberta.js'

// Só o link /c/ grava aqui. Visitar a loja da agência (/loja/<@>) NÃO: a loja já
// sabe de quem é, e a marca dela seguia no site oficial por 7 dias, com a faixa
// "Reservando com…" e as reservas indo para a agência. A chave antiga (v1)
// misturava os dois casos, por isso é apagada.
const KEY = 'turiva_partner_v2'
try { localStorage.removeItem('turiva_partner_v1') } catch { /* sem armazenamento */ }
const TTL_MS = 7 * 24 * 60 * 60 * 1000

export function setPartner({ slug, name, photo }) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ slug, name, photo: photo || null, ts: Date.now() }))
  } catch { /* storage cheio/indisponível — segue sem atribuição */ }
}

// Dentro da loja de uma agência a venda é sempre dela, mesmo com outra loja
// aberta em outra aba (o localStorage é o mesmo para as duas).
export function getPartner() {
  const loja = lojaAberta()
  if (loja) return loja.parceiro
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const p = JSON.parse(raw)
    if (!p?.slug || Date.now() - (p.ts || 0) > TTL_MS) { clearPartner(); return null }
    return p
  } catch { return null }
}

export function clearPartner() {
  try { localStorage.removeItem(KEY) } catch { /* no-op */ }
}
