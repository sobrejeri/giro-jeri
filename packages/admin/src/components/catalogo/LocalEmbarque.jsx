import { useState } from 'react'
import { ExternalLink, MapPin, Users } from 'lucide-react'
import { LocationSearch, MapPreview } from '../LocationPicker'
import { linkDoMapa } from '../../../../api/src/lib/embarque.js'

const campo = 'mt-1 w-full rounded-lg border border-gray-600 bg-gray-900 px-3 py-2.5 text-base text-gray-100 sm:text-sm'
const VAZIO = { nome: '', lat: null, lon: null, orientacao: '' }

/* Local de embarque do passeio. valor: { nome, lat, lon, orientacao } ou null (o cliente
   escolhe no carrinho). sugestoes: locais já usados em outros passeios. orientacaoAtual:
   texto que já estava no cadastro sem um local. voo: avisa quando falta o local. */
export default function LocalEmbarque({ valor, onChange, sugestoes = [], orientacaoAtual = '', voo = false }) {
  const [guardado, setGuardado] = useState(valor || { ...VAZIO, orientacao: orientacaoAtual || '' })
  const muda = (campos) => onChange({ ...VAZIO, ...valor, ...campos })
  const escolher = (definido) => {
    if (definido === !!valor) return
    if (valor) setGuardado(valor)
    onChange(definido ? guardado : null)
  }
  const opcao = (definido, Icone, titulo, dica) => (
    <button type="button" role="radio" aria-checked={!!valor === definido} onClick={() => escolher(definido)}
      className={`flex flex-1 items-start gap-2.5 rounded-xl border p-3 text-left ${!!valor === definido ? 'border-brand bg-brand/10' : 'border-gray-700 hover:border-gray-500'}`}>
      <Icone size={16} className={`mt-0.5 shrink-0 ${!!valor === definido ? 'text-brand' : 'text-gray-500'}`} aria-hidden="true" />
      <span><span className="block text-sm font-semibold text-gray-100">{titulo}</span><span className="mt-0.5 block text-xs text-gray-400">{dica}</span></span>
    </button>
  )
  return (
    <fieldset className="space-y-3 rounded-xl border border-gray-700 p-3">
      <legend className="px-1 text-sm font-semibold text-gray-200">Local de embarque</legend>
      <div role="radiogroup" aria-label="Local de embarque" className="flex flex-col gap-2 sm:flex-row">
        {opcao(true, MapPin, 'Local definido', 'O serviço sai sempre do mesmo lugar. O cliente vê onde ir.')}
        {opcao(false, Users, 'O cliente escolhe', 'Ele informa a pousada ou o endereço no carrinho.')}
      </div>
      {voo && !valor && <p className="rounded-lg bg-amber-900/30 px-3 py-2 text-xs text-amber-200">Voo sem local definido: o cliente é obrigado a informar um endereço de saída no carrinho. Marque “Local definido” e informe o heliponto ou aeroporto.</p>}
      {valor && <>
        {sugestoes.length > 0 && <div>
          <p className="text-xs text-gray-400">Já usados em outros passeios</p>
          <div className="mt-1.5 flex flex-wrap gap-2">{sugestoes.map((s) => (
            <button key={s.nome + s.lat} type="button" onClick={() => muda(s)} className="max-w-full truncate rounded-full border border-gray-600 px-3 py-1.5 text-xs font-semibold text-gray-200 hover:border-brand">{s.nome}</button>
          ))}</div>
        </div>}
        <label className="block text-xs font-medium text-gray-400">Nome do local *
          <input className={campo} required minLength={2} maxLength={300} value={valor.nome || ''} onChange={(e) => muda({ nome: e.target.value })} placeholder="Ex.: Heliponto de Jericoacoara" /></label>
        <label className="block text-xs font-medium text-gray-400">Orientação para o cliente (opcional)
          <textarea className={campo} rows={2} maxLength={500} value={valor.orientacao || ''} onChange={(e) => muda({ orientacao: e.target.value })} placeholder="Ex.: chegue 30 minutos antes, com documento com foto" /></label>
        <LocationSearch onSelect={(r) => muda({ lat: r.lat, lon: r.lon, ...(valor.nome?.trim() ? {} : { nome: r.name || (r.source === 'manual' ? '' : String(r.display_name || '').split(',')[0]) }) })} />
        {valor.lat != null && valor.lon != null ? <>
          <MapPreview lat={Number(valor.lat)} lon={Number(valor.lon)} heightClass="h-[180px]" onPick={(p) => muda({ lat: p.lat, lon: p.lon })} />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold">
            <a href={linkDoMapa(valor)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand"><ExternalLink size={12} aria-hidden="true" /> Conferir no Google Maps</a>
            <button type="button" onClick={() => muda({ lat: null, lon: null })} className="text-gray-400 underline">Tirar do mapa</button>
          </div>
        </> : <p className="text-xs text-gray-400">Marque o ponto no mapa para o cliente abrir a rota e receber a localização no WhatsApp. Sem o ponto, ele vê só o nome e a orientação.</p>}
      </>}
    </fieldset>
  )
}
