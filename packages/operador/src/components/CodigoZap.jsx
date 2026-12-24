import { useEffect, useState } from 'react'
import { AlertTriangle, Loader2, Pencil } from 'lucide-react'

// Digitar o código que chegou no WhatsApp: no cadastro da agência e no login do
// painel. `pedir` e `conferir` são as mutações de quem usa.
export function useEspera() {
  const [espera, setEspera] = useState(0)
  useEffect(() => {
    if (espera <= 0) return undefined
    const t = setTimeout(() => setEspera((s) => s - 1), 1000)
    return () => clearTimeout(t)
  }, [espera])
  return [espera, setEspera]
}

export default function CodigoZap({ titulo = 'Digite o código', destino, botao = 'Confirmar', pedir, conferir, espera, onTrocar }) {
  const [code, setCode] = useState('')
  const mandar = (c) => { if (c.length === 6 && !conferir.isPending) conferir.mutate(c, { onError: () => setCode('') }) }
  const digitar = (v) => { const c = v.replace(/\D/g, '').slice(0, 6); setCode(c); mandar(c) }
  const erro = conferir.error?.message || (pedir.error?.dados?.login_token ? '' : pedir.error?.message)
  return <form onSubmit={(e) => { e.preventDefault(); mandar(code) }}>
    <h2 className="text-[21px] font-extrabold leading-tight text-gray-900">{titulo}</h2>
    <p className="mt-1.5 text-[15px] leading-relaxed text-gray-600">Enviamos para o WhatsApp <strong className="whitespace-nowrap text-gray-900">{destino}</strong>. Ele vale por 10 minutos.</p>
    <button type="button" onClick={onTrocar} className="mt-1 inline-flex h-9 items-center gap-1.5 text-[14px] font-bold text-brand-600"><Pencil size={14} aria-hidden="true"/>Trocar número</button>
    <label className="mt-3 block text-[14px] font-bold text-gray-800">Código de 6 números
      <input inputMode="numeric" autoComplete="one-time-code" autoFocus value={code} onChange={(e) => digitar(e.target.value)} placeholder="000000" aria-invalid={conferir.isError}
        className={'mt-1.5 block h-16 w-full rounded-xl border bg-white px-3.5 text-center text-[28px] font-bold tracking-[0.35em] text-gray-900 placeholder:font-normal placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-brand/30 ' + (conferir.isError ? 'border-red-400' : 'border-gray-300')}/></label>
    {erro && <p role="alert" className="mt-2 flex items-start gap-1.5 text-[14px] font-semibold text-red-600"><AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true"/>{erro}</p>}
    <button type="submit" disabled={code.length !== 6 || conferir.isPending} className="mt-5 flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-brand text-[16px] font-bold text-white disabled:opacity-50">{conferir.isPending ? <><Loader2 size={19} className="animate-spin" aria-hidden="true"/>Conferindo…</> : botao}</button>
    <button type="button" disabled={espera > 0 || pedir.isPending} onClick={() => { conferir.reset(); pedir.mutate(undefined, { onSuccess: () => setCode('') }) }} className="mx-auto mt-2 block h-11 px-3 text-[14px] font-bold text-gray-700 disabled:font-medium disabled:text-gray-500">{pedir.isPending ? 'Enviando…' : espera > 0 ? `Não chegou? Peça outro em ${espera}s` : 'Enviar outro código'}</button>
  </form>
}
