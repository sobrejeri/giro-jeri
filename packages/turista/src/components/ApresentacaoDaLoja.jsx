import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { MapPin, MessageCircle } from 'lucide-react'
import VerifiedBadge from './VerifiedBadge'
import { useLoja } from '../loja/LojaContext'

/** Capa, nome e descrição da agência: abre a loja que só aluga veículos, que não tem a página de início dos passeios. */
export default function ApresentacaoDaLoja() {
  const { t } = useTranslation(), dados = useLoja(), [semFoto, setSemFoto] = useState(false)
  if (!dados) return null
  const { nome, foto, cor, loja, zap } = dados, capa = !semFoto && loja.cover_url
  return (
    <section aria-label={nome} className="relative isolate flex min-h-[200px] items-end overflow-hidden rounded-[22px] text-white shadow-sm lg:min-h-[300px]" style={{ background: `linear-gradient(135deg, ${cor}, ${cor}b3)` }}>
      {capa && <img src={capa} alt="" onError={() => setSemFoto(true)} className="absolute inset-0 -z-10 h-full w-full object-cover" />}
      {capa && <span aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-t from-black/85 via-black/45 to-black/10" />}
      <div className="flex w-full flex-col gap-3 p-4 lg:flex-row lg:items-end lg:gap-6 lg:p-8">
        <div className="min-w-0 flex-1">
          {/* No celular, o topo da tela já mostra o logo e o nome. */}
          <div className="hidden items-center gap-2.5 lg:flex">
            {foto && <img src={foto} alt="" className="h-11 w-11 shrink-0 rounded-xl border-2 border-white/80 bg-white object-cover lg:h-14 lg:w-14" />}
            <p className="min-w-0 text-[20px] font-extrabold leading-tight lg:text-[30px]"><span className="line-clamp-2 break-words">{nome}</span></p>
            <VerifiedBadge tipo="agencia" size={19} />
          </div>
          {loja.city && <p className="flex lg:mt-2 items-center gap-1.5 text-[13px] font-semibold text-white/90"><MapPin size={14} aria-hidden="true" className="shrink-0" />{loja.city}</p>}
          {loja.bio && <p className="mt-1.5 line-clamp-3 max-w-2xl text-[14px] leading-snug text-white/90 lg:text-[16px]">{loja.bio}</p>}
        </div>
        {loja.whatsapp && <a href={zap()} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 shrink-0 items-center justify-center gap-2 self-start rounded-xl bg-white px-4 text-[14px] font-bold text-gray-900 lg:self-auto"><MessageCircle size={17} aria-hidden="true" className="text-[#1fa855]" />{t('aluguelPg.falarComAgencia')}</a>}
      </div>
    </section>
  )
}
