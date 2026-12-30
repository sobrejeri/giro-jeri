// Vendedores da agência: período, nomes e textos usados nas telas.

// O dia do caixa vai de 01:00 às 00:59 no horário do Ceará.
const DIA = 864e5
export const hojeCaixa = (agora = Date.now()) => new Date(agora - 4 * 3600e3).toISOString().slice(0, 10)
export const somaDias = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * DIA).toISOString().slice(0, 10)
const ehData = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '') && !Number.isNaN(Date.parse(v + 'T12:00:00Z')) && somaDias(v, 0) === v

/** Atalhos do filtro. "7 dias" = hoje e os 6 dias anteriores. */
export const PERIODOS = [['hoje', 'Hoje', 1], ['7', '7 dias', 7], ['15', '15 dias', 15], ['30', '30 dias', 30], ['datas', 'Período', null]]

/** O que está na URL (?p=7 ou ?p=datas&de=…&ate=…) vira { tipo, de, ate, erro }. */
export function lerFiltro({ p, de, ate }, hoje = hojeCaixa()) {
  const atalho = PERIODOS.find(([k, , n]) => k === p && n)
  if (p !== 'datas') { const n = atalho?.[2] || 1; return { tipo: atalho?.[0] || 'hoje', de: somaDias(hoje, 1 - n), ate: hoje, erro: null } }
  const erro = !ehData(de) || !ehData(ate) ? 'Escolha a data de início e a de fim.'
    : de > ate ? 'A data de início precisa vir antes da data de fim.'
      : (Date.parse(ate) - Date.parse(de)) / DIA > 366 ? 'Escolha um período de até 1 ano.' : null
  return { tipo: 'datas', de: ehData(de) ? de : somaDias(hoje, -6), ate: ehData(ate) ? ate : hoje, erro }
}
export const dataCurta = (iso, ano = false) => (iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + (ano ? '/' + iso.slice(0, 4) : '') : '')
/** "hoje", "últimos 7 dias" ou "01/12 a 15/12". */
export function textoPeriodo(f, hoje = hojeCaixa()) {
  if (f.tipo === 'hoje') return 'hoje'
  if (f.tipo !== 'datas') return `últimos ${f.tipo} dias`
  const ano = f.de.slice(0, 4) !== hoje.slice(0, 4) || f.ate.slice(0, 4) !== hoje.slice(0, 4)
  return f.de === f.ate ? dataCurta(f.de, ano) : `${dataCurta(f.de, ano)} a ${dataCurta(f.ate, ano)}`
}

export const iniciais = (nome) => { const p = String(nome || '').trim().split(/\s+/).filter(Boolean); return ((p[0]?.[0] || '?') + (p.length > 1 ? p.at(-1)[0] : '')).toUpperCase() }
export const primeiroNome = (nome) => String(nome || '').trim().split(/\s+/)[0] || 'Vendedor'
// Cor do avatar: sempre a mesma para a mesma pessoa.
const CORES = ['bg-[#0F766E]', 'bg-[#1D4ED8]', 'bg-[#7E22CE]', 'bg-[#BE185D]', 'bg-[#B45309]', 'bg-[#334155]']
export const corDe = (id) => CORES[[...String(id || '')].reduce((t, c) => (t * 31 + c.charCodeAt(0)) >>> 0, 7) % CORES.length]
export const pct = (v) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%'
export const servicos = (n) => (n === 1 ? '1 serviço' : `${n} serviços`)
export const vendas = (n) => (n === 1 ? '1 venda' : `${n} vendas`)

