import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { api } from '../lib/api'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'

// Máscara de documento: aceita CNPJ (operador) e CPF (operador pessoa
// física). Até 11 dígitos formata como CPF; a partir do 12º vira CNPJ — assim
// quem digita um CNPJ vê a máscara certa conforme avança, sem escolher o tipo.
function formatDoc(v) {
  const d = String(v).replace(/\D/g, '').slice(0, 14)
  if (d.length <= 11) {
    return d
      .replace(/^(\d{3})(\d)/, '$1.$2')
      .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d)/, '.$1-$2')
  }
  return d
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2')
}

export default function Login() {
  const navigate = useNavigate()
  const location = useLocation()
  const { login } = useAuth()
  // Destino após login: state do PrivateRoute (deep link), ?next= (sessão
  // expirada) ou o dashboard. Só aceita caminho interno (anti open-redirect).
  const rawNext = location.state?.from || new URLSearchParams(location.search).get('next')
  const from    = (rawNext && /^\/(?!\/)/.test(rawNext)) ? rawNext : '/dashboard'
  const [form, setForm]       = useState({ cnpj: '', password: '' })
  const [companyLogin, setCompanyLogin] = useState(false)
  const [companyEmail, setCompanyEmail] = useState('')
  const [error, setError]     = useState('')
  const [loading, setLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)

  // Esqueci a senha (self-service por CPF/CNPJ).
  const [view, setView]             = useState('login')   // 'login' | 'forgot'
  const [forgotDoc, setForgotDoc]   = useState('')
  const [forgotMsg, setForgotMsg]   = useState('')
  const [forgotErr, setForgotErr]   = useState('')
  const [forgotBusy, setForgotBusy] = useState(false)

  function handleDoc(e) {
    setForm({ ...form, cnpj: formatDoc(e.target.value) })
  }

  async function handleForgot(e) {
    e.preventDefault()
    setForgotErr(''); setForgotMsg('')
    const digits = forgotDoc.replace(/\D/g, '')
    if (digits.length !== 11 && digits.length !== 14) {
      setForgotErr('Informe um CPF (11 dígitos) ou CNPJ (14 dígitos).')
      return
    }
    setForgotBusy(true)
    try {
      await api.forgotPassword({ identifier: digits })
      // Mensagem única, exista a conta ou não (anti-enumeração).
      setForgotMsg('Se o documento estiver cadastrado, enviamos o link pelo WhatsApp. Sem WhatsApp cadastrado, o administrador é avisado e te envia o link.')
    } catch (err) {
      setForgotErr(err.message || 'Não foi possível solicitar agora. Tente de novo.')
    } finally {
      setForgotBusy(false)
    }
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const data = await api.login(companyLogin ? { email: companyEmail.trim(), password: form.password } : { cnpj: form.cnpj, password: form.password })
      if (!data) throw new Error('Credenciais inválidas')

      const user = data.user
      if (!user) {
        throw new Error('Perfil não encontrado. Contate o administrador.')
      }
      if (!(companyLogin ? user.user_type === 'company' : ['operator', 'admin'].includes(user.user_type))) {
        throw new Error(`Acesso restrito a operadores. (tipo atual: ${user.user_type})`)
      }

      login(user, data.token, data.refresh_token)
      navigate(user.user_type === 'company' ? '/empresa' : from, { replace: true })
    } catch (err) {
      setError(err.message || 'Erro ao entrar')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="flex flex-col items-center mb-8 gap-2">
          <img src={import.meta.env.BASE_URL + 'logo-icon.jpeg'} alt="" className="w-16 h-16 rounded-2xl" />
          <div className="text-center">
            <p className="font-giro font-semibold text-[24px] text-gray-900 leading-tight tracking-[0.09em]">TURIVA</p>
            <p className="text-gray-500 text-sm mt-0.5">Painel Operacional</p>
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8">
          {view === 'login' ? (
            <>
              <form onSubmit={handleSubmit} className="space-y-4">
                {companyLogin ? <Input label="E-mail da empresa" type="email" value={companyEmail} onChange={(e) => setCompanyEmail(e.target.value)} required autoFocus /> : <Input label="CNPJ ou CPF" value={form.cnpj} onChange={handleDoc} placeholder="CNPJ do operador ou seu CPF" inputMode="numeric" required autoFocus />}
                <div className="relative">
                  <Input
                    label="Senha"
                    type={showPassword ? 'text' : 'password'}
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    autoComplete="current-password"
                    autoCapitalize="none"
                    spellCheck={false}
                    className="pr-12"
                    required
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((visible) => !visible)}
                    className="absolute bottom-0 right-0 h-9 w-11 flex items-center justify-center rounded-r-lg text-gray-500 hover:text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  >
                    {showPassword ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
                  </button>
                </div>
                {error && (
                  <p className="text-sm text-red-500 bg-red-50 px-3 py-2 rounded-lg">{error}</p>
                )}
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? 'Entrando…' : 'Entrar'}
                </Button>
              </form>
              <button type="button" onClick={() => { setCompanyLogin(!companyLogin); setShowPassword(false); setError('') }} className="block mx-auto mt-5 text-sm text-brand hover:underline">{companyLogin ? 'Entrar como operador' : 'Entrar como empresa'}</button>
              <p className="mt-3 text-center text-xs text-gray-400">{companyLogin ? 'Use o e-mail e senha cadastrados pelo administrador.' : 'Acesso com o CNPJ ou CPF cadastrado pelo administrador da plataforma.'}</p>

              {!companyLogin && <button
                type="button"
                onClick={() => {
                  setForgotDoc(form.cnpj)
                  setForgotErr(''); setForgotMsg(''); setShowPassword(false)
                  setView('forgot')
                }}
                className="block mx-auto mt-2 text-xs text-brand hover:underline"
              >
                Esqueci minha senha
              </button>}
              {companyLogin && <p className="mt-3 text-center text-xs text-gray-500">Para redefinir sua senha, entre em contato com o administrador.</p>}
            </>
          ) : (
            <form onSubmit={handleForgot} className="space-y-4">
              <p className="text-sm text-gray-500 leading-relaxed">
                Informe seu <strong>CPF ou CNPJ</strong> cadastrado. Se tiver WhatsApp, você recebe
                o link na hora; se não, o administrador é avisado e te envia o link.
              </p>
              <Input
                label="CNPJ ou CPF"
                value={forgotDoc}
                onChange={(e) => { setForgotErr(''); setForgotDoc(formatDoc(e.target.value)) }}
                placeholder="Seu CPF ou o CNPJ do operador"
                inputMode="numeric"
                required
                autoFocus
              />
              {forgotErr && (
                <p className="text-sm text-red-500 bg-red-50 px-3 py-2 rounded-lg">{forgotErr}</p>
              )}
              {forgotMsg ? (
                <p className="text-sm text-emerald-600 bg-emerald-50 px-3 py-2 rounded-lg">{forgotMsg}</p>
              ) : (
                <Button type="submit" className="w-full" disabled={forgotBusy}>
                  {forgotBusy ? 'Solicitando…' : 'Solicitar redefinição'}
                </Button>
              )}
              <button
                type="button"
                onClick={() => { setView('login'); setForgotErr(''); setForgotMsg('') }}
                className="block mx-auto mt-1 text-xs text-brand hover:underline"
              >
                Voltar para o login
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
