import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Building2, Percent, Wallet, Car } from 'lucide-react'
import { api } from '../lib/api'
import Modal from './ui/Modal'
import { SINAL_PADRAO, dividir, lerPct, pctDaAgencia, taxaDe, textoPct } from '../../../api/src/lib/taxas.js'

// Quanto a Turiva cobra e quanto fica com a agência. Toda taxa é % do VALOR TOTAL da
// reserva e sai do sinal; o resto o cliente paga no embarque.
const EXEMPLO = 1000
const brl = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const campo = 'h-12 w-full rounded-lg border border-gray-700 bg-gray-900 pl-3 pr-9 text-lg font-bold text-gray-100'
const paraCampo = v => v == null ? '' : String(v).replace('.', ',')
const MAXIMO = `A taxa sai do sinal de ${textoPct(SINAL_PADRAO)}, então não pode passar disso.`

export const useTaxas = () => useQuery({ queryKey: ['taxas'], queryFn: () => api.getTaxas(), staleTime: 30_000, retry: 1 })

/** "5%" ou "5% a 7%", quando muda por tipo de serviço. */
export const faixaTuriva = x => !x ? null : x.min === x.max ? textoPct(x.min) : `${textoPct(x.min)} a ${textoPct(x.max)}`
const faixaAgencia = x => !x ? null : x.min === x.max ? textoPct(pctDaAgencia(x.min)) : `${textoPct(pctDaAgencia(x.max))} a ${textoPct(pctDaAgencia(x.min))}`

const Parte = ({ icone: Ic, nome, pct, valor, nota, cor, compacto }) => <div className={'flex min-w-0 items-center gap-3 ' + (compacto ? 'py-2.5' : 'py-3 lg:block lg:py-0')}>
  <span className={'grid h-9 w-9 shrink-0 place-items-center rounded-full ' + cor}><Ic size={17} aria-hidden="true"/></span>
    <div className={'min-w-0 flex-1 ' + (compacto ? '' : 'lg:mt-3')}><p className="text-sm font-semibold text-gray-200">{nome} <span className="text-gray-400">· {pct}</span></p>
      <p className="text-xs text-gray-500">{nota}</p></div>
    <p className={'shrink-0 font-bold tabular-nums text-white ' + (compacto ? 'text-base' : 'text-lg lg:mt-1 lg:text-2xl')}>{brl(valor)}</p></div>

// As três partes de uma venda, com o exemplo em reais.
function Partes({ turiva, compacto = false }) {
  const d = dividir(EXEMPLO, turiva), resto = 100 - SINAL_PADRAO
  return <div>
    <div className="flex items-baseline justify-between gap-3 text-sm"><p className="font-semibold text-gray-300">Sinal de {textoPct(SINAL_PADRAO)}, no Pix</p><p className="font-bold tabular-nums text-gray-100">{brl(d.sinal)}</p></div>
    <div className={'divide-y divide-gray-800 ' + (compacto ? '' : 'lg:mt-3 lg:grid lg:grid-cols-3 lg:gap-6 lg:divide-y-0')}>
      <Parte compacto={compacto} icone={Building2} nome="Turiva" pct={textoPct(turiva)} valor={d.turiva} nota="Do valor total" cor="bg-orange-500/15 text-orange-300"/>
      <Parte compacto={compacto} icone={Wallet} nome="Agência" pct={textoPct(pctDaAgencia(turiva))} valor={d.agencia} nota={d.agencia ? 'Repasse após o serviço' : 'O sinal fica todo com a Turiva'} cor="bg-emerald-500/15 text-emerald-300"/>
      <Parte compacto={compacto} icone={Car} nome="No embarque" pct={textoPct(resto)} valor={d.embarque} nota="Direto a quem atende" cor="bg-sky-500/15 text-sky-300"/>
    </div></div>
}

// O que sai da parte da Turiva, e o alerta quando a indicação come a taxa inteira.
function CustosDaTuriva({ t, turiva }) {
  const d = dividir(EXEMPLO, turiva, { pix: t.pix, afiliado: t.afiliado })
  const semGanho = t.afiliado > 0 && d.turiva - d.afiliado - d.pix <= 0
  return <><p className="text-xs leading-relaxed text-gray-500">Da parte da Turiva ainda saem a taxa do Pix ({brl(d.pix)} neste exemplo){t.afiliado > 0 ? ` e, em venda com indicação, a comissão do afiliado (${textoPct(t.afiliado)} do total, ${brl(d.afiliado)})` : ''}.</p>
    {semGanho && <p className="mt-2 rounded-lg bg-amber-900/30 p-3 text-sm text-amber-200">Em venda com indicação não sobra nada para a Turiva: ela recebe {brl(d.turiva)} e paga {brl(d.afiliado)} ao afiliado. <Link to="/afiliados" className="font-bold underline">Ajustar em Afiliados</Link></p>}</>
}

