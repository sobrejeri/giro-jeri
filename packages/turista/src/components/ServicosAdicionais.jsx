import { useTranslation } from 'react-i18next'
import { Check, Plus, UserRound } from 'lucide-react'
import { reais } from '../lib/sinal'

/* ── Serviços adicionais (o guia) ───────────────────────────────
   Não é veículo: fica fora da conta de lugares e não supre a escolha do
   transporte. Liga ou desliga, um por passeio, com o preço do passeio. */
export default function ServicosAdicionais({ lista, escolhido, onToggle }) {
  const { t } = useTranslation()
  if (!lista.length) return null
  return (
    <div>
      <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">
        {t('cartPg.editSheet.servicesLabel')}{' '}
        <span className="normal-case font-semibold text-gray-400">· {t('cartPg.editSheet.servicesOptional')}</span>
      </p>
      <div className="mt-1 space-y-2">
        {lista.map((s) => {
          const on = escolhido(s.id)
          return (
            <div key={s.id} className={`flex items-center gap-3 rounded-xl px-3 py-2.5 border transition-colors ${
              on ? 'border-brand bg-brand/5' : 'border-gray-100 bg-white'
            }`}>
              {s.image_url
                ? <img src={s.image_url} alt="" className="w-8 h-8 rounded-lg object-contain shrink-0 bg-white" />
                : <UserRound size={15} className={`shrink-0 ${on ? 'text-brand' : 'text-gray-400'}`} />}
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-semibold text-gray-800 truncate">{s.name}</p>
                <p className="text-[11px] text-gray-400">{t('cartPg.editSheet.servicePerTour', { price: reais(s.price) })}</p>
              </div>
              <button
                onClick={() => onToggle(s)}
                aria-pressed={on}
                aria-label={t(on ? 'cartPg.editSheet.serviceRemoveAria' : 'cartPg.editSheet.serviceAddAria', { name: s.name })}
                className={`shrink-0 inline-flex items-center gap-1 text-[11.5px] font-bold px-3 py-1.5 rounded-lg active:scale-95 transition-transform ${
                  on ? 'bg-brand text-white' : 'border border-brand text-brand bg-white'
                }`}
              >
                {on ? <Check size={12} /> : <Plus size={12} />}
                {t(on ? 'cartPg.editSheet.serviceAdded' : 'cartPg.editSheet.serviceAdd')}
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
