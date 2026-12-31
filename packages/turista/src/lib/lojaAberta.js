import { modalDaRota } from './modalTranslado.js'
// A loja da agência usa AS MESMAS telas do site oficial. O que muda fica todo
// aqui: marca, contato e o que a agência vende. Sem loja aberta (site oficial),
// cada função devolve exatamente o que recebeu.
let aberta = null
export const abrirLoja = (dados) => { aberta = dados }
export const lojaAberta = () => aberta
// Agência no plano Essencial trabalha só com valores fixos: a loja dela não pede
// cotação. No site oficial, a cidade onde nenhuma agência responde cotação também não.
let semCotacao = false
export const cidadeSemCotacao = (sim) => { semCotacao = !!sim }
export const aceitaCotacao = () => (aberta ? aberta.cotacao !== false : !semCotacao)

// ── Telas ───────────────────────────────────────────────
// A loja mostra só as telas do que a agência presta na cidade escolhida: quem só aluga
// veículos fica só com Aluguel. Sem cidade, vale o que ela presta em qualquer uma.
// `null` = todas (site oficial ou servidor antigo).
export const CAMINHO_DA_TELA = { passeios: '/passeios', transfers: '/transfers', aluguel: '/aluguel' }
export function telasDaqui(regiao) {
  const t = aberta?.telas
  if (!t) return null
  const nomes = Object.keys(CAMINHO_DA_TELA)
  const aqui = regiao ? nomes.filter((k) => t[k] === true || t[k]?.includes(regiao)) : []
  const lista = aqui.length ? aqui : nomes.filter((k) => t[k] === true || t[k]?.length > 0)
  return lista.length ? lista : ['passeios']
}

// ── Marca ───────────────────────────────────────────────
export const nomeDaMarca = (oficial = 'Turiva') => aberta?.nome || oficial
export function logoDaMarca() {
  if (!aberta) return (import.meta.env?.BASE_URL || '/') + 'logo-icon.jpeg'
  if (aberta.foto) return aberta.foto
  // Agência sem logo: a inicial, na cor da loja.
  const inicial = [...(aberta.nome || '')][0]?.toUpperCase().replace(/[<>&"']/g, '') || ''
  return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="#fff"/><text x="48" y="66" font-family="system-ui,sans-serif" font-size="52" font-weight="800" text-anchor="middle" fill="${aberta.cor}">${inicial}</text></svg>`)
}
// Texto do app que cita a Turiva passa a citar a agência ("do Turiva" → "da loja X").
const ARTIGO = { o: 'a loja ', do: 'da loja ', no: 'na loja ', ao: 'à loja ', pelo: 'pela loja ' }
export function trocarMarca(texto) {
  if (!aberta?.nome || typeof texto !== 'string') return texto
  return texto.replace(/(?:\b(o|do|no|ao|pelo) )?\bTuriva\b/gi, (_t, a) => {
    if (!a) return aberta.nome
    const novo = ARTIGO[a.toLowerCase()]
    return (a[0] === a[0].toUpperCase() ? novo[0].toUpperCase() + novo.slice(1) : novo) + aberta.nome
  })
}

// ── O que a agência vende ───────────────────────────────
const naLista = (resposta, fn) => (Array.isArray(resposta) ? fn(resposta)
  : ['tours', 'vehicles', 'data'].reduce((r, k) => (Array.isArray(r?.[k]) ? { ...r, [k]: fn(r[k]) } : r), resposta))

export const vendePasseio = (id) => !aberta?.passeios || aberta.passeios.has(id) || aberta.proprios.some((p) => p.id === id)
// O que a agência criou vem primeiro. A lista da loja traz o cadastro completo;
// sem ele, ou sem preço cadastrado, o serviço segue por cotação.
export const passeiosDaLoja = (resposta, limite, cidade) => (!aberta ? resposta : naLista(resposta, (l) => {
  const ids = new Set(aberta.proprios.map((p) => p.id))
  const completo = new Map(l.map((t) => [t.id, t]))
  // Numa consulta por cidade, nunca repõe um serviço que o servidor filtrou.
  const proprios = cidade ? aberta.proprios.filter(p => completo.has(p.id)) : aberta.proprios
  return [...proprios.map((p) => passeioDaLoja(completo.get(p.id) || { ...p, quote_only: true })), ...l.filter((t) => !ids.has(t.id) && vendePasseio(t.id))].filter((t) => aceitaCotacao() || !t.quote_only).slice(0, limite || undefined)
}))
export const passeioDaLoja = (t) => (aberta?.proprios.some((p) => p.id === t?.id) ? { ...t, quote_only: t.quote_only !== false } : t)
export const veiculosDaLoja = (resposta) => (!aberta ? resposta : naLista(resposta, (l) => l.filter((v) => !aberta.veiculosFora.has(v.id))))
// Trecho que a agência também criou: fica o dela, sem repetir na lista.
const trecho = (r) => `${modalDaRota(r)}|${r.origin_name}>${r.destination_name}`.toLowerCase()
export const rotasDaLoja = (resposta) => (!aberta ? resposta : naLista(resposta, (l) => {
  const dela = new Set(l.filter((r) => aberta.rotasProprias?.has(r.id)).map(trecho))
  return l.filter((r) => aceitaCotacao() || !r.quote_only).filter((r) => aberta.rotasProprias?.has(r.id) || (!aberta.rotasFora.has(r.id) && !dela.has(trecho(r))))
}))

// ── Regras da agência ───────────────────────────────────
// Serviço criado por ela segue as temporadas dela; os da Turiva, as da Turiva.
// No site oficial o servidor marca (`agencia`) o que é de alguma agência.
const deAgencia = new Set()
export const lembrarAgencia = (resposta) => {
  for (const x of Array.isArray(resposta) ? resposta : [resposta]) if (x?.agencia && x.id) deAgencia.add(x.id)
  return resposta
}
export function temporadaPropria(tipo, id) {
  const propria = !!id && (deAgencia.has(id) || (tipo === 'transfer' ? !!aberta?.rotasProprias?.has(id) : !!aberta?.proprios.some((p) => p.id === id)))
  return propria ? { service_type: tipo, service_id: id } : null
}
// Dia em que a agência não atende (o estacionamento não segue esta agenda). Na
// loja vale a agenda dela; no site oficial, a de quem criou o serviço, que vem
// junto com as datas de acréscimo (`regras`).
export const diaFechado = (iso, regras) => !!aberta?.diasFechados?.has(iso) || !!regras?.some?.((r) => r.kind === 'fechado' && r.holiday_date === iso)
export const temDiaFechado = (regras) => !!aberta?.diasFechados?.size || !!regras?.some?.((r) => r.kind === 'fechado')
export const AVISO_FECHADO = 'Nos dias apagados a agência não atende.'
