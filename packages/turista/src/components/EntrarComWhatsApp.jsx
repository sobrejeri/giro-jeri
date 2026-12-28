import { useEffect, useRef, useState } from 'react'
import { Loader2, MessageCircle, ShieldCheck, Store } from 'lucide-react'
import PhoneInput from './PhoneInput'
import { api } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import { entrarNoPainel, loginDoPainel, painelAqui } from '../lib/chegadaLogin'
import { formatDoc } from '../../../operador/src/lib/documento.js'

/* ── Entrada só com WhatsApp ─────────────────────────────────────
   Nome + WhatsApp → código de 6 dígitos no WhatsApp → pronto, a pessoa já
   está dentro (conta criada na hora, ou a conta que já tinha com o número).
   Sem senha e sem e-mail. Usado:
     • no pedido de cotação (o cliente não precisa se cadastrar antes);
     • na tela de entrar, para voltar e acompanhar pedidos e reservas.
   Na tela de entrar, o número é reconhecido: agência e vendedor confirmam o
   código ali mesmo e vão direto para o painel, já dentro. */

const telefoneValido = (v) => String(v || '').replace(/\D/g, '').length >= 10

/** Campos de contato (nome + WhatsApp). Controlado pelo pai. */
export function CamposContato({ nome, telefone, onNome, onTelefone, compacto = false, pedeNome = true, focoNome = false }) {
  return (
    <div className={compacto ? 'space-y-2.5' : 'space-y-3'}>
      {pedeNome && <div>
        <label htmlFor="contato-nome" className="block text-[13px] font-semibold text-gray-700 mb-1.5">Seu nome</label>
        <input id="contato-nome" autoFocus={focoNome} value={nome} onChange={(e) => onNome(e.target.value)} autoComplete="name"
          placeholder="Como podemos te chamar?"
          className="w-full h-12 px-4 rounded-xl border border-gray-300 bg-white text-[15px] text-gray-900 placeholder-gray-400 focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15" />
      </div>}
      <div>
        <label className="block text-[13px] font-semibold text-gray-700 mb-1.5">Seu WhatsApp</label>
        <PhoneInput value={telefone} onChange={onTelefone} placeholder="(88) 99999-9999" />
      </div>
    </div>
  )
}

export const contatoCompleto = (nome, telefone) => String(nome || '').trim().length >= 2 && telefoneValido(telefone)

/** Pede o código. Devolve { login_token, destination, retry_after }. */
export async function pedirCodigo({ nome, telefone, ...entrada }) {
  try { return await api.whatsappStart({ full_name: String(nome || '').trim() || undefined, phone: telefone, ...entrada }) } catch (err) {
    // Pediu há menos de um minuto: o código que já chegou ainda vale.
    if (err?.payload?.login_token) return { ...err.payload, repetido: true }
    throw err
  }
}

/** Primeira vez de um número no painel: depois do código, o CNPJ ou CPF. */
function DocumentoDoPainel({ token, onEntrou, onTrocarNumero, onSerCliente }) {
  const [doc, setDoc] = useState(''), [ocupado, setOcupado] = useState(false), [erro, setErro] = useState('')
  const numeros = doc.replace(/\D/g, '').length, pronto = numeros === 11 || numeros === 14
  async function confirmar(e) {
    e.preventDefault()
    if (ocupado || !pronto) return
    setOcupado(true); setErro('')
    try { onEntrou(await api.whatsappDocumento({ login_token: token, documento: doc })) }
    catch (err) { setErro(err?.message || 'Não foi possível confirmar agora.'); setOcupado(false) }
  }
  return (
    <form onSubmit={confirmar} className="space-y-4">
      <div className="text-center">
        <div className="w-14 h-14 rounded-2xl bg-brand/10 flex items-center justify-center mx-auto mb-3"><Store size={26} className="text-brand" /></div>
        <h2 className="font-bold text-[19px] text-gray-900">Falta só confirmar que é você</h2>
        <p className="text-[14px] text-gray-600 mt-1.5 leading-relaxed">É a primeira vez deste WhatsApp no painel. Digite o CNPJ ou CPF do seu cadastro. Pedimos só desta vez.</p>
      </div>
      <div>
        <label htmlFor="doc-painel" className="block text-[13px] font-semibold text-gray-700 mb-1.5">CNPJ ou CPF</label>
        <input id="doc-painel" autoFocus inputMode="numeric" autoComplete="off" value={doc} onChange={(e) => { setDoc(formatDoc(e.target.value)); setErro('') }} placeholder="Só números"
          className="w-full h-12 px-4 rounded-xl border border-gray-300 bg-white text-[16px] text-gray-900 placeholder-gray-400 focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/15" />
      </div>
      {erro && <p role="alert" className="text-[13px] text-red-600 bg-red-50 border border-red-200 px-4 py-2.5 rounded-xl">{erro}</p>}
      <button type="submit" disabled={ocupado || !pronto}
        className="w-full h-12 bg-brand text-white rounded-xl font-bold text-[15px] active:scale-[0.98] transition-transform disabled:opacity-50 flex items-center justify-center gap-2">
        {ocupado && <Loader2 size={18} className="animate-spin" />}{ocupado ? 'Entrando…' : 'Entrar no painel'}
      </button>
      {onTrocarNumero && <button type="button" onClick={onTrocarNumero} className="mx-auto block h-11 px-3 text-[14px] font-semibold text-gray-600">Trocar número</button>}
      {onSerCliente && <button type="button" onClick={onSerCliente} className="h-12 w-full rounded-xl border border-gray-300 text-[15px] font-bold text-gray-900 active:bg-gray-50">Entrar na conta de cliente</button>}
    </form>
  )
}

