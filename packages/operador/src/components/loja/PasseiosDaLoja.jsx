import { useState } from 'react'
import { ArrowDown, ArrowRight, ArrowUp, Car, Compass, Flame, KeyRound, Plus, Route as RouteIcon, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useServicosLigados } from '../../lib/servicosLigados'
import { Chave } from './pecas'

const brl = v => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })

function Linha({ t, detalhe, children }) {
  return <li className="py-3">
    <div className="flex items-center gap-3">
      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-gray-100">{t.cover_image_url && <img src={t.cover_image_url} alt="" className="h-full w-full object-cover"/>}</div>
      <div className="min-w-0 flex-1"><p className="line-clamp-2 text-sm font-semibold leading-snug text-gray-900">{t.name}</p><p className="text-xs text-gray-500">{detalhe || (t.price_from ? 'a partir de ' + brl(t.price_from) : 'Sob cotação')}</p></div>
      {!Array.isArray(children) && children}
    </div>
    {Array.isArray(children) && <div className="mt-2 flex items-center gap-2 pl-[60px]">{children}</div>}
  </li>
}

// O que aparece na loja se decide na tela Serviços: aqui fica só o resumo.
const TIPOS = [['passeios', 'Passeios', Compass], ['rotas', 'Translados', RouteIcon], ['veiculos', 'Veículos', Car]]
const tile = 'flex min-w-0 flex-col gap-1 rounded-2xl bg-white/[0.07] p-3 active:bg-white/15'
const noAr = (n) => (n ? `${n} ${n === 1 ? 'veículo' : 'veículos'} no ar` : 'Nenhum veículo no ar')

/** Aluguel na loja: quantos veículos estão no ar e o caminho para marcar mais. `montando`: dentro da etapa da montagem. */
export function AluguelNaLoja({ quantos, montando }) {
  return <section className={montando ? '' : 'rounded-3xl bg-[#121214] p-3 text-white'} aria-label="Veículos para alugar">
    <div className={montando ? '' : 'px-2 pb-3 pt-2'}>{!montando && <h2 className="text-[16px] font-bold leading-tight">A sua loja abre no aluguel</h2>}
      <p className={'mt-1 text-[13px] leading-relaxed ' + (montando ? 'text-gray-600' : 'text-white/65')}>O cliente vê os veículos que você marcou em <strong className={montando ? 'text-gray-900' : 'text-white'}>Aluguel</strong>. Lá você preenche as regras (cidade, onde retira e horário) e diz quantos de cada tem.</p></div>
    <Link to="/aluguel" className={'flex items-center gap-3 rounded-2xl p-3 text-white ' + (montando ? 'mt-3 bg-[#121214]' : 'bg-white/[0.07] active:bg-white/15')}>
      <KeyRound size={20} className="shrink-0 text-brand" aria-hidden="true"/><span className="min-w-0 flex-1"><span className="block text-[14px] font-bold">{noAr(quantos)}</span><span className="block text-[12px] text-white/60">{quantos ? 'Mudar veículos, quantidade ou regras' : 'Marcar os meus veículos'}</span></span><ArrowRight size={16} aria-hidden="true"/></Link>
  </section>
}

export function ServicosNaLoja({ personalizada, proprios, sem = [], alugueis = 0 }) {
  const { contagem, soFixos, carregando } = useServicosLigados({ porEstado: true })
  // No Essencial, a loja mostra os passeios; quem só faz translado mostra os trechos.
  const tipos = TIPOS.filter(([k]) => !(k === 'passeios' && sem.includes('tour')) && !(k === 'rotas' && sem.includes('transfer')) && (personalizada || k === 'passeios' || (k === 'rotas' && sem.includes('tour'))))
  return <section className="rounded-3xl bg-[#121214] p-3 text-white" aria-label="O que aparece na loja">
    <div className="px-2 pb-3 pt-2"><h2 className="text-[16px] font-bold leading-tight">O que aparece na loja</h2>
      <p className="mt-1 text-[13px] leading-relaxed text-white/65">Você escolhe em <strong className="text-white">Serviços</strong>: ligou lá, aparece na loja; desligou, sai e os pedidos dele no site da Turiva param de chegar.{soFixos && ' No plano Essencial, só os de valor fixo.'}{personalizada && ' O cliente vê os que atendem a cidade escolhida em “Saindo de”.'}</p></div>
    <div className={'grid gap-2 ' + ['', 'grid-cols-1', 'grid-cols-2', 'grid-cols-3', 'grid-cols-2 sm:grid-cols-4'][tipos.length + (alugueis > 0 ? 1 : 0)]}>{tipos.map(([k, nome, Ic]) =>
      <Link key={k} to={'/servicos#' + k} className={tile}>
        <Ic size={18} className="text-brand" aria-hidden="true"/><span className="text-[13px] font-semibold">{nome}</span>
        <span className="text-[12px] text-white/60">{carregando ? '…' : `${contagem[k][0]} de ${contagem[k][1]}`}</span></Link>)}
      {alugueis > 0 && <Link to="/aluguel" className={tile}><KeyRound size={18} className="text-brand" aria-hidden="true"/><span className="text-[13px] font-semibold">Aluguel</span><span className="text-[12px] text-white/60">{noAr(alugueis)}</span></Link>}</div>
    <Link to="/servicos" className="mt-2 flex h-12 items-center justify-center gap-2 rounded-2xl bg-brand text-[14px] font-bold text-white">Escolher em Serviços<ArrowRight size={16} aria-hidden="true"/></Link>
    {proprios > 0 && <p className="px-2 pb-1 pt-3 text-[12px] text-white/60">{proprios === 1 ? 'Mais 1 passeio criado por você, que também aparece na loja.' : `Mais ${proprios} passeios criados por você, que também aparecem na loja.`}</p>}
  </section>
}

