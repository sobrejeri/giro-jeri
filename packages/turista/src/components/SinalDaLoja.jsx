import { useTranslation } from 'react-i18next'
import { Wallet } from 'lucide-react'
import { lojaAberta } from '../lib/lojaAberta'
import { SINAL_PADRAO, pctSinal } from '../lib/sinal'

// Loja que pede um sinal diferente do padrão avisa antes de o cliente pedir. No
// site oficial e nas lojas com o sinal de sempre, nada muda.
export default function SinalDaLoja({ className = '' }) {
  const { t } = useTranslation()
  const loja = lojaAberta(), pct = pctSinal(loja)
  if (!loja || pct === SINAL_PADRAO) return null
  return <p className={'flex items-start gap-2 rounded-xl bg-gray-50 px-3 py-2 text-[12px] leading-snug text-gray-600 ' + className}>
    <Wallet size={14} className="mt-0.5 shrink-0 text-brand" aria-hidden="true"/>
    <span>{t(pct === 100 ? 'checkoutPg.sinalLoja.completo' : 'checkoutPg.sinalLoja.parcial', { pct, nome: loja.nome })}</span></p>
}