/** Tela/folha do código. Ao confirmar, já faz o login e chama onEntrou(user). */
export function CodigoWhatsApp({ envio, nome, telefone, entrada, onEntrou, onTrocarNumero, onSerCliente, textoBotao = 'Confirmar' }) {
  const { login } = useAuth()
  const [atual, setAtual]       = useState(envio)
  const [codigo, setCodigo]     = useState('')
  const [ocupado, setOcupado]   = useState(false)
  const [msg, setMsg]           = useState(null)
  const [espera, setEspera]     = useState(Number(envio?.retry_after) || 60)
  const [documento, setDocumento] = useState(null) // token que pede o CNPJ/CPF
  const [abrindo, setAbrindo]   = useState(false)

  function irParaOPainel(r) {
    setAbrindo(true)
    // Sem espaço para guardar a sessão (navegação privada): entra pela tela do painel.
    try { entrarNoPainel(r) } catch { window.location.assign(loginDoPainel(telefone)) }
  }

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
      if (r?.falta_documento) return setDocumento(r.login_token)
      if (!r?.token || !r?.user) throw new Error('Não foi possível entrar agora. Tente de novo.')
      if (atual.painel) return irParaOPainel(r)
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
      const r = await pedirCodigo({ nome, telefone, ...entrada })
      setAtual(r); setCodigo('')
      setEspera(Number(r?.retry_after) || 60)
      setMsg({ tipo: 'ok', texto: r?.repetido ? 'O último código que enviamos ainda vale.' : 'Enviamos um código novo no seu WhatsApp.' })
    } catch (err) {
      if (err?.payload?.retry_after) setEspera(Number(err.payload.retry_after))
      setMsg({ tipo: 'erro', texto: err?.message || 'Não foi possível reenviar agora.' })
    } finally { setOcupado(false) }
  }

  if (abrindo) return <p role="status" className="flex min-h-[220px] flex-col items-center justify-center gap-3 text-[15px] font-semibold text-gray-700"><Loader2 size={30} className="animate-spin text-brand" />Abrindo o painel…</p>
  if (documento) return <DocumentoDoPainel token={documento} onEntrou={irParaOPainel} onTrocarNumero={onTrocarNumero} onSerCliente={atual.tambem_cliente ? onSerCliente : null} />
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

      {atual?.painel && <p role="status" className="mb-4 flex items-start gap-2.5 rounded-xl bg-[#121214] px-4 py-3 text-[14px] leading-relaxed text-white"><Store size={18} className="mt-0.5 shrink-0 text-brand" />Este WhatsApp é do painel de uma agência. Digite o código e você entra direto nele.</p>}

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
          {ocupado ? 'Confirmando…' : atual?.painel ? 'Entrar no painel' : textoBotao}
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
        {atual?.tambem_cliente && onSerCliente && <button type="button" onClick={onSerCliente} className="h-12 w-full rounded-xl border border-gray-300 text-[15px] font-bold text-gray-900 active:bg-gray-50">Entrar na conta de cliente</button>}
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

