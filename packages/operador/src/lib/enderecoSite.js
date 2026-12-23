// Endereço do app do cliente. O painel roda em <domínio>/operador/ e o app do
// cliente fica na raiz do mesmo domínio (turivabrasil.com).
export const TURISTA_URL = import.meta.env.VITE_TURISTA_URL
  || (typeof window !== 'undefined' && !window.location.hostname.endsWith('github.io') && !/^(localhost|127\.)/.test(window.location.hostname)
    ? window.location.origin : 'https://turivabrasil.com')
