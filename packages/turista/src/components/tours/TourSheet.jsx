import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { CalendarDays, CheckCircle2, ChevronRight, Clock, Minus, Plus, Send, ShoppingCart, Users, X, XCircle } from 'lucide-react'
import SharedPassengerInput, { nextSharedPassengerCount } from './SharedPassengerInput'
import { duracao } from '../../lib/formato'
import { dificuldade } from '../../lib/dificuldade'
import { precoDeEntrada } from '../../lib/precoCartao'
import { ehSobCotacao } from '../../lib/sobCotacao'
import { useSheetSwipe } from '../../lib/useSheetSwipe'
import { embarqueEscolhido, embarquesDe, embarqueUnico } from '../../lib/embarqueFixo'
import EscolherEmbarque from '../EscolherEmbarque'
import PontoDeEmbarque from '../PontoDeEmbarque'

const itens = (texto) => String(texto || '').split(',').map((x) => x.trim()).filter(Boolean)

/* Descrição com até 4 linhas; o resto abre em "Ler mais". O botão só aparece
   quando o texto realmente não coube (medido na tela, não pelo tamanho). */
function Descricao({ texto }) {
  const { t } = useTranslation()
  const ref = useRef(null)
  const [aberto, setAberto] = useState(false)
  const [sobra, setSobra] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || aberto) return
    const medir = () => setSobra(el.scrollHeight - el.clientHeight > 2)
    medir()
    if (typeof ResizeObserver === 'undefined') return
    const obs = new ResizeObserver(medir)
    obs.observe(el)
    return () => obs.disconnect()
  }, [texto, aberto])
  return (
    <div className="mt-4">
      <p ref={ref} className={`t2026-tour-desc text-[13.5px] text-gray-600 leading-relaxed whitespace-pre-line break-words ${aberto ? '' : 'line-clamp-4'}`}>{texto}</p>
      {(sobra || aberto) && (
        <button type="button" onClick={() => setAberto((v) => !v)} aria-expanded={aberto} className="-ml-1 px-1 py-1.5 text-[13px] font-bold text-brand">
          {t(aberto ? 'toursPg.folha.lerMenos' : 'toursPg.folha.lerMais')}
        </button>
      )}
    </div>
  )
}

