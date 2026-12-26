import { useTranslation } from 'react-i18next'

const dinheiro = c => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(c / 100)
const formatarData = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d.split('-').reverse().join('/') : ''

export default function DevolucaoCliente({ devolucao }) {
  const { t } = useTranslation()
  if (!devolucao) return null
  const { estado, valor_centavos, registros } = devolucao
  if (estado === 'em_analise') return (
    <div role="status" className="rounded-xl bg-amber-50 px-3.5 py-3 text-[13px] text-amber-900">
      <p className="font-bold">{t('bookingDetailPg.refund.review')}</p>
      <p>{t('bookingDetailPg.refund.pending')}</p>
    </div>
  )
  if (!['integral','parcial'].includes(estado) || !Number.isSafeInteger(valor_centavos) || valor_centavos <= 0) return null
  const lista = registros || []
  // Devolução inteira de uma vez: uma linha só, já com a data.
  const unica = estado === 'integral' && lista.length === 1 && formatarData(lista[0].data)
  return (
    <div role="status" className="rounded-xl bg-emerald-50 px-3.5 py-3 text-[13px] text-emerald-900">
      <p className="font-bold">{unica
        ? t('bookingDetailPg.refund.returnedDate', { valor: dinheiro(valor_centavos), data: unica }).replace(/\.$/, '')
        : t('bookingDetailPg.refund.' + estado, { valor: dinheiro(valor_centavos) })}</p>
      {!unica && lista.map((r, i) => (
        <p key={i}>{t('bookingDetailPg.refund.returnedDate', { valor: dinheiro(r.valor_centavos), data: formatarData(r.data) })}</p>
      ))}
      {estado === 'parcial' && <p>{t('bookingDetailPg.refund.partialHint')}</p>}
    </div>
  )
}
