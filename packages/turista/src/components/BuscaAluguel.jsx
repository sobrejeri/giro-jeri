import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CalendarDays, ChevronDown, Clock3, Minus, Plus } from 'lucide-react'
import { DIAS_A_FRENTE, MAX_DIAS, MAX_HORAS, diaLocal, horaDe, horaLocal, periodoAluguel, somarDias } from '../../../api/src/lib/aluguel.js'
import Calendario, { escrever, idiomaDe } from './CalendarioAluguel'

const CHAVE = 'aluguel:quando', min = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5))

/** O último período procurado; sem ele (ou se já passou), uma diária a partir de amanhã às 9h. */
export function buscaInicial() {
  const amanha = somarDias(diaLocal(Date.now()), 1), padrao = { unidade: 'dia', dia: amanha, hora: '09:00', quantidade: 1 }
  try {
    const x = JSON.parse(sessionStorage.getItem(CHAVE))
    return x && ['dia', 'hora'].includes(x.unidade) && (x.dia >= amanha || (x.dia === diaLocal(Date.now()) && min(String(x.hora)) >= min(horaLocal(Date.now())) + 60)) && /^\d{2}:\d{2}$/.test(x.hora) && x.quantidade > 0 ? x : padrao
  } catch { return padrao }
}
export const guardarBusca = (x) => { try { sessionStorage.setItem(CHAVE, JSON.stringify(x)) } catch { /* só não lembra */ } }

/** De meia em meia hora, do primeiro que abre ao último que fecha. Hoje, só com 1 hora de antecedência. */
function horasPara(dia, veiculos) {
  const abre = Math.min(...veiculos.map((v) => min(v.abre || '08:00'))), fecha = Math.max(...veiculos.map((v) => min(v.fecha || '18:00')))
  const de = Number.isFinite(abre) ? abre : 480, ate = Number.isFinite(fecha) ? fecha : 1080, agora = Date.now(), hoje = dia === diaLocal(agora)
  const saida = []; for (let m = Math.ceil(de / 30) * 30; m <= ate; m += 30) if (!hoje || m >= min(horaLocal(agora)) + 60) saida.push(horaDe(m))
  return saida
}

/** Primeiro o cliente diz quando; a lista abaixo mostra só o que está livre. */
export default function BuscaAluguel({ quando, onMudar, veiculos }) {
  const { t, i18n } = useTranslation(), idioma = idiomaDe(i18n), [aberto, setAberto] = useState(null)
  const porHora = quando.unidade === 'hora', maximo = porHora ? MAX_HORAS : MAX_DIAS, hoje = diaLocal(Date.now())
  const unidades = [veiculos.some((v) => v.preco_dia > 0) && 'dia', veiculos.some((v) => v.preco_hora > 0) && 'hora'].filter(Boolean)
  const muda = (x) => onMudar({ ...quando, ...x }), horas = horasPara(quando.dia, veiculos), fim = periodoAluguel(quando)?.fim
  const dias = Array.from({ length: DIAS_A_FRENTE }, (_, i) => somarDias(hoje, i)).map((dia) => ({ dia, livre: horasPara(dia, veiculos).length > 0 }))
  const dataCurta = (d) => escrever(idioma, d, { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '').replace(/ de /g, ' ')
  const campo = (k, Icone, rotulo, valor) => (
    <button type="button" aria-expanded={aberto === k} onClick={() => setAberto(aberto === k ? null : k)} className={`flex min-h-[56px] w-full items-center gap-2 rounded-xl border bg-white px-2.5 text-left min-[360px]:px-3 ${aberto === k ? 'border-gray-900' : 'border-gray-300'}`}>
      <Icone size={18} className="hidden shrink-0 text-brand min-[360px]:block" aria-hidden="true" />
      <span className="min-w-0 flex-1"><span className="block text-[12px] leading-tight text-gray-600">{rotulo}</span><span className="block truncate text-[15px] font-bold leading-snug text-gray-900 first-letter:uppercase">{valor}</span></span>
      <ChevronDown size={16} className={`-ml-1 shrink-0 text-gray-600 transition-transform ${aberto === k ? 'rotate-180' : ''}`} aria-hidden="true" />
    </button>
  )
  const passo = (a) => muda({ quantidade: Math.min(maximo, Math.max(1, quando.quantidade + a)) })
  const redondo = 'flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-gray-300 text-gray-900 active:bg-gray-100 disabled:border-gray-200 disabled:text-gray-300'
  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm lg:p-5" aria-labelledby="quando-alugar">
      <h2 id="quando-alugar" className="text-[17px] font-bold text-gray-900">{t('aluguelPg.busca.quandoAlugar')}</h2>
      <div className="mt-3 grid grid-cols-1 gap-2.5 lg:grid-cols-[210px_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.2fr)] lg:items-stretch">
        {unidades.length > 1 && <div className="grid grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1" role="group">{unidades.map((u) => (
          <button key={u} type="button" aria-pressed={quando.unidade === u} onClick={() => quando.unidade !== u && muda({ unidade: u, quantidade: u === 'hora' ? 2 : 1 })}
            className={`min-h-11 rounded-lg px-2 text-[14px] font-bold ${quando.unidade === u ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600'}`}>{t(u === 'hora' ? 'aluguelPg.porHora' : 'aluguelPg.porDia')}</button>))}</div>}
        <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-2 min-[360px]:gap-2.5 lg:contents">
          {campo('dia', CalendarDays, t('aluguelPg.retirada'), dataCurta(quando.dia))}
          {campo('hora', Clock3, t('aluguelPg.busca.hora'), quando.hora)}
        </div>
        {aberto === 'dia' && <div className="lg:order-last lg:col-span-4 lg:max-w-[380px]"><Calendario dias={dias} dia={quando.dia} onEscolher={(dia) => { const h = horasPara(dia, veiculos); muda({ dia, hora: h.includes(quando.hora) ? quando.hora : h[0] }); setAberto(null) }} /></div>}
        {aberto === 'hora' && <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:order-last lg:col-span-4 lg:grid-cols-10">{horas.map((h) => <button key={h} type="button" aria-pressed={h === quando.hora} onClick={() => { muda({ hora: h }); setAberto(null) }}
          className={`h-11 rounded-xl border text-[15px] font-semibold tabular-nums ${h === quando.hora ? 'border-brand bg-brand text-white' : 'border-gray-300 bg-white text-gray-900'}`}>{h}</button>)}</div>}
        <div className="flex min-h-[56px] items-center justify-between gap-2 rounded-xl border border-gray-300 px-3">
          <p className="min-w-0 text-[14px] font-semibold leading-tight text-gray-900">{t(porHora ? 'aluguelPg.quantasHoras' : 'aluguelPg.quantosDias')}</p>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" onClick={() => passo(-1)} disabled={quando.quantidade <= 1} aria-label={t('aluguelPg.menos')} className={redondo}><Minus size={17} /></button>
            <strong className="w-8 text-center text-[18px] tabular-nums text-gray-900" aria-live="polite">{quando.quantidade}</strong>
            <button type="button" onClick={() => passo(1)} disabled={quando.quantidade >= maximo} aria-label={t('aluguelPg.mais')} className={redondo}><Plus size={17} /></button>
          </div>
        </div>
      </div>
      {fim && <p className="mt-3 text-[13px] leading-snug text-gray-700">{t('aluguelPg.devolucao')}: <strong className="text-gray-900">{dataCurta(diaLocal(fim))} · {horaLocal(fim)}</strong></p>}
    </section>
  )
}
