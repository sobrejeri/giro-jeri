import { useEffect, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { CalendarOff, Car, ChevronDown, Loader2, Minus, Plus, Send } from 'lucide-react'
import { CNHS, TIPOS_ALUGUEL } from '../../../../api/src/lib/aluguel.js'
import { api } from '../../lib/api'
import { lerSinal, paraCampo, soNumero, textoPct } from '../../lib/sinalLoja'
import { campo } from '../pdv/comum'
import { reais } from '../catalogo/pecas'

const redondo = 'grid h-11 w-11 place-items-center rounded-full border border-gray-300 text-gray-900 disabled:border-gray-200 disabled:text-gray-300'
const valores = (v) => [v.preco_dia > 0 && `${reais(v.preco_dia)} a diária`, v.preco_hora > 0 && `${reais(v.preco_hora)} a hora`].filter(Boolean).join(' · ')

/** Um modelo do catálogo: a agência diz se tem e quantos. O valor é o da Turiva. */
function Modelo({ v, sinal, travado, onSalvo, onErro }) {
  const [f, setF] = useState({ ativo: v.ativo, quantidade: v.quantidade || 1 }), [mais, setMais] = useState(false), [pct, setPct] = useState(paraCampo(v.sinal_pct))
  const espera = useRef(null), s = lerSinal(pct), mudouSinal = !s.erro && (s.pct ?? null) !== (v.sinal_pct ?? null)
  const m = useMutation({ mutationFn: (x) => api.aluguelTenho(v.id, x), onSuccess: onSalvo, onError: (e) => { setF({ ativo: v.ativo, quantidade: v.quantidade || 1 }); onErro(e) } })
  useEffect(() => { if (!espera.current) setF({ ativo: v.ativo, quantidade: v.quantidade || 1 }) }, [v.ativo, v.quantidade])
  useEffect(() => () => clearTimeout(espera.current), [])
  // Vários toques no + viram um salvamento só.
  const muda = (x, ms = 0) => { const novo = { ...f, ...x }; setF(novo); clearTimeout(espera.current); espera.current = setTimeout(() => { espera.current = null; m.mutate(novo) }, ms) }
  const condicoes = [CNHS[v.cnh] && (v.cnh === 'nenhuma' ? 'Não precisa de CNH' : `CNH ${v.cnh}`), `a partir de ${v.idade_min} anos`, v.caucao > 0 && `caução de ${reais(v.caucao)}`, v.km_dia ? `${v.km_dia} km por diária` : 'km livre'].filter(Boolean).join(' · ')
  const especiais = [...(v.faixas || []).map((x) => `A partir de ${x.dias} diárias: ${reais(x.preco)} cada`), ...(v.especiais || []).map((x) => `${x.nome}: ${[x.preco_dia > 0 && `${reais(x.preco_dia)} a diária`, x.preco_hora > 0 && `${reais(x.preco_hora)} a hora`].filter(Boolean).join(' · ')}`)]
  return <li className={'rounded-2xl border bg-white p-3 ' + (f.ativo && v.no_ar ? 'border-gray-900' : 'border-gray-200')}>
    <div className="flex gap-3">
      <span className="grid h-[72px] w-[92px] shrink-0 place-items-center overflow-hidden rounded-xl bg-gray-100 text-gray-400">{v.fotos?.[0] ? <img src={v.fotos[0]} alt="" loading="lazy" className="h-full w-full object-cover"/> : <Car size={24} aria-hidden="true"/>}</span>
      <div className="min-w-0 flex-1"><p className="text-[15px] font-bold leading-snug text-gray-900">{v.nome}</p><p className="text-[13px] font-semibold text-gray-700">{valores(v)}</p>
        <p className="text-[12px] leading-snug text-gray-600">{v.lugares} {v.lugares === 1 ? 'lugar' : 'lugares'}{v.cambio ? ` · ${v.cambio === 'automatico' ? 'automático' : 'manual'}` : ''}</p></div>
    </div>
    {!v.no_ar && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[12px] font-semibold text-amber-900">A Turiva tirou este modelo do catálogo. Os aluguéis já feitos continuam na agenda.</p>}
    {v.no_ar && <div className="mt-3 flex min-h-11 items-center justify-between gap-2 border-t border-gray-100 pt-3">
      <button type="button" role="switch" aria-checked={f.ativo} aria-label={`Eu tenho: ${v.nome}`} disabled={travado} onClick={() => muda({ ativo: !f.ativo })} className="inline-flex h-11 items-center gap-2 text-[14px] font-bold text-gray-900 disabled:opacity-50">
        <span aria-hidden="true" className={'relative h-6 w-11 rounded-full transition-colors ' + (f.ativo ? 'bg-emerald-600' : 'bg-gray-300')}><span className={'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] ' + (f.ativo ? 'left-[22px]' : 'left-0.5')}/></span>{f.ativo ? 'Eu tenho' : 'Não tenho'}{m.isPending && <Loader2 size={15} className="animate-spin text-gray-400" aria-label="Salvando"/>}</button>
      {f.ativo && <div className="flex items-center gap-1" role="group" aria-label={`Quantos ${v.nome}`}><button type="button" disabled={travado || f.quantidade <= 1} onClick={() => muda({ quantidade: f.quantidade - 1 }, 600)} aria-label="Menos um" className={redondo}><Minus size={17}/></button>
        <strong className="w-9 text-center text-[18px] tabular-nums text-gray-900" aria-live="polite">{f.quantidade}</strong><button type="button" disabled={travado || f.quantidade >= 500} onClick={() => muda({ quantidade: f.quantidade + 1 }, 600)} aria-label="Mais um" className={redondo}><Plus size={17}/></button></div>}
    </div>}
    <button type="button" aria-expanded={mais} onClick={() => setMais(!mais)} className="-mb-1 flex h-10 w-full items-center gap-1 text-[13px] font-bold text-gray-700">Condições{f.ativo && sinal?.escolhe ? ` e sinal (${textoPct(v.sinal_pct ?? sinal.padrao)})` : ''}<ChevronDown size={16} aria-hidden="true" className={'transition-transform ' + (mais ? 'rotate-180' : '')}/></button>
    {mais && <div className="space-y-2 pb-1 text-[13px] leading-snug text-gray-700"><p>{condicoes}.</p>{especiais.map((x) => <p key={x}>{x}</p>)}{v.regras && <p className="whitespace-pre-line">{v.regras}</p>}
      {f.ativo && sinal?.escolhe && <div className="border-t border-gray-100 pt-2"><label className="block text-[13px] font-semibold text-gray-600">Sinal que o cliente paga no Pix (%)
        <span className="mt-1 flex gap-2"><input value={pct} onChange={(e) => setPct(soNumero(e.target.value).slice(0, 5))} inputMode="decimal" placeholder={paraCampo(sinal.padrao)} className={campo + ' !mt-0 min-w-0 flex-1'}/>
          <button type="button" disabled={travado || !mudouSinal || m.isPending} onClick={() => m.mutate({ ...f, sinal_pct: s.pct ?? null })} className="h-[46px] shrink-0 rounded-xl bg-gray-900 px-5 text-[14px] font-bold text-white disabled:bg-gray-200 disabled:text-gray-600">Salvar</button></span></label>
        <p className={'mt-1 text-[12px] ' + (s.erro ? 'font-semibold text-red-700' : 'text-gray-600')}>{s.erro || (s.pct == null ? `Em branco, vale ${textoPct(sinal.padrao)}.` : 'O saldo você recebe na entrega. No site oficial, quem já tinha pedido paga no máximo o sinal que viu.')}</p></div>}</div>}
  </li>
}

function Sugerir({ onAviso }) {
  const [aberto, setAberto] = useState(false), [texto, setTexto] = useState('')
  const m = useMutation({ mutationFn: () => api.aluguelSugerir(texto.trim()), onSuccess: () => { setAberto(false); setTexto(''); onAviso('Pedido enviado para a Turiva.') } })
  return <section className="rounded-2xl border border-dashed border-gray-300 bg-white p-4"><p className="text-[14px] font-bold text-gray-900">Não achou o seu veículo?</p><p className="text-[13px] text-gray-600">A Turiva cadastra o modelo, as fotos e o valor. Depois é só marcar que você tem.</p>
    {!aberto ? <button type="button" onClick={() => setAberto(true)} className="mt-3 h-11 rounded-xl border border-gray-300 px-4 text-[14px] font-bold text-gray-900">Pedir para incluir</button>
    : <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); if (texto.trim().length > 2) m.mutate() }}><input autoFocus aria-label="Qual veículo você tem" value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={200} placeholder="Ex.: 2 UTVs de 4 lugares, 2024" className={campo + ' !mt-0 min-w-0 flex-1'}/>
        <button type="submit" disabled={m.isPending || texto.trim().length < 3} className="flex h-[46px] items-center justify-center gap-2 rounded-xl bg-brand px-5 text-[14px] font-bold text-white disabled:bg-gray-200 disabled:text-gray-600">{m.isPending ? <Loader2 size={16} className="animate-spin"/> : <Send size={16} aria-hidden="true"/>}Enviar</button></form>}
    {m.isError && <p role="alert" className="mt-2 text-[13px] font-semibold text-red-700">{m.error.message}</p>}</section>
}

