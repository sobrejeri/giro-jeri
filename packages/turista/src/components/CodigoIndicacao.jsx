import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle2 } from 'lucide-react'
import { getAffiliate } from '../lib/affiliate'
import { indicarPorCodigo } from '../lib/indicacao'
import { lojaAtual } from '../lib/lojaAtual'

// Código de quem indicou, nos formulários de cotação (que não têm campo de
// cupom). Quem veio pelo link já aparece indicado, sem digitar nada.
export default function CodigoIndicacao({ className = '' }) {
  const { t } = useTranslation()
  const [quem, setQuem] = useState(() => getAffiliate())
  const [aberto, setAberto] = useState(false)
  const [codigo, setCodigo] = useState('')
  const [erro, setErro] = useState('')
  const [lendo, setLendo] = useState(false)
  // Na loja da agência a indicação é outra conversa: não há comissão da Turiva.
  if (lojaAtual()) return null

  async function aplicar() {
    if (!codigo.trim() || lendo) return
    setLendo(true); setErro('')
    const r = await indicarPorCodigo(codigo.trim())
    setLendo(false)
    if (r?.nome) { setQuem({ name: r.nome }); return }
    setErro(t(r === 'propria' ? 'miscPg.affiliateLink.ownCode' : 'miscPg.affiliateLink.codeNotFound'))
  }

  if (quem) return <p role="status" className={'flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-[13px] font-semibold text-emerald-700 ' + className}>
    <CheckCircle2 size={16} className="shrink-0" aria-hidden="true"/>{t('miscPg.affiliateLink.registered', { name: quem.name || t('miscPg.affiliateLink.someone') })}</p>
  if (!aberto) return <button type="button" onClick={() => setAberto(true)} className={'min-h-[44px] px-1 text-left text-[13px] font-semibold text-brand ' + className}>{t('miscPg.affiliateLink.haveCode')}</button>
  return <div className={className}>
    <div className="flex items-center gap-2">
      <input value={codigo} autoFocus maxLength={30} autoCapitalize="characters" autoComplete="off" aria-label={t('miscPg.affiliateLink.code')} placeholder={t('miscPg.affiliateLink.code')}
        onChange={(e) => { setCodigo(e.target.value.toUpperCase()); setErro('') }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); aplicar() } }}
        className="h-11 min-w-0 flex-1 rounded-xl border border-gray-200 bg-white px-3.5 text-[16px] uppercase tracking-wide text-gray-900 outline-none placeholder:text-[14px] placeholder:normal-case placeholder:tracking-normal placeholder:text-gray-500 focus:border-brand lg:text-[14px]"/>
      <button type="button" onClick={aplicar} disabled={!codigo.trim() || lendo} className="h-11 shrink-0 rounded-xl bg-brand/10 px-4 text-[14px] font-bold text-brand active:scale-95 disabled:bg-gray-100 disabled:text-gray-500">{lendo ? t('checkoutPg.coupon.validating') : t('checkoutPg.coupon.apply')}</button>
    </div>
    {erro && <p role="alert" className="mt-1.5 px-1 text-[13px] text-red-700">{erro}</p>}
  </div>
}
