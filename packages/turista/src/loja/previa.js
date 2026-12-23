import { lojaAtual } from '../lib/lojaAtual.js'

// Prévia ao vivo: o painel da agência ("Minha loja") abre a própria loja num
// quadro e manda o que está sendo editado, antes de salvar. Só vale dentro de um
// quadro e só aceita mensagem do mesmo site, então link nenhum mexe na loja.
// Conferido na primeira tela, não ao carregar o arquivo: o endereço da loja que
// chega pelo 404.html só é restaurado depois dos imports (lib/linkDireto.js).
let previa
export function emPrevia() {
  if (previa === undefined) {
    try { previa = window.parent !== window && new URLSearchParams(window.location.search).get('previa') === '1' && !!lojaAtual() } catch { previa = false }
  }
  return previa
}

export function ouvirPrevia(aoMudar) {
  if (!emPrevia()) return undefined
  const origem = window.location.origin
  const ouvir = (e) => { if (e.origin === origem && e.source === window.parent && e.data?.tipo === 'loja-previa') aoMudar(e.data) }
  // Na prévia nenhum toque sai da loja (WhatsApp, Instagram).
  const segurar = (e) => { if (e.target.closest?.('a[target="_blank"]')) e.preventDefault() }
  window.addEventListener('message', ouvir)
  document.addEventListener('click', segurar, true)
  window.parent.postMessage({ tipo: 'loja-previa-pronta' }, origem)
  return () => { window.removeEventListener('message', ouvir); document.removeEventListener('click', segurar, true) }
}
