// Conversa com o chat "turivabrasil", igual no painel da agência e no site do
// cliente: lê a resposta que chega aos poucos e entende só o formato simples que
// o chat usa (parágrafo, lista, negrito, link).

/** Código de um serviço do catálogo (P = passeio, R = translado): vira cartão, não botão. */
export const ehCodigo = (h) => /^[PR]\d+$/.test(h)

// Enquanto a resposta chega, um link ou negrito pela metade não aparece cru.
const semPontaSolta = (t) => {
  let s = t.replace(/\[[^\]\n]*$|\[[^\]\n]*\]\([^)\n]*$|\[[^\]\n]*\]$/, '').replace(/\*$/, '')
  if ((s.match(/\*\*/g) || []).length % 2) s = s.replace(/\*\*(?=[^*]*$)/, '')
  return s
}

/** Texto do chat → blocos: { tipo: 'p' | 'ol' | 'ul', itens } e os botões de tela. */
export function lerResposta(texto, chegando, destinoSeguro) {
  const blocos = [], links = []
  // Código de serviço no meio da frase fica em negrito; sozinho na linha, só o cartão aparece.
  const fortes = (chegando ? semPontaSolta(texto) : texto).replace(/(?:\*\*)?\[([^\]\n]+)\]\((\s*[PR]\d+\s*)\)(?:\*\*)?/g, (_, nome, c) => `[**${nome.replace(/\*\*/g, '')}**](${c.trim()})`)
  const semLinks = fortes.replace(/\[([^\]\n]+)\]\(([^)\n]*)\)/g, (_, nome, href) => {
    const para = destinoSeguro(href), rotulo = ehCodigo(href) ? nome : nome.replace(/\*\*/g, '')
    if (para && !links.some((l) => l.para === para)) links.push({ nome: rotulo, para })
    return para ? `\u0001${rotulo}\u0001` : rotulo
  })
  for (const crua of semLinks.split('\n')) {
    // Linha que era só o link: vira botão, não texto.
    if (/^[\s>*•-]*(\u0001[^\u0001]*\u0001[\s.,;e|]*)+$/.test(crua)) continue
    const l = crua.replace(/\u0001/g, '').trim()
    if (!l || /^(-{3,}|\*{3,})$/.test(l)) { blocos.push(null); continue }
    const n = l.match(/^\d+[.)]\s+(.*)/), b = l.match(/^[-*•]\s+(.*)/), ultimo = blocos.at(-1)
    const tipo = n ? 'ol' : b ? 'ul' : 'p', item = n ? n[1] : b ? b[1] : l.replace(/^#+\s*/, '')
    if (tipo !== 'p' && ultimo?.tipo === tipo) ultimo.itens.push(item)
    // Passo numerado depois de uma linha em branco continua a mesma lista.
    else if (tipo === 'ol' && !ultimo && blocos.at(-2)?.tipo === 'ol') { blocos.pop(); blocos.at(-1).itens.push(item) }
    else blocos.push({ tipo, itens: [item] })
  }
  return { blocos: blocos.filter(Boolean), links }
}

/** Lê o fluxo linha a linha. Resolve com a linha { fim, … } ou lança o erro do servidor, com o código dele. */
export async function lerFluxo(res, aoTexto) {
  const leitor = res.body.getReader(), dec = new TextDecoder()
  let resto = '', fim = null
  const linha = (l) => {
    if (!l.trim()) return
    const o = JSON.parse(l)
    if (o.erro) throw Object.assign(new Error(o.erro), { dados: { code: o.code } })
    if (o.t) aoTexto(o.t)
    if (o.fim) fim = o
  }
  for (;;) {
    const { done, value } = await leitor.read()
    resto += dec.decode(value || new Uint8Array(), { stream: !done })
    const linhas = resto.split('\n'); resto = linhas.pop()
    linhas.forEach(linha)
    if (done) break
  }
  linha(resto)
  if (!fim) throw Object.assign(new Error('A resposta foi interrompida. Tente de novo.'), { dados: { code: 'falhou' } })
  return fim
}
