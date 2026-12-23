// A loja da agência é decidida pelo ENDEREÇO, nunca pela memória do aparelho:
//   turivabrasil.com/loja/<@>/…  → loja daquela agência, em qualquer tela
//   turivabrasil.com/…           → Turiva oficial
// O roteador da loja usa /loja/<@> como raiz (basename), então qualquer
// navegação interna continua na agência: atualizar, voltar, abrir em outra aba
// ou reenviar o link mantém a mesma loja, e duas lojas abertas não se misturam.
const base = () => import.meta.env?.BASE_URL || '/'
const LOJA = /^loja\/(@?[a-z0-9][a-z0-9._-]{0,79})(?=\/|$)/i

/** @ (ou código) da loja no endereço, ou null no Turiva oficial. */
export function lojaAtual(caminho = window.location.pathname, raiz = base()) {
  const resto = caminho.startsWith(raiz) ? caminho.slice(raiz.length) : ''
  return resto.match(LOJA)?.[1] || null
}

/** Raiz da navegação: "/loja/<@>/" dentro da loja, "/" no Turiva oficial. */
export function raizDoApp(caminho = window.location.pathname, raiz = base()) {
  const loja = lojaAtual(caminho, raiz)
  return loja ? `${raiz}loja/${loja}/` : raiz
}

/** Link comum (<a href>) para uma tela interna, sem sair da loja. */
export const linkInterno = (destino) => raizDoApp() + String(destino).replace(/^\/+/, '')
