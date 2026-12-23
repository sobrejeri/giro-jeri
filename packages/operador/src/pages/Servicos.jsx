import { useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Compass, Route as RouteIcon, Car, Clock, Users, MessageCircle, MinusCircle, ArrowRight, Moon, PackagePlus } from 'lucide-react'
import { api } from '../lib/api'
import { Link } from 'react-router-dom'
import { PageSpinner } from '../components/ui/Spinner'

// Serviços: passeios, rotas de transfer e veículos numa tela só, cada um em
// carrosséis por categoria. As chaves "Executo/Atendo" são as mesmas das telas
// antigas (preferências do operador: definem o que ele recebe para aceitar).
// Veículos continuam só leitura — quem libera é a administração.
const TIPO_VEICULO = { buggy: 'Buggy', jardineira: 'Jardineira', hilux_4x4: 'Hilux 4x4', boat: 'Barco', van: 'Van', sedan: 'Sedan', suv: 'SUV', other: 'Outro' }
const ADMIN_WHATSAPP = import.meta.env.VITE_ADMIN_WHATSAPP
const brl = (v) => v != null ? Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : null
function duracao(h) {
  const n = Number(h); if (!Number.isFinite(n) || n <= 0) return null
  if (n < 1) return `${Math.round(n * 60)}min`
  const hh = Math.floor(n), m = Math.round((n - hh) * 60)
  return m === 60 ? `${hh + 1}h` : m ? `${hh}h${String(m).padStart(2, '0')}` : `${hh}h`
}
const agrupar = (lista, cat) => {
  const m = new Map()
  for (const x of lista) { const k = cat(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x) }
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'))
}
const SECOES = [['passeios', 'Passeios', Compass], ['rotas', 'Rotas', RouteIcon], ['veiculos', 'Veículos', Car]]

function Chave({ ligada, onClick, disabled, rotulo }) {
  return <button type="button" role="switch" aria-checked={ligada} aria-label={rotulo} onClick={onClick} disabled={disabled}
    className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${ligada ? 'bg-brand' : 'bg-gray-300'}`}>
    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${ligada ? 'left-[22px]' : 'left-0.5'}`} />
  </button>
}

function Carrossel({ titulo, total, children }) {
  return <div className="mt-3">
    <div className="mb-2 flex items-baseline gap-2 px-4 sm:px-0"><h3 className="text-[14px] font-bold text-gray-800">{titulo}</h3><span className="text-xs text-gray-400">{total}</span></div>
    <div className="flex snap-x gap-3 overflow-x-auto scroll-px-4 px-4 pb-2 sm:scroll-px-0 sm:px-0 [scrollbar-width:thin]">{children}</div>
  </div>
}

