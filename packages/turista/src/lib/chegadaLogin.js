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
export const CADASTRO_AGENCIA = `${PAINEL}/cadastro`
