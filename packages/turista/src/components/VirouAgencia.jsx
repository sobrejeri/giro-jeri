import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Store } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import { entrarNoPainel, loginDoPainel, painelAqui } from '../lib/chegadaLogin'

// Cliente que foi promovido a agência com o site já aberto e logado: ao abrir de
// novo, a conta é reconhecida e a sessão passa para o painel, sem novo código.
// Só vale para quem ERA cliente aqui; agência que usa o site de propósito fica.
const PAINEL = ['operator', 'seller']
// O aviso fica guardado: se a página recarregar no meio, a troca acontece depois.
const AVISO = 'giro_virou_agencia'
const guardar = (id) => { try { if (id) localStorage.setItem(AVISO, id); else localStorage.removeItem(AVISO) } catch { /* sem espaço */ } }
const guardado = (id) => { try { return !!id && localStorage.getItem(AVISO) === id } catch { return false } }
// Pagamento e reserva em andamento não são interrompidos.
const OCUPADO = /^\/(checkout|minhas-reservas|estacionamento\/|aluguel\/|piloto|login|cadastro|redefinir-senha)/

export default function VirouAgencia() {
  const { user, token, refresh, logout } = useAuth(), { pathname } = useLocation()
  const eraCliente = useRef(user?.user_type === 'tourist'), indo = useRef(false)
  const [virou, setVirou] = useState(() => !!token && guardado(user?.id))
  const tipo = user?.user_type
  const marcar = (id) => { guardar(id); setVirou(true) }

  useEffect(() => {
    if (!token || (tipo !== 'tourist' && !virou)) return
    api.me().then((d) => {
      if (PAINEL.includes(d?.user?.user_type)) marcar(d.user.id)
      else if (d?.user) { guardar(null); setVirou(false) } // a promoção foi desfeita
    }).catch(() => {})
  }, [token]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (token && tipo === 'tourist') eraCliente.current = true
    else if (token && eraCliente.current && PAINEL.includes(tipo)) marcar(user.id)
    else if (!token) { eraCliente.current = false; guardar(null); if (!indo.current) setVirou(false) }
  }, [token, tipo])

  const agora = virou && !OCUPADO.test(pathname)
  useEffect(() => {
    if (!agora || indo.current) return undefined
    // Espera a tela de abertura sair, para dar tempo de ler o aviso.
    const abertura = document.getElementById('splash') ? 1400 : 0
    const id = setTimeout(async () => {
      indo.current = true
      const sessao = { user: { ...user, user_type: PAINEL.includes(tipo) ? tipo : 'operator' }, 
        // O que está guardado é o mais novo: a sessão se renova sozinha.
        token: localStorage.getItem('giro_token') || token, refresh_token: localStorage.getItem('giro_refresh') || refresh }
      await logout()
      if (!painelAqui()) return window.location.assign(loginDoPainel(user.phone))
      try { entrarNoPainel(sessao) } catch { window.location.assign(loginDoPainel(user.phone)) }
    }, 1800 + abertura)
    return () => clearTimeout(id)
  }, [agora]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!agora) return null
  return (
    <div role="status" className="fixed inset-0 z-[200] flex flex-col items-center justify-center gap-3 bg-[#121214] px-8 text-center text-white">
      <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-brand"><Store size={30} /></span>
      <p className="mt-1 text-[22px] font-extrabold">Sua conta agora é de agência</p>
      <p className="text-[15px] text-white/80">Abrindo o seu painel…</p>
    </div>
  )
}