export function ResumoTaxas({ consulta, onEditar }) {
  const t = consulta.data
  if (consulta.isLoading) return null
  if (consulta.isError || !t || t.padrao == null) return <p className="mt-4 rounded-lg bg-amber-900/30 p-3 text-sm text-amber-200">As taxas aparecem aqui assim que o servidor for atualizado no Render. <button type="button" onClick={() => consulta.refetch()} className="font-bold underline">Tentar de novo</button></p>
  const proprias = t.categorias.filter(c => c.pct != null && c.pct !== t.padrao)
  return <section aria-label="Como cada venda é dividida" className="mt-4 rounded-2xl border border-gray-800 bg-[#121214] p-4 lg:p-5">
    <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-3"><div className="min-w-0 flex-1 basis-64"><h2 className="font-bold text-gray-100">Como cada venda é dividida</h2>
      <p className="text-sm text-gray-500">Exemplo: reserva de {brl(EXEMPLO)}</p></div>
      <button type="button" onClick={onEditar} className="flex h-10 w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-gray-100 px-3 text-sm font-bold text-gray-900 sm:w-auto"><Percent size={15} aria-hidden="true"/>Mudar taxa padrão</button></div>
    <Partes turiva={t.padrao}/>
    <div className="mt-3 border-t border-gray-800 pt-3"><CustosDaTuriva t={t} turiva={t.padrao}/>
      {proprias.length > 0 && <p className="mt-2 text-sm text-gray-300">Taxa diferente por tipo de serviço: {proprias.map(c => `${c.nome} ${textoPct(c.pct)}`).join(' · ')}</p>}</div>
  </section>
}

/** Linha da taxa no cartão de cada agência. */
export function TaxaDaAgencia({ t, agencia, completo, onEditar }) {
  const x = taxaDe(t, agencia.id)
  if (!x) return null
  return <div className="mt-3 flex items-center gap-3 border-t border-gray-800 pt-3">
    <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-gray-100">Turiva {faixaTuriva(x)} <span className="font-normal text-gray-500">·</span> agência {faixaAgencia(x)}</p>
      <p className="mt-0.5 text-xs text-gray-500"><span className={x.propria ? 'font-semibold text-amber-300' : ''}>{x.propria ? 'Taxa própria' : 'Taxa padrão'}</span>{completo && ' · zero na loja dela'}</p>
      {x.max > SINAL_PADRAO && <p className="mt-0.5 text-xs text-red-400">Acima do sinal: a Turiva só recebe {textoPct(SINAL_PADRAO)}.</p>}</div>
    <button type="button" onClick={onEditar} aria-label={'Mudar a taxa de ' + agencia.name} className="h-10 min-w-[6.75rem] shrink-0 rounded-lg border border-gray-700 px-3 text-sm font-bold text-gray-200">Mudar taxa</button>
  </div>
}

// Turiva + agência = sinal: mexer em uma muda a outra.
function DoisCampos({ turiva, onChange }) {
  const [t, setT] = useState(paraCampo(turiva)), [a, setA] = useState(paraCampo(turiva == null ? null : pctDaAgencia(turiva)))
  const mudar = (texto, meu, outro) => {
    meu(texto)
    const n = lerPct(texto), cabe = n != null && n <= SINAL_PADRAO
    if (cabe) outro(paraCampo(pctDaAgencia(n)))
    onChange(!cabe ? null : meu === setT ? n : pctDaAgencia(n))
  }
  const Campo = (rotulo, valor, meu, outro) => <label className="block text-sm text-gray-400">{rotulo}<span className="relative mt-1 block">
    <input inputMode="decimal" value={valor} maxLength={5} onChange={e => mudar(e.target.value.replace(/[^\d.,]/g, ''), meu, outro)} className={campo}/><span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500">%</span></span></label>
  return <div><div className="grid grid-cols-2 gap-3">{Campo('Turiva', t, setT, setA)}{Campo('Agência', a, setA, setT)}</div>
    <p className="mt-2 text-sm text-gray-500">Porcentagem do valor total da reserva. As duas somam o sinal de {textoPct(SINAL_PADRAO)}.</p></div>
}

function useSalvar(fn, onClose) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: fn, onSuccess: d => { qc.setQueryData(['taxas'], d); qc.invalidateQueries({ queryKey: ['settings'] }); onClose() } })
}
const Rodape = ({ acao, pct, mudou }) => <>
  <p className="text-sm text-gray-400">Vale para os próximos pagamentos. O que já foi pago continua com a taxa do dia.</p>
  {acao.isError && <p role="alert" className="text-sm font-semibold text-red-400">{acao.error.message}</p>}
  <button type="submit" disabled={acao.isPending || pct == null || !mudou} className="h-12 w-full rounded-xl bg-emerald-600 font-bold text-white disabled:opacity-50">{acao.isPending ? 'Salvando…' : 'Salvar taxa'}</button></>