/** O catálogo da Turiva por tipo: a agência marca o que tem e quantos. */
export default function CatalogoAluguel({ veiculos, sinal, travado, onSalvo, onErro, onAviso, onBloquear }) {
  const tipos = Object.entries(TIPOS_ALUGUEL).map(([k, r]) => [r, veiculos.filter((v) => v.tipo === k)]).filter(([, l]) => l.length), tenho = veiculos.filter((v) => v.ativo && v.no_ar).length
  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-2"><p className="min-w-0 flex-1 basis-72 text-[14px] leading-snug text-gray-700">{veiculos.length ? <>Marque o que você tem e quantos. O valor é da Turiva, igual para todas as agências. <strong className="text-gray-900">{tenho} de {veiculos.length} marcados.</strong></> : 'A Turiva ainda não cadastrou veículos para a sua cidade.'}</p>
      {onBloquear && <button type="button" disabled={travado} onClick={onBloquear} className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-gray-300 bg-white px-4 text-[14px] font-bold text-gray-900 disabled:opacity-50 sm:w-auto"><CalendarOff size={17} aria-hidden="true"/>Bloquear dias</button>}</div>
    {tipos.map(([nome, l]) => <section key={nome}><h2 className="mb-2 text-[15px] font-bold text-gray-900">{nome}</h2><ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3 md:items-start">{l.map((v) => <Modelo key={v.id} v={v} sinal={sinal} travado={travado} onSalvo={onSalvo} onErro={onErro}/>)}</ul></section>)}
    {!travado && <Sugerir onAviso={onAviso}/>}
  </div>
}