// Lista da loja simples: ordem, destaque e preços. Tudo salva na hora.
// `escolher` = servidor ainda sem a regra de Serviços: a escolha segue sendo aqui.
export default function PasseiosDaLoja({ catalogo, proprios, loja, completo, personalizada, escolher, salvando, onChange }) {
  // Loja personalizada sem escolha feita vende todos os passeios.
  const ativos = !escolher ? catalogo.filter(t => t.na_loja).map(t => t.id) : loja.tour_ids || (personalizada ? catalogo.map(t => t.id) : []), destaques = loja.destaque_ids || []
  const porId = new Map(catalogo.map(t => [t.id, t]))
  const naLoja = ativos.map(id => porId.get(id)).filter(Boolean)
  const sugestoes = escolher ? catalogo.filter(t => !ativos.includes(t.id)) : []
  const [todas, setTodas] = useState(false)
  const visiveis = todas ? sugestoes : sugestoes.slice(0, 5)
  const botao = 'grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-gray-200 text-gray-600 disabled:opacity-30'
  function mover(i, passo) {
    const ids = naLoja.map(t => t.id); [ids[i], ids[i + passo]] = [ids[i + passo], ids[i]]
    onChange({ tour_ids: ids })
  }
  const Destaque = ({ t }) => { const on = destaques.includes(t.id)
    return <button type="button" aria-pressed={on} disabled={salvando} onClick={() => onChange({ destaque_ids: on ? destaques.filter(id => id !== t.id) : [...destaques, t.id] })} aria-label={"Destaque: " + t.name}
      className={'inline-flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-[12.5px] font-bold sm:flex-none sm:px-4 ' + (on ? 'bg-gray-900 text-white' : 'border border-gray-200 text-gray-600')}><Flame size={14} className={'shrink-0 ' + (on ? 'text-amber-400' : '')} aria-hidden="true"/><span className="truncate">Destaque</span></button> }
  const total = naLoja.length + (completo ? proprios.length : 0)

  return <section className="min-w-0 rounded-2xl border border-gray-200 bg-white p-4" aria-labelledby="passeios-loja">
    <h2 id="passeios-loja" className="font-bold text-gray-900">{escolher ? 'Passeios da loja' : 'Ordem e destaques'}</h2>
    <p className="text-xs text-gray-500">{!escolher ? 'Os primeiros da lista aparecem primeiro na loja.' : <>Escolha o que aparece na sua loja. Isso não muda os pedidos que você recebe da Turiva.{personalizada && ' Rotas e veículos seguem o que está ligado em Serviços.'}</>}</p>
    {completo && !personalizada && <div className="mt-3 rounded-xl bg-gray-50 px-3"><Chave rotulo="Mostrar preços" dica="Desligado, os passeios aparecem como “Sob cotação”." ligada={loja.mostrar_precos !== false} disabled={salvando} onChange={v => onChange({ mostrar_precos: v })}/></div>}
    <h3 className="mt-4 text-xs font-bold uppercase tracking-wide text-gray-400">Na sua loja ({total})</h3>
    {total ? <ul className="divide-y divide-gray-100">
      {completo && proprios.map(t => <Linha key={t.id} t={t} detalhe="Serviço exclusivo seu">{personalizada ? null : [<Destaque key="d" t={t}/>]}</Linha>)}
      {naLoja.map((t, i) => { const tirar = escolher && <button key="x" type="button" disabled={salvando} onClick={() => onChange({ tour_ids: ativos.filter(id => id !== t.id) })} aria-label={'Remover ' + t.name + ' da loja'} className={botao + ' hover:text-red-600'}><X size={16}/></button>
        return <Linha key={t.id} t={t}>{completo && !personalizada ? [<Destaque key="d" t={t}/>,
          <button key="s" type="button" disabled={salvando || i === 0} onClick={() => mover(i, -1)} aria-label={'Subir ' + t.name} className={botao}><ArrowUp size={16}/></button>,
          <button key="b" type="button" disabled={salvando || i === naLoja.length - 1} onClick={() => mover(i, 1)} aria-label={'Descer ' + t.name} className={botao}><ArrowDown size={16}/></button>, tirar] : tirar}</Linha> })}</ul>
      : <p className="mt-2 rounded-lg bg-gray-50 p-3 text-sm text-gray-500">Nenhum passeio ainda. {escolher ? 'Ative abaixo os que você faz.' : 'Ligue em Serviços os que você faz.'}</p>}
    {sugestoes.length > 0 && <>
      <h3 className="mt-5 text-xs font-bold uppercase tracking-wide text-gray-400">Sugestões da Turiva</h3>
      <ul className="divide-y divide-gray-100">{visiveis.map(t => <Linha key={t.id} t={t}>
        <button type="button" disabled={salvando} onClick={() => onChange({ tour_ids: [...ativos, t.id] })} aria-label={'Ativar ' + t.name} className="inline-flex h-10 shrink-0 items-center gap-1 rounded-lg bg-brand px-3 text-[13px] font-bold text-white disabled:opacity-60"><Plus size={15} aria-hidden="true"/>Ativar</button></Linha>)}</ul>
      {sugestoes.length > 5 && <button type="button" onClick={() => setTodas(v => !v)} className="mt-2 h-10 w-full rounded-xl bg-gray-50 text-[13px] font-semibold text-gray-700">{todas ? 'Mostrar menos' : `Ver todas (${sugestoes.length})`}</button>}
    </>}
  </section>
}