export function EditarTaxaPadrao({ t, quantas, proprias, onClose }) {
  const [pct, setPct] = useState(t.padrao)
  const [cats, setCats] = useState(() => Object.fromEntries(t.categorias.map(c => [c.slug, paraCampo(c.pct)])))
  const lidas = Object.fromEntries(Object.entries(cats).map(([k, v]) => [k, v.trim() === '' ? null : lerPct(v) ?? NaN]))
  const erradas = Object.values(lidas).some(v => Number.isNaN(v) || v > SINAL_PADRAO)
  const mudou = pct !== t.padrao || t.categorias.some(c => lidas[c.slug] !== c.pct)
  const acao = useSalvar(() => api.salvarTaxaPadrao({ padrao: pct, categorias: lidas }), onClose)
  return <Modal open onClose={onClose} title="Taxa padrão"><form className="space-y-5" onSubmit={e => { e.preventDefault(); acao.mutate() }}>
    <p className="-mt-2 text-sm text-gray-400">Vale para {quantas === 1 ? '1 agência' : `${quantas} agências`}{proprias ? ` (${proprias === 1 ? '1 tem' : `${proprias} têm`} taxa própria e não ${proprias === 1 ? 'muda' : 'mudam'})` : ''}.</p>
    <DoisCampos turiva={t.padrao} onChange={setPct}/>
    {pct == null ? <p role="alert" className="text-sm font-semibold text-red-400">{MAXIMO}</p> : <div className="rounded-xl bg-gray-900 p-4"><p className="mb-3 text-xs text-gray-500">Reserva de {brl(EXEMPLO)}</p><Partes turiva={pct} compacto/><div className="border-t border-gray-800 pt-3"><CustosDaTuriva t={t} turiva={pct}/></div></div>}
    {t.categorias.length > 0 && <fieldset><legend className="text-sm font-bold text-gray-200">Por tipo de serviço (opcional)</legend>
      <p className="mt-0.5 text-sm text-gray-500">Em branco, vale a taxa padrão.</p>
      <div className="mt-2 grid grid-cols-3 gap-3">{t.categorias.map(c => <label key={c.slug} className="block min-w-0 text-sm text-gray-400"><span className="block truncate">{c.nome}</span><span className="relative mt-1 block">
        <input inputMode="decimal" value={cats[c.slug]} maxLength={5} placeholder={paraCampo(pct)} onChange={e => setCats(x => ({ ...x, [c.slug]: e.target.value.replace(/[^\d.,]/g, '') }))} className="h-11 w-full rounded-lg border border-gray-700 bg-gray-900 pl-3 pr-7 text-gray-100 placeholder:text-gray-600"/><span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-500">%</span></span></label>)}</div>
      {erradas && <p role="alert" className="mt-2 text-sm font-semibold text-red-400">{MAXIMO}</p>}</fieldset>}
    <Rodape acao={acao} pct={erradas ? null : pct} mudou={mudou}/>
  </form></Modal>
}

export function EditarTaxaAgencia({ t, agencia, completo, onClose }) {
  const atual = t.agencias[agencia.id] ?? null, semAcordo = taxaDe({ ...t, agencias: {} })
  const [propria, setPropria] = useState(atual != null)
  const [pct, setPct] = useState(atual ?? t.padrao)
  const acao = useSalvar(() => api.salvarTaxaAgencia(agencia.id, propria ? pct : null), onClose)
  const opcao = (valor, titulo, texto) => <button type="button" role="radio" aria-checked={propria === valor} onClick={() => { setPropria(valor); if (valor) setPct(atual ?? t.padrao) }}
    className={'min-h-14 rounded-xl border px-3 py-2 text-left ' + (propria === valor ? 'border-gray-100 bg-gray-700/40' : 'border-gray-700 bg-gray-900')}><span className="block text-sm font-bold text-gray-100">{titulo}</span><span className="block text-xs text-gray-400">{texto}</span></button>
  return <Modal open onClose={onClose} title={agencia.name}><form className="space-y-5" onSubmit={e => { e.preventDefault(); acao.mutate() }}>
    <div role="radiogroup" aria-label="Qual taxa vale" className="grid grid-cols-2 gap-3">{opcao(false, 'Taxa padrão', `Turiva ${faixaTuriva(semAcordo)}`)}{opcao(true, 'Taxa própria', 'Só desta agência')}</div>
    {propria && <DoisCampos turiva={pct} onChange={setPct}/>}
    {propria && pct == null ? <p role="alert" className="text-sm font-semibold text-red-400">{MAXIMO}</p>
      : <div className="rounded-xl bg-gray-900 p-4"><p className="mb-3 text-xs text-gray-500">Reserva de {brl(EXEMPLO)}</p><Partes turiva={propria ? pct : semAcordo.min} compacto/>
        {!propria && semAcordo.min !== semAcordo.max && <p className="border-t border-gray-800 pt-3 text-xs text-gray-500">{t.categorias.map(c => `${c.nome}: Turiva ${textoPct(c.pct ?? t.padrao)}`).join(' · ')}</p>}</div>}
    {completo && <p className="text-sm text-gray-400">No plano Completo, o que a agência vende na própria loja não paga comissão. Esta taxa vale nas vendas pelo turivabrasil.com.</p>}
    <Rodape acao={acao} pct={propria ? pct : 0} mudou={(propria ? pct : null) !== atual}/>
  </form></Modal>
}
