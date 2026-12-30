import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { CarFront, Loader2, UserRound, X } from 'lucide-react'
import { useSheetSwipe } from '../lib/useSheetSwipe'
import { rotuloDaParte } from '../lib/pedidoDividido'
import { BOTAO_CHEIO, BOTAO_CLARO, moeda } from '../pages/checkout/pecas'

/* Nenhuma agência da cidade tem todos os veículos: mostra quem cuida de quê antes de
   enviar. `grupos`: [{ nome, partes: [{ veiculos, people_count, valor }] }]; na cotação
   as partes não têm valor. `total`: só quando as partes são o pedido inteiro. */
export default function PedidoDividido({ grupos, cotacao = false, total = null, cupom = null, enviando = false, erro = '', onConfirmar, onMudar }) {
  const { t } = useTranslation()
  const { dragRef, sheetStyle } = useSheetSwipe(onMudar)
  const quantas = grupos.reduce((n, g) => n + g.partes.length, 0)
  useEffect(() => {
    const sair = (e) => { if (e.key === 'Escape') onMudar() }
    window.addEventListener('keydown', sair)
    return () => window.removeEventListener('keydown', sair)
  }, [onMudar])
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-end justify-center lg:items-center lg:p-6">
      <div className="absolute inset-0 bg-black/45" onClick={onMudar} />
      <div role="dialog" aria-modal="true" aria-labelledby="dividido-titulo" style={sheetStyle}
        className="relative flex max-h-[88dvh] w-full max-w-[430px] flex-col rounded-t-3xl bg-white shadow-2xl lg:max-w-[460px] lg:rounded-3xl">
        <div ref={dragRef} className="shrink-0 px-5 pt-3">
          <div className="mx-auto h-1 w-10 rounded-full bg-gray-200 lg:hidden" />
          <div className="mt-3 flex items-start gap-3">
            <h2 id="dividido-titulo" className="min-w-0 flex-1 text-[19px] font-bold leading-tight text-gray-900">{t('pedidoDividido.titulo', { count: quantas })}</h2>
            <button type="button" onClick={onMudar} aria-label={t('pedidoDividido.fechar')} className="-mr-1.5 -mt-1.5 grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gray-100 text-gray-600"><X size={18} aria-hidden="true" /></button>
          </div>
          <p className="mt-1 text-[14px] leading-snug text-gray-600">{t(cotacao ? 'pedidoDividido.explicaCotacao' : 'pedidoDividido.explica')}</p>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
          {grupos.map((g, k) => (
            <section key={k} className={k ? 'mt-4' : ''}>
              {g.nome && <p className="mb-2 break-words text-[14px] font-bold leading-snug text-gray-900">{g.nome}</p>}
              <ul className="divide-y divide-gray-200 rounded-2xl border border-gray-200">
                {g.partes.map((p, i) => {
                  const Icone = p.veiculos.every((v) => v.servico) ? UserRound : CarFront
                  return (
                    <li key={i} className="flex items-center gap-3 px-3.5 py-3">
                      <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#FFF3EA] text-brand"><Icone size={19} /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[12px] leading-tight text-gray-500">{t('pedidoDividido.parte', { n: i + 1 })}</span>
                        <span className="block break-words text-[15px] font-bold leading-snug text-gray-900 [text-wrap:balance]">{rotuloDaParte(p)}</span>
                        <span className="block text-[13px] leading-snug text-gray-600">{t('pedidoDividido.pessoas', { count: p.people_count })}</span>
                      </span>
                      {p.valor > 0 && <span className="shrink-0 text-[15px] font-bold tabular-nums text-gray-900">{moeda(p.valor)}</span>}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
          {total > 0 && <p className="mt-3 flex items-baseline justify-between px-1 text-[15px] font-bold text-gray-900"><span>{t('pedidoDividido.total')}</span><span className="text-[19px] tabular-nums">{moeda(total)}</span></p>}
          {cupom && <p className="mt-2 px-1 text-[13px] leading-snug text-gray-600">{t('pedidoDividido.cupom', { codigo: cupom })}</p>}
          {!cotacao && <p className="mt-2 px-1 text-[13px] leading-snug text-gray-600">{t('pedidoDividido.aceite')}</p>}
        </div>
        <div className="shrink-0 space-y-2 border-t border-gray-100 px-5 pt-3" style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
          {erro && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-[13px] font-semibold leading-snug text-red-700">{erro}</p>}
          <button type="button" onClick={onConfirmar} disabled={enviando} className={BOTAO_CHEIO}>
            {enviando && <Loader2 size={17} className="animate-spin" aria-hidden="true" />}{cotacao ? t('pedidoDividido.confirmarCotacao', { count: quantas }) : t('pedidoDividido.confirmar')}
          </button>
          <button type="button" onClick={onMudar} disabled={enviando} className={BOTAO_CLARO}>{t('pedidoDividido.mudar')}</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
