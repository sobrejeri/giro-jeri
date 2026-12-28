import { CHAVES_SESSAO } from '../../../operador/src/lib/chavesSessao.js'

// Número já conhecido digitado em outra tela (cadastro de agência, por exemplo):
// ele chega no login depois do #, que não vai para o servidor nem para o histórico
// de acessos, e a pessoa cai direto na etapa do código.
export function lerChegada(hash = window.location.hash) {
  const p = new URLSearchParams(String(hash || '').replace(/^#/, '')), cru = p.get('zap') || '', d = cru.replace(/\D/g, '').slice(0, 15)
  // Sem o + na frente é número do Brasil, com ou sem o 55.
  return d.length >= 10 ? { telefone: (cru.trim().startsWith('+') || /^55\d{10,11}$/.test(d) ? '+' : '+55') + d, de: p.get('de') === 'agencia' ? 'agencia' : null } : null
}

// O painel mora no mesmo domínio, em /operador/.
const PAINEL = import.meta.env?.VITE_OPERADOR_URL || (typeof window !== 'undefined' ? window.location.origin + '/operador' : '')
export const loginDoPainel = (telefone) => `${PAINEL}/login#zap=${encodeURIComponent(String(telefone || '').replace(/[^\d+]/g, ''))}`

// Agência ou vendedor que confirmou o código aqui no site: a sessão é guardada nas
// chaves do painel e ele abre com a pessoa dentro. Só dá quando os dois estão no
// mesmo domínio; fora disso a pessoa termina de entrar pela tela do painel.
export const painelAqui = () => { try { return new URL(PAINEL).origin === window.location.origin } catch { return false } }
export function entrarNoPainel({ user, token, refresh_token }) {
  localStorage.setItem(CHAVES_SESSAO.user, JSON.stringify(user))
  localStorage.setItem(CHAVES_SESSAO.token, token)
  localStorage.setItem(CHAVES_SESSAO.refresh, refresh_token)
  window.location.replace(PAINEL + '/')
}
export const LOGIN_PAINEL = `${PAINEL}/login`
export const CADASTRO_AGENCIA = `${PAINEL}/cadastro`
