import { useState, useEffect, useRef, useCallback } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Pencil, Globe, Search, X, Loader, MapPin, CircleDot } from 'lucide-react'
import { api } from '../lib/api'
import { PageSpinner } from '../components/ui/Spinner'
import Button from '../components/ui/Button'
import Modal from '../components/ui/Modal'
import Input from '../components/ui/Input'
import Card, { CardBody } from '../components/ui/Card'
import Badge from '../components/ui/Badge'
import { LocationSearch, MapPreview } from '../components/LocationPicker'

const EMPTY = {
  name: '', slug: '', timezone: 'America/Fortaleza', currency: 'BRL',
  is_active: true,
  center_latitude: '', center_longitude: '', service_radius_km: 100,
}

const ESTADOS=['Acre','Alagoas','Amapá','Amazonas','Bahia','Ceará','Distrito Federal','Espírito Santo','Goiás','Maranhão','Mato Grosso','Mato Grosso do Sul','Minas Gerais','Pará','Paraíba','Paraná','Pernambuco','Piauí','Rio de Janeiro','Rio Grande do Norte','Rio Grande do Sul','Rondônia','Roraima','Santa Catarina','São Paulo','Sergipe','Tocantins']

function slugify(s) {
  return s.toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

export default function Regioes() {
  const [modal, setModal] = useState(null)
  const [busca,setBusca]=useState(''), [estadoFiltro,setEstadoFiltro]=useState(''), [pagina,setPagina]=useState(1)
  const [form, setForm]   = useState(EMPTY)
  const [localAviso,setLocalAviso]=useState('')
  const [buscaPendente,setBuscaPendente]=useState(false)
  const [slugManual,setSlugManual]=useState(false)
  const [regiaoExistente,setRegiaoExistente]=useState(false)
  const [erroSalvar,setErroSalvar]=useState('')
  const qc = useQueryClient()

  const { data: regions = [], isLoading } = useQuery({
    queryKey: ['regions','admin-list'],
    queryFn:  () => api.getAllRegions(),
  })

  const saveMut = useMutation({
    mutationFn: (body) =>
      modal?.isNew ? api.createRegion(body) : api.updateRegion(modal.id, body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['regions'] }); setModal(null) },
    onError: (err) => setErroSalvar(err.message||'Não foi possível salvar a região.'),
  })

  function reiniciarBusca(){setLocalAviso('');setBuscaPendente(false);setSlugManual(false);setRegiaoExistente(false);setErroSalvar('')}
  function openNew()   { reiniciarBusca(); setForm(EMPTY); setModal({ isNew: true }) }
  function openEdit(r) {
    reiniciarBusca()
    setForm({
      name: r.name, slug: r.slug, city:r.city??null,state:r.state??null,
      timezone: r.timezone || 'America/Fortaleza', currency: r.currency || 'BRL',
      is_active: r.is_active,
      center_latitude:   r.center_latitude  ?? '',
      center_longitude:  r.center_longitude ?? '',
      service_radius_km: r.service_radius_km ?? 100,
    })
    setModal(r)
  }

  function handleLocationPick(result) {
    const lat=Number(result.lat),lon=Number(result.lon)
    if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return
    const existente=modal?.isNew && result.source==='regiao'
    setRegiaoExistente(Boolean(existente))
    setLocalAviso(existente?'Esse ponto é de uma região já cadastrada. Para uma nova localidade, escolha outro ponto no mapa ou informe suas coordenadas.':'')
    setBuscaPendente(false);setErroSalvar('')
    setForm(f=>{
      const manual=result.source==='manual'
      const local=result.name || (!manual?result.display_name?.split(',')[0]?.trim():'')
      const nome=modal?.isNew&&!manual?local:(f.name||local||'')
      const slug=slugManual?f.slug:modal?.isNew
        ? existente?(regions.find(r=>r.id===result.region_id)?.slug||slugify(nome))
          :result.source==='municipios'&&result.uf?slugify(nome)+'-'+result.uf.toLowerCase():slugify(nome)
        :f.slug
      return {...f,center_latitude:lat,center_longitude:lon,name:nome,slug,
        ...(modal?.isNew?{ibge_code:result.source==='municipios'?result.code:null}:{}),
        // A escolha manual não herda município/estado de um resultado antigo.
        ...(modal?.isNew?{city:result.city||null,state:result.state||null}:
          {...(result.city?{city:result.city}:{}),...(result.state?{state:result.state}:{})}),
        ...(result.timezone?{timezone:result.timezone}:{})}
    })
  }
  function invalidarBusca(){
    setBuscaPendente(true);setRegiaoExistente(false);setLocalAviso('');setErroSalvar('')
    setForm(f=>({...f,center_latitude:'',center_longitude:'',...(modal?.isNew?{city:null,state:null,ibge_code:null}:{})}))
  }
  function mudarNome(name){
    setErroSalvar('')
    setForm(f=>({...f,name,...(modal?.isNew?{ibge_code:null,...(!slugManual?{slug:slugify(name)}:{})}:{})}))
  }
  function mudarSlug(slug){setSlugManual(true);setErroSalvar('');setForm(f=>({...f,slug}))}
  const duplicado=regions.some(r=>r.id!==modal?.id && r.slug===slugify(form.slug))
  function handleSubmit(e) {
    e.preventDefault()
    if(buscaPendente||regiaoExistente||duplicado||(!slugify(form.slug))||(!hasCoords&&modal?.isNew)){setErroSalvar('Escolha e confirme uma localização válida e um slug exclusivo.');return}
    setErroSalvar('')
    const body = {
      ...form,
      slug: slugify(form.slug),
      center_latitude:   form.center_latitude  !== '' ? Number(form.center_latitude)  : null,
      center_longitude:  form.center_longitude !== '' ? Number(form.center_longitude) : null,
      service_radius_km: Number(form.service_radius_km),
    }
    saveMut.mutate(body)
  }

  const lat = parseFloat(form.center_latitude)
  const lon = parseFloat(form.center_longitude)
  const hasCoords = Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat)<=90 && Math.abs(lon)<=180

  const termos=slugify(busca).split('-').filter(Boolean)
  const filtradas=regions.filter(r=>(!estadoFiltro||r.state===estadoFiltro)&&termos.every(t=>slugify([r.name,r.city,r.state,r.slug].filter(Boolean).join(' ')).includes(t))).sort((a,b)=>(Number(a.catalog_only===true)-Number(b.catalog_only===true))||String(a.name).localeCompare(String(b.name),'pt-BR'))
  const porPagina=60, maxPagina=Math.max(1,Math.ceil(filtradas.length/porPagina)), atual=Math.min(pagina,maxPagina)
  const exibidas=filtradas.slice((atual-1)*porPagina,atual*porPagina)
  if (isLoading) return <PageSpinner />

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-400">{filtradas.length.toLocaleString('pt-BR')} de {regions.length.toLocaleString('pt-BR')} regiões</p>
        <Button onClick={openNew}><Plus size={16} /> Nova Região</Button>
      </div>

      <p className="text-xs text-gray-500">Municípios: IBGE · Praias e localidades: <a className="underline" href="https://www.geonames.org/" target="_blank" rel="noreferrer">GeoNames</a> (CC BY 4.0). Regiões com agenda em outro fuso ficam disponíveis para consulta.</p>
      <div className="grid sm:grid-cols-[1fr_240px] gap-2"><Input label="Buscar cidade, município ou praia" value={busca} onChange={e=>{setBusca(e.target.value);setPagina(1)}} placeholder="Ex.: Barra Grande, Piauí"/><label className="space-y-1 text-xs font-medium text-gray-400">Estado<select aria-label="Filtrar por estado" value={estadoFiltro} onChange={e=>{setEstadoFiltro(e.target.value);setPagina(1)}} className="w-full rounded-lg bg-gray-900 border border-gray-700 px-3 py-2 text-sm text-gray-200"><option value="">Todos os estados</option>{ESTADOS.map(uf=><option key={uf} value={uf}>{uf}</option>)}</select></label></div>
      {filtradas.length === 0 ? (
        <Card>
          <CardBody>
            <div className="py-12 text-center">
              <Globe size={36} className="mx-auto text-gray-700 mb-3" />
              <p className="text-gray-500 text-sm">Nenhuma região cadastrada.</p>
            </div>
          </CardBody>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
          {exibidas.map((r) => (
            <Card key={r.id}>
              <div className="flex items-center gap-3 p-4">
                <div className="w-9 h-9 rounded-lg bg-gray-900 flex items-center justify-center text-gray-500 shrink-0">
                  <Globe size={18} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-gray-200 truncate">{r.name}</p>
                  <p className="text-xs text-gray-400">{[r.city!==r.name&&r.city,r.state].filter(Boolean).join(' · ')}</p>
                  {/* Meta em linhas separadas — antes a linha de coordenadas
                      quebrava torto ao lado do slug no celular. */}
                  <p className="text-xs text-gray-500 truncate mt-0.5">{r.slug} · {r.timezone}</p>
                  {r.center_latitude && r.center_longitude && (
                    <p className="text-xs text-gray-600 flex items-center gap-1 mt-0.5">
                      <MapPin size={10} className="shrink-0" />
                      {Number(r.center_latitude).toFixed(4)}, {Number(r.center_longitude).toFixed(4)}
                      {r.service_radius_km ? <span className="text-gray-700">· {r.service_radius_km} km</span> : null}
                    </p>
                  )}
                </div>
                <div className="text-right"><Badge value={String(r.is_active)} />{r.ativavel===false&&r.catalog_only&&<p className="text-[10px] text-amber-300 mt-1">Agenda indisponível</p>}</div>
                <button onClick={() => openEdit(r)} className="p-1.5 text-gray-500 hover:text-gray-200 hover:bg-gray-700 rounded-lg shrink-0">
                  <Pencil size={14} />
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {maxPagina>1&&<div className="flex justify-center items-center gap-3"><Button onClick={()=>setPagina(atual-1)} disabled={atual<=1}>Anterior</Button><span className="text-sm text-gray-400">{atual} / {maxPagina}</span><Button onClick={()=>setPagina(atual+1)} disabled={atual>=maxPagina}>Próxima</Button></div>}
      <Modal open={!!modal} onClose={() => setModal(null)} title={modal?.isNew ? 'Nova Região' : 'Editar Região'} size="md">
        <form onSubmit={handleSubmit} className="space-y-4">

          {/* Busca de localização */}
          <LocationSearch onSelect={handleLocationPick} onInvalidate={invalidarBusca} />
          {localAviso&&<p role="status" className="text-xs text-amber-300">{localAviso}</p>}

          {/* Preview do mapa */}
          {hasCoords && <>
            <MapPreview lat={lat} lon={lon} radius={Number(form.service_radius_km) || 100} onPick={handleLocationPick} />
            <p className="text-[11px] text-gray-400">Amplie e clique no mapa para ajustar o ponto da localidade.</p>
          </>}

          {/* Coordenadas salvas */}
          {hasCoords && (
            <div className="flex items-center gap-2 bg-gray-900 rounded-xl px-4 py-3">
              <CircleDot size={14} className="text-brand shrink-0" />
              <div>
                <p className="text-xs text-gray-400">Coordenadas selecionadas</p>
                <p className="text-sm font-mono text-gray-200">
                  {lat.toFixed(6)}, {lon.toFixed(6)}
                </p>
              </div>
              <button
                type="button"
                onClick={invalidarBusca}
                className="ml-auto p-1 text-gray-600 hover:text-gray-400"
              >
                <X size={13} />
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Nome" value={form.name} onChange={(e) => mudarNome(e.target.value)} placeholder="Jericoacoara" required />
            <Input label="Slug" value={form.slug} onChange={(e) => mudarSlug(e.target.value)} onBlur={()=>setForm(f=>({...f,slug:slugify(f.slug)}))} placeholder="jericoacoara" required />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Município" value={form.city||''} onChange={e=>setForm(f=>({...f,city:e.target.value,ibge_code:null}))} placeholder="Acaraú" required={modal?.isNew}/>
            <label className="space-y-1 text-xs font-medium text-gray-400">Estado
              <select aria-label="Estado" value={form.state||''} onChange={e=>setForm(f=>({...f,state:e.target.value,ibge_code:null}))} required={modal?.isNew} className="w-full rounded-lg bg-gray-900 border border-gray-700 px-3 py-2 text-sm text-gray-200">
                <option value="">Selecione</option>
                {form.state&&!ESTADOS.includes(form.state)&&<option value={form.state}>{form.state}</option>}
                {ESTADOS.map(uf=><option key={uf} value={uf}>{uf}</option>)}
              </select>
            </label>
          </div>
          {duplicado&&<p role="alert" className="text-xs text-amber-300">Esse slug já pertence a outra região. Escolha um nome diferente.</p>}
          {buscaPendente&&<p role="status" className="text-xs text-amber-300">Selecione um resultado ou confirme as coordenadas antes de salvar.</p>}
          {erroSalvar&&<p role="alert" className="text-xs text-red-300">{erroSalvar}</p>}
          {/* Raio de cobertura */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-gray-400">Raio de cobertura</label>
              <span className="text-sm font-bold text-brand">{form.service_radius_km} km</span>
            </div>
            <input
              type="range"
              min={20} max={300} step={10}
              value={form.service_radius_km}
              onChange={(e) => setForm({ ...form, service_radius_km: Number(e.target.value) })}
              className="w-full accent-brand"
            />
            <div className="flex justify-between text-[10px] text-gray-600 mt-0.5">
              <span>20 km</span><span>150 km</span><span>300 km</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Timezone" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} placeholder="America/Fortaleza" />
            <Input label="Moeda" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} placeholder="BRL" />
          </div>

          <Button type="submit" className="w-full" disabled={saveMut.isPending||buscaPendente||regiaoExistente||duplicado||(!hasCoords&&modal?.isNew)}>
            {saveMut.isPending ? 'Salvando…' : 'Salvar'}
          </Button>
        </form>
      </Modal>
    </div>
  )
}

