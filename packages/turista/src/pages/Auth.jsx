import { linkInterno } from '../lib/lojaAtual'
import { useState, useEffect, useRef } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../contexts/AuthContext'
import { api } from '../lib/api'
import { MapPin, Eye, EyeOff, ArrowLeft, CheckCircle2, MessageCircle } from 'lucide-react'
import { useLoja } from '../loja/LojaContext'
import { useTelas } from '../lib/useTelas'
import { LogoDaLoja } from '../loja/pecas'
import PhoneInput from '../components/PhoneInput'
import { destinoSeguro } from '../lib/destinoSeguro'
import EntrarComWhatsApp from '../components/EntrarComWhatsApp'
import { CADASTRO_AGENCIA, LOGIN_PAINEL, lerChegada, loginDoPainel } from '../lib/chegadaLogin'

function TextField({ label, type = 'text', value, onChange, placeholder, required, autoFocus, hint }) {
  const [show, setShow] = useState(false)
  const isPassword = type === 'password'
  return (
    <div>
      <label className="block text-[13px] font-semibold text-gray-700 mb-1.5">{label}</label>
      <div className="relative">
        <input
          type={isPassword ? (show ? 'text' : 'password') : type}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          required={required}
          autoFocus={autoFocus}
          className="w-full h-12 px-4 rounded-xl border border-gray-300 bg-white text-[15px] text-gray-900 placeholder-gray-400 focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15 transition-colors"
        />
        {isPassword && (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => setShow((s) => !s)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 active:text-gray-600"
          >
            {show ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        )}
      </div>
      {hint && <p className="text-[11px] text-gray-400 mt-1">{hint}</p>}
    </div>
  )
}

export default function Auth({ defaultTab = 'login' }) {
  const navigate  = useNavigate()
  const location  = useLocation()
  const { login } = useAuth()
  const { t }     = useTranslation()
  const loja      = useLoja()
  const telas = useTelas()
  // Destino após login: state do PrivateRoute (deep link) ou ?next= (sessão
  // que caiu no meio do uso). Só aceita caminho interno (começa com "/" e não
  // "//") pra evitar open-redirect.
  const rawNext   = location.state?.from || new URLSearchParams(location.search).get('next')
  // destinoSeguro normaliza a barra invertida antes de testar: a guarda antiga
  // deixava passar "/\evil.com", que o navegador trata como protocolo-relativo.
  const from      = destinoSeguro(rawNext)

  const [tab,     setTab]     = useState(location.state?.tab || defaultTab)
  // Entrar: WhatsApp + código (padrão, sem senha) ou usuário e senha.
  const [metodo,  setMetodo]  = useState('whatsapp')
  const [agencia, setAgencia] = useState(false) // o WhatsApp digitado é do painel
  const [loading, setLoading] = useState(false)
  const [error,   setError]   = useState('')
  const [success, setSuccess] = useState('')
  // Ativação por código no WhatsApp: { signup_token, dest, email, password }
  const [verif,   setVerif]   = useState(null)

  // WhatsApp que já tem conta, reconhecido em outra tela: abre na etapa do código.
  const [chegou, setChegou] = useState(() => (defaultTab === 'login' ? lerChegada() : null))
  useEffect(() => { if (chegou && location.hash) navigate(location.pathname + location.search, { replace: true, state: location.state }) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  /* ── Login form ──────────────────────────────────────── */
  const [loginForm, setLoginForm] = useState({ email: '', password: '' })
  const [forgotEmail, setForgotEmail] = useState('')

  async function handleLogin(e) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      // Campo único aceita e-mail OU nome de usuário: com "@" vai como email,
      // senão vai como username (o backend resolve o e-mail da conta).
      const raw = (loginForm.email || '').trim()
      const payload = raw.includes('@')
        ? { email: raw, password: loginForm.password }
        : { username: raw, password: loginForm.password }
      const data = await api.login(payload)
      // Blindagem: sem user/token no retorno, trata como credencial inválida em
      // vez de estourar em data.user (o "null is not an object" da tela).
      if (!data || !data.user || !data.token) {
        throw new Error(t('auth.invalidCredentials'))
      }
      login(data.user, data.token, data.refresh_token)
      navigate(from, { replace: true })
    } catch (err) {
      if (err?.payload?.status === 'verification_required') {
        // Conta existe mas ainda não ativou o WhatsApp — retoma o wizard.
        setVerif({
          signup_token: err.payload.signup_token,
          dest:         err.payload.channels?.whatsapp?.destination || 'seu WhatsApp',
          email:        loginForm.email,
          password:     loginForm.password,
          resend:       true, // veio do login: ainda não há código recente
        })
        setError('')
      } else {
        setError(err.message || t('auth.invalidCredentials'))
      }
    } finally {
      setLoading(false)
    }
  }

  /* ── Esqueci minha senha ─────────────────────────────── */
  async function handleForgot(e) {
    e.preventDefault()
    setError(''); setSuccess('')
    setLoading(true)
    try {
      await api.forgotPassword({
        identifier:   forgotEmail,
        redirect_url: window.location.origin + (import.meta.env.BASE_URL || '/'),
      })
      // Mensagem ÚNICA, exista a conta ou não — dizer o canal real seria um
      // oráculo de existência. E ela fala só em WhatsApp porque é o único
      // canal ativo: prometer e-mail mandaria o cliente esperar algo que
      // não sai enquanto o provedor não estiver configurado.
      setSuccess(t('auth.forgotSent'))
      setTab('login')
    } catch (err) {
      setError(err.message || 'Não foi possível enviar o e-mail. Tente novamente.')
    } finally {
      setLoading(false)
    }
  }

  /* ── Register form ───────────────────────────────────── */
  const [regForm, setRegForm] = useState({ full_name: '', username: '', email: '', phone: '+55 ', password: '', confirm: '' })
  const [aceito, setAceito] = useState(false)

  function setReg(field) {
    return (e) => {
      setError('')
      setRegForm((f) => ({ ...f, [field]: e.target.value }))
    }
  }

  async function handleRegister(e) {
    e.preventDefault()
    setError('')
    if (regForm.password.length < 8) { setError(t('auth.passwordTooShort')); return }
    if (regForm.password !== regForm.confirm) { setError(t('auth.passwordMismatch')); return }
    if ((regForm.phone || '').replace(/\D/g, '').length < 10) {
      setError('Informe seu WhatsApp com DDD — enviamos um código para ativar a conta.')
      return
    }
    if (!aceito) { setError('É preciso ler e aceitar os termos, a privacidade e a política de cancelamento.'); return }
    setLoading(true)
    try {
      const data = await api.register({
        full_name: regForm.full_name,
        username:  regForm.username,
        email:     regForm.email,
        password:  regForm.password,
        phone:     regForm.phone || undefined,
      })
      if (data.token) {
        login(data.user, data.token, data.refresh_token)
        navigate(from, { replace: true })
      } else if (data.status === 'verification_required') {
        // Código já foi enviado no WhatsApp pelo cadastro
        setVerif({
          signup_token: data.signup_token,
          dest:         data.channels?.whatsapp?.destination || 'seu WhatsApp',
          email:        regForm.email,
          password:     regForm.password,
        })
      } else {
        setSuccess(t('auth.accountCreated'))
        setTab('login')
        setLoginForm((f) => ({ ...f, email: regForm.email }))
      }
    } catch (err) {
      // Este WhatsApp já tem conta: em vez de barrar, leva para o login dela.
      if (err?.payload?.code === 'numero_em_uso') {
        if (err.payload.tipo === 'painel') { window.location.assign(loginDoPainel(regForm.phone)); return }
        setChegou({ telefone: regForm.phone, de: null }); setMetodo('whatsapp'); setTab('login')
        return
      }
      setError(err.message || t('auth.registerError'))
    } finally {
      setLoading(false)
    }
  }

  return (
    // Fundo branco também no celular (antes aparecia a areia do app por trás).
    <div className="min-h-screen flex flex-col lg:flex-row bg-white">

      <button
        onClick={() => navigate(-1)}
        className="absolute top-5 left-4 w-9 h-9 flex items-center justify-center rounded-full bg-gray-100 active:bg-gray-200 z-10" aria-label="Voltar"
      >
        <ArrowLeft size={18} className="text-gray-600" />
      </button>

      {/* ── Desktop: painel da marca ── */}
      <div className="hidden lg:flex lg:w-[45%] flex-col justify-center gap-6 px-14 text-white relative overflow-hidden bg-gradient-to-br from-[#FF6A00] via-[#FF8A3D] to-[#1A4D5F]">
        <div className="absolute -top-20 -right-16 w-72 h-72 rounded-full bg-white/10" />
        <div className="absolute -bottom-24 -left-12 w-80 h-80 rounded-full bg-white/5" />
        <div className="relative">
          <div className="w-14 h-14 bg-white/15 backdrop-blur rounded-2xl flex items-center justify-center mb-6">
            <MapPin size={28} className="text-white" />
          </div>
          <h2 className="text-4xl font-extrabold leading-tight">Sua viagem<br />começa aqui.</h2>
          <p className="text-white/85 text-lg mt-3 max-w-sm">Passeios, transfers e experiências, tudo num só lugar.</p>
          <ul className="mt-8 space-y-3 text-white/90 text-[15px]">
            <li className="flex items-center gap-3"><CheckCircle2 size={18} className="text-white/80 shrink-0" /> Reserva rápida e segura</li>
            <li className="flex items-center gap-3"><CheckCircle2 size={18} className="text-white/80 shrink-0" /> Operadores e guias verificados</li>
            {/* "24h" não tem nenhuma configuração que o sustente no projeto —
                nem horário de atendimento, nem SLA. Fica o que é verificável:
                existe canal de WhatsApp (settings.whatsapp_support_number). */}
            <li className="flex items-center gap-3"><CheckCircle2 size={18} className="text-white/80 shrink-0" /> Suporte pelo WhatsApp</li>
          </ul>
        </div>
      </div>

      {/* ── Coluna do formulário (mobile: layout original via display:contents) ── */}
      <div className="contents lg:flex lg:flex-1 lg:flex-col lg:justify-center lg:bg-white lg:overflow-y-auto">

      {/* Hero */}
      {/* O título acompanha a aba: entrar, criar conta ou recuperar a senha. */}
      <div className="lg:hidden bg-white pt-16 pb-5 px-6">
        {loja ? <div className="mb-4 w-fit rounded-2xl ring-1 ring-gray-100"><LogoDaLoja tamanho="h-12 w-12 text-xl" /></div> : <img
          src={import.meta.env.BASE_URL + 'logo-icon.jpeg'}
          alt="Turiva"
          className="w-12 h-12 rounded-xl mb-4 object-cover"
        />}
        <h1 className="font-extrabold text-[26px] text-gray-900 leading-tight">
          {tab === 'register' ? 'Crie sua conta' : tab === 'forgot' ? 'Recuperar senha' : loja && !loja.personalizada ? 'Entre para ver suas reservas' : 'Entre na ' + (loja?.nome || 'Turiva')}
        </h1>
        <p className="text-[14px] text-gray-500 mt-1">
          {tab === 'register' ? 'É grátis e leva menos de 1 minuto.' : tab === 'forgot' ? 'Enviamos um link para você criar uma nova senha.' : telas.daLoja ? telas.linha : t('auth.subtitle')}
        </p>
      </div>

      {/* Ativação por código no WhatsApp */}
      {verif ? (
        <VerifyWhatsapp
          verif={verif}
          onDone={async () => {
            // Conta ativada → entra direto com as credenciais do formulário
            try {
              const data = await api.login({ email: verif.email, password: verif.password })
              if (!data || !data.user || !data.token) throw new Error('login falhou')
              login(data.user, data.token, data.refresh_token)
              navigate(from, { replace: true })
            } catch {
              setVerif(null)
              setTab('login')
              setSuccess('Conta ativada! Entre com seu e-mail e senha.')
              setLoginForm((f) => ({ ...f, email: verif.email }))
            }
          }}
          onBack={() => { setVerif(null); setError(''); setTab('login') }}
        />
      ) : (
      <>
      {/* Tabs */}
      <div className="bg-white px-6 pt-0 pb-0 lg:max-w-md lg:mx-auto lg:w-full">
        <div className="flex border-b border-gray-100">
          {(['login', 'register']).map((tabKey) => (
            <button
              key={tabKey}
              onClick={() => { setTab(tabKey); setError(''); setSuccess('') }}
              className={`flex-1 pb-3 text-[14px] font-semibold transition-colors border-b-2 -mb-px ${
                tab === tabKey ? 'text-gray-900 border-brand' : 'text-gray-400 border-transparent'
              }`}
            >
              {tabKey === 'login' ? t('auth.tabLogin') : t('auth.tabRegister')}
            </button>
          ))}
        </div>
      </div>

      {/* Form */}
      <div className="flex-1 lg:flex-none px-6 pt-6 pb-10 max-w-sm mx-auto w-full lg:max-w-md">
        {success && (
          <p className="text-[13px] text-green-700 bg-green-50 border border-green-200 px-4 py-2.5 rounded-xl mb-4">{success}</p>
        )}
        {error && (
          <p className="text-[13px] text-red-600 bg-red-50 border border-red-200 px-4 py-2.5 rounded-xl mb-4">{error}</p>
        )}

        {tab === 'login' && metodo === 'whatsapp' ? (
          <div className="space-y-4">
            {chegou && (
              <p role="status" className="flex items-start gap-2.5 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-[14px] leading-relaxed text-green-800"><CheckCircle2 size={18} className="mt-0.5 shrink-0" />Este WhatsApp já tem uma conta de cliente. Digite o código para entrar.</p>
            )}
            <EntrarComWhatsApp key={chegou?.telefone || 'novo'} telefoneInicial={chegou?.telefone} onEntrou={() => navigate(from, { replace: true })} onAgencia={setAgencia}
              topo={!chegou && <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#25D366]/10 text-[#1DA851]"><MessageCircle size={19} /></span>
                <div className="min-w-0">
                  <p className="text-[15px] font-bold text-gray-900">Entrar com seu WhatsApp</p>
                  <p className="text-[14px] text-gray-600 mt-0.5 leading-relaxed">Sem senha: digite seu número e enviamos um código. Vale para clientes, agências e vendedores.</p>
                </div>
              </div>}
              onSenha={(msg) => { setChegou(null); setMetodo('senha'); setError(msg) }} />
            {chegou?.de === 'agencia' && <a href={CADASTRO_AGENCIA} className="flex h-11 items-center justify-center text-[14px] font-bold text-brand">Cadastrar agência com outro WhatsApp</a>}
            {agencia ? <a href={LOGIN_PAINEL} className="flex h-12 w-full items-center justify-center rounded-xl border border-gray-300 text-[15px] font-bold text-gray-900 active:bg-gray-50">Entrar com CNPJ ou CPF e senha</a> : <p className="text-center pt-1">
              <button type="button" onClick={() => { setMetodo('senha'); setError(''); setSuccess('') }} className="w-full h-12 rounded-xl border border-gray-300 text-[15px] font-bold text-gray-900 active:bg-gray-50">
                Entrar com usuário e senha
              </button>
            </p>}
          </div>
        ) : tab === 'login' ? (
          <form onSubmit={handleLogin} className="space-y-4">
            <TextField
              label="Usuário"
              type="text"
              value={loginForm.email}
              onChange={(e) => { setError(''); setLoginForm((f) => ({ ...f, email: e.target.value })) }}
              placeholder="seu_usuario"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              autoFocus
            />
            <TextField
              label={t('auth.password')}
              type="password"
              value={loginForm.password}
              onChange={(e) => { setError(''); setLoginForm((f) => ({ ...f, password: e.target.value })) }}
              placeholder={t('auth.passwordPlaceholder')}
              required
            />
            <p className="-mt-1 text-right">
              <button type="button" onClick={() => { setTab('forgot'); setError(''); setSuccess('') }} className="text-[13px] text-brand font-semibold">
                Esqueci minha senha
              </button>
            </p>
            <button
              type="submit"
              disabled={loading}
              className="w-full h-12 bg-brand text-white rounded-xl font-bold text-[15px] active:scale-[0.98] transition-transform disabled:opacity-60"
            >
              {loading ? t('auth.loginLoading') : t('auth.loginBtn')}
            </button>
            <div className="flex items-center gap-3 py-1 text-[12px] text-gray-400"><span className="h-px flex-1 bg-gray-200" />ou<span className="h-px flex-1 bg-gray-200" /></div>
            <button type="button" onClick={() => { setMetodo('whatsapp'); setError(''); setSuccess('') }}
              className="w-full h-12 rounded-xl border border-gray-300 text-[15px] font-bold text-gray-900 flex items-center justify-center gap-2 active:bg-gray-50">
              <MessageCircle size={18} className="text-[#1DA851]" /> Entrar com WhatsApp, sem senha
            </button>
            <p className="text-center text-[13px] text-gray-500 pt-2">
              {t('auth.noAccount')}{' '}
              <button type="button" onClick={() => { setTab('register'); setError('') }} className="text-brand font-semibold">
                {t('auth.signupFree')}
              </button>
            </p>
          </form>
        ) : tab === 'forgot' ? (
          <form onSubmit={handleForgot} className="space-y-4">
            <p className="text-[13px] text-gray-500 leading-relaxed">
              Digite seu <strong>@usuário</strong>, e-mail ou telefone (WhatsApp) e enviaremos um
              link para redefinir a senha. Se você não tiver WhatsApp cadastrado, nossa equipe te envia o link.
            </p>
            <TextField
              label="@usuário, e-mail ou telefone"
              type="text"
              value={forgotEmail}
              onChange={(e) => { setError(''); setForgotEmail(e.target.value) }}
              placeholder="@seuusuario, seu@email.com ou +55 88 99999-9999"
              required
              autoFocus
            />
            <button
              type="submit"
              disabled={loading}
              className="w-full h-12 bg-brand text-white rounded-xl font-bold text-[15px] active:scale-[0.98] transition-transform disabled:opacity-60 shadow-sm shadow-brand/30 mt-2"
            >
              {loading ? 'Enviando…' : 'Enviar link de redefinição'}
            </button>
            <p className="text-center text-[12px] text-gray-400 pt-1">
              <button type="button" onClick={() => { setTab('login'); setError(''); setSuccess('') }} className="text-brand font-semibold">
                Voltar para o login
              </button>
            </p>
          </form>
        ) : (
          <form onSubmit={handleRegister} className="space-y-4">
            <TextField
              label={t('auth.fullName')}
              value={regForm.full_name}
              onChange={setReg('full_name')}
              placeholder={t('auth.fullNamePlaceholder')}
              required
              autoFocus
            />
            <TextField
              label="Usuário"
              value={regForm.username}
              onChange={setReg('username')}
              placeholder="ex.: joao.silva"
              hint="É com ele que você entra no app."
              required
            />
            <TextField
              label={t('auth.email')}
              type="email"
              value={regForm.email}
              onChange={setReg('email')}
              placeholder={t('auth.emailPlaceholder')}
              required
            />
            <div>
              <label className="text-[13px] font-semibold text-gray-700 mb-1.5 block">{t('auth.whatsapp')}</label>
              <PhoneInput
                value={regForm.phone}
                onChange={(v) => { setError(''); setRegForm((f) => ({ ...f, phone: v })) }}
                placeholder={t('auth.whatsappPlaceholder')}
              />
              <p className="text-[11px] text-gray-400 mt-1">{t('auth.whatsappHint')}</p>
            </div>
            <TextField
              label={t('auth.password')}
              type="password"
              value={regForm.password}
              onChange={setReg('password')}
              placeholder={t('auth.passwordMin')}
              required
            />
            <TextField
              label={t('auth.confirmPassword')}
              type="password"
              value={regForm.confirm}
              onChange={setReg('confirm')}
              placeholder={t('auth.confirmPasswordPlaceholder')}
              required
            />
            {/* Consentimento obrigatório: ler e aceitar termos, privacidade e
                política de cancelamento. */}
            <label className="flex items-start gap-3 py-1 cursor-pointer">
              <input
                type="checkbox"
                checked={aceito}
                onChange={(e) => { setAceito(e.target.checked); setError('') }}
                className="mt-0.5 w-5 h-5 accent-brand shrink-0"
              />
              <span className="text-[12.5px] text-gray-600 leading-relaxed">
                Li e aceito os{' '}
                <a href={linkInterno('termos')} target="_blank" rel="noreferrer" className="text-brand font-semibold underline">Termos de Uso</a>,
                a{' '}
                <a href={linkInterno('privacidade')} target="_blank" rel="noreferrer" className="text-brand font-semibold underline">Política de Privacidade</a>
                {' '}e a{' '}
                <a href={linkInterno('cancelamento')} target="_blank" rel="noreferrer" className="text-brand font-semibold underline">Política de Cancelamento</a>
                {' '}(depois do sinal pago, cada pedido passa por análise).
              </span>
            </label>
            <button
              type="submit"
              disabled={loading || !aceito}
              className="w-full h-12 bg-brand text-white rounded-xl font-bold text-[15px] active:scale-[0.98] transition-transform disabled:opacity-60 shadow-sm shadow-brand/30 mt-2"
            >
              {loading ? t('auth.registerLoading') : t('auth.registerBtn')}
            </button>
            <p className="text-center text-[12px] text-gray-400 pt-1">
              {t('auth.hasAccount')}{' '}
              <button type="button" onClick={() => { setTab('login'); setError('') }} className="text-brand font-semibold">
                {t('auth.loginLink')}
              </button>
            </p>
          </form>
        )}
      </div>
      </>
      )}
      </div>
    </div>
  )
}

/* ── Ativação da conta por código no WhatsApp ───────────────────
   O cadastro (ou o login de conta pendente) envia um código de 6 dígitos
   para o WhatsApp informado; a conta só entra depois de confirmar. */
function VerifyWhatsapp({ verif, onDone, onBack }) {
  const [code, setCode]         = useState('')
  const [busy, setBusy]         = useState(false)
  const [msg, setMsg]           = useState(null)   // { type: 'err'|'ok', text }
  const [cooldown, setCooldown] = useState(0)
  const [token, setToken]       = useState(verif.signup_token)
  const sentOnce = useRef(false)

  // Veio do login (sem código recente) → dispara o envio na entrada
  useEffect(() => {
    if (verif.resend && !sentOnce.current) { sentOnce.current = true; resend() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (cooldown <= 0) return
    const id = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000)
    return () => clearInterval(id)
  }, [cooldown > 0]) // eslint-disable-line react-hooks/exhaustive-deps

  async function resend() {
    if (busy || cooldown > 0) return
    setBusy(true); setMsg(null)
    try {
      const r = await api.otpRequest({ signup_token: token, channel: 'whatsapp' })
      setCooldown(Number(r?.retry_after) || 60)
      setMsg({ type: 'ok', text: 'Código enviado no seu WhatsApp.' })
    } catch (err) {
      if (err?.status === 429 && err?.payload?.retry_after) setCooldown(Number(err.payload.retry_after))
      setMsg({ type: 'err', text: err?.message || 'Não foi possível enviar agora — tente de novo.' })
    } finally { setBusy(false) }
  }

  async function verify(e) {
    e?.preventDefault?.()
    if (busy || code.length !== 6) return
    setBusy(true); setMsg(null)
    try {
      const r = await api.otpVerify({ signup_token: token, channel: 'whatsapp', code })
      if (r?.status === 'verified') { await onDone(); return }
      // Cenário raro: outro canal ainda pendente — renova o token e segue
      if (r?.signup_token) setToken(r.signup_token)
      setMsg({ type: 'err', text: 'Verificação incompleta — tente novamente.' })
    } catch (err) {
      const left = err?.payload?.attempts_left
      setMsg({
        type: 'err',
        text: err?.message + (Number.isFinite(left) ? ` (${left} tentativa${left === 1 ? '' : 's'} restante${left === 1 ? '' : 's'})` : ''),
      })
      if (err?.status === 410) setCode('')
    } finally { setBusy(false) }
  }

  return (
    <div className="flex-1 lg:flex-none px-6 pt-8 pb-10 max-w-sm mx-auto w-full lg:max-w-md">
      <div className="text-center mb-6">
        <div className="w-14 h-14 rounded-2xl bg-[#25D366]/10 flex items-center justify-center mx-auto mb-3">
          <span className="text-[26px]">💬</span>
        </div>
        <h2 className="font-bold text-[19px] text-gray-900">Confirme seu WhatsApp</h2>
        <p className="text-[13px] text-gray-500 mt-1.5 leading-relaxed">
          Enviamos um código de 6 dígitos para <b>{verif.dest}</b>.
          Digite abaixo para ativar sua conta.
        </p>
      </div>

      {msg && (
        <p className={`text-[13px] px-4 py-2.5 rounded-xl mb-4 border ${
          msg.type === 'ok'
            ? 'text-green-700 bg-green-50 border-green-200'
            : 'text-red-600 bg-red-50 border-red-200'
        }`}>
          {msg.text}
        </p>
      )}

      <form onSubmit={verify} className="space-y-4">
        <input
          autoFocus
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => { setCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setMsg(null) }}
          placeholder="••••••"
          className="w-full h-14 text-center text-[26px] font-bold tracking-[0.5em] bg-white border border-gray-200 rounded-2xl outline-none focus:border-brand"
        />
        <button
          type="submit"
          disabled={busy || code.length !== 6}
          className="w-full h-12 bg-brand text-white rounded-xl font-bold text-[15px] active:scale-[0.98] transition-transform disabled:opacity-50 shadow-sm shadow-brand/30"
        >
          {busy ? 'Verificando…' : 'Ativar conta'}
        </button>
      </form>

      <div className="text-center mt-5 space-y-2">
        <button
          onClick={resend}
          disabled={busy || cooldown > 0}
          className="text-[13px] font-semibold text-brand disabled:text-gray-400"
        >
          {cooldown > 0 ? `Reenviar código em ${cooldown}s` : 'Reenviar código'}
        </button>
        <p>
          <button onClick={onBack} className="text-[12px] text-gray-400 underline">
            Voltar ao login
          </button>
        </p>
      </div>
    </div>
  )
}

