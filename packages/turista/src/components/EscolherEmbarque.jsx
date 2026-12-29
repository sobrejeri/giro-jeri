import { useTranslation } from 'react-i18next'
import { ExternalLink } from 'lucide-react'
import { embarqueEscolhido, linkDoMapa } from '../lib/embarqueFixo'

/* O passeio sai de mais de um lugar: o cliente escolhe um dos locais cadastrados.
   `falta`: tentou seguir sem escolher. */
export default function EscolherEmbarque({ opcoes, valor, onChange, falta = false, className = '' }) {
  const { t } = useTranslation()
  if (!(opcoes?.length > 1)) return null
  const atual = embarqueEscolhido(opcoes, valor)?.nome
  return (
    <div className={`text-left ${className}`} role="radiogroup" aria-label={t('tourDetailPg.chooseBoardingLabel')}>
      <p className="text-[14px] font-bold leading-tight text-gray-900">{t('tourDetailPg.chooseBoardingLabel')}</p>
      <p className={`mt-0.5 text-[12px] leading-snug ${falta && !atual ? 'font-semibold text-red-600' : 'text-gray-500'}`} role={falta && !atual ? 'alert' : undefined}>
        {t(falta && !atual ? 'tourDetailPg.chooseBoardingMissing' : 'tourDetailPg.chooseBoardingHint')}
      </p>
      <div className="mt-2 space-y-2">
        {opcoes.map((e) => {
          const marcado = e.nome === atual
          return (
            <div key={e.nome} className={`rounded-2xl border transition-colors ${marcado ? 'border-brand bg-[#FFF6F0]' : falta && !atual ? 'border-red-300 bg-white' : 'border-gray-200 bg-white'}`}>
              <button type="button" role="radio" aria-checked={marcado} onClick={() => onChange(e)} className="flex min-h-12 w-full items-start gap-3 px-3.5 py-3 text-left">
                <span aria-hidden="true" className={`mt-px grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${marcado ? 'border-brand' : 'border-gray-300'}`}>
                  {marcado && <span className="h-2.5 w-2.5 rounded-full bg-brand" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-[14px] font-bold leading-snug text-gray-900">{e.nome}</span>
                  {e.orientacao && <span className="mt-0.5 block whitespace-pre-line break-words text-[12px] leading-snug text-gray-600">{e.orientacao}</span>}
                </span>
              </button>
              {linkDoMapa(e) && (
                <a href={linkDoMapa(e)} target="_blank" rel="noreferrer" className="-mt-2 mb-1 ml-[46px] inline-flex min-h-9 items-center gap-1.5 text-[13px] font-bold text-brand hover:underline">
                  <ExternalLink size={13} aria-hidden="true" /> {t('tourDetailPg.fixedBoardingMap')}
                </a>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
