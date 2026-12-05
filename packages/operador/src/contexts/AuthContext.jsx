import { createContext, useContext, useState, useCallback, useEffect } from 'react'

const AuthContext = createContext(null)

// Prefixo próprio: turista, operador e admin compartilham o mesmo domínio
// (sobrejeri.github.io/<subpath>) e localStorage é por origem, não por path —
// sem prefixo, logar num app sobrescrevia a sessão dos outros.
const STORAGE = {
  token:      'giro_coop_token',
  refresh:    'giro_coop_refresh',
  user:       'giro_coop_user',
  adminPanel: 'giro_coop_admin_panel',
}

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
    try { return localStorage.getItem(STORAGE.adminPanel) || 'tours' } catch { return 'tours' }
  })
  const setAdminPanel = useCallback((mode) => {
    const m = ['parking', 'company'].includes(mode) ? mode : 'tours'
    setAdminPanelState(m)
    try { localStorage.setItem(STORAGE.adminPanel, m) } catch { /* ignore */ }
  }, [])

  // Login e logout em outra aba mudam as credenciais que a API lê. Atualize
  // também a identidade renderizada para invalidar a árvore e o cache antigos.
  useEffect(() => {
    const sync = (event) => {
      if (event.storageArea !== localStorage ||
          (event.key !== null && ![STORAGE.user, STORAGE.token, STORAGE.refresh].includes(event.key))) return
      const nextToken = localStorage.getItem(STORAGE.token)
      let nextUser
      try { nextUser = JSON.parse(localStorage.getItem(STORAGE.user)) } catch { /* sessão incompleta */ }
      const ready = nextToken && nextUser?.id
      setUser(ready ? nextUser : null)
      setToken(ready ? nextToken : null)
      setRefresh(ready ? localStorage.getItem(STORAGE.refresh) : null)
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  // Ao abrir com sessão ativa, re-hidrata o perfil (/me) para pegar campos que o
  // login pode não ter trazido — ex.: operator_segment, que define o menu.
  useEffect(() => {
    if (!token) return
    let vivo = true
    import('../lib/api')
      .then(({ api }) => api.me())
      .then((res) => {
        const u = res?.user || res
        if (vivo && u?.id) {
          setUser(u)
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
    // Re-sincroniza o push (se já autorizado) para voltar a receber ao logar de
    // novo, sem tocar em "Ativar". Best-effort; import dinâmico evita ciclo.
    import('../lib/push').then((m) => m.syncPush?.()).catch(() => {})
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
