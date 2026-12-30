import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Check, Eye, EyeOff, Loader2, LockKeyhole } from 'lucide-react'
import { api, validarEntradaPwa } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'

// Link recebido no WhatsApp: a agência cria (ou troca) a senha e já entra.
const campo = 'mt-1.5 block h-12 w-full rounded-xl border border-gray-300 bg-white pl-3.5 pr-12 text-[16px] text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand/30'
const botao = 'flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-brand text-[16px] font-bold text-white disabled:opacity-50'
const validade = (s) => (s >= 2 * 86400 ? `Este link vale por mais ${Math.round(s / 86400)} dias.` : s >= 7200 ? `Este link vale por mais ${Math.floor(s / 3600)} horas.` : `Este link vale por mais ${Math.max(1, Math.ceil(s / 60))} minutos.`)

export default function CriarSenha() {
  const token = useSearchParams()[0].get('token') || ''
  const navigate = useNavigate(), { login } = useAuth()
  const [senha, setSenha] = useState(''), [repete, setRepete] = useState(''), [ver, setVer] = useState(false)
  const info = useQuery({ queryKey: ['reset-info', token], queryFn: () => api.resetInfo(token), enabled: !!token, retry: (n, e) => !(e.status >= 400 && e.status < 500) && n < 2, refetchOnWindowFocus: false })
  const criar = useMutation({ mutationFn: async () => {
    const r = await api.resetPassword({ token, new_password: senha })
    // Primeiro acesso vai direto montar a loja.
    // A senha já valeu. Se a entrada automática falhar, é só entrar pela tela de login.
    try { const d = r.entrar_com && await api.login({ cnpj: r.entrar_com, password: senha }); if (d?.user) { const u = await validarEntradaPwa(d); login(u, d.token, d.refresh_token); return r.primeiro_acesso && u.user_type === 'operator' ? '/loja' : '/' } } catch { /* segue para o login */ }
    return '/login'
  }, onSuccess: (destino) => navigate(destino, { replace: true }) })
  const vencido = !token || info.data?.usado || info.data?.expires_in === 0 || (info.error?.status >= 400 && info.error.status < 500) || [400, 410].includes(criar.error?.status)
  const tamanho = senha.length >= 8, iguais = !!senha && senha === repete
  const Regra = ({ ok, children }) => <li className={'flex items-center gap-2 text-[14px] ' + (ok ? 'font-semibold text-emerald-700' : 'text-gray-500')}><span aria-hidden="true" className={'grid h-5 w-5 place-items-center rounded-full ' + (ok ? 'bg-emerald-600 text-white' : 'bg-gray-200')}>{ok && <Check size={13} strokeWidth={3.5}/>}</span>{children}</li>

  return <div className="min-h-screen bg-gray-100"><header className="bg-[#121214] px-5 pb-20 text-white" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 1.25rem)' }}>
    <div className="mx-auto flex max-w-md items-center gap-3"><img src={import.meta.env.BASE_URL + 'logo-icon.jpeg'} alt="" className="h-11 w-11 rounded-xl"/><p className="font-giro text-[19px] font-semibold tracking-[0.09em]">TURIVA</p></div></header>
    <main className="mx-auto -mt-14 w-full max-w-md px-4 pb-12"><div className="rounded-3xl bg-white p-5 shadow-sm sm:p-7">
      {info.isLoading ? <div className="grid h-52 place-items-center text-gray-400"><Loader2 size={30} className="animate-spin" aria-label="Carregando"/></div>
        : vencido ? <div className="text-center"><LockKeyhole size={44} className="mx-auto text-gray-400" aria-hidden="true"/><h1 className="mt-3 text-[21px] font-extrabold text-gray-900">Este link não vale mais</h1>
          <p className="mt-2 text-[15px] leading-relaxed text-gray-600">Ele já foi usado ou venceu. Se você já criou a senha, é só entrar. Se não, peça outro link em “Esqueci minha senha”.</p><Link to="/login" className={botao + ' mt-6'}>Ir para a entrada</Link></div>
        : <form onSubmit={(e) => { e.preventDefault(); if (tamanho && iguais) criar.mutate() }}>
          <h1 className="text-[22px] font-extrabold leading-tight text-gray-900">Crie a sua senha</h1>
          <p className="mt-1.5 text-[15px] text-gray-600">{info.data?.name ? <>Para entrar no painel da <strong className="text-gray-900">{info.data.name}</strong>.</> : 'Para entrar no painel.'}</p>
          <label className="mt-5 block text-[14px] font-bold text-gray-800">Nova senha<span className="relative block"><input type={ver ? 'text' : 'password'} autoComplete="new-password" autoCapitalize="none" spellCheck={false} maxLength={72} autoFocus value={senha} onChange={(e) => setSenha(e.target.value)} className={campo}/>
            <button type="button" onClick={() => setVer(!ver)} aria-label={ver ? 'Ocultar senha' : 'Mostrar senha'} aria-pressed={ver} className="absolute bottom-0 right-0 grid h-12 w-12 place-items-center text-gray-500">{ver ? <EyeOff size={20}/> : <Eye size={20}/>}</button></span></label>
          <label className="mt-4 block text-[14px] font-bold text-gray-800">Repita a senha<input type={ver ? 'text' : 'password'} autoComplete="new-password" autoCapitalize="none" spellCheck={false} maxLength={72} value={repete} onChange={(e) => setRepete(e.target.value)} className={campo}/></label>
          <ul className="mt-4 space-y-1.5"><Regra ok={tamanho}>Pelo menos 8 caracteres</Regra><Regra ok={iguais}>As duas senhas iguais</Regra></ul>
          {(criar.isError || info.isError) && <p role="alert" className="mt-4 text-[14px] font-semibold text-red-600">{(criar.error || info.error).message}</p>}
          <button type="submit" disabled={!tamanho || !iguais || criar.isPending} className={botao + ' mt-5'}>{criar.isPending ? <><Loader2 size={19} className="animate-spin" aria-hidden="true"/>Entrando…</> : 'Criar senha e entrar'}</button>
          {info.data?.expires_in > 0 && <p className="mt-3 text-center text-[13px] text-gray-500">{validade(info.data.expires_in)}</p>}
        </form>}
    </div></main></div>
}
