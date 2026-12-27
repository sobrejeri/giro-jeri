import { useQuery } from '@tanstack/react-query'
import { useLocation, useNavigate } from 'react-router-dom'
import { MessageCircleQuestion } from 'lucide-react'
import { api } from '../../lib/api'
import { linkZap } from '../../lib/mensalidade'
import { useAuth } from '../../contexts/AuthContext'
import { useMensalidade } from '../Mensalidade'
import ChatAjuda from './ChatAjuda'

/** Chat de ajuda: se está ligado para esta conta e como abrir, de qualquer tela. */
export function useAjuda() {
  const { user, adminPanel } = useAuth(), navigate = useNavigate(), local = useLocation()
  // O manual é da agência de passeios: estacionamento e painel da empresa ficam fora.
  const daAgencia = user?.user_type === 'admin' ? adminPanel === 'tours' : ['operator', 'seller'].includes(user?.user_type) && user.operator_segment !== 'parking'
  // Servidor antigo, sem a chave ou ainda não liberado: a bolinha não aparece.
  const { data } = useQuery({ queryKey: ['ajuda', user?.id], queryFn: () => api.getAjuda(), enabled: daAgencia, retry: false, staleTime: 10 * 60_000 })
  const ligado = daAgencia && !!data?.ligado
  // O chat aberto fica no histórico da própria tela: o "voltar" do celular fecha
  // o chat em vez de sair de onde a pessoa estava, e o endereço não muda.
  const abrir = () => navigate({ pathname: local.pathname, search: local.search, hash: local.hash }, { state: { ...local.state, ajuda: true } })
  return { ligado, aberto: ligado && !!local.state?.ajuda, abrir, fechar: () => navigate(-1) }
}

export default function BolinhaAjuda() {
  const { user } = useAuth(), { pathname } = useLocation(), { ligado, aberto, abrir, fechar } = useAjuda(), m = useMensalidade().data
  if (!ligado) return null
  if (aberto) return <ChatAjuda usuario={user?.id} tela={pathname} zap={linkZap(m?.whatsapp || import.meta.env.VITE_ADMIN_WHATSAPP, 'Olá! Preciso de ajuda com o painel da agência.')} onFechar={(saindo) => { if (saindo !== true) fechar() }}/>
  return <button type="button" onClick={abrir} aria-label="Tirar dúvidas com turivabrasil" title="Tirar dúvidas com turivabrasil"
    className="bolinha-ajuda fixed right-4 z-30 grid h-14 w-14 place-items-center rounded-full bg-brand text-white shadow-[0_6px_20px_rgba(18,18,20,0.28)] ring-2 ring-white transition-[transform,opacity] hover:bg-brand-600 active:scale-95 lg:right-6"><MessageCircleQuestion size={26} aria-hidden="true"/></button>
}
