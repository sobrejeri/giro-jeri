import { CarFront, Compass } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/** Cidade atendida, mas sem passeio (ou rota) cadastrado: oferece a cotação. */
export default function NadaProntoNaCidade({ passeio = false, cidade, aoPedir }) {
  const { t } = useTranslation(), Icone = passeio ? Compass : CarFront
  return (
    <div className="rounded-3xl border border-gray-100 bg-white px-6 py-9 text-center">
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand/10 text-brand"><Icone size={22} /></span>
      <p className="mt-4 text-[16px] font-bold text-gray-900">{cidade ? t(passeio ? 'toursPg.noToursCity' : 'transfersPg.noRoutesCity', { city: cidade }) : t(passeio ? 'toursPg.traditional.empty' : 'transfersPg.noRoutesFromHere')}</p>
      {aoPedir && (
        <>
          <p className="mx-auto mt-1.5 max-w-sm text-[13px] leading-relaxed text-gray-500">{t(passeio ? 'toursPg.noToursCityHint' : 'transfersPg.noRoutesCityHint')}</p>
          <button type="button" onClick={aoPedir} className="mt-5 h-11 rounded-full bg-gray-900 px-6 text-[14px] font-bold text-white">{t(passeio ? 'toursPg.askCustomTour' : 'transfersPg.askCustom')}</button>
        </>
      )}
    </div>
  )
}
