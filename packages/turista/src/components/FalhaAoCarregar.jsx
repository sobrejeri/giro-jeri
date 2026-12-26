import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'

// As reservas não vieram (internet ou servidor). Falha não é lista vazia: quem
// já pagou não pode ler "nenhuma reserva" nem "reserva não encontrada".
// Fora das reservas, a tela passa o próprio título e a própria dica.
export default function FalhaAoCarregar({ aoTentar, lendo = false, className = '', titulo, dica }) {
  const { t } = useTranslation()
  return (
    <div role="alert" className={`w-full rounded-2xl bg-white p-4 text-left shadow-[0_1px_3px_rgba(16,24,40,0.10)] ${className}`}>
      <p className="text-[15px] font-bold text-gray-900">{titulo || t('bookings.loadError.title')}</p>
      <p className="mt-1 text-[13px] leading-snug text-gray-600">{dica || t('bookings.loadError.hint')}</p>
      <button type="button" onClick={() => aoTentar()} disabled={lendo}
        className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand text-[14px] font-bold text-white transition-transform active:scale-[0.98] disabled:opacity-60 lg:w-60">
        {lendo && <Loader2 size={16} className="animate-spin" />} {t('bookings.loadError.retry')}
      </button>
    </div>
  )
}
