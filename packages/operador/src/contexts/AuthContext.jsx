import { createContext, useContext, useState, useCallback, useEffect } from 'react'
import { aceitaPerfilPwa, identidadePwa } from '../lib/pwaPerfil.js'
import { CHAVES_SESSAO } from '../lib/chavesSessao'
import { AREA_EMPRESA } from '../../../api/src/lib/areaEmpresa.js'

const AuthContext = createContext(null)

const STORAGE = { ...CHAVES_SESSAO, adminPanel: `${CHAVES_SESSAO.token.replace(/_token$/, '')}_admin_panel` }

// Painel guardado que não existe mais (Empresa em pausa) volta para Passeios.
const painelValido = (mode) => (['parking', ...(AREA_EMPRESA ? ['company'] : [])].includes(mode) ? mode : 'tours')

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem(STORAGE.user)) } catch { return null }
  })
  const [token, setToken]     = useState(() => localStorage.getItem(STORAGE.token)   || null)
  const [refresh, setRefresh] = useState(() => localStorage.getItem(STORAGE.refresh) || null)

  // Painel escolhido pelo ADMIN dentro do app do operador: 'tours' (passeios e
  // translados) ou 'parking' (estacionamento). Como o admin tem acesso a tudo,
  // ele escolhe qual operar — sem isso via todos os menus de uma vez, inclusive
  // o estacionamento de outro parceiro. Operador comum ignora (segue o segment).
  const [adminPanel, setAdminPanelState] = useState(() => {
    try { return painelValido(localStorage.getItem(STORAGE.adminPanel)) } catch { return 'tours' }
  })
  const setAdminPanel = useCallback((mode) => {
    const m = painelValido(mode)
    setAdminPanelState(m)
    try { localStorage.setItem(STORAGE.adminPanel, m) } catch { /* ignore */ }
  }, [])

  // Ao abrir com sessão ativa, re-hidrata o perfil (/me) para pegar campos que o
  // login pode não ter trazido — ex.: operator_segment, que define o menu.
  useEffect(() => {
    if (!token) return
    let vivo = true
    // Aviso no aparelho, se já autorizado: vale para o login daqui e para quem
    // entrou pelo site e chegou com a sessão pronta.
    if (!identidadePwa) import('../lib/push').then((m) => m.syncPush?.()).catch(() => {})
    import('../lib/api')
      .then(({ api }) => api.me())
      .then((res) => {
        const u = res?.user || res
        if (vivo && u?.id) {
          setUser(u)
          if (identidadePwa && aceitaPerfilPwa(u)) import('../lib/push').then((m) => m.syncPush?.()).catch(() => {})
          try { localStorage.setItem(STORAGE.user, JSON.stringify(u)) } catch { /* ignore */ }
        }
      })
      .catch(() => { /* best-effort; mantém o user do localStorage */ })
    return () => { vivo = false }
  }, [token])

  const login = useCallback((userData, accessToken, refreshToken) => {
    setUser(userData)
    setToken(accessToken)
    setRefresh(refreshToken)
    localStorage.setItem(STORAGE.user,    JSON.stringify(userData))
    localStorage.setItem(STORAGE.token,   accessToken)
    localStorage.setItem(STORAGE.refresh, refreshToken)
  }, [])

  const updateTokens = useCallback((accessToken, refreshToken, userData) => {
    setToken(accessToken)
    setRefresh(refreshToken)
    localStorage.setItem(STORAGE.token,   accessToken)
    localStorage.setItem(STORAGE.refresh, refreshToken)
    if (userData) {
      setUser(userData)
      localStorage.setItem(STORAGE.user, JSON.stringify(userData))
    }
  }, [])

  const logout = useCallback(async () => {
    // Remove a inscrição de push DESTE aparelho ANTES de limpar o token (a
    // chamada precisa estar autenticada) — senão o servidor segue mandando push
    // com o app deslogado. Import dinâmico evita ciclo; timeout evita travar.
    try {
      const m = await import('../lib/push')
      await Promise.race([m.disablePush(), new Promise((r) => setTimeout(r, 2500))])
    } catch { /* ignore */ }
    setUser(null)
    setToken(null)
    setRefresh(null)
    setAdminPanelState('tours')
    Object.values(STORAGE).forEach((k) => localStorage.removeItem(k))
  }, [])

  return (
    <AuthContext.Provider value={{ user, token, refresh, login, logout, updateTokens, adminPanel, setAdminPanel }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
