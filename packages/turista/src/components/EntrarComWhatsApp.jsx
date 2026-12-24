import { useEffect, useRef, useState } from 'react'
import { Loader2, MessageCircle, ShieldCheck } from 'lucide-react'
import PhoneInput from './PhoneInput'
import { api } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import { loginDoPainel } from '../lib/chegadaLogin'

/* ── Entrada só com WhatsApp ─────────────────────────────────────
   Nome + WhatsApp → código de 6 dígitos no WhatsApp → pronto, a pessoa já
   está dentro (conta criada na hora, ou a conta que já tinha com o número).
   Sem senha e sem e-mail. Usado:
     • no pedido de cotação (o cliente não precisa se cadastrar antes);
     • na tela de entrar, para voltar e acompanhar pedidos e reservas. */

const telefoneValido = (v) => String(v || '').replace(/\D/g, '').length >= 10

/** Campos de contato (nome + WhatsApp). Controlado pelo pai. */
export function CamposContato({ nome, telefone, onNome, onTelefone, compacto = false }) {
  return (
    <div className={compacto ? 'space-y-2.5' : 'space-y-3'}>
      <div>
        <label htmlFor="contato-nome" className="block text-[13px] font-semibold text-gray-700 mb-1.5">Seu nome</label>
        <input id="contato-nome" value={nome} onChange={(e) => onNome(e.target.value)} autoComplete="name"
          placeholder="Como podemos te chamar?"
          className="w-full h-12 px-4 rounded-xl border border-gray-300 bg-white text-[15px] text-gray-900 placeholder-gray-400 focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15" />
      </div>
      <div>
        <label className="block text-[13px] font-semibold text-gray-700 mb-1.5">Seu WhatsApp</label>
        <PhoneInput value={telefone} onChange={onTelefone} placeholder="(88) 99999-9999" />
      </div>
    </div>
  )
}

export const contatoCompleto = (nome, telefone) => String(nome || '').trim().length >= 2 && telefoneValido(telefone)

/** Pede o código. Devolve { login_token, destination, retry_after }. */
export async function pedirCodigo({ nome, telefone }) {
  try { return await api.whatsappStart({ full_name: String(nome || '').trim() || undefined, phone: telefone }) } catch (err) {
    // Pediu há menos de um minuto: o código que já chegou ainda vale.
    if (err?.payload?.login_token) return { ...err.payload, repetido: true }
    throw err
  }
}

/** Tela/folha do código. Ao confirmar, já faz o login e chama onEntrou(user). */
export function CodigoWhatsApp({ envio, nome, telefone, onEntrou, onTrocarNumero, textoBotao = 'Confirmar' }) {
  const { login } = useAuth()
  const [atual, setAtual]       = useState(envio)
  const [codigo, setCodigo]     = useState('')
  const [ocupado, setOcupado]   = useState(false)
  const [msg, setMsg]           = useState(null)
  const [espera, setEspera]     = useState(Number(envio?.retry_after) || 60)

  useEffect(() => {
    if (espera <= 0) return undefined
    const id = setInterval(() => setEspera((s) => Math.max(0, s - 1)), 1000)
    return () => clearInterval(id)
  }, [espera > 0]) // eslint-disable-line react-hooks/exhaustive-deps

  async function confirmar(e) {
    e?.preventDefault?.()
    if (ocupado || codigo.length !== 6) return
    setOcupado(true); setMsg(null)
    try {
      const r = await api.whatsappVerify({ login_token: atual.login_token, code: codigo })
      if (!r?.token || !r?.user) throw new Error('Não foi possível entrar agora. Tente de novo.')
      login(r.user, r.token, r.refresh_token)
      await onEntrou?.(r.user, r)
    } catch (err) {
      setMsg({ tipo: 'erro', texto: err?.message || 'Código incorreto.' })
      if (err?.status === 410) setCodigo('')
    } finally { setOcupado(false) }
  }

  async function reenviar() {
    if (ocupado || espera > 0) return
    setOcupado(true); setMsg(null)
    try {
      const r = await pedirCodigo({ nome, telefone })
      setAtual(r); setCodigo('')
      setEspera(Number(r?.retry_after) || 60)
      setMsg({ tipo: 'ok', texto: r?.repetido ? 'O último código que enviamos ainda vale.' : 'Enviamos um código novo no seu WhatsApp.' })
    } catch (err) {
      if (err?.payload?.retry_after) setEspera(Number(err.payload.retry_after))
      setMsg({ tipo: 'erro', texto: err?.message || 'Não foi possível reenviar agora.' })
    } finally { setOcupado(false) }
  }

  return (
    <div>
      <div className="text-center mb-5">
        <div className="w-14 h-14 rounded-2xl bg-[#25D366]/10 flex items-center justify-center mx-auto mb-3">
          <MessageCircle size={26} className="text-[#1DA851]" />
        </div>
        <h2 className="font-bold text-[19px] text-gray-900">Confirme seu WhatsApp</h2>
        <p className="text-[13px] text-gray-500 mt-1.5 leading-relaxed">
          Enviamos um código de 6 números para <b className="text-gray-700">{atual?.destination || 'seu WhatsApp'}</b>.
        </p>
      </div>

      {msg && (
        <p role={msg.tipo === 'erro' ? 'alert' : 'status'} className={`text-[13px] px-4 py-2.5 rounded-xl mb-4 border ${
          msg.tipo === 'ok' ? 'text-green-700 bg-green-50 border-green-200' : 'text-red-600 bg-red-50 border-red-200'
        }`}>{msg.texto}</p>
      )}

      <form onSubmit={confirmar} className="space-y-4">
        <input autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} aria-label="Código do WhatsApp"
          value={codigo}
          onChange={(e) => { setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6)); setMsg(null) }}
          placeholder="••••••"
          className="w-full h-14 text-center text-[26px] font-bold tracking-[0.5em] bg-white border border-gray-200 rounded-2xl outline-none focus:border-brand" />
        <button type="submit" disabled={ocupado || codigo.length !== 6}
          className="w-full h-12 bg-brand text-white rounded-xl font-bold text-[15px] active:scale-[0.98] transition-transform disabled:opacity-50 shadow-sm shadow-brand/30 flex items-center justify-center gap-2">
          {ocupado ? <Loader2 size={18} className="animate-spin" /> : null}
          {ocupado ? 'Confirmando…' : textoBotao}
        </button>
      </form>

      <div className="text-center mt-4 space-y-2">
        <button type="button" onClick={reenviar} disabled={ocupado || espera > 0}
          className="text-[13px] font-semibold text-brand disabled:text-gray-400">
          {espera > 0 ? `Reenviar código em ${espera}s` : 'Reenviar código'}
        </button>
        {onTrocarNumero && (
          <p><button type="button" onClick={onTrocarNumero} className="text-[12px] text-gray-400 underline">Trocar número</button></p>
        )}
      </div>
    </div>
  )
}

