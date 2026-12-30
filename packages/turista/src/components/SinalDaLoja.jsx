import { useTranslation } from 'react-i18next'
import { Wallet } from 'lucide-react'
import { lojaAberta } from '../lib/lojaAberta'
import { requestPayloadFor } from '../lib/cartCheckout'
import { useSinal } from '../lib/useSinal'

// Quanto o cliente vai pagar para confirmar, avisado antes de pedir. No site oficial
// pode mudar conforme a agência que aceitar; na loja, conforme o serviço.
export default function SinalDaLoja({ itens, className = '' }) {
  const { t } = useTranslation(), loja = lojaAberta()
  // Vaga tem pagamento próprio, sem sinal.
  const comSinal = itens.filter((i) => i.kind !== 'parking')
  const { min, max, carregando } = useSinal(comSinal.map(requestPayloadFor))
  if (!comSinal.length || carregando) return null
  const qual = min === 100 ? 'completo' : min === max ? 'parcial' : 'faixa'
  return <p className={'flex items-start gap-2 rounded-xl bg-gray-50 px-3 py-2 text-[12px] leading-snug text-gray-600 ' + className}>
    <Wallet size={14} className="mt-0.5 shrink-0 text-brand" aria-hidden="true"/>
    <span>{t(`checkoutPg.${loja ? 'sinalLoja' : 'sinalSite'}.${qual}`, { pct: max, min, max, nome: loja?.nome })}</span></p>
}
