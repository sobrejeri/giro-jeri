import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Car, UserRound } from 'lucide-react'
import { ehServicoAdicional } from '../lib/transporte'

/* ── Sob cotação ────────────────────────────────────────────────
   Veículos e serviços que fazem o passeio (ou a rota) e não têm valor.
   Tocar em "Cotar" abre o pedido já preenchido. */
const ABERTOS = 3
export default function VeiculosSobCotacao({ lista, onCotar, className = '' }) {
  const { t } = useTranslation()
  const [todos, setTodos] = useState(false)
  if (!lista.length) return null
  const ordem = [...lista.filter((v) => !ehServicoAdicional(v)), ...lista.filter(ehServicoAdicional)]
  const vistos = todos || ordem.length <= ABERTOS + 1 ? ordem : ordem.slice(0, ABERTOS)
  return (
    <section className={className} aria-label={t('sobCotacao.titulo')}>
      <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">{t('sobCotacao.titulo')}</p>
      <p className="text-[11.5px] text-gray-500 leading-snug mt-0.5">{t('sobCotacao.explica')}</p>
      <div className="mt-2 space-y-2">
        {vistos.map((v) => {
          const servico = ehServicoAdicional(v)
          const lugares = Number(v.seat_capacity) || 0
          const Icone = servico ? UserRound : Car
          return (
            <div key={v.id} className="flex items-center gap-3 rounded-xl px-3 py-2.5 border border-dashed border-gray-300 bg-white">
              {v.image_url
                ? <img src={v.image_url} alt="" className="w-8 h-8 rounded-lg object-contain shrink-0 bg-white" />
                : <Icone size={15} className="text-gray-400 shrink-0" />}
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-semibold text-gray-800 truncate">{v.name}</p>
                <p className="text-[11px] text-gray-500">
                  {servico ? t('sobCotacao.servico') : lugares > 0 ? t('sobCotacao.lugares', { count: lugares }) : t('sobCotacao.semValor')}
                </p>
              </div>
              <button type="button" onClick={() => onCotar(v)} aria-label={t('sobCotacao.cotarAria', { name: v.name })}
                className="shrink-0 min-h-9 px-3.5 rounded-lg border border-brand text-brand bg-white text-[12px] font-bold active:scale-95 transition-transform">
                {t('sobCotacao.cotar')}
              </button>
            </div>
          )
        })}
      </div>
      {vistos.length < ordem.length && (
        <button type="button" onClick={() => setTodos(true)} className="mt-2 min-h-9 text-[12px] font-bold text-brand">
          {t('sobCotacao.verTodos', { count: ordem.length })}
        </button>
      )}
    </section>
  )
}
