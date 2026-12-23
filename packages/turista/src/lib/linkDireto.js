import { destinoSeguro } from './destinoSeguro.js'
import { raizDoApp } from './lojaAtual.js'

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

// O GitHub Pages tem pastas para as páginas públicas (passeios, transfers…): ao
// abrir ou recarregar /passeios ele devolve /passeios/. Com a barra no fim as
// telas não reconheciam o próprio endereço (o "Saindo de" aparecia duas vezes).
export function tirarBarraDoFim(janela = window) {
  const { pathname, search, hash } = janela.location
  const raiz = raizDoApp(pathname)
  if (pathname.length > raiz.length && pathname.endsWith('/')) janela.history.replaceState(janela.history.state, '', pathname.replace(/\/+$/, '') + search + hash)
}