/** Fluxo completo para a tela de entrar: WhatsApp → código. O nome só aparece
    quando o número é novo. Com `telefoneInicial` (número já reconhecido como de
    cliente em outra tela), o código sai sozinho. */
export default function EntrarComWhatsApp({ onEntrou, onSenha, onAgencia, telefoneInicial = '', topo = null, textoBotao = 'Receber código no WhatsApp' }) {
  const [nome, setNome]         = useState('')
  const [telefone, setTelefone] = useState(telefoneInicial)
  const [envio, setEnvio]       = useState(null)
  const [ocupado, setOcupado]   = useState(!!telefoneInicial)
  const [erro, setErro]         = useState('')
  const [novo, setNovo]         = useState(false) // número sem conta: falta o nome
  const [entrada, setEntrada]   = useState(() => ({ entrada: painelAqui(), cliente: !!telefoneInicial }))

  async function mandar(como = entrada) {
    setOcupado(true); setErro(''); setEntrada(como)
    try { setEnvio(await pedirCodigo({ nome: novo ? nome : '', telefone, ...como })) }
    catch (err) {
      if (err?.payload?.code === 'sem_conta' && !novo) { setNovo(true); setOcupado(false); return }
      // Número de agência que não pode receber o código aqui: o painel explica.
      if (err?.payload?.code === 'conta_painel') { window.location.assign(loginDoPainel(telefone)); return }
      if (err?.payload?.code === 'use_senha' && onSenha) { onSenha(err.message); return }
      setErro(err?.message || 'Não foi possível enviar o código agora.')
    }
    setOcupado(false)
  }
  function enviar(e) {
    e.preventDefault()
    if (!ocupado && pronto) mandar()
  }
  const pronto = novo ? contatoCompleto(nome, telefone) : telefoneValido(telefone)
  useEffect(() => { onAgencia?.(!!envio?.painel) }, [envio]) // eslint-disable-line react-hooks/exhaustive-deps
  const foi = useRef(false)
  useEffect(() => { if (telefoneInicial && !foi.current) { foi.current = true; mandar() } }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const v = (e) => { if (e.persisted) setOcupado(false) }; window.addEventListener('pageshow', v); return () => window.removeEventListener('pageshow', v) }, [])

  if (envio) {
    return <CodigoWhatsApp key={envio.login_token} envio={envio} nome={nome} telefone={telefone} entrada={entrada} textoBotao="Entrar"
      onEntrou={onEntrou} onTrocarNumero={() => { setEnvio(null); setEntrada((e) => ({ ...e, cliente: false })) }} onSerCliente={() => { setEnvio(null); mandar({ ...entrada, cliente: true }) }} />
  }
  if (telefoneInicial && ocupado && !nome) return <p role="status" className="flex min-h-[180px] flex-col items-center justify-center gap-3 text-[14px] font-semibold text-gray-600"><Loader2 size={28} className="animate-spin text-gray-400" />Enviando o código…</p>
  return (
    <form onSubmit={enviar} className="space-y-4">
      {topo}
      {novo && <p role="status" className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-[14px] leading-relaxed text-green-800">Primeira vez por aqui? Diga seu nome e enviamos o código para criar a sua conta.</p>}
      <CamposContato pedeNome={novo} focoNome nome={nome} telefone={telefone} onNome={(v) => { setErro(''); setNome(v) }} onTelefone={(v) => { setErro(''); setNovo(false); setEntrada((e) => ({ ...e, cliente: false })); setTelefone(v) }} />
      {erro && <p role="alert" className="text-[13px] text-red-600 bg-red-50 border border-red-200 px-4 py-2.5 rounded-xl">{erro}</p>}
      <button type="submit" disabled={ocupado || !pronto}
        className="w-full h-12 bg-[#1DA851] text-white rounded-xl font-bold text-[15px] active:scale-[0.98] transition-transform disabled:opacity-50 flex items-center justify-center gap-2">
        {ocupado ? <Loader2 size={18} className="animate-spin" /> : <MessageCircle size={18} />}
        {ocupado ? 'Enviando…' : textoBotao}
      </button>
      <AvisoWhatsApp />
    </form>
  )
}
