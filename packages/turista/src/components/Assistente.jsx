import { useQuery } from '@tanstack/react-query'
import { CalendarCheck, CarFront, ChevronRight, Compass, MessageCircle, Palmtree } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import ChatTuriva, { FotoTuriva } from '../../../shared/ChatTuriva.jsx'
import { privacidadeChat } from '../../../shared/chatPrivacidade.js'
import { ehCodigo } from '../../../shared/chat.js'
import { useAuth } from '../contexts/AuthContext'
import { useCart } from '../contexts/CartContext'
import { api } from '../lib/api'
import { destinoSeguro, linkDoCartao, mostraBolinha } from '../lib/assistente'
import { lojaAberta } from '../lib/lojaAberta'
import { useMoeda } from '../lib/moeda'
import { reais } from '../lib/sinal'
import { waSupportLink } from '../lib/support'
import Miniatura from './Miniatura'

const ICONES = { passeio: Compass, translado: CarFront, reserva: CalendarCheck, guia: Palmtree }
// Serviço citado que não está mais no catálogo fica só como texto, sem cartão.
const destino = (h, m) => (ehCodigo(h) ? (!m || m.cartoes?.some((c) => c.codigo === h) ? h : null) : destinoSeguro(h))

/** Serviços que o assistente citou, com foto e preço vindos do catálogo, não da resposta. */
function Cartoes({ m, aoSair }) {
  const { t } = useTranslation(), { aprox } = useMoeda()
  if (!m.cartoes?.length && !m.conferir) return null
  return <>
    {m.cartoes?.length > 0 && <ul className="space-y-2.5">{m.cartoes.map((c) => {
      const outra = c.preco ? aprox(c.preco) : null
      return <li key={c.codigo}><Link to={linkDoCartao(c)} onClick={aoSair} className="flex items-center gap-3.5 rounded-[20px] bg-[#F5F5F7] p-2.5 pr-3 transition-colors active:bg-gray-200 [@media(hover:hover)]:hover:bg-gray-200/70">
        <Miniatura foto={c.foto} Icone={c.tipo === 'translado' ? CarFront : Compass} tamanho="h-[72px] w-[72px] rounded-[14px]"/>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-[15px] font-semibold leading-snug text-gray-900 [overflow-wrap:anywhere]">{c.nome}</span>
          <span className="mt-1 block text-[13px] leading-snug text-gray-600">{c.preco
            ? <>{!c.por_pessoa && t('toursPg.card.fromLabel') + ' '}<strong className="text-[15px] font-bold text-gray-900">{reais(c.preco)}</strong>{c.por_pessoa && ' ' + t('toursPg.card.perPersonSuffix')}{outra && <span className="block text-gray-500">{outra}</span>}</>
            : t('toursPg.card.quoteOnly')}</span>
        </span>
        <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand text-white"><ChevronRight size={19}/></span>
      </Link></li> })}</ul>}
    {m.conferir && <p className="text-[13px] leading-snug text-gray-600">{t('assistentePg.conferir')}</p>}
  </>
}

/** Bolinha e conversa com o turivabrasil no site oficial. A loja da agência fica de fora por enquanto. */
export default function Assistente() {
  const { t, i18n } = useTranslation(), { user } = useAuth(), { count } = useCart(), navigate = useNavigate(), local = useLocation()
  const oficial = !lojaAberta()
  // Quem decide se está liberado é o servidor. Sem resposta, a bolinha não aparece.
  const { data } = useQuery({ queryKey: ['assistente', user?.id], queryFn: () => api.getAssistente(), enabled: oficial, retry: false, staleTime: 10 * 60_000 })
  if (!oficial || !data?.ligado) return null

  // O chat aberto fica no histórico da própria tela: o "voltar" do celular fecha a conversa.
  if (local.state?.assistente) {
    const T = t('assistentePg', { returnObjects: true }), idioma = (i18n.resolvedLanguage || i18n.language || 'pt').slice(0, 2)
    const politica = privacidadeChat(idioma)
    return <ChatTuriva usuario={user?.id || 'visitante'} textos={{ ...T, aviso: politica.aviso, avisoCurto: politica.avisoCurto, privacidade: politica.link }} zap={waSupportLink(T.zap)} destino={destino} Extra={Cartoes}
      sugestoes={Object.entries(ICONES).map(([k, Icone]) => ({ ...T.sugestoes[k], Icone }))}
      perguntar={(mensagens, sinal) => api.perguntarAssistente({ mensagens, idioma }, sinal)}
      onFechar={(saindo) => { if (saindo !== true) navigate(-1) }}/>
  }
  if (!mostraBolinha(local.pathname)) return null
  // Com serviços no carrinho, fica logo acima do botão dele (CartFab).
  const comResumo = /^\/(passeios|transfers)/.test(local.pathname)
  const altura = count > 0 ? `${comResumo ? 'bottom-[226px]' : 'bottom-[162px]'} lg:bottom-[112px]` : 'bottom-[86px] lg:bottom-8'
  return <button type="button" aria-label={t('assistentePg.abrir')} title={t('assistentePg.abrir')}
    onClick={() => navigate({ pathname: local.pathname, search: local.search, hash: local.hash }, { state: { ...local.state, assistente: true } })}
    className={`bolinha-assistente fixed right-4 z-40 rounded-full shadow-[0_6px_20px_rgba(18,18,20,0.28)] ring-2 ring-white transition-[transform,opacity] active:scale-95 lg:right-8 ${altura}`}>
    <FotoTuriva className="h-14 w-14"/>
    <span aria-hidden="true" className="absolute -bottom-0.5 -right-0.5 grid h-6 w-6 place-items-center rounded-full bg-brand text-white ring-2 ring-white"><MessageCircle size={13} strokeWidth={2.4}/></span>
  </button>
}
