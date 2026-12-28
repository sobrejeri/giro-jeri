import { useState, useRef, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Bell, BellRing } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { api } from '../lib/api'
import { enablePush, pushSupported, pushPermission } from '../lib/push'
import { useAuth } from '../contexts/AuthContext'

function timeAgo(iso) {
  try { return formatDistanceToNow(new Date(iso), { addSuffix: true, locale: ptBR }) }
  catch { return '' }
}

// Sininho de notificações: contador de não lidas + painel com a lista.
// `dark` adapta a cor do ícone para fundos escuros.
const DESTINO = { admin_new_user: '/usuarios', admin_nova_agencia: '/cadastros', booking_cancel_request: '/dashboard#pedidos-cancelamento' }

export default function NotificationBell({ bookingsPath = '/reservas', dark = false }) {
  const { token }  = useAuth()
  const [open, setOpen] = useState(false)
  const ref      = useRef(null)
  const qc       = useQueryClient()
  const navigate = useNavigate()

  const { data } = useQuery({
    queryKey:             ['notifications'],
    queryFn:              () => api.getNotifications(),
    enabled:              !!token,
    refetchInterval:      45_000,
    refetchOnWindowFocus: true,
    staleTime:            20_000,
  })
  const items  = data?.items || []
  const unread = data?.unread || 0

  const markRead = useMutation({
    mutationFn: () => api.markNotificationsRead(),
    onSuccess:  () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  })

  const [perm, setPerm] = useState(pushPermission())
  const [busy, setBusy] = useState(false)
  async function handleEnablePush() {
    setBusy(true)
    const r = await enablePush()
    setBusy(false)
    setPerm(pushPermission())
    // Feedback claro por caso — antes só o "unsupported" avisava; os outros
    // (sucesso, permissão negada, servidor sem VAPID) fechavam no silêncio.
    if (r?.ok) {
      alert('Notificações ativadas! Enviamos um teste — você deve recebê-lo agora. Se não chegar, confira as notificações do app nos Ajustes do celular.')
    } else if (r?.reason === 'unsupported') {
      alert('Seu navegador não suporta notificações push. No iPhone, adicione o app à Tela de Início e abra por lá.')
    } else if (r?.reason === 'denied') {
      alert('Permissão negada. Ative em Ajustes › Notificações › Turiva (ou no cadeado ao lado do endereço, no navegador).')
    } else if (r?.reason === 'server_not_configured' || r?.reason === 'server') {
      alert('Ativado neste aparelho, mas o servidor ainda não está configurado para enviar notificações. Avise o suporte.')
    } else {
      alert('Não foi possível ativar agora. Tente de novo em instantes.')
    }
  }

  useEffect(() => {
    if (!open) return
    function onDown(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  if (!token) return null

  function toggle() {
    const next = !open
    setOpen(next)
    if (next && unread > 0) markRead.mutate()
  }
  function openItem(n) {
    setOpen(false)
    // Já foi vista e clicada → some da central (remoção otimista + servidor)
    qc.setQueryData(['notifications'], (old) => old && ({
      ...old,
      items:  (old.items || []).filter((i) => i.id !== n.id),
      unread: Math.max(0, (old.unread || 0) - (n.read_at ? 0 : 1)),
    }))
    api.deleteNotification(n.id).catch(() => {})
    // Vai para a lista de reservas (sem rota de detalhe por id aqui), menos o
    // que se resolve em outra tela.
    if (n.template_key === 'booking_cancel_request') qc.invalidateQueries({ queryKey: ['pedidos-cancelamento'] })
    navigate(DESTINO[n.template_key] || bookingsPath)
  }

  return (
    <div ref={ref} className="relative">
      <button
        onClick={toggle}
        aria-label="Notificações"
        className={`relative w-9 h-9 rounded-full flex items-center justify-center transition-colors ${dark ? 'hover:bg-white/10' : 'hover:bg-gray-100'}`}
      >
        <Bell size={18} className={dark ? 'text-gray-300' : 'text-gray-600'} />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        // No celular o sino não fica na borda (o avatar está à direita dele):
        // preso ao sino, o painel de 340px saía pela esquerda da tela. Lá ele
        // ocupa a largura da tela, logo abaixo do cabeçalho; no computador
        // continua preso ao sino.
        <div className="fixed inset-x-3 top-[calc(env(safe-area-inset-top)+4.5rem)] sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 sm:w-[340px] bg-white rounded-2xl shadow-2xl border border-gray-100 z-[200] overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-50 flex items-center justify-between">
            <p className="text-[14px] font-bold text-gray-900">Notificações</p>
            {unread > 0 && <span className="text-[11px] text-gray-400">{unread} nova(s)</span>}
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {items.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <Bell size={22} className="text-gray-300 mx-auto mb-2" />
                <p className="text-[13px] text-gray-400">Nenhuma notificação ainda</p>
              </div>
            ) : items.map((n) => (
              <button
                key={n.id}
                onClick={() => openItem(n)}
                className={`w-full text-left px-4 py-3 border-b border-gray-50 last:border-0 hover:bg-gray-50 transition-colors ${n.read_at ? '' : 'bg-orange-50/40'}`}
              >
                <div className="flex items-start gap-2">
                  {!n.read_at && <span className="w-2 h-2 rounded-full bg-brand mt-1.5 shrink-0" />}
                  <div className={`flex-1 min-w-0 ${n.read_at ? 'pl-4' : ''}`}>
                    {n.title && <p className="text-[13px] font-bold text-gray-900 leading-tight">{n.title}</p>}
                    <p className="text-[12px] text-gray-600 mt-0.5 leading-snug">{n.message_body}</p>
                    <p className="text-[10px] text-gray-400 mt-1">{timeAgo(n.created_at)}</p>
                  </div>
                </div>
              </button>
            ))}
          </div>
          {pushSupported() && perm !== 'granted' && (
            <div className="px-3 py-2.5 border-t border-gray-50 bg-gray-50/40">
              <button
                onClick={handleEnablePush}
                disabled={busy}
                className="w-full text-[12px] font-semibold text-brand flex items-center justify-center gap-1.5 py-1.5 disabled:opacity-60"
              >
                <BellRing size={13} /> {busy ? 'Ativando…' : 'Ativar notificações no aparelho'}
              </button>
              {perm === 'denied' && (
                <p className="text-[10px] text-gray-400 text-center mt-1">Permissão negada — ative nas configurações do navegador.</p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
