import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink, Loader2, LocateFixed, MapPin, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { api } from '../../lib/api'
import { EMBARQUE_VAZIO, MAX_EMBARQUES, linkDoMapa, mesmoLocal } from '../../../../api/src/lib/embarque.js'
import { interpretarCoordenadas } from '../../../../api/src/lib/coordenadasLocal.js'
import { Rotulo, campo } from '../pdv/comum'
import { Segmento } from './pecas'
import { googleSuggestions, getPlaceDetails } from '../../../../turista/src/lib/geoServices.js'

const comPrazo=(promise,ms=6000)=>new Promise(resolve=>{const t=setTimeout(()=>resolve(null),ms);Promise.resolve(promise).then(x=>{clearTimeout(t);resolve(x)},()=>{clearTimeout(t);resolve(null)})})

/* Nome, orientação e ponto no mapa de um local. */
export function Local({ valor, onChange, usados = [], cidadesDoServico = [], soLugar = false }) {
  const [busca, setBusca] = useState(''), [achados, setAchados] = useState(null)
  const [cidadeId,setCidadeId]=useState(''), [manual,setManual]=useState(false), [latitude,setLatitude]=useState(''), [longitude,setLongitude]=useState('')
  const [ocupado, setOcupado] = useState(false), [aviso, setAviso] = useState('')
  const vez = useRef(0)
  useEffect(()=>()=>{vez.current++},[])
  const { data: reg } = useQuery({ queryKey: ['minhas-regioes'], queryFn: () => api.getMyRegions(), enabled: !cidadesDoServico.length })
  const cidades=(cidadesDoServico.length?cidadesDoServico:(reg?.regioes||[]).filter(r=>(reg?.minhas||[]).includes(r.id))).filter(r=>r.center_latitude!=null&&r.center_longitude!=null)
  const cidade=cidades.find(r=>r.id===cidadeId)||cidades[0]
  const muda = (c) => onChange({ ...EMBARQUE_VAZIO, ...valor, ...c })
  const marcar = (lat, lon, nome) => { if(lat==null||lon==null||!Number.isFinite(Number(lat))||!Number.isFinite(Number(lon))||Math.abs(Number(lat))>90||Math.abs(Number(lon))>180){setAviso('Ponto sem coordenadas válidas.');return} vez.current++; setManual(false);  setBusca(''); setAchados(null); setAviso(''); setOcupado(false); muda({ lat, lon, ...(nome && !valor?.nome?.trim() ? { nome: nome.slice(0, 300) } : {}) }) }

  useEffect(() => {
    const q = busca.trim(), n = ++vez.current
    if (valor.lat!=null || q.length < 3 || interpretarCoordenadas(q)) { setAchados(null); setOcupado(false); return }
    setOcupado(true)
    const t = setTimeout(async () => {
      let lista=[];try { const r = await api.buscarLugares(q, cidade); lista=r?.predictions||[] }catch{}
      if(n!==vez.current)return
      if(!lista.length&&import.meta.env.VITE_GOOGLE_MAPS_KEY){const r=await comPrazo(googleSuggestions(q,{lat:Number(cidade?.center_latitude??-2.7976),lng:Number(cidade?.center_longitude??-40.5147)}));if(n!==vez.current)return;lista=(r||[]).map(p=>({id:p.place_id,label:p.main_text,sublabel:p.secondary_text,full:p.display_name,lat:p.lat,lon:p.lon,source:'google'}))}
      if(n===vez.current)setAchados(lista)
      if (n === vez.current) setOcupado(false)
    }, 450)
    return () => {clearTimeout(t);vez.current++}
  }, [busca, cidade?.id, valor?.lat]) // eslint-disable-line react-hooks/exhaustive-deps

  const escolher = async (p) => {
    const n=++vez.current;setAviso('');
    let { lat, lon } = p
    if (lat == null && p.source === 'google') {
      setOcupado(true)
      try { const r = await api.detalheDoLugar(p.id); lat = r?.details?.lat; lon = r?.details?.lon } catch {}
      if(n!==vez.current)return
      if((lat==null||lon==null)&&import.meta.env.VITE_GOOGLE_MAPS_KEY){const d=await comPrazo(getPlaceDetails(p.id));lat=d?.lat;lon=d?.lon}
      if(n!==vez.current)return
      setOcupado(false)
    }
    if (lat == null || lon == null) return setAviso('Esse lugar veio sem o ponto do mapa. Tente outro nome ou cole as coordenadas do Google Maps.')
    marcar(Number(lat), Number(lon), p.label)
  }
  const aqui = () => {
    const n=++vez.current; if (!navigator.geolocation) return setAviso('Este aparelho não informa a localização.')
    setOcupado(true); setAviso('')
    navigator.geolocation.getCurrentPosition((p) => {if(n===vez.current)marcar(Number(p.coords.latitude.toFixed(6)), Number(p.coords.longitude.toFixed(6)))},
      () => { if(n!==vez.current)return;setOcupado(false); setManual(true);setAviso('Localização do navegador indisponível. Você pode pesquisar pelo nome ou informar as coordenadas abaixo.') }, { enableHighAccuracy: true, timeout: 10000 })
  }
  const coord = interpretarCoordenadas(busca)

  return <div className="space-y-3">
      {usados.length > 0 && <div className="flex flex-wrap gap-2" aria-label="Locais já usados">{usados.map((u) => <button key={u.nome + u.lat} type="button" onClick={() => {vez.current++;setOcupado(false);setAchados(null);setAviso('');onChange({ ...EMBARQUE_VAZIO, ...u })}} className="max-w-full truncate rounded-full border border-gray-200 px-3 py-2 text-[13px] font-semibold text-gray-700">{u.nome}</button>)}</div>}
      <Rotulo t="Nome do local *"><input value={valor.nome || ''} onChange={(e) => muda({ nome: e.target.value })} maxLength={300} placeholder={soLugar ? 'Ex.: Garagem da agência, na entrada da vila' : 'Ex.: Portal da praia principal'} className={campo}/></Rotulo>
      {!soLugar && <Rotulo t="Orientação para o cliente (opcional)"><textarea value={valor.orientacao || ''} onChange={(e) => muda({ orientacao: e.target.value })} rows={2} maxLength={500} placeholder="Ex.: chegue 15 minutos antes e procure a equipe" className={campo}/></Rotulo>}
      {valor.lat != null ? <div className="flex items-center gap-3 rounded-xl bg-emerald-50 p-3">
        <MapPin size={18} className="shrink-0 text-emerald-700" aria-hidden="true"/><p className="min-w-0 flex-1 text-[13px] font-semibold text-emerald-800">Ponto marcado no mapa
          <a href={linkDoMapa(valor)} target="_blank" rel="noreferrer" className="mt-0.5 flex items-center gap-1 text-[13px] underline"><ExternalLink size={12} aria-hidden="true"/>Conferir no Google Maps</a></p>
        <button type="button" onClick={() => muda({ lat: null, lon: null })} className="h-10 shrink-0 px-2 text-[13px] font-bold text-gray-600 underline">Trocar</button>
      </div> : <div>
        <p className="text-[13px] font-semibold text-gray-600">Ponto no mapa (recomendado)</p>
        {cidades.length>1&&<label className="mt-2 block text-[12px] text-gray-600">Pesquisar perto de<select aria-label="Região de busca" value={cidade?.id||''} onChange={e=>{vez.current++;setAchados(null);setAviso('');setCidadeId(e.target.value)}} className={campo+' mt-1 bg-white'}>{cidades.map(r=><option key={r.id} value={r.id}>{r.name}{r.state?' · '+r.state:''}</option>)}</select></label>}
        <div className="mt-1 flex items-center gap-2 rounded-lg border border-gray-200 px-3"><Search size={16} className="shrink-0 text-gray-400" aria-hidden="true"/>
          <input value={busca} onChange={(e) => {vez.current++;setBusca(e.target.value);setAchados(null);setAviso('')}} aria-label="Buscar no mapa" placeholder="Buscar lugar ou colar coordenadas" className="h-11 min-w-0 flex-1 bg-transparent text-[15px] outline-none"/>{ocupado && <Loader2 size={16} className="animate-spin text-gray-400"/>}</div>
        {coord && (coord.invalid ? <p className="mt-1 text-[12px] font-semibold text-red-600">Coordenadas fora do mapa. Confira os números.</p>
          : <button type="button" onClick={() => marcar(coord.lat, coord.lon)} className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-3 text-left text-[14px] font-semibold text-gray-900">Usar {coord.lat}, {coord.lon}</button>)}
        {achados && <ul className="mt-1 max-h-56 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200">{achados.map((p) => <li key={p.id || p.full}><button type="button" onClick={() => escolher(p)} className="w-full px-3 py-2.5 text-left"><span className="block text-[14px] font-semibold text-gray-900">{p.label}</span><span className="block text-[12px] text-gray-500">{p.sublabel}</span>{p.source==='osm'&&<span className="block text-[11px] text-amber-700">Referência do local: confirme o ponto exato de embarque.</span>}</button></li>)}
          {!achados.length && <li className="px-3 py-3 text-[13px] text-gray-500">Nenhum resultado automático. Tente incluir cidade e estado ou marque o ponto por coordenadas.</li>}</ul>}
        <div className="flex flex-wrap items-center gap-x-4"><button type="button" onClick={aqui} disabled={ocupado} className="mt-1 inline-flex h-11 items-center gap-2 text-[14px] font-bold text-gray-900 disabled:opacity-50"><LocateFixed size={16} aria-hidden="true"/>Estou no local agora</button><button type="button" onClick={()=>setManual(v=>!v)} className="h-11 text-[13px] font-bold text-orange-600">Informar coordenadas</button>{busca.trim().length>=3&&<a className="text-[13px] font-semibold underline text-gray-700" href={'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(busca.trim()+(cidade?.name?' '+cidade.name:''))} target="_blank" rel="noreferrer">Abrir Google Maps</a>}</div>
        {manual&&<div className="grid grid-cols-2 gap-2 rounded-lg border border-gray-200 p-2"><label className="text-[12px] text-gray-600">Latitude<input aria-label="Latitude do embarque" value={latitude} onChange={e=>setLatitude(e.target.value)} placeholder="-2.854211" className={campo} inputMode="decimal"/></label><label className="text-[12px] text-gray-600">Longitude<input aria-label="Longitude do embarque" value={longitude} onChange={e=>setLongitude(e.target.value)} placeholder="-40.406617" className={campo} inputMode="decimal"/></label><button type="button" className="col-span-2 rounded-lg bg-gray-900 px-2 py-2 text-sm font-bold text-white" onClick={()=>{const c=interpretarCoordenadas(latitude+'; '+longitude);if(!c||c.invalid)setAviso('Informe uma latitude e uma longitude válidas.');else marcar(c.lat,c.lon)}}>Usar coordenadas</button><p className="col-span-2 text-[11px] text-gray-500">No Google Maps, clique no ponto exato desejado e copie suas coordenadas. Não é necessário permitir GPS.</p></div>}
        <p className="text-[12px] text-gray-500">Confirme o ponto exato antes de salvar. O cliente abrirá a rota no mapa e receberá a localização no WhatsApp.</p>
      </div>}
      {aviso && <p role="alert" className="text-[13px] font-semibold text-red-600">{aviso}</p>}
  </div>
}

/** De onde o passeio sai. locais: [{ nome, lat, lon, orientacao }]; vazio = o cliente informa
    no carrinho; mais de um = o cliente escolhe entre eles. varios: o banco já guarda mais de
    um. usados: locais que a agência já cadastrou em outros passeios. */
export default function CampoEmbarque({ locais, onChange, varios = false, usados = [], cidadesDoServico = [] }) {
  const definido = locais.length > 0, muitos = locais.length > 1
  const [guardado, setGuardado] = useState(definido ? locais : [EMBARQUE_VAZIO])
  const [aberto, setAberto] = useState(0) // com vários, só um fica aberto para editar
  const troca = (i, v) => onChange(locais.map((e, n) => (n === i ? v : e)))
  const livres = usados.filter((u) => !locais.some((e) => mesmoLocal(e.nome, u.nome)))
  return <div className="space-y-3">
    <Segmento rotulo="Local de embarque" valor={definido ? 'fixo' : 'cliente'} opcoes={[['fixo', 'Local definido'], ['cliente', 'O cliente informa']]}
      onChange={(k) => { if ((k === 'fixo') === definido) return; if (definido) setGuardado(locais); onChange(k === 'fixo' ? guardado : []) }}/>
    <p className="text-[12px] text-gray-500">{muitos ? `O cliente escolhe um destes ${locais.length} locais ao pedir. O preço é o mesmo em todos.` : definido ? 'O passeio sai sempre do mesmo lugar. O cliente vê onde ir e não pode trocar.' : 'O cliente informa a pousada ou o endereço no carrinho para concluir o pedido.'}</p>
    {locais.map((e, i) => !muitos ? <Local key={i} valor={e} onChange={(v) => troca(i, v)} usados={livres} cidadesDoServico={cidadesDoServico}/> : <div key={i} className="rounded-xl border border-gray-200">
      <div className="flex items-center gap-1 p-2 pl-3">
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-orange-50 text-[12px] font-bold text-brand">{i + 1}</span>
        <p className="ml-1.5 min-w-0 flex-1 break-words text-[14px] font-bold text-gray-900">{e.nome || 'Novo local'}{i !== aberto && <span className="block text-[12px] font-normal text-gray-500">{e.lat != null ? 'Com ponto no mapa' : 'Sem ponto no mapa'}</span>}</p>
        {i !== aberto && <button type="button" onClick={() => setAberto(i)} aria-label={`Editar ${e.nome || 'novo local'}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-gray-600"><Pencil size={16}/></button>}
        <button type="button" onClick={() => { onChange(locais.filter((_, n) => n !== i)); setAberto(-1) }} aria-label={`Tirar ${e.nome || 'novo local'}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-red-600"><Trash2 size={16}/></button>
      </div>
      {i === aberto && <div className="border-t border-gray-100 p-3"><Local valor={e} onChange={(v) => troca(i, v)} usados={livres} cidadesDoServico={cidadesDoServico}/></div>}
    </div>)}
    {varios && definido && locais.length < MAX_EMBARQUES && <button type="button" onClick={() => { onChange([...locais, EMBARQUE_VAZIO]); setAberto(locais.length) }}
      className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-gray-300 text-[14px] font-bold text-gray-900"><Plus size={16} aria-hidden="true"/>Adicionar outro local</button>}
  </div>
}