function Lista({ titulo, itens: lista, Icone, cor, corItem, className }) {
  return (
    <div className={className}>
      <p className="text-[13px] font-bold text-gray-900 flex items-center gap-1.5"><Icone size={15} className={cor} /> {titulo}</p>
      <ul className="mt-1.5 space-y-1">
        {lista.map((it, i) => (
          <li key={i} className="text-[12.5px] leading-snug text-gray-600 flex items-start gap-2">
            <Icone size={13} className={`${corItem} mt-0.5 shrink-0`} /> <span className="min-w-0 break-words first-letter:uppercase">{it}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/* ── Folha do passeio ─────────────────────────────────────────────
   Tocar num cartão abre esta folha com o que o cliente precisa para decidir:
   foto com o nome, duração, dificuldade, o que inclui e o preço. Pessoas e
   botão ficam presos no rodapé, à vista mesmo com o roteiro comprido.
   Veículos, data e horário não aparecem aqui: são definidos no carrinho (ou,
   no passeio sob cotação, no pedido). */
export default function TourSheet({ tour, mode, people, onPeople, inCart, local = '', onLocal, onAdd, onClose, visual2026 = false }) {
  const { t } = useTranslation()
  const { dragRef, sheetStyle, backdropStyle } = useSheetSwipe(onClose)
  const aberta = !!tour
  // A página de trás não rola enquanto a folha está aberta (só no celular: no
  // computador a folha não aparece, e a regra vive no @media do CSS).
  useEffect(() => {
    if (!aberta) return
    document.body.classList.add('folha-do-passeio')
    return () => document.body.classList.remove('folha-do-passeio')
  }, [aberta])
  if (!tour) return null

  const durLabel = duracao(tour.duration_hours)
  // Mesma etiqueta do cartão (Fácil / Moderado / Difícil, com a bolinha de cor).
  const dif = dificuldade(tour.difficulty_level, t)
  const cap = Number(tour.max_people) || null
  const quoteOnly = ehSobCotacao(tour)
  const compartilhado = !quoteOnly && mode === 'shared' && tour.is_shared_enabled && Number(tour.shared_price_per_person) > 0
  // Privativo depende do veículo selecionado no carrinho; não exibir mínimo genérico como preço da reserva.
  const preco = compartilhado ? Number(tour.shared_price_per_person) : null
  // Sem modo definido vale o mesmo preço de entrada do cartão ("Por pessoa" ou
  // "A partir de"): "Sob consulta" num passeio com preço parecia pedir cotação.
  const entrada = !quoteOnly && !compartilhado ? precoDeEntrada(tour) : null
  const reais = (v) => `R$ ${v.toLocaleString('pt-BR')}`
  const precoLabel = compartilhado ? t('toursPg.estimatedTotal')
    : entrada ? t(entrada.porPessoa ? 'toursPg.card.perPerson' : 'toursPg.card.startingAt') : t('toursPg.folha.valor')
  const texto = String(tour.full_description || tour.short_description || '').trim()
  const inclui = itens(tour.includes_text), naoInclui = itens(tour.excludes_text)
  const fatos = [
    durLabel && { id: 'dur', rotulo: t('toursPg.folha.duracao'), valor: durLabel, icone: <Clock size={14} className="text-brand shrink-0" /> },
    dif && { id: 'dif', rotulo: t('toursPg.folha.dificuldade'), valor: dif.label, icone: <span className={`w-2 h-2 rounded-full shrink-0 ${dif.cor}`} /> },
    !compartilhado && cap && { id: 'cap', rotulo: t('toursPg.folha.pessoas'), valor: t('toursPg.folha.ate', { count: cap }), icone: <Users size={14} className="text-brand shrink-0" /> },
  ].filter(Boolean)

  return createPortal(
    <>
      <div className="fixed inset-0 bg-black/55 z-[70] lg:hidden" style={backdropStyle} onClick={onClose} />
      <div
        role="dialog" aria-modal="true" aria-label={tour.name}
        className={`${visual2026 ? 't2026-tour-sheet ' : ''}fixed bottom-0 left-0 right-0 mx-auto w-full max-w-[430px] bg-white rounded-t-3xl z-[70] max-h-[90dvh] flex flex-col shadow-2xl lg:hidden`}
        style={sheetStyle}
      >
        <div ref={dragRef} className="relative shrink-0" style={{ touchAction: 'none' }}>
          {/* Grabber: arraste a imagem para baixo para fechar. */}
          <div className="absolute top-2 left-1/2 -translate-x-1/2 w-10 h-1.5 rounded-full bg-white/80 shadow-sm z-10" />
          <div className="t2026-tour-cover relative h-[29dvh] min-h-[168px] max-h-[244px] bg-gradient-to-br from-orange-400 to-amber-300 rounded-t-3xl overflow-hidden">
            {tour.cover_image_url && <img src={tour.cover_image_url} alt="" className="w-full h-full object-cover" />}
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 px-5 pb-4">
              {tour.categories?.name && (
                <span className="inline-block max-w-full truncate rounded-full bg-white/20 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur-sm">{tour.categories.name}</span>
              )}
              <h2 className="t2026-tour-title mt-1.5 text-[22px] font-extrabold leading-tight text-white line-clamp-3 break-words" style={{ textShadow: '0 1px 10px rgba(0,0,0,.35)' }}>{tour.name}</h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('toursPg.calendar.close', 'Fechar')}
            className="absolute top-3 right-3 w-10 h-10 rounded-full bg-white/90 backdrop-blur-sm flex items-center justify-center active:scale-90 transition-transform"
          >
            <X size={17} className="text-gray-700" />
          </button>
        </div>

        <div className="overflow-y-auto overscroll-contain px-5 pt-4 pb-5 flex-1 min-h-0">
          {fatos.length > 0 && (
            <div className="t2026-tour-meta flex divide-x divide-gray-100 rounded-2xl border border-gray-100 bg-gray-50 py-3">
              {fatos.map((f) => (
                <div key={f.id} className="min-w-0 flex-1 px-3">
                  <p className="text-[11px] leading-none text-gray-500">{f.rotulo}</p>
                  <p className="mt-1.5 flex items-center gap-1.5 text-[13.5px] font-bold leading-tight text-gray-900">{f.icone}<span className="min-w-0 break-words">{f.valor}</span></p>
                </div>
              ))}
            </div>
          )}

          {texto && <Descricao key={tour.id} texto={texto} />}

          {/* Sob cotação: o que acontece depois do toque, em três passos. */}
          {quoteOnly && (
            <div className="t2026-tour-passos mt-4 rounded-2xl bg-brand/[0.07] p-4">
              <p className="text-[13.5px] font-bold text-gray-900">{t('toursPg.folha.comoFunciona')}</p>
              <ol className="mt-3 grid grid-cols-3 gap-2">
                {['passo1', 'passo2', 'passo3'].map((k, i) => (
                  <li key={k} className="min-w-0">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand text-[12px] font-bold text-white" aria-hidden="true">{i + 1}</span>
                    <p className="mt-1.5 text-[12px] leading-snug text-gray-700">{t(`toursPg.folha.${k}`)}</p>
                  </li>
                ))}
              </ol>
            </div>
          )}

          <PontoDeEmbarque embarque={embarqueUnico(tour)} className="mt-4" />
          <EscolherEmbarque opcoes={embarquesDe(tour)} valor={local} onChange={onLocal} className="mt-4" />

          {/* Roteiro: o que está incluído e o que não está — para o cliente
              conferir antes de mandar para o carrinho (buscado por id). No
              visual novo as duas listas ficam num cartão só. */}
          {(inclui.length > 0 || naoInclui.length > 0) && (
            <div className="t2026-tour-roteiro mt-4 space-y-3">
              {inclui.length > 0 && <Lista className="t2026-tour-inc " titulo={t('tourDetailPg.included')} itens={inclui} Icone={CheckCircle2} cor="text-emerald-500" corItem="text-emerald-400" />}
              {naoInclui.length > 0 && <Lista className="t2026-tour-exc " titulo={t('tourDetailPg.notIncluded')} itens={naoInclui} Icone={XCircle} cor="text-gray-400" corItem="text-gray-300" />}
            </div>
          )}

          {!quoteOnly && (
            <p className="mt-4 flex items-start gap-2 text-[12.5px] leading-snug text-gray-500">
              <CalendarDays size={15} className="mt-px shrink-0 text-gray-400" /> {t(embarqueUnico(tour) || embarqueEscolhido(embarquesDe(tour), local) ? 'toursPg.folha.proximoPasso' : 'toursPg.folha.proximoPassoLocal')}
            </p>
          )}
        </div>

        <div
          className="t2026-tour-footer shrink-0 border-t border-gray-100 px-5 pt-3"
          style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
        >
          {/* Pessoas: é o único dado que muda o preço mostrado aqui, por isso
              fica colado nele e sempre à vista. */}
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[14px] font-bold leading-tight text-gray-900">{t('toursPg.folha.pessoas')}</p>
              <p className="mt-0.5 text-[12px] leading-tight text-gray-500">{compartilhado ? t('toursPg.folha.cadaUma', { valor: reais(preco) }) : t('toursPg.folha.quantas')}</p>
            </div>
            <div className="t2026-tour-people shrink-0 inline-flex items-center gap-2 bg-gray-50 rounded-2xl p-1">
              <button
                type="button"
                onClick={() => onPeople(Math.max(1, people - 1))}
                disabled={people <= 1}
                aria-label={t('a11y.lessPerson')}
                className="w-10 h-10 rounded-full border border-gray-300 flex items-center justify-center active:scale-95 disabled:opacity-40"
              >
                <Minus size={15} className="text-gray-600" />
              </button>
              {mode === 'shared' ? (<SharedPassengerInput value={people} onChange={onPeople} label={t('tourDetailPg.peopleLabel')} className="!w-[3.25rem]" />) : (<span className="text-[17px] font-bold text-gray-900 w-8 text-center tabular-nums">{people}</span>)}
              <button
                type="button"
                onClick={() => onPeople(mode === 'shared' ? nextSharedPassengerCount(people) : people + 1)}
                aria-label={t('a11y.morePerson')}
                className="w-10 h-10 rounded-full bg-brand flex items-center justify-center active:scale-95"
              >
                <Plus size={15} className="text-white" />
              </button>
            </div>
          </div>

          <div className="mt-3 flex items-center gap-4">
            <div className="min-w-0 shrink-0">
              <p className="text-[11px] text-gray-500 leading-none">{precoLabel}</p>
              <p className={`mt-1 whitespace-nowrap font-extrabold leading-tight text-brand ${quoteOnly ? 'text-[16px]' : 'text-[20px]'}`}>
                {quoteOnly ? t('toursPg.card.quoteOnly')
                  : preco || entrada ? reais(compartilhado ? preco * people : entrada.valor)
                    : t('toursPg.card.onRequest')}
              </p>
            </div>
            <button
              type="button"
              onClick={onAdd}
              className="t2026-tour-add min-w-0 flex-1 inline-flex items-center justify-center gap-2 bg-brand text-white font-bold rounded-2xl px-3 py-3.5 text-[14.5px] leading-tight active:scale-[0.98] transition-transform"
            >
              {quoteOnly ? <Send size={16} className="shrink-0" /> : <ShoppingCart size={16} className="shrink-0" />}
              {quoteOnly ? t('transfersPg.requestQuote') : inCart ? t('toursPg.folha.noCarrinho') : compartilhado ? t('toursPg.actions.continue') : t('toursPg.actions.addToCart')}
              {!quoteOnly && inCart && <ChevronRight size={15} className="-ml-1 shrink-0" />}
            </button>
          </div>
        </div>
      </div>
    </>,
    document.body,
  )
}
