import { useState } from 'react'
import { ArrowDown, ArrowUp, Flame, Plus, X } from 'lucide-react'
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

// Vitrine da loja: o que aparece, em que ordem e o que ganha destaque. Tudo salva na hora.
export default function PasseiosDaLoja({ catalogo, proprios, loja, completo, personalizada, salvando, onChange }) {
  // Loja personalizada sem escolha feita vende todos os passeios.
  const ativos = loja.tour_ids || (personalizada ? catalogo.map(t => t.id) : []), destaques = loja.destaque_ids || []
  const porId = new Map(catalogo.map(t => [t.id, t]))
  const naLoja = ativos.map(id => porId.get(id)).filter(Boolean)
  const sugestoes = catalogo.filter(t => !ativos.includes(t.id))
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
    <h2 id="passeios-loja" className="font-bold text-gray-900">Passeios da loja</h2>
    <p className="text-xs text-gray-500">Escolha o que aparece na sua loja. Isso não muda os pedidos que você recebe da Turiva.{personalizada && ' Rotas e veículos seguem o que está ligado em Serviços.'}</p>
    {completo && !personalizada && <div className="mt-3 rounded-xl bg-gray-50 px-3"><Chave rotulo="Mostrar preços" dica="Desligado, os passeios aparecem como “Sob cotação”." ligada={loja.mostrar_precos !== false} disabled={salvando} onChange={v => onChange({ mostrar_precos: v })}/></div>}
    <h3 className="mt-4 text-xs font-bold uppercase tracking-wide text-gray-400">Na sua loja ({total})</h3>
    {total ? <ul className="divide-y divide-gray-100">
      {completo && proprios.map(t => <Linha key={t.id} t={t} detalhe="Serviço exclusivo seu">{personalizada ? null : [<Destaque key="d" t={t}/>]}</Linha>)}
      {naLoja.map((t, i) => { const tirar = <button key="x" type="button" disabled={salvando} onClick={() => onChange({ tour_ids: ativos.filter(id => id !== t.id) })} aria-label={'Remover ' + t.name + ' da loja'} className={botao + ' hover:text-red-600'}><X size={16}/></button>
        return <Linha key={t.id} t={t}>{completo && !personalizada ? [<Destaque key="d" t={t}/>,
          <button key="s" type="button" disabled={salvando || i === 0} onClick={() => mover(i, -1)} aria-label={'Subir ' + t.name} className={botao}><ArrowUp size={16}/></button>,
          <button key="b" type="button" disabled={salvando || i === naLoja.length - 1} onClick={() => mover(i, 1)} aria-label={'Descer ' + t.name} className={botao}><ArrowDown size={16}/></button>, tirar] : tirar}</Linha> })}</ul>
      : <p className="mt-2 rounded-lg bg-gray-50 p-3 text-sm text-gray-500">Nenhum passeio ainda. Ative abaixo os que você faz.</p>}
    {sugestoes.length > 0 && <>
      <h3 className="mt-5 text-xs font-bold uppercase tracking-wide text-gray-400">Sugestões da Turiva</h3>
      <ul className="divide-y divide-gray-100">{visiveis.map(t => <Linha key={t.id} t={t}>
        <button type="button" disabled={salvando} onClick={() => onChange({ tour_ids: [...ativos, t.id] })} aria-label={'Ativar ' + t.name} className="inline-flex h-10 shrink-0 items-center gap-1 rounded-lg bg-brand px-3 text-[13px] font-bold text-white disabled:opacity-60"><Plus size={15} aria-hidden="true"/>Ativar</button></Linha>)}</ul>
      {sugestoes.length > 5 && <button type="button" onClick={() => setTodas(v => !v)} className="mt-2 h-10 w-full rounded-xl bg-gray-50 text-[13px] font-semibold text-gray-700">{todas ? 'Mostrar menos' : `Ver todas (${sugestoes.length})`}</button>}
    </>}
  </section>
}
