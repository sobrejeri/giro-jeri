import { destinoSeguro } from './destinoSeguro.js'

// Link direto (turivabrasil.com/loja/<@>, /minhas-reservas/<id>…): o 404.html
// do GitHub Pages guarda o endereço em sessionStorage e volta para a raiz. Aqui
// devolvemos o endereço ANTES de o roteador montar. Feito depois, num efeito,
// a tela inicial redirecionava para /passeios por cima e o link se perdia.
export function restaurarLinkDireto(janela = window) {
  try {
    const salvo = janela.sessionStorage.getItem('spa_redirect')
    if (!salvo) return
    janela.sessionStorage.removeItem('spa_redirect')
    const destino = destinoSeguro(salvo)
    if (destino !== '/') janela.history.replaceState(null, '', destino)
  } catch { /* sem sessionStorage: abre a tela inicial */ }
}