/** Aviso curto de privacidade/consentimento abaixo do campo. */
export function AvisoWhatsApp({ className = '' }) {
  return (
    <p className={`text-[11px] text-gray-400 leading-relaxed flex gap-1.5 ${className}`}>
      <ShieldCheck size={13} className="shrink-0 mt-px text-gray-300" />
      <span>Sem cadastro e sem senha: confirmamos seu número com um código. Ao continuar, você aceita receber mensagens sobre seus pedidos no WhatsApp.</span>
    </p>
  )
}

/** Fluxo completo (nome + WhatsApp → código). Para a tela de entrar.
    Com `telefoneInicial` (número já reconhecido), o código sai sozinho. */
export default function EntrarComWhatsApp({ onEntrou, onSenha, telefoneInicial = '', textoBotao = 'Receber código no WhatsApp' }) {
  const [nome, setNome]         = useState('')
  const [telefone, setTelefone] = useState(telefoneInicial)
  const [envio, setEnvio]       = useState(null)
  const [ocupado, setOcupado]   = useState(!!telefoneInicial)
  const [erro, setErro]         = useState('')

  async function mandar() {
    setOcupado(true); setErro('')
    try { setEnvio(await pedirCodigo({ nome, telefone })) }
    catch (err) {
      // Número de agência: o login dela é no painel, já com o código a caminho.
      if (err?.payload?.code === 'conta_painel') { window.location.assign(loginDoPainel(telefone)); return }
      if (err?.payload?.code === 'use_senha' && onSenha) { onSenha(err.message); return }
      setErro(err?.message || 'Não foi possível enviar o código agora.')
    }
    setOcupado(false)
  }
  function enviar(e) {
    e.preventDefault()
    if (!ocupado && contatoCompleto(nome, telefone)) mandar()
  }
  const foi = useRef(false)
  useEffect(() => { if (telefoneInicial && !foi.current) { foi.current = true; mandar() } }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const v = (e) => { if (e.persisted) setOcupado(false) }; window.addEventListener('pageshow', v); return () => window.removeEventListener('pageshow', v) }, [])

  if (envio) {
    return <CodigoWhatsApp envio={envio} nome={nome} telefone={telefone} textoBotao="Entrar"
      onEntrou={onEntrou} onTrocarNumero={() => setEnvio(null)} />
  }
  if (telefoneInicial && ocupado && !nome) return <p role="status" className="flex min-h-[180px] flex-col items-center justify-center gap-3 text-[14px] font-semibold text-gray-600"><Loader2 size={28} className="animate-spin text-gray-400" />Enviando o código…</p>
  return (
    <form onSubmit={enviar} className="space-y-4">
      <CamposContato nome={nome} telefone={telefone} onNome={(v) => { setErro(''); setNome(v) }} onTelefone={(v) => { setErro(''); setTelefone(v) }} />
      {erro && <p role="alert" className="text-[13px] text-red-600 bg-red-50 border border-red-200 px-4 py-2.5 rounded-xl">{erro}</p>}
      <button type="submit" disabled={ocupado || !contatoCompleto(nome, telefone)}
        className="w-full h-12 bg-[#1DA851] text-white rounded-xl font-bold text-[15px] active:scale-[0.98] transition-transform disabled:opacity-50 flex items-center justify-center gap-2">
        {ocupado ? <Loader2 size={18} className="animate-spin" /> : <MessageCircle size={18} />}
        {ocupado ? 'Enviando…' : textoBotao}
      </button>
      <AvisoWhatsApp />
    </form>
  )
}
