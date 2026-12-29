import { useTranslation } from 'react-i18next'
import { ExternalLink, MapPin } from 'lucide-react'
import { linkDoMapa } from '../lib/embarqueFixo'

/* Onde o cliente embarca: o local do cadastro do passeio, ou o que ele escolheu entre
   os cadastrados (`escolhido`). Nome, orientação e mapa. Sem o ponto no mapa, a busca é pelo próprio nome. */
export default function PontoDeEmbarque({ embarque, className = '' }) {
  const { t } = useTranslation()
  if (!embarque) return null
  return (
    <div className={`flex items-start gap-3 rounded-2xl border border-brand/20 bg-[#FFF6F0] px-3.5 py-3 text-left ${className}`}>
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white"><MapPin size={16} className="text-brand" /></span>
      <div className="min-w-0 flex-1">
        <p className="text-[12px] leading-tight text-gray-500">{t('tourDetailPg.fixedBoardingLabel')}</p>
        <p className="mt-0.5 break-words text-[14px] font-bold leading-snug text-gray-900">{embarque.nome}</p>
        <p className="mt-0.5 whitespace-pre-line break-words text-[12px] leading-snug text-gray-600">{embarque.orientacao || t(embarque.escolhido ? 'tourDetailPg.chosenBoardingHint' : 'tourDetailPg.fixedBoardingHint')}</p>
        {linkDoMapa(embarque) && (
          <a href={linkDoMapa(embarque)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
            className="-mb-1 inline-flex min-h-9 items-center gap-1.5 text-[13px] font-bold text-brand hover:underline">
            <ExternalLink size={13} aria-hidden="true" /> {t('tourDetailPg.fixedBoardingMap')}
          </a>
        )}
      </div>
    </div>
  )
}