export default function Servicos() {
  const qc = useQueryClient()
  const [secao, setSecao] = useState(() => (['passeios', 'rotas', 'veiculos'].includes(window.location.hash.slice(1)) ? window.location.hash.slice(1) : 'passeios'))
  const [erro, setErro] = useState(null)
  const { data: tours = [], isLoading: lt } = useQuery({ queryKey: ['catalog-tours'], queryFn: () => api.getCatalogTours() })
  const { data: rotas = [], isLoading: lr } = useQuery({ queryKey: ['catalog-routes'], queryFn: () => api.getCatalogRoutes() })
  const { data: veiculos = [], isLoading: lv } = useQuery({ queryKey: ['vehicles'], queryFn: () => api.getVehicles({ is_active: 'true' }) })
  const { data: prefs = [], isLoading: lp } = useQuery({ queryKey: ['operator-prefs'], queryFn: () => api.getPreferences() })
  const pref = useMemo(() => {
    const m = { tour: {}, transfer: {}, vehicle: {}, notaVeiculo: {} }
    for (const p of prefs) { if (m[p.entity_type]) m[p.entity_type][p.entity_id] = p.is_active; if (p.entity_type === 'vehicle') m.notaVeiculo[p.entity_id] = p.notes }
    return m
  }, [prefs])
  const mut = useMutation({
    mutationFn: ({ tipo, id, ligar }) => api.setPreference(tipo, id, ligar),
    onSuccess: () => { setErro(null); qc.invalidateQueries({ queryKey: ['operator-prefs'] }) },
    onError: (e) => setErro(e.message || 'Não foi possível salvar.'),
  })
  if (lt || lr || lv || lp) return <PageSpinner />

  const ativo = (tipo, id) => pref[tipo][id] !== false
  // Veículo desligado pela própria agência (pode religar) × bloqueado pela administração.
  // Mesma regra do roteamento: veículo restrito (ex.: helicóptero) só com liberação explícita.
  const opera = (v) => v.requires_opt_in ? pref.vehicle[v.id] === true : pref.vehicle[v.id] !== false
  const daAgencia = (id) => String(pref.notaVeiculo[id] || '').startsWith('__agencia')
  const contagem = {
    passeios: [tours.filter((t) => ativo('tour', t.id)).length, tours.length],
    rotas: [rotas.filter((r) => ativo('transfer', r.id)).length, rotas.length],
    veiculos: [veiculos.filter((v) => opera(v)).length, veiculos.length],
  }
  const ir = (id) => { setSecao(id); try { history.replaceState(null, '', '#' + id) } catch { /* sem histórico */ } }
  const waMsg = encodeURIComponent('Olá! Gostaria de solicitar uma mudança na frota liberada para meu operador.')

  return <div className="-mx-4 sm:mx-0">
    <div className="px-4 sm:px-0">
      <p className="text-sm text-gray-500">O que você executa do catálogo da Turiva: passeios, rotas de transfer e veículos.</p>
      <Link to="/catalogo" className="mt-3 flex items-center gap-3 rounded-2xl bg-[#121214] p-4 text-white">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/10"><PackagePlus size={19} aria-hidden="true"/></span>
        <span className="min-w-0 flex-1"><span className="block text-[15px] font-bold">Meu catálogo</span><span className="block text-[12px] text-white/60">Crie os seus passeios, translados, veículos e temporadas</span></span>
        <ArrowRight size={18} className="shrink-0 text-white/50" aria-hidden="true"/>
      </Link>
      {/* Abas no estilo de app de banco: três quadrados com o total ativo */}
      <div className="mt-3 grid grid-cols-3 gap-2" role="tablist" aria-label="Tipo de serviço">
        {SECOES.map(([id, rot, Ic]) => <button key={id} type="button" role="tab" aria-selected={secao === id} onClick={() => ir(id)}
          className={`flex flex-col items-start gap-1 rounded-2xl p-3 text-left transition-colors ${secao === id ? 'bg-[#121214] text-white' : 'bg-white text-gray-700 ring-1 ring-gray-200'}`}>
          <Ic size={18} aria-hidden="true" className={secao === id ? 'text-brand' : 'text-gray-500'} />
          <span className="text-[13px] font-semibold">{rot}</span>
          <span className={`text-[12px] ${secao === id ? 'text-white/60' : 'text-gray-500'}`}>{contagem[id][0]} de {contagem[id][1]}</span>
        </button>)}
      </div>
      {erro && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{erro}</p>}
    </div>

    {secao === 'passeios' && <section aria-label="Passeios" className="mt-2">
      {!tours.length && <Vazio Ic={Compass} texto="Nenhum passeio no catálogo." />}
      {agrupar(tours, (t) => t.categories?.name || 'Sem categoria').map(([cat, itens]) => <Carrossel key={cat} titulo={cat} total={`${itens.filter((t) => ativo('tour', t.id)).length}/${itens.length}`}>
        {itens.map((t) => { const on = ativo('tour', t.id); const d = duracao(t.duration_hours)
          return <article key={t.id} className={`w-[164px] shrink-0 snap-start overflow-hidden rounded-2xl border bg-white transition-opacity lg:w-[190px] ${on ? 'border-gray-200' : 'border-gray-200 opacity-55'}`}>
            <div className="aspect-[4/3] bg-gradient-to-br from-orange-300 to-amber-200">{t.cover_image_url ? <img src={t.cover_image_url} alt="" loading="lazy" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-white/70"><Compass size={26} /></div>}</div>
            <div className="p-2.5"><p className="line-clamp-2 min-h-[2.5em] text-[13px] font-semibold leading-tight text-gray-900">{t.name}</p>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[11.5px] text-gray-500">{d && <span className="inline-flex items-center gap-0.5"><Clock size={11} aria-hidden="true" />{d}</span>}{t.max_people && <span className="inline-flex items-center gap-0.5"><Users size={11} aria-hidden="true" />{t.max_people}</span>}</p>
              <div className="mt-2 flex items-center justify-between border-t border-gray-100 pt-2"><span className={`text-[12px] font-semibold ${on ? 'text-brand' : 'text-gray-400'}`}>{on ? 'Executo' : 'Não executo'}</span>
                <Chave ligada={on} disabled={mut.isPending} rotulo={(on ? 'Deixar de executar ' : 'Executar ') + t.name} onClick={() => mut.mutate({ tipo: 'tour', id: t.id, ligar: !on })} /></div></div>
          </article> })}
      </Carrossel>)}
    </section>}

    {secao === 'rotas' && <section aria-label="Rotas" className="mt-2">
      {!rotas.length && <Vazio Ic={ArrowRight} texto="Nenhuma rota no catálogo." />}
      {agrupar(rotas, (r) => r.transfers?.name || r.transfer?.name || 'Sem categoria').map(([cat, itens]) => <Carrossel key={cat} titulo={cat} total={`${itens.filter((r) => ativo('transfer', r.id)).length}/${itens.length}`}>
        {itens.map((r) => { const on = ativo('transfer', r.id)
          return <article key={r.id} className={`flex w-[200px] shrink-0 snap-start flex-col rounded-2xl border bg-white p-3 transition-opacity lg:w-[230px] ${on ? 'border-gray-200' : 'border-gray-200 opacity-55'}`}>
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-teal-50 text-teal-600"><RouteIcon size={18} aria-hidden="true" /></span>
            <p className="mt-2 text-[13px] font-semibold leading-snug text-gray-900">{r.origin_name}</p>
            <p className="flex items-center gap-1 text-[13px] font-semibold leading-snug text-gray-900"><ArrowRight size={13} className="shrink-0 text-gray-400" aria-hidden="true" />{r.destination_name}</p>
            <p className="mt-1 text-[12px] text-gray-500">{brl(r.default_price) || 'Sob cotação'}{r.night_fee ? <span className="ml-1 inline-flex items-center gap-0.5"><Moon size={11} aria-hidden="true" />+{brl(r.night_fee)}</span> : null}</p>
            <div className="mt-auto flex items-center justify-between border-t border-gray-100 pt-2"><span className={`text-[12px] font-semibold ${on ? 'text-brand' : 'text-gray-400'}`}>{on ? 'Atendo' : 'Não atendo'}</span>
              <Chave ligada={on} disabled={mut.isPending} rotulo={(on ? 'Deixar de atender ' : 'Atender ') + r.origin_name + ' para ' + r.destination_name} onClick={() => mut.mutate({ tipo: 'transfer', id: r.id, ligar: !on })} /></div>
          </article> })}
      </Carrossel>)}
    </section>}

    {secao === 'veiculos' && <section aria-label="Veículos" className="mt-2">
      <div className="mx-4 mt-3 flex items-start gap-3 rounded-2xl bg-[#121214] p-3.5 text-white sm:mx-0">
        <Car size={18} className="mt-0.5 shrink-0 text-brand" aria-hidden="true" />
        <div className="min-w-0 flex-1 text-[13px]"><p>Escolha com quais veículos você trabalha. Os que aparecem como "Não liberado" dependem da administração.</p>
          {ADMIN_WHATSAPP && <a href={`https://wa.me/${ADMIN_WHATSAPP}?text=${waMsg}`} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1.5 font-semibold text-sky-400"><MessageCircle size={14} aria-hidden="true" />Solicitar mudança</a>}</div>
      </div>
      {!veiculos.length && <Vazio Ic={Car} texto="Nenhum veículo liberado ainda." />}
      {agrupar(veiculos, (v) => TIPO_VEICULO[v.vehicle_type] || v.vehicle_type || 'Outro').map(([cat, itens]) => <Carrossel key={cat} titulo={cat} total={`${itens.filter((v) => opera(v)).length}/${itens.length}`}>
        {itens.map((v) => { const on = opera(v)
          return <article key={v.id} className={`w-[164px] shrink-0 snap-start overflow-hidden rounded-2xl border border-gray-200 bg-white sm:w-[190px] ${on ? '' : 'opacity-60'}`}>
            <div className="aspect-[4/3] bg-gray-100">{v.image_url ? <img src={v.image_url} alt="" loading="lazy" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-gray-400"><Car size={28} /></div>}</div>
            <div className="p-2.5"><p className="truncate text-[13px] font-semibold text-gray-900">{v.name}</p>
              <p className="mt-0.5 inline-flex items-center gap-1 text-[11.5px] text-gray-500"><Users size={11} aria-hidden="true" />{v.seat_capacity} lugares</p>
              {on || daAgencia(v.id)
                ? <div className="mt-2 flex items-center justify-between border-t border-gray-100 pt-2"><span className={`text-[12px] font-semibold ${on ? 'text-brand' : 'text-gray-400'}`}>{on ? 'Trabalho' : 'Não trabalho'}</span>
                    <Chave ligada={on} disabled={mut.isPending} rotulo={(on ? 'Deixar de trabalhar com ' : 'Trabalhar com ') + v.name} onClick={() => mut.mutate({ tipo: 'vehicle', id: v.id, ligar: !on })} /></div>
                : <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-500"><MinusCircle size={12} aria-hidden="true" />Não liberado</p>}</div>
          </article> })}
      </Carrossel>)}
    </section>}
  </div>
}

function Vazio({ Ic, texto }) {
  return <div className="mx-4 mt-4 rounded-2xl bg-white py-10 text-center ring-1 ring-gray-100 sm:mx-0"><Ic size={30} className="mx-auto mb-2 text-gray-300" /><p className="text-sm text-gray-500">{texto}</p></div>
}
