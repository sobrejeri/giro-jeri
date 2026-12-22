// Seletor de dias (faixa contínua, 7 dias por vez na tela), usado na agenda do
// painel do operador e na agenda de reservas do Admin — o mesmo componente.
// Arrastar anda DIA POR DIA (rolagem com encaixe em cada dia), e o mês e as
// datas do título acompanham o que está na tela. As setas do título trocam o
// mês; as setinhas das pontas (PC) andam uma semana; "Ver o mês inteiro" volta
// ao calendário completo.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ChevronDown } from 'lucide-react'
import { NIVEIS, isoDoDia } from '../lib/agendaOperacao.js'

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const DIAS_LONGOS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
const ANTES = 63, DEPOIS = 126 // dias carregados em volta da âncora (a faixa se refaz se passar disso)
const GAP = 4
const dataDe = (iso) => new Date(iso + 'T12:00:00')
const somar = (iso, n) => { const d = dataDe(iso); d.setDate(d.getDate() + n); return isoDoDia(d) }
const domingoDe = (iso) => somar(iso, -dataDe(iso).getDay())

export default function SeletorSemana({ dia, hoje, marcas, filtro, onEscolher, onMesVisivel, onVerMes }) {
  const trilho = useRef(null)
  const [ancora, setAncora] = useState(() => domingoDe(dia))
  const alvo = useRef(domingoDe(dia)) // o que mostrar à esquerda depois de (re)montar a faixa
  const dias = useMemo(() => Array.from({ length: ANTES + DEPOIS }, (_, i) => somar(ancora, i - ANTES)), [ancora])
  const [primeiro, setPrimeiro] = useState(domingoDe(dia)) // 1º dia visível
  // Passo de um dia = distância real entre dois cartões (não depende de padding).
  const largura = () => { const el = trilho.current; const a = el?.children[0], b = el?.children[1]; return a && b ? b.getBoundingClientRect().left - a.getBoundingClientRect().left : 1 } // exato (offsetLeft arredonda e o erro somava ~1 dia a cada mês)
  const indiceDe = (iso) => dias.indexOf(iso)
  const rolarPara = (iso, suave = true) => {
    const el = trilho.current; const i = indiceDe(iso)
    if (!el || i < 0) return
    el.scrollTo({ left: i * largura(), behavior: suave && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' })
  }

  // Começa com a semana do dia escolhido na tela.
  useLayoutEffect(() => { rolarPara(alvo.current, false); setPrimeiro(alvo.current) }, [ancora]) // eslint-disable-line react-hooks/exhaustive-deps

  // Dia escolhido por fora (Hoje, mês, toque): se não estiver na tela, leva até ele.
  useEffect(() => {
    if (indiceDe(dia) < 7 || indiceDe(dia) > dias.length - 8) { alvo.current = domingoDe(dia); setAncora(alvo.current); return }
    const i = indiceDe(dia), p = indiceDe(primeiro)
    if (i < p || i > p + 6) rolarPara(domingoDe(dia))
  }, [dia]) // eslint-disable-line react-hooks/exhaustive-deps

  // Recalcula também um instante depois de parar (o encaixe no dia termina depois do último evento).
  const espera = useRef(null)
  const aoRolar = () => { medir(); clearTimeout(espera.current); espera.current = setTimeout(medir, 140) }
  useEffect(() => () => clearTimeout(espera.current), [])
  const medir = () => {
    const el = trilho.current; if (!el) return
    const i = Math.max(0, Math.min(dias.length - 7, Math.round(el.scrollLeft / largura())))
    if (dias[i] !== primeiro) setPrimeiro(dias[i])
    // Perto da ponta: refaz a faixa em volta do que está na tela.
    if (i < 7 || i > dias.length - 14) { alvo.current = dias[i]; setAncora(dias[i]) }
  }
  // O mês do título é o do dia do meio da tela.
  const meio = somar(primeiro, 3)
  const mesTela = { ano: dataDe(meio).getFullYear(), mes: dataDe(meio).getMonth() }
  useEffect(() => { onMesVisivel?.(mesTela.ano, mesTela.mes) }, [mesTela.ano, mesTela.mes]) // eslint-disable-line react-hooks/exhaustive-deps

  const faixa = (() => {
    const a = dataDe(primeiro), b = dataDe(somar(primeiro, 6))
    const m = (d) => MESES[d.getMonth()].slice(0, 3).toLowerCase()
    return a.getMonth() === b.getMonth() ? `${a.getDate()} – ${b.getDate()} ${m(b)}` : `${a.getDate()} ${m(a)} – ${b.getDate()} ${m(b)}`
  })()
  const trocarMes = (n) => {
    const d = new Date(mesTela.ano, mesTela.mes + n, 1)
    const alvo = d.getFullYear() === dataDe(hoje).getFullYear() && d.getMonth() === dataDe(hoje).getMonth() ? hoje : isoDoDia(d)
    onEscolher(alvo)
    if (indiceDe(alvo) >= 7 && indiceDe(alvo) <= dias.length - 8) rolarPara(domingoDe(alvo))
  }
  const andarSemana = (n) => rolarPara(somar(primeiro, 7 * n))
  const irHoje = () => { onEscolher(hoje); rolarPara(domingoDe(hoje)) }
  const hojeNaTela = indiceDe(hoje) >= indiceDe(primeiro) && indiceDe(hoje) <= indiceDe(primeiro) + 6

  return (
    <div className="overflow-hidden rounded-3xl bg-[#121214] text-white">
      <div className="flex items-center gap-1 px-3 pt-3">
        <button type="button" onClick={() => trocarMes(-1)} aria-label="Mês anterior" className="grid h-8 w-8 place-items-center rounded-full hover:bg-white/15"><ChevronLeft size={18} /></button>
        <p className="min-w-0 flex-1 text-center" aria-live="polite"><span className="text-[17px] font-extrabold">{MESES[mesTela.mes]}</span> <span className="text-[13px] font-semibold text-white/70">{mesTela.ano}</span></p>
        <button type="button" onClick={() => trocarMes(1)} aria-label="Próximo mês" className="grid h-8 w-8 place-items-center rounded-full hover:bg-white/15"><ChevronRight size={18} /></button>
      </div>
      <div className="flex items-center justify-center gap-2 pb-1 text-[11.5px] font-semibold text-white/75">
        <span>{faixa}</span>
        {(dia !== hoje || !hojeNaTela) && <button type="button" onClick={irHoje} className="rounded-full bg-brand px-2.5 py-0.5 text-[11px] font-extrabold text-white">Hoje</button>}
      </div>
      <div className="flex items-center px-2 pb-2 pt-1 sm:px-1">
        <button type="button" onClick={() => andarSemana(-1)} aria-label="Semana anterior" className="hidden h-10 w-7 shrink-0 place-items-center text-white/70 sm:grid"><ChevronLeft size={16} /></button>
        <div ref={trilho} onScroll={aoRolar} role="listbox" aria-label="Dias"
          className="flex min-w-0 flex-1 snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" style={{ gap: GAP }}>
          {dias.map((iso) => {
            const d = dataDe(iso); const k = d.getDay()
            const m = marcas?.get(iso)
            const escolhido = !filtro && iso === dia
            const ehHoje = iso === hoje
            return (
              <button key={iso} type="button" onClick={() => onEscolher(iso)} role="option" aria-selected={escolhido}
                aria-label={`${DIAS_LONGOS[k]}, ${d.getDate()} de ${MESES[d.getMonth()].toLowerCase()}${m ? ` — ${m.total} ${m.total === 1 ? 'reserva' : 'reservas'}, ${NIVEIS[m.pior].rotulo.toLowerCase()}` : ''}${ehHoje ? ' (hoje)' : ''}`}
                style={{ width: `calc((100% - ${GAP * 6}px) / 7)` }}
                className={`flex h-[64px] shrink-0 snap-start flex-col items-center justify-center gap-0.5 rounded-2xl transition-colors active:scale-95 ${
                  escolhido ? 'bg-brand text-white shadow-lg shadow-black/30' : ehHoje ? 'bg-white/[0.07] ring-2 ring-inset ring-brand' : 'bg-white/[0.07] hover:bg-white/15'}`}>
                <span className={`text-[10px] font-bold uppercase ${escolhido ? 'text-white/85' : 'text-white/55'}`}>{SEMANA[k]}</span>
                <span className="text-[17px] font-extrabold leading-none">{d.getDate()}</span>
                {m ? <span className={`mt-0.5 h-[6px] w-[6px] rounded-full ${escolhido ? 'bg-white' : NIVEIS[m.pior].cor}`} aria-hidden="true" /> : <span className="mt-0.5 h-[6px]" aria-hidden="true" />}
              </button>
            )
          })}
        </div>
        <button type="button" onClick={() => andarSemana(1)} aria-label="Próxima semana" className="hidden h-10 w-7 shrink-0 place-items-center text-white/70 sm:grid"><ChevronRight size={16} /></button>
      </div>
      {onVerMes && <button type="button" onClick={onVerMes} aria-expanded={false}
        className="flex w-full items-center justify-center gap-1 border-t border-white/10 py-2 text-[11.5px] font-bold text-sky-400 hover:bg-white/5">
        Ver o mês inteiro <ChevronDown size={14} />
      </button>}
    </div>
  )
}
