import { useState } from 'react'
import { ExternalLink, MapPin, Pencil, Plus, Trash2, Users } from 'lucide-react'
import { LocationSearch, MapPreview } from '../LocationPicker'
import { EMBARQUE_VAZIO, MAX_EMBARQUES, linkDoMapa, mesmoLocal } from '../../../../api/src/lib/embarque.js'

const campo = 'mt-1 w-full rounded-lg border border-gray-600 bg-gray-900 px-3 py-2.5 text-base text-gray-100 sm:text-sm'

/* Nome, orientação e ponto no mapa de um local. */
function Local({ valor, onChange, sugestoes }) {
  const muda = (campos) => onChange({ ...EMBARQUE_VAZIO, ...valor, ...campos })
  return <div className="space-y-3">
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
  </div>
}

/* Locais de embarque do passeio. locais: [{ nome, lat, lon, orientacao }]; vazio = o cliente
   informa no carrinho; mais de um = o cliente escolhe entre eles. varios: o banco já guarda
   mais de um. sugestoes: locais já usados em outros passeios. orientacaoAtual: texto que já
   estava no cadastro sem um local. voo: avisa quando falta o local. */
export default function LocalEmbarque({ locais, onChange, varios = false, sugestoes = [], orientacaoAtual = '', voo = false }) {
  const definido = locais.length > 0, muitos = locais.length > 1
  const [guardado, setGuardado] = useState(definido ? locais : [{ ...EMBARQUE_VAZIO, orientacao: orientacaoAtual || '' }])
  const [aberto, setAberto] = useState(0)   // com vários, só um fica aberto para editar
  const escolher = (sim) => {
    if (sim === definido) return
    if (definido) setGuardado(locais)
    onChange(sim ? guardado : [])
  }
  const troca = (i, v) => onChange(locais.map((e, n) => (n === i ? v : e)))
  const tirar = (i) => { onChange(locais.filter((_, n) => n !== i)); setAberto(-1) }
  const livres = sugestoes.filter((s) => !locais.some((e) => mesmoLocal(e.nome, s.nome)))
  const opcao = (sim, Icone, titulo, dica) => (
    <button type="button" role="radio" aria-checked={definido === sim} onClick={() => escolher(sim)}
      className={`flex flex-1 items-start gap-2.5 rounded-xl border p-3 text-left ${definido === sim ? 'border-brand bg-brand/10' : 'border-gray-700 hover:border-gray-500'}`}>
      <Icone size={16} className={`mt-0.5 shrink-0 ${definido === sim ? 'text-brand' : 'text-gray-500'}`} aria-hidden="true" />
      <span><span className="block text-sm font-semibold text-gray-100">{titulo}</span><span className="mt-0.5 block text-xs text-gray-400">{dica}</span></span>
    </button>
  )
  return (
    <fieldset className="space-y-3 rounded-xl border border-gray-700 p-3">
      <legend className="px-1 text-sm font-semibold text-gray-200">Local de embarque</legend>
      <div role="radiogroup" aria-label="Local de embarque" className="flex flex-col gap-2 sm:flex-row">
        {opcao(true, MapPin, 'Local definido', varios ? 'Sai de um ou mais lugares que você cadastra aqui.' : 'O serviço sai sempre do mesmo lugar. O cliente vê onde ir.')}
        {opcao(false, Users, 'O cliente informa', 'Ele escreve a pousada ou o endereço no carrinho.')}
      </div>
      {voo && !definido && <p className="rounded-lg bg-amber-900/30 px-3 py-2 text-xs text-amber-200">Voo sem local definido: o cliente é obrigado a informar um endereço de saída no carrinho. Marque “Local definido” e informe o heliponto ou aeroporto.</p>}
      {muitos && <p className="text-xs text-gray-400">O cliente escolhe um destes {locais.length} locais ao pedir. O preço é o mesmo em todos.</p>}
      {locais.map((e, i) => (!muitos ? <Local key={i} valor={e} onChange={(v) => troca(i, v)} sugestoes={livres} /> : (
        <div key={i} className="rounded-xl border border-gray-700">
          <div className="flex items-center gap-1 p-2 pl-3">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand/20 text-xs font-bold text-brand">{i + 1}</span>
            <p className="ml-1.5 min-w-0 flex-1 break-words text-sm font-semibold text-gray-100">{e.nome || 'Novo local'}
              {i !== aberto && <span className="block text-xs font-normal text-gray-400">{e.lat != null ? 'Com ponto no mapa' : 'Sem ponto no mapa'}</span>}</p>
            {i !== aberto && <button type="button" onClick={() => setAberto(i)} aria-label={`Editar ${e.nome || 'novo local'}`} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-gray-300 hover:bg-gray-800"><Pencil size={15} /></button>}
            <button type="button" onClick={() => tirar(i)} aria-label={`Tirar ${e.nome || 'novo local'}`} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-red-400 hover:bg-gray-800"><Trash2 size={15} /></button>
          </div>
          {i === aberto && <div className="border-t border-gray-700 p-3"><Local valor={e} onChange={(v) => troca(i, v)} sugestoes={livres} /></div>}
        </div>
      )))}
      {varios && definido && locais.length < MAX_EMBARQUES && (
        <button type="button" onClick={() => { onChange([...locais, EMBARQUE_VAZIO]); setAberto(locais.length) }}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-gray-600 py-2.5 text-sm font-semibold text-gray-200 hover:border-brand"><Plus size={15} aria-hidden="true" /> Adicionar outro local</button>
      )}
    </fieldset>
  )
}
