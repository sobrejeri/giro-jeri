import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { AlertTriangle, ArrowLeft, Loader2, MessageCircle, Store } from 'lucide-react'
import { api } from '../lib/api'
import { formatDoc, mascaraFone } from '../lib/documento'
import { loginDoCliente } from '../lib/enderecoSite'
import CodigoZap, { useEspera } from './CodigoZap'

// Entrar no painel com o código do WhatsApp, sem senha. Quem chega do cadastro
// com um número já conhecido (`inicial`) cai direto na etapa do código. Número
// de cliente segue para o login de cliente. Número que ainda não foi confirmado (a
// agência ou o admin cadastrou) pede o CNPJ/CPF uma vez, depois do código.
export default function EntrarZap({ inicial = '', onEntrou, onSenha, onVoltar }) {
  const [phone, setPhone] = useState(() => mascaraFone(inicial.replace(/^\+55/, '')))
  const [envio, setEnvio] = useState(null)
  const [saindo, setSaindo] = useState(false)
  const [espera, setEspera] = useEspera()
  const pedir = useMutation({ mutationFn: () => api.whatsappPainel(phone), onSuccess: (r) => { setEnvio(r); setEspera(r.retry_after || 60) }, onError: (e) => {
    const { code, login_token, retry_after } = e.dados || {}
    if (login_token) { setEnvio(e.dados); return setEspera(retry_after) } // acabou de pedir: o código que chegou ainda vale
    if (code === 'conta_cliente') { setSaindo(true); return window.location.assign(loginDoCliente(phone)) }
    if (code === 'use_senha') onSenha(e.message)
  } })
  const [doc, setDoc] = useState('')
  const [falta, setFalta] = useState(null) // token que pede o documento
  const conferir = useMutation({ mutationFn: (code) => api.whatsappConferir({ login_token: envio.login_token, code }), onSuccess: (r) => (r.falta_documento ? setFalta(r.login_token) : onEntrou(r)) })
  const documento = useMutation({ mutationFn: () => api.whatsappDocumento({ login_token: falta, documento: doc }), onSuccess: onEntrou })
  const foi = useRef(false)
  useEffect(() => { if (inicial && !foi.current) { foi.current = true; pedir.mutate() } }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const v = (e) => { if (e.persisted) setSaindo(false) }; window.addEventListener('pageshow', v); return () => window.removeEventListener('pageshow', v) }, [])

  if (falta) return <form onSubmit={(e) => { e.preventDefault(); documento.mutate() }} className="space-y-4">
    <div><h2 className="text-[21px] font-extrabold leading-tight text-gray-900">Falta só confirmar que é você</h2><p className="mt-1.5 text-[15px] leading-relaxed text-gray-600">É a primeira vez deste WhatsApp no painel. Digite o CNPJ ou CPF do seu cadastro. Pedimos só desta vez.</p></div>
    <label className="block text-[14px] font-bold text-gray-800">CNPJ ou CPF
      <input inputMode="numeric" autoComplete="off" autoFocus value={doc} onChange={(e) => { setDoc(formatDoc(e.target.value)); documento.reset() }} placeholder="Só números" className="mt-1.5 block h-12 w-full rounded-xl border border-gray-300 bg-white px-3.5 text-[16px] font-medium text-gray-900 placeholder:font-normal placeholder:text-gray-400 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"/></label>
    {documento.isError && <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-[14px] font-semibold text-red-700"><AlertTriangle size={17} className="mt-0.5 shrink-0" aria-hidden="true"/>{documento.error.message}</p>}
    <button type="submit" disabled={documento.isPending || ![11, 14].includes(doc.replace(/\D/g, '').length)} className="flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-brand text-[16px] font-bold text-white disabled:opacity-50">{documento.isPending ? <><Loader2 size={19} className="animate-spin" aria-hidden="true"/>Entrando…</> : 'Entrar'}</button>
    <button type="button" onClick={() => { setFalta(null); setEnvio(null); setDoc(''); pedir.reset(); conferir.reset(); documento.reset() }} className="mx-auto block h-11 px-3 text-[14px] font-bold text-gray-700">Trocar número</button>
  </form>
  if (envio) return <>
    {inicial && <p role="status" className="mb-5 flex items-start gap-2.5 rounded-2xl bg-emerald-50 p-4 text-[15px] leading-snug text-emerald-900"><Store size={19} className="mt-0.5 shrink-0" aria-hidden="true"/>Este WhatsApp já tem uma agência na Turiva. Digite o código para entrar.</p>}
    <CodigoZap destino={phone} botao="Entrar" pedir={pedir} conferir={conferir} espera={espera} onTrocar={() => { setEnvio(null); pedir.reset(); conferir.reset() }}/>
    {inicial && <Link to="/cadastro" className="mx-auto mt-1 flex h-11 items-center justify-center text-[14px] font-bold text-gray-700">Cadastrar agência com outro WhatsApp</Link>}
  </>
  if (saindo || (inicial && pedir.isPending)) return <p role="status" className="flex min-h-[220px] flex-col items-center justify-center gap-3 text-[15px] font-semibold text-gray-700"><Loader2 size={30} className="animate-spin text-gray-400" aria-hidden="true"/>{saindo ? 'Abrindo o login de cliente…' : 'Enviando o código…'}</p>
  return <form onSubmit={(e) => { e.preventDefault(); pedir.mutate() }} className="space-y-4">
    <button type="button" onClick={onVoltar} className="-ml-1 -mt-1 inline-flex h-10 items-center gap-1.5 text-[14px] font-bold text-gray-700"><ArrowLeft size={18} aria-hidden="true"/>Entrar com senha</button>
    <div><h2 className="text-[21px] font-extrabold text-gray-900">Entrar com o WhatsApp</h2><p className="mt-1.5 text-[15px] leading-relaxed text-gray-600">Enviamos um código para o WhatsApp da agência ou do vendedor.</p></div>
    <label className="block text-[14px] font-bold text-gray-800">WhatsApp com DDD
      <input type="tel" inputMode="tel" autoComplete="tel-national" required autoFocus value={phone} onChange={(e) => { setPhone(mascaraFone(e.target.value)); pedir.reset() }} placeholder="(88) 99999-9999" className="mt-1.5 block h-12 w-full rounded-xl border border-gray-300 bg-white px-3.5 text-[16px] font-medium text-gray-900 placeholder:font-normal placeholder:text-gray-400 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"/></label>
    {pedir.isError && <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-[14px] font-semibold text-red-700"><AlertTriangle size={17} className="mt-0.5 shrink-0" aria-hidden="true"/>{pedir.error.message}</p>}
    <button type="submit" disabled={pedir.isPending || phone.replace(/\D/g, '').length < 10} className="flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-brand text-[16px] font-bold text-white disabled:opacity-50">{pedir.isPending ? <><Loader2 size={19} className="animate-spin" aria-hidden="true"/>Enviando…</> : <><MessageCircle size={19} aria-hidden="true"/>Receber código</>}</button>
  </form>
}
