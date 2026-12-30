import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Car, ChevronRight, Loader2, Plus, UserPlus, Users } from 'lucide-react'
import { api } from '../lib/api'
import { categoriaDe } from '../../../api/src/lib/filaCooperativa.js'
import { brl, Modal } from '../components/pdv/comum'
import FiltroPeriodo, { usePeriodo } from '../components/FiltroPeriodo'
import FormVendedor from '../components/vendedores/FormVendedor'
import { Avatar, Barra, Dado, Selo } from '../components/vendedores/pecas'
import { LinhaCidades } from '../components/vendedores/Cidades'
import { nomesDaEquipe } from '../lib/cooperativa'
import { useAuth } from '../contexts/AuthContext'
import { atende, filtrosDeLugar, lista as juntar, mostraCidades, semVendedor, servicos, textoCidades, textoPeriodo, vendas } from '../lib/vendedores'

// Vendedores: a equipe da agência. Quanto cada pessoa vendeu no período, como
// está o caixa e quem pediu cancelamento.
export default function Vendedores() {
  const { user } = useAuth()
  const f = usePeriodo(), [params, setParams] = useSearchParams()
  const [novo, setNovo] = useState(false)
  const { data: r, isLoading, isError, error, refetch, isPlaceholderData } = useQuery({
    queryKey: ['vendedores', 'equipe', f.de, f.ate], queryFn: () => api.vendedores({ de: f.de, ate: f.ate }), enabled: !f.erro, placeholderData: keepPreviousData, refetchInterval: 60_000, retry: (n, e) => n < 2 && e?.dados?.code !== 'indisponivel',
  })
  if (isError && !r) return <div className="mx-auto max-w-md py-16 text-center"><Users size={44} className="mx-auto text-gray-300" aria-hidden="true"/><p className="mt-3 text-gray-700">{error.message}</p>
    {error.dados?.code !== 'indisponivel' && <button type="button" onClick={() => refetch()} className="mt-4 h-11 rounded-xl bg-gray-900 px-5 font-bold text-white">Tentar de novo</button>}</div>
  if (isLoading && !r) return <div className="grid place-items-center py-24"><Loader2 className="animate-spin text-gray-400" aria-label="Carregando"/></div>
  const lista = r?.vendedores || [], ordem = { ativo: 0, desativado: 1, bloqueado: 2, removido: 3 }
  const ativos = lista.filter((v) => v.acesso === 'ativo'), regioes = r?.regioes || [], varias = regioes.length > 1
  // Filtro por estado ou cidade: aparece quando alguém tem cidades definidas.
  const lugares = varias && lista.some((v) => v.cidades) ? filtrosDeLugar(regioes) : [], lugar = lugares.find((l) => l.chave === params.get('onde'))
  const escolher = (chave) => setParams((p) => { const x = new URLSearchParams(p); if (chave) x.set('onde', chave); else x.delete('onde'); return x }, { replace: true })
  const visiveis = lugar ? lista.filter((v) => lugar.ids.some((id) => atende(v, id))) : lista, daqui = visiveis.filter((v) => v.acesso === 'ativo')
  const soma = (k) => Math.round(visiveis.reduce((t, v) => t + Number(v[k] || 0) * 100, 0)) / 100, total = lugar ? { vendido: soma('vendido'), vendas: soma('vendas'), comissao: soma('comissao') } : r?.total
  const maior = Math.max(0, ...visiveis.map((v) => v.vendido)), descobertas = varias ? semVendedor(regioes, ativos) : []
  const ranking = [...visiveis].sort((a, b) => (ordem[a.acesso] > 0) - (ordem[b.acesso] > 0) || b.vendido - a.vendido || a.nome.localeCompare(b.nome))
  // Cooperativa: a mesma tela, com motoristas, guias ou outra categoria no lugar de vendedores.
  const papel = r?.cooperativa || user?.cooperativa || null, N = nomesDaEquipe(papel), coop = r?.cooperativa ? { papel: r.cooperativa, frota: r.frota || [], categorias: r.categorias || [] } : null
  const cheio = r && r.limite !== null && ativos.length >= r.limite
  return <div className="pb-24">
    <h1 className="sr-only">{N.menu}</h1>
    {lista.length > 0 && <><FiltroPeriodo periodo={f}/>
      {lugares.length > 1 && <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden" role="group" aria-label="Onde atende">
        {[{ chave: '', nome: 'Todos os lugares' }, ...lugares].map((l) => { const on = (lugar?.chave || '') === l.chave
          return <button key={l.chave} type="button" aria-pressed={on} onClick={() => escolher(l.chave)} className={'h-10 shrink-0 rounded-full border px-4 text-sm font-semibold ' + (on ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 bg-white text-gray-700')}>{l.nome}</button> })}</div>}
      <section className={'mt-3 rounded-3xl bg-[#121214] p-5 text-white transition-opacity ' + (isPlaceholderData ? 'opacity-60' : '')}>
        <p className="text-[13px] text-white/60">{lugar ? `Vendas de quem atende ${lugar.nome}` : 'Vendas da equipe'} · {textoPeriodo(f)}</p>
        <p className="mt-1 text-[30px] font-bold leading-tight tabular-nums">{brl(total.vendido)}</p>
        <div className="mt-4 grid grid-cols-3 gap-3 border-t border-white/10 pt-4 lg:max-w-2xl"><Dado rot="Vendas" val={total.vendas}/><Dado rot="Caixas abertos" val={`${visiveis.filter((v) => v.caixa_aberto).length} de ${daqui.length}`}/><Dado rot="Comissões" val={brl(total.comissao)}/></div>
      </section></>}
    {descobertas.length > 0 && <p className="mt-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-950 ring-1 ring-amber-200">Nenhum {N.um} atende {descobertas.length > 4 ? `${descobertas.slice(0, 3).map((x) => x.nome).join(', ')} e mais ${descobertas.length - 3} cidades` : juntar(descobertas.map((x) => x.nome))}. Os pedidos {descobertas.length === 1 ? 'dessa cidade' : 'dessas cidades'} chegam só para a {papel ? 'cooperativa' : 'agência'}.</p>}
    <Cancelamentos lista={r?.cancelamentos || []}/>
    <div className="mt-5 flex items-center justify-between gap-3">
      <h2 className="text-[17px] font-bold text-gray-900">{papel ? (lista.length ? 'Quem está na equipe' : 'Sua equipe') : lista.length ? 'Quem está vendendo' : 'Sua equipe de vendas'}</h2>
      {lista.length > 0 && !cheio && <button type="button" onClick={() => setNovo(true)} className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-brand px-4 text-sm font-bold text-white"><Plus size={18} aria-hidden="true"/>Novo {N.um}</button>}
    </div>
    {cheio && <p className="mt-2 rounded-2xl bg-white p-4 text-sm text-gray-700 ring-1 ring-gray-100">O plano Essencial permite {vagas(r.limite)}. No Completo, você cadastra quantos quiser. <Link to="/plano" className="font-bold text-brand-600">Ver planos</Link></p>}
    {!lista.length && <div className="mt-3 rounded-3xl bg-white px-6 py-10 text-center ring-1 ring-gray-100">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-brand/10 text-brand"><UserPlus size={26} aria-hidden="true"/></span>
      <p className="mx-auto mt-4 max-w-sm text-gray-700">{papel ? 'Cada pessoa entra com o próprio acesso, acompanha a fila e recebe os pedidos quando chega a vez dela. No cadastro, você escolhe a categoria e os veículos ou serviços que ela faz.' : 'Cada vendedor entra com o próprio acesso, abre o caixa, vende e atende pedidos em nome da agência. O dinheiro cai na conta da agência.'}</p>
      <button type="button" onClick={() => setNovo(true)} className="mt-5 h-12 w-full max-w-xs rounded-xl bg-brand font-bold text-white">Cadastrar {N.um}</button></div>}
    <ul className="mt-3 grid gap-3 lg:grid-cols-2 xl:grid-cols-3">{ranking.map((v) => <li key={v.id} className="min-w-0"><Link to={`/vendedores/${v.id}${f.busca}`} className="block rounded-2xl bg-white p-4 shadow-sm ring-1 ring-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand lg:hover:ring-gray-300">
      <span className="flex items-center gap-3"><span className={v.acesso === 'ativo' ? '' : 'opacity-50 grayscale'}><Avatar pessoa={v}/></span>
        <span className="min-w-0 flex-1"><span className="line-clamp-2 break-words font-bold leading-snug text-gray-900">{v.nome}</span>{coop && v.acesso === 'ativo' ? <span className="block text-[13px] leading-snug text-gray-600">{categoriaDe(v, coop).nome}{v.disponivel === false && <span className="font-semibold text-amber-700"> · Indisponível</span>}</span> : v.acesso === 'ativo' ? <SituacaoCaixa v={v}/> : <span className="mt-0.5 block"><Selo acesso={v.acesso}/></span>}</span>
        <span className="shrink-0 text-right"><span className="block font-bold tabular-nums text-gray-900">{brl(v.vendido)}</span><span className="block text-[13px] text-gray-500">{vendas(v.vendas)}</span></span>
        <ChevronRight size={18} className="shrink-0 text-gray-400" aria-hidden="true"/></span>
      {coop && v.acesso !== 'removido' && <span className={'mt-3 flex items-start gap-1.5 text-[13px] leading-snug ' + (v.veiculos?.length ? 'text-gray-600' : 'font-semibold text-amber-700')}><Car size={15} className="mt-px shrink-0" aria-hidden="true"/><span className="min-w-0">{v.veiculos?.length ? juntar(v.veiculos.map((x) => coop.frota.find((y) => y.id === x.id)?.nome).filter(Boolean)) || 'Veículos desligados em Serviços' : 'Fora da fila: escolha o que essa pessoa faz'}</span></span>}
      {mostraCidades(r?.regioes, v) && v.acesso !== 'removido' && <LinhaCidades className="mt-3" texto={textoCidades(v.cidades, regioes)} alerta={v.cidades?.length === 0}/>}
      <span className="mt-3 block"><Barra parte={maior ? (v.vendido / maior) * 100 : 0} rotulo={`Vendas de ${v.nome}`}/></span>
      {(v.em_aberto > 0 || v.comissao_saldo?.saldo > 0) && <span className="mt-2.5 flex flex-wrap gap-x-4 text-[13px] text-gray-600">{v.em_aberto > 0 && <span>{servicos(v.em_aberto)} em aberto</span>}{v.comissao_saldo?.saldo > 0 && <span>Comissão a pagar {brl(v.comissao_saldo.saldo)}</span>}</span>}
    </Link></li>)}</ul>
    {!ranking.length && lista.length > 0 && <p className="mt-3 rounded-2xl bg-white p-4 text-sm text-gray-600 ring-1 ring-gray-100">Nenhum {N.um} atende {lugar.nome}.</p>}
    {novo && <FormVendedor coop={coop} regioes={r?.regioes} onClose={() => setNovo(false)}/>}
  </div>
}
const vagas = (n) => (n === 1 ? '1 vendedor ativo' : `${n} vendedores ativos`)

function SituacaoCaixa({ v }) {
  const c = v.caixas, [texto, cor] = v.caixa_aberto ? [`Caixa aberto · ${brl(v.caixa_aberto.expected_amount)}`, 'text-emerald-700']
    : c.diferenca < 0 ? [`Faltou ${brl(-c.diferenca)} no caixa`, 'text-red-600'] : c.diferenca > 0 ? [`Sobrou ${brl(c.diferenca)} no caixa`, 'text-sky-700']
      : c.a_conferir ? [c.a_conferir === 1 ? '1 caixa para conferir' : `${c.a_conferir} caixas para conferir`, 'text-amber-700'] : ['Caixa fechado', 'text-gray-500']
  return <span className={'block text-[13px] leading-snug ' + cor}>{texto}</span>
}

// Vendedor sem permissão para cancelar pede; a agência decide aqui.
function Cancelamentos({ lista }) {
  const qc = useQueryClient(), [aberto, setAberto] = useState(null)
  const m = useMutation({ mutationFn: ({ id, cancelar }) => (cancelar ? api.pdvAtualizarMovimento(id, { status: 'cancelled' }) : api.pdvManterMovimento(id)),
    onSuccess: () => { setAberto(null); qc.invalidateQueries({ queryKey: ['vendedores'] }); qc.invalidateQueries({ queryKey: ['pdv'] }) } })
  if (!lista.length) return null
  return <section className="mt-3 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200">
    <h2 className="font-bold text-amber-950">{lista.length === 1 ? '1 pedido de cancelamento' : `${lista.length} pedidos de cancelamento`}</h2>
    <ul className="mt-1 divide-y divide-amber-200">{lista.map((c) => <li key={c.id} className="flex items-center gap-3 py-3 last:pb-0"><div className="min-w-0 flex-1"><p className="line-clamp-2 text-sm font-semibold text-gray-900">{c.servico}</p>
      <p className="text-[13px] text-gray-600">{[c.vendedor, c.cliente, brl(c.valor)].filter(Boolean).join(' · ')}</p>{c.motivo && <p className="text-[13px] text-gray-600">Motivo: {c.motivo}</p>}</div>
      <button type="button" onClick={() => { m.reset(); setAberto(c) }} className="h-10 shrink-0 rounded-xl bg-gray-900 px-4 text-sm font-bold text-white">Decidir</button></li>)}</ul>
    {aberto && <Modal titulo="Pedido de cancelamento" onClose={() => setAberto(null)}>
      <p className="font-semibold text-gray-900">{aberto.servico}</p><p className="mt-1 text-sm text-gray-600">{[aberto.vendedor, aberto.cliente, brl(aberto.valor), aberto.codigo].filter(Boolean).join(' · ')}</p>
      {aberto.motivo && <p className="mt-3 rounded-xl bg-gray-50 p-3 text-sm text-gray-700">Motivo: {aberto.motivo}</p>}
      <p className="mt-3 text-sm text-gray-600">Ao cancelar, a venda sai do caixa e a comissão dela deixa de valer.</p>
      {m.isError && <p role="alert" className="mt-3 text-sm font-semibold text-red-600">{m.error.message}</p>}
      <div className="mt-4 grid grid-cols-2 gap-2"><button type="button" disabled={m.isPending} onClick={() => m.mutate({ id: aberto.id, cancelar: false })} className="h-12 rounded-xl border border-gray-200 font-bold text-gray-900 disabled:opacity-60">Manter venda</button>
        <button type="button" disabled={m.isPending} onClick={() => m.mutate({ id: aberto.id, cancelar: true })} className="h-12 rounded-xl bg-red-600 font-bold text-white disabled:opacity-60">Cancelar venda</button></div>
    </Modal>}
  </section>
}
