import { useEffect, useState } from 'react'
import { AlertTriangle, ArrowLeft, BellRing, Check, CheckCircle2, ChevronRight, Eye, EyeOff, Loader2, MessageCircle, Store } from 'lucide-react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../contexts/AuthContext'
import { api, AVISO_LOGIN, validarEntradaPwa } from '../lib/api'
import { formatDoc } from '../lib/documento'
import { emMeses } from '../lib/mensalidade'
import EntrarZap from '../components/EntrarZap'
import { identidadePwa, PWA_PERFIL, PERFIS_PWA, enderecoPwa } from '../lib/pwaPerfil.js'
import { AREA_EMPRESA } from '../../../api/src/lib/areaEmpresa.js'

// Entrada do painel: mesmo visual do cadastro de agência (topo escuro e cartão).
const campo = 'sem-amarelo mt-1.5 block h-12 w-full rounded-xl border border-gray-300 bg-white px-3.5 text-[16px] font-medium text-gray-900 placeholder:font-normal placeholder:text-gray-400 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30'
const botao = 'flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-brand text-[16px] font-bold text-white disabled:opacity-60'
const rotulo = 'block text-[14px] font-bold text-gray-800'
const Erro = ({ children }) => (children ? <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-[14px] font-semibold text-red-700"><AlertTriangle size={17} className="mt-0.5 shrink-0" aria-hidden="true" />{children}</p> : null)
const Espera = ({ children }) => <><Loader2 size={19} className="animate-spin" aria-hidden="true" />{children}</>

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
  const [error, setError]     = useState(() => { try { return sessionStorage.getItem(AVISO_LOGIN) || '' } catch { return '' } })
  useEffect(() => { try { sessionStorage.removeItem(AVISO_LOGIN) } catch { /* sem storage */ } }, [])
  const [perfilCorreto, setPerfilCorreto] = useState(null)
  const [loading, setLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)

  // Esqueci a senha (self-service por CPF/CNPJ).
  // Oferta para quem ainda não tem conta (mesma chave da tela de cadastro).
  const { data: cad } = useQuery({ queryKey: ['cadastro-agencia'], queryFn: api.cadastroInfo, staleTime: 60_000, retry: false })
  const gratis = cad?.aberto ? cad.dias_gratis || 0 : 0

  // Chegou com o WhatsApp já reconhecido (cadastro da agência ou site do cliente):
  // abre direto na etapa do código.
  const [zap] = useState(() => location.state?.zap || new URLSearchParams(location.hash.slice(1)).get('zap') || '')
  useEffect(() => { if (zap) navigate('/login', { replace: true, state: rawNext ? { from: rawNext } : null }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const [view, setView]             = useState(zap ? 'zap' : 'login')   // 'login' | 'zap' | 'forgot'
  const [forgotDoc, setForgotDoc]   = useState('')
  const [forgotMsg, setForgotMsg]   = useState('')
  const [forgotErr, setForgotErr]   = useState('')
  const [forgotBusy, setForgotBusy] = useState(false)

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
    setError(''); setPerfilCorreto(null)
    setLoading(true)
    try {
      const data = await api.login(companyLogin ? { email: companyEmail.trim(), password: form.password } : { cnpj: form.cnpj, password: form.password })
      if (!data) throw new Error('Credenciais inválidas')

      const user = await validarEntradaPwa(data)
      if (!user) {
        throw new Error('Perfil não encontrado. Contate o administrador.')
      }
      if (!(companyLogin ? user.user_type === 'company' : ['operator', 'seller', 'admin'].includes(user.user_type))) {
        throw new Error('Esta conta não tem acesso ao painel. Fale com a Turiva.')
      }

      login(user, data.token, data.refresh_token)
      navigate(user.user_type === 'company' ? '/empresa' : from, { replace: true })
    } catch (err) {
      setPerfilCorreto(err.perfilPwa || null)
      setError(/credenciais/i.test(err.message || '') ? `${companyLogin ? 'E-mail' : 'CNPJ, CPF'} ou senha incorretos. Confira e tente de novo.` : err.message || 'Erro ao entrar')
    } finally {
      setLoading(false)
    }
  }

  const entrou = async (data) => {
    try {
      const user = await validarEntradaPwa(data)
      login(user, data.token, data.refresh_token); navigate(from, { replace: true })
    } catch (err) { setPerfilCorreto(err.perfilPwa || null); setError(err.message || 'Não foi possível confirmar o perfil.'); setView('login') }
  }
  const abrirEsqueci = () => { setForgotDoc(form.cnpj); setForgotErr(''); setForgotMsg(''); setShowPassword(false); setView('forgot') }
  const voltar = () => { setView('login'); setForgotErr(''); setForgotMsg('') }

  return (
    <div className="min-h-screen bg-gray-100 lg:grid lg:grid-cols-[minmax(340px,5fr)_7fr] lg:bg-white">
      <header className="bg-[#121214] px-5 pb-20 text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:justify-center lg:px-12 lg:pb-10" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 1.5rem)' }}>
        <div className="mx-auto w-full max-w-md lg:mx-0">
          <div className="flex items-center gap-3">
            <img src={import.meta.env.BASE_URL + (identidadePwa ? 'icons/icon-192.png' : 'logo-icon.jpeg')} alt="" className="h-12 w-12 rounded-xl" />
            <div>
              <p className="font-giro text-[20px] font-semibold leading-tight tracking-[0.09em]">TURIVA</p>
              <p className="text-[13px] text-white/65">{identidadePwa?.titulo || 'Painel Operacional'}</p>
            </div>
          </div>
          <h1 className="mt-7 text-[28px] font-extrabold leading-tight lg:mt-10 lg:text-[38px]">Bom ter você aqui</h1>
          <p className="mt-1.5 text-[15px] leading-relaxed text-white/75 lg:hidden">{identidadePwa?.descricao || 'Reservas, caixa e a sua loja em um só lugar.'}</p>
          <ul className="mt-5 hidden space-y-3 text-[17px] text-white/75 lg:block">
            {(identidadePwa?.detalhes || ['Reservas e cotações do dia', 'Caixa, clientes e ordem de serviço', 'A sua loja com link próprio']).map((t) => (
              <li key={t} className="flex gap-2.5"><Check size={19} className="mt-1 shrink-0 text-brand" aria-hidden="true" />{t}</li>
            ))}
          </ul>
        </div>
      </header>

      <main className="mx-auto -mt-12 w-full max-w-md px-4 pb-10 lg:mt-0 lg:flex lg:min-h-screen lg:flex-col lg:justify-center">
        <div className="rounded-3xl bg-white p-5 shadow-sm sm:p-7 lg:shadow-none">
          {/[?&]pedido=/.test(from) && <p className="mb-4 flex items-start gap-2 rounded-xl bg-orange-50 p-3 text-[14px] font-semibold text-orange-900"><BellRing size={18} className="mt-0.5 shrink-0 text-brand" aria-hidden="true" />Entre para abrir o pedido que chegou no seu WhatsApp.</p>}
          {view === 'zap' ? <EntrarZap inicial={zap} onEntrou={entrou} onSenha={(msg) => { setError(msg); setView('login') }} onVoltar={() => { setError(''); setView('login') }} />
          : view === 'login' ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              <h2 className="text-[21px] font-extrabold text-gray-900">{companyLogin ? 'Entrar como empresa' : identidadePwa ? `Entrar no ${identidadePwa.nome}` : 'Entrar no painel'}</h2>
              {companyLogin ? (
                <label className={rotulo}>E-mail da empresa
                  <input type="email" autoComplete="username" value={companyEmail} onChange={(e) => setCompanyEmail(e.target.value)} required autoFocus className={campo} />
                </label>
              ) : (
                <label className={rotulo}>CNPJ ou CPF
                  <input value={form.cnpj} onChange={(e) => setForm({ ...form, cnpj: formatDoc(e.target.value) })} placeholder="O mesmo do cadastro" inputMode="numeric" autoComplete="username" required autoFocus className={campo} />
                </label>
              )}
              <div>
                <label htmlFor="senha" className={rotulo}>Senha</label>
                <div className="relative">
                  <input
                    id="senha"
                    type={showPassword ? 'text' : 'password'}
                    value={form.password}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    autoComplete="current-password"
                    autoCapitalize="none"
                    spellCheck={false}
                    className={campo + ' pr-12'}
                    required
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((visible) => !visible)}
                    className="absolute bottom-0 right-0 grid h-12 w-12 place-items-center rounded-r-xl text-gray-500 hover:text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  >
                    {showPassword ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
                  </button>
                </div>
                {companyLogin
                  ? <p className="mt-2 text-[13px] text-gray-500">Para trocar a senha, fale com o administrador.</p>
                  : <button type="button" onClick={abrirEsqueci} className="-mb-2 ml-auto flex h-11 items-center text-[14px] font-bold text-brand-600">Esqueci minha senha</button>}
              </div>
              <Erro>{error}</Erro>
              {perfilCorreto && <a href={enderecoPwa(perfilCorreto)} className="block rounded-xl border border-gray-300 p-3 text-center text-sm font-bold text-brand">Abrir {PERFIS_PWA[perfilCorreto]?.nome || 'Turiva Admin'}</a>}
              <button type="submit" className={botao} disabled={loading}>{loading ? <Espera>Entrando…</Espera> : 'Entrar'}</button>
              {!companyLogin && cad?.login_codigo && <button type="button" onClick={() => { setError(''); setView('zap') }} className="flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl border border-gray-300 text-[16px] font-bold text-gray-900"><MessageCircle size={19} className="text-[#1DA851]" aria-hidden="true" />Entrar com código no WhatsApp</button>}
              {!identidadePwa && AREA_EMPRESA && <button type="button" onClick={() => { setCompanyLogin(!companyLogin); setShowPassword(false); setError('') }} className="mx-auto block h-11 px-3 text-[14px] font-bold text-gray-700">{companyLogin ? 'Entrar como operador' : 'Entrar como empresa'}</button>}
            </form>
          ) : (
            <form onSubmit={handleForgot} className="space-y-4">
              <button type="button" onClick={voltar} className="-ml-1 -mt-1 inline-flex h-10 items-center gap-1.5 text-[14px] font-bold text-gray-700"><ArrowLeft size={18} aria-hidden="true" />Voltar para o login</button>
              <div>
                <h2 className="text-[21px] font-extrabold text-gray-900">Esqueci minha senha</h2>
                {!forgotMsg && <p className="mt-1.5 text-[15px] leading-relaxed text-gray-600">Informe o CNPJ ou CPF do cadastro. O link para criar outra senha chega no seu WhatsApp.</p>}
              </div>
              {forgotMsg ? (
                <p role="status" className="flex items-start gap-2.5 rounded-2xl bg-emerald-50 p-4 text-[15px] leading-relaxed text-emerald-900"><CheckCircle2 size={20} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />{forgotMsg}</p>
              ) : (
                <>
                  <label className={rotulo}>CNPJ ou CPF
                    <input value={forgotDoc} onChange={(e) => { setForgotErr(''); setForgotDoc(formatDoc(e.target.value)) }} placeholder="O mesmo do cadastro" inputMode="numeric" autoComplete="username" required autoFocus className={campo} />
                  </label>
                  <Erro>{forgotErr}</Erro>
                  <button type="submit" className={botao} disabled={forgotBusy}>{forgotBusy ? <Espera>Enviando…</Espera> : 'Receber link no WhatsApp'}</button>
                </>
              )}
            </form>
          )}
        </div>

        {view === 'login' && !companyLogin && (!PWA_PERFIL || PWA_PERFIL === 'agencia') && (
          <Link to="/cadastro" className="mt-4 flex min-h-[68px] items-center gap-3 rounded-2xl bg-white p-4 shadow-sm lg:mx-7 lg:border lg:border-gray-200 lg:shadow-none">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#121214] text-white" aria-hidden="true"><Store size={19} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-bold text-gray-900">Cadastrar minha agência</span>
              <span className={'block text-[13px] ' + (gratis ? 'font-semibold text-brand-600' : 'text-gray-600')}>{gratis ? `Ganhe ${emMeses(gratis)} grátis no plano Completo.` : 'Ainda não está na Turiva? Comece aqui.'}</span>
            </span>
            <ChevronRight size={20} className="shrink-0 text-gray-400" aria-hidden="true" />
          </Link>
        )}
        {identidadePwa && view === 'login' && !window.matchMedia('(display-mode: standalone)').matches && !window.navigator.standalone && <div className="mt-4 rounded-2xl border border-orange-200 bg-orange-50 p-4 text-sm text-orange-950 lg:mx-7"><p className="font-bold">Instale {identidadePwa.nome}</p><p className="mt-1 leading-relaxed">No iPhone, abra no Safari, toque em Compartilhar e Adicionar à Tela de Início. No Android, use o menu do navegador e Instalar aplicativo. Depois, abra pelo ícone e ative as notificações.</p></div>}
        {view === 'login' && !companyLogin && <div className="mt-5 rounded-2xl border border-gray-200 bg-white p-4 text-sm lg:mx-7">
          <p className="font-bold text-gray-900">{identidadePwa ? 'Usa outro perfil?' : 'Instale o aplicativo do seu perfil'}</p>
          <div className="mt-3 flex flex-wrap gap-2">{Object.entries(PERFIS_PWA).filter(([p]) => p !== PWA_PERFIL).map(([p, item]) => <a key={p} href={enderecoPwa(p)} className="rounded-xl bg-gray-100 px-3 py-2 font-semibold text-gray-700">{item.nome}</a>)}<a href={enderecoPwa('admin')} className="rounded-xl bg-gray-100 px-3 py-2 font-semibold text-gray-700">Turiva Admin</a></div>
        </div>}
      </main>
    </div>
  )
}
