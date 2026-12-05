import { Info, ParkingSquare, Sun } from 'lucide-react'
import { useTranslation } from 'react-i18next'

export default function ParkingAvailabilityNotice({ availability, className = '' }) {
  const { t } = useTranslation()
  const { state, type, available } = availability
  const classes = 'border rounded-xl p-3 text-[13px] font-semibold flex items-center gap-2 ' + className
  if (state === 'unknown') return <div role="status" className={classes + ' bg-gray-50 border-gray-200 text-gray-600'}>{t('estacionamentoPg.errQuote')}</div>
  if (state === 'sold_out') return <div role="status" className={classes + ' bg-red-50 border-red-200 text-red-700'}><Sun size={15} className="shrink-0" />{t('estacionamentoPg.soldOut')}</div>
  if (state === 'shortage') return (
    <div role="status" className={classes + ' bg-amber-50 border-amber-200 text-amber-700'}>
      <Info size={15} className="shrink-0" />
      <span>{type ? <><strong className="capitalize">{type}</strong>: </> : null}{t('estacionamentoPg.onlyNSpots', { count: available })}</span>
    </div>
  )
  return <div role="status" className={classes + ' bg-emerald-50 border-emerald-100 text-emerald-700'}><ParkingSquare size={14} className="shrink-0" />{t('estacionamentoPg.spotsAvailable')}</div>
}