// ── Cidades ──
// `cidades`: null = todas as da agência; lista vazia = a agência deixou de
// atender as que ele tinha. `regioes`: as da agência, { id, nome, estado }.
export function porEstado(regioes) {
  const m = new Map()
  for (const r of regioes || []) { const uf = r.estado || 'Outras regiões'; m.set(uf, [...(m.get(uf) || []), r]) }
  return [...m].map(([estado, cidades]) => ({ estado, cidades })).sort((a, b) => a.estado.localeCompare(b.estado, 'pt-BR'))
}
export const lista = (nomes) => (nomes.length < 2 ? nomes.join('') : `${nomes.slice(0, -1).join(', ')} e ${nomes.at(-1)}`)
/** Uma cidade só não precisa de escolha, a não ser para quem já tem cidades definidas (senão não haveria como corrigir). */
export const mostraCidades = (regioes, v) => !!regioes && (regioes.length > 1 || !!v?.cidades)
export const atende = (v, id) => !v.cidades || v.cidades.includes(id)
/** "Todas as cidades", "Cruz e Camocim" ou "Cruz, Camocim e mais 3". */
export function textoCidades(cidades, regioes) {
  if (!cidades) return 'Todas as cidades'
  if (!cidades.length) return 'Sem cidade: não recebe pedidos'
  const nomes = (regioes || []).filter((r) => cidades.includes(r.id)).map((r) => r.nome)
  return nomes.length > 3 ? `${nomes.slice(0, 2).join(', ')} e mais ${nomes.length - 2}` : lista(nomes)
}
/** Botões do filtro da equipe: por estado, se a agência trabalha em mais de um; senão, por cidade. */
export function filtrosDeLugar(regioes) {
  const ufs = porEstado(regioes)
  return ufs.length > 1 ? ufs.map(({ estado, cidades }) => ({ chave: estado, nome: estado, ids: cidades.map((c) => c.id) }))
    : (regioes || []).map((r) => ({ chave: r.id, nome: r.nome, ids: [r.id] }))
}
/** Cidades da agência em que nenhum vendedor ativo trabalha. */
export const semVendedor = (regioes, ativos) => (ativos.length ? (regioes || []).filter((r) => !ativos.some((v) => atende(v, r.id))) : [])

export const ACESSO = {
  ativo: { rotulo: 'Ativo', cor: 'bg-emerald-50 text-emerald-700' },
  desativado: { rotulo: 'Desativado', cor: 'bg-amber-50 text-amber-800' },
  bloqueado: { rotulo: 'Bloqueado', cor: 'bg-red-50 text-red-700' },
  removido: { rotulo: 'Excluído', cor: 'bg-gray-100 text-gray-600' },
}

/** O que muda ao mudar o acesso. Nas três saídas, a agência assume e conclui o que ficou pendente. */
export function avisoDeAcesso(acao, nome, abertos = 0, casa = 'agência') {
  const n = primeiroNome(nome)
  const assume = abertos > 0 ? `A ${casa} assume agora e fica responsável por concluir ${abertos === 1 ? 'o serviço pendente' : `os ${abertos} serviços pendentes`} de ${n}.`
    : `${n} não tem serviço pendente agora. Se aparecer algum, a ${casa} fica responsável por concluir.`
  return {
    ativo: { titulo: `Ativar ${n}?`, botao: 'Ativar', texto: [`${n} volta a entrar, receber pedidos e vender.`, `Os serviços que a ${casa} assumiu continuam com a ${casa}.`] },
    desativado: { titulo: `Desativar ${n}?`, botao: 'Desativar', texto: [`${n} para de vender e de receber pedidos. Ainda entra para consultar e fechar o próprio caixa.`, assume] },
    bloqueado: { titulo: `Bloquear ${n}?`, botao: 'Bloquear', perigo: true, texto: [`${n} não consegue mais entrar. Se o caixa estiver aberto, ele fecha agora para a ${casa} conferir.`, assume] },
    removido: { titulo: `Excluir ${n}?`, botao: 'Excluir', perigo: true, texto: [`O acesso acaba e ${n} sai da equipe. As vendas, os caixas e as comissões continuam no histórico.`, assume] },
  }[acao]
}

// Telas que o vendedor abre. O resto é da agência (o servidor também barra).
// '/reservas' é o link dos avisos no WhatsApp: só leva para Operações › Novas.
export const TELAS_VENDEDOR = ['/dashboard', '/reservas', '/fila', '/caixa', '/clientes', '/financeiro', '/manual', '/perfil']
export const telaDoVendedor = (caminho) => TELAS_VENDEDOR.some((t) => caminho === t || caminho.startsWith(t + '/'))
export const ehVendedor = (user) => user?.user_type === 'seller'

/** Assinatura do vendedor nas mensagens que ele abre no próprio WhatsApp. */
export const assinaturaZap = (user) => (ehVendedor(user) && user.full_name ? `${user.full_name}, ${user.vendedor?.motorista?.toLowerCase() || 'vendedor'} da ${user.agencia?.nome || 'agência'}` : null)
