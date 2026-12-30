import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Car, Compass, KeyRound, ParkingSquare, Ticket as TaxaTicket } from 'lucide-react'
import { terceiraAba, useTaxaJeriAdmin } from '../lib/taxaJeriFeature'
import { useAlugueis } from '../lib/useAlugueis'
import { useTelas } from '../lib/useTelas'

/** Passeios | Translados | Aluguel | Vagas. Aluguel só aparece quando há veículo para alugar na cidade; na loja da agência, só as do que ela presta (com uma só, nenhuma aba). */
export default function AbasDaLojinha({ atual }) {
  const navigate = useNavigate(), { t } = useTranslation(), taxa = useTaxaJeriAdmin(), { veiculos } = useAlugueis()
  const telas = useTelas(), comAluguel = telas.aluguel ?? (veiculos.length > 0 || atual === 'aluguel')
  const abas = [
    telas.passeios && ['passeios', '/passeios', Compass, t('estacionamentoPg.desktop.breadcrumbTours')],
    telas.transfers && ['transfers', '/transfers', Car, t('estacionamentoPg.list.tabTransfers')],
    comAluguel && ['aluguel', '/aluguel', KeyRound, t('aluguelPg.aba')],
    telas.vagas && ['vagas', terceiraAba(taxa), taxa ? TaxaTicket : ParkingSquare, taxa ? t('taxaJeri.title') : t('estacionamentoPg.desktop.spotsCrumb')],
  ].filter(Boolean), quatro = abas.length > 3
  if (abas.length < 2) return null
  return (
    <div className="t2026-tabs flex bg-gray-100 rounded-2xl p-1" data-taxa={(taxa && telas.vagas) || comAluguel ? 'sim' : undefined} data-quatro={quatro ? (taxa ? 'longa' : 'sim') : undefined}>
      {abas.map(([id, para, Icone, nome]) => (
        <button key={id} type="button" onClick={id === atual ? undefined : () => navigate(para)} aria-current={id === atual ? 'page' : undefined}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-[13px] font-bold ${id === atual ? 'bg-white text-brand shadow-sm' : 'text-gray-500 active:scale-95 transition-transform'}`}>
          <Icone size={15} className="shrink-0" /> {nome}
        </button>
      ))}
    </div>
  )
}
