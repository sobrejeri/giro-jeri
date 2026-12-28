import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Compass, Route as RouteIcon, Car, Clock, Users, MessageCircle, MinusCircle, ArrowRight, Moon, PackagePlus, Store } from 'lucide-react'
import { api } from '../lib/api'
import { Link } from 'react-router-dom'
import { useServicosLigados } from '../lib/servicosLigados'
import { PageSpinner } from '../components/ui/Spinner'
import Carrossel from '../components/Carrossel'
import { duracao } from '../lib/duracao'

// Serviços: passeios, rotas de transfer e veículos numa tela só, cada um em
// carrosséis por categoria. É AQUI que se decide o que aparece na loja e no
// perfil da agência, e também quais pedidos do site da Turiva chegam para ela
// (na API: services/servicoDesligado.js e, para veículo, services/fleet.js).
const TIPO_VEICULO = { buggy: 'Buggy', jardineira: 'Jardineira', hilux_4x4: 'Hilux 4x4', boat: 'Barco', van: 'Van', sedan: 'Sedan', suv: 'SUV', other: 'Outro' }
const ADMIN_WHATSAPP = import.meta.env.VITE_ADMIN_WHATSAPP
const brl = (v) => v != null ? Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : null
const agrupar = (lista, cat) => {
  const m = new Map()
  for (const x of lista) { const k = cat(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x) }
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'))
}
const SECOES = [['passeios', 'Passeios', Compass], ['rotas', 'Rotas', RouteIcon], ['veiculos', 'Veículos', Car]]

// Vários de uma vez. Servidor sem a rota nova: um por um.
async function emLote(tipo, ids, ligar) {
  try { return await api.setPreferences(tipo, ids, ligar) } catch (e) {
    if (e.status !== 404) throw e
    for (const id of ids) await api.setPreference(tipo, id, ligar)
  }
}

function Chave({ ligada, onClick, rotulo, disabled = false }) {
  return <button type="button" role="switch" aria-checked={ligada} aria-label={rotulo} disabled={disabled} onClick={onClick}
    className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${ligada ? 'bg-brand' : 'bg-gray-300'}`}>
    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${ligada ? 'left-[22px]' : 'left-0.5'}`} />
  </button>
}

// `todos`: liga o que falta na categoria (null = nada a ligar).
function Fileira({ titulo, total, todos, children }) {
  return <div className="fileira mt-3 lg:mt-5">
    <Carrossel verTodos nome={titulo} margem="px-4 sm:px-0" trilha="fileira-trilho scroll-px-4 px-4 sm:scroll-px-0 sm:px-0"
      cabeca={<><h3 className="text-[14px] font-bold text-gray-800">{titulo}</h3><span className="text-xs text-gray-400">{total}</span>
        {todos && <button type="button" onClick={todos} aria-label={'Ligar todos: ' + titulo} className="inline-flex h-8 shrink-0 items-center self-center rounded-full border border-gray-200 bg-white px-3 text-[12px] font-bold text-gray-700">Ligar todos</button>}</>}>{children}</Carrossel>
  </div>
}

export default function Servicos({ embutido = false, somenteFrota = false, onPronto }) {
  const qc = useQueryClient()
  const [secaoAtiva, setSecao] = useState(() => (!embutido && ['passeios', 'rotas', 'veiculos'].includes(window.location.hash.slice(1)) ? window.location.hash.slice(1) : 'passeios'))
  const secao = somenteFrota ? 'veiculos' : secaoAtiva
  const [erro, setErro] = useState(null)
  const [abertos, setAbertos] = useState({})
  const config = useQuery({queryKey:['fleet-config'], queryFn:()=>api.getFleetConfig(), enabled:secao==='veiculos'})
  const { passeios, rotas, veiculos, preferencias, ligado, bloqueado, opera, daAgencia, contagem, foraDaFrota, temFrota, soFixos, carregando, estados, erroEstado, atualizandoEstado, recarregarEstado } = useServicosLigados({porEstado: !somenteFrota, somenteFrota})
  const trocar = (tipo, id, linha) => qc.setQueryData(['operator-prefs'], (l = []) => [...l.filter((p) => p.entity_type !== tipo || p.entity_id !== id), ...(linha ? [linha] : [])])
  // A chave muda na hora e as gravações seguem em fila: dá para ajustar vários seguidos.
  const mut = useMutation({
    mutationKey: ['servicos'], scope: { id: 'servicos' },
    mutationFn: ({ tipo, id, ids, ligar }) => ids ? emLote(tipo, ids, ligar) : api.setPreference(tipo, id, ligar),
    onMutate: async ({ tipo, id, ids, ligar }) => {
      setErro(null)
      await qc.cancelQueries({ queryKey: ['operator-prefs'] })
      if (ids) { const antes = qc.getQueryData(['operator-prefs']) || []
        for (const um of ids) trocar(tipo, um, { ...antes.find((p) => p.entity_type === tipo && p.entity_id === um), entity_type: tipo, entity_id: um, is_active: ligar })
        return ids.map((um) => antes.find((p) => p.entity_type === tipo && p.entity_id === um)) }
      const antes = (qc.getQueryData(['operator-prefs']) || []).find((p) => p.entity_type === tipo && p.entity_id === id)
      trocar(tipo, id, { ...antes, entity_type: tipo, entity_id: id, is_active: ligar, notes: ['vehicle','modal'].includes(tipo) ? (ligar ? null : (tipo==='vehicle'&&veiculos.find(v=>v.id===id)?.requires_opt_in?'__agencia:lib':'__agencia')) : antes?.notes ?? null })
      return antes
    },
    onError: (e, { tipo, id, ids }, antes) => { if (ids) ids.forEach((um, i) => trocar(tipo, um, antes?.[i])); else trocar(tipo, id, antes); setErro(e.message || 'Não foi possível salvar.') },
    onSettled: () => { if (qc.isMutating({ mutationKey: ['servicos'] }) > 1) return
      for (const k of ['operator-prefs', 'fleet-config', 'minha-loja', 'operator-bookings', 'quotes-pending', 'tour-quotes-pending']) qc.invalidateQueries({ queryKey: [k] }) },
  })
  useEffect(()=>{onPronto?.(!carregando&&!erroEstado&&!!config.data&&!mut.isPending&&!erro&&temFrota)},[onPronto,carregando,erroEstado,config.data,mut.isPending,erro,temFrota])
  if (carregando || (embutido && atualizandoEstado)) return <PageSpinner />
  if (erroEstado) return <div className="rounded-xl bg-red-50 p-4"><p role="alert" className="text-sm font-semibold text-red-700">Não foi possível carregar os serviços disponíveis.</p><button type="button" onClick={recarregarEstado} className="mt-2 h-10 rounded-lg border border-red-200 bg-white px-3 text-sm font-bold text-red-800">Tentar novamente</button></div>

  const ir = (id) => { setSecao(id); if (!embutido) { try { history.replaceState(null, '', '#' + id) } catch { /* sem histórico */ } } }
  const categoriaInteira = (tipo, itens) => { const faltam = itens.filter((x) => !bloqueado(x) && !ligado(tipo, x))
    return faltam.length > 1 ? () => mut.mutate({ tipo, ids: faltam.map((x) => x.id), ligar: true }) : null }
  const waMsg = encodeURIComponent('Olá! Gostaria de solicitar uma mudança na frota liberada para meu operador.')

  return <div className={embutido ? "min-w-0" : "-mx-4 sm:mx-0"}>
    <div className={embutido ? "lg:grid lg:grid-cols-2 lg:items-center lg:gap-x-4 [&>[role]]:lg:col-span-2" : "px-4 sm:px-0 lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-x-3 [&>p]:lg:col-span-2"}>
      {!somenteFrota && <p className="flex items-start gap-2 text-sm text-gray-600"><Store size={17} className="mt-0.5 shrink-0 text-brand" aria-hidden="true"/><span><strong className="text-gray-900">Ligado: aparece na sua loja e você recebe os pedidos do site da Turiva nos municípios atendidos.</strong> Desligado: sai da loja e esses pedidos param de chegar. O que você já aceitou não muda.</span></p>}
      {!somenteFrota && <p className="mt-3 rounded-xl bg-orange-50 p-3 text-sm text-gray-700"><strong>Catálogo de passeios e translados por estado:</strong> {estados.length?estados.join(', '):'nenhum estado definido'}. O atendimento e as reservas seguem os municípios selecionados no Perfil. Só aparece o que a sua frota faz: modalidades e veículos se escolhem {embutido?'na etapa da frota':'em Veículos'}.</p>}
      {somenteFrota && <p className="rounded-xl lg:col-span-2 bg-orange-50 p-3 text-sm text-gray-700"><strong>Comece pelo que a sua agência tem.</strong> Ligue cada modalidade em que você trabalha e marque os veículos e serviços opcionais. Na próxima etapa só aparecem os passeios e translados que essa frota faz.</p>}
      {!embutido && <Link to="/catalogo" className="mt-3 flex items-center gap-3 rounded-2xl bg-[#121214] p-4 text-white lg:col-start-2 lg:row-start-2">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/10"><PackagePlus size={19} aria-hidden="true"/></span>
        <span className="min-w-0 flex-1"><span className="block text-[15px] font-bold">Meu catálogo</span><span className="block text-[12px] text-white/60">Escolha regiões, serviços disponíveis e crie os seus próprios</span></span>
        <ArrowRight size={18} className="shrink-0 text-white/50" aria-hidden="true"/>
      </Link>}
      {/* Abas no estilo de app de banco: três quadrados com o total ativo */}
      {!somenteFrota && <div className="mt-3 grid grid-cols-3 gap-2 lg:col-start-1 lg:row-start-2" role="tablist" aria-label="Tipo de serviço">
        {SECOES.map(([id, rot, Ic]) => <button key={id} type="button" role="tab" aria-selected={secao === id} onClick={() => ir(id)}
          className={`flex flex-col items-start gap-1 rounded-2xl p-3 text-left transition-colors lg:flex-row lg:items-center lg:gap-3 lg:px-4 ${secao === id ? 'bg-[#121214] text-white' : 'bg-white text-gray-700 ring-1 ring-gray-200'}`}>
          <Ic size={18} aria-hidden="true" className={secao === id ? 'text-brand' : 'text-gray-500'} />
          <span className="text-[13px] font-semibold lg:text-[14px]">{rot}</span>
          <span className={`text-[12px] lg:ml-auto ${secao === id ? 'text-white/60' : 'text-gray-500'}`}>{contagem[id][0]} de {contagem[id][1]}</span>
        </button>)}
      </div>}
      {soFixos && secao !== 'veiculos' && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-[13px] text-amber-900">No plano Essencial a loja só mostra serviços de valor fixo. Os sob cotação fazem parte do Completo.</p>}
      {erro && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{erro}</p>}
    </div>

    {secao === 'passeios' && <section aria-label="Passeios" className="mt-2">
      <ForaDaFrota itens={foraDaFrota.passeios} tipo="passeio" veiculos={veiculos}/>
      {!passeios.length && <Vazio Ic={Compass} texto="Nenhum passeio para as cidades, as modalidades e os veículos da sua agência." />}
      {agrupar(passeios, (t) => t.categories?.name || 'Sem categoria').map(([cat, itens]) => <Fileira key={cat} titulo={cat} total={`${itens.filter((t) => ligado('tour', t)).length}/${itens.length}`} todos={categoriaInteira('tour', itens)}>
        {itens.map((t) => { const on = ligado('tour', t); const d = duracao(t.duration_hours)
          return <article key={t.id} className={`flex w-[164px] shrink-0 snap-start flex-col overflow-hidden rounded-2xl border bg-white transition-opacity ${on ? 'border-gray-200' : 'border-gray-200 opacity-55'}`}>
            <div className="relative aspect-[4/3] shrink-0 overflow-hidden bg-gradient-to-br from-orange-300 to-amber-200">{t.cover_image_url ? <img src={t.cover_image_url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-white/70"><Compass size={26} /></div>}</div>
            <div className="flex flex-1 flex-col p-2.5"><p className="line-clamp-2 min-h-[2.5em] text-[13px] font-semibold leading-tight text-gray-900">{t.name}</p>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[11.5px] text-gray-500">{d && <span className="inline-flex items-center gap-0.5"><Clock size={11} aria-hidden="true" />{d}</span>}{t.max_people && <span className="inline-flex items-center gap-0.5"><Users size={11} aria-hidden="true" />{t.max_people}</span>}{t.quote_only && <span className="font-semibold text-gray-700">Sob cotação</span>}</p>
              <div className="mt-auto"><Situacao on={on} bloqueado={bloqueado(t)} nome={t.name} onClick={() => mut.mutate({ tipo: 'tour', id: t.id, ligar: !on })}/></div></div>
          </article> })}
      </Fileira>)}
    </section>}

    {secao === 'rotas' && <section aria-label="Rotas" className="mt-2">
      <ForaDaFrota itens={foraDaFrota.rotas} tipo="rota" veiculos={veiculos}/>
      {!rotas.length && <Vazio Ic={ArrowRight} texto="Nenhuma rota para as cidades, as modalidades e os veículos da sua agência." />}
      {agrupar(rotas, (r) => r.transfers?.name || r.transfer?.name || 'Sem categoria').map(([cat, itens]) => <Fileira key={cat} titulo={cat} total={`${itens.filter((r) => ligado('transfer', r)).length}/${itens.length}`} todos={categoriaInteira('transfer', itens)}>
        {itens.map((r) => { const on = ligado('transfer', r)
          return <article key={r.id} className={`flex w-[200px] shrink-0 snap-start flex-col rounded-2xl border bg-white p-3 transition-opacity ${on ? 'border-gray-200' : 'border-gray-200 opacity-55'}`}>
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-teal-50 text-teal-600"><RouteIcon size={18} aria-hidden="true" /></span>
            <p className="mt-2 text-[13px] font-semibold leading-snug text-gray-900">{r.origin_name}</p>
            <p className="flex items-center gap-1 text-[13px] font-semibold leading-snug text-gray-900"><ArrowRight size={13} className="shrink-0 text-gray-400" aria-hidden="true" />{r.destination_name}</p>
            <p className="mt-1 text-[12px] text-gray-500">{(!r.quote_only && brl(r.default_price)) || 'Sob cotação'}{r.night_fee ? <span className="ml-1 inline-flex items-center gap-0.5"><Moon size={11} aria-hidden="true" />+{brl(r.night_fee)}</span> : null}</p>
            <div className="mt-auto"><Situacao on={on} bloqueado={bloqueado(r)} nome={r.origin_name + ' para ' + r.destination_name} onClick={() => mut.mutate({ tipo: 'transfer', id: r.id, ligar: !on })}/></div>
          </article> })}
      </Fileira>)}
    </section>}

    {secao === 'veiculos' && <section aria-label="Veículos" className="mt-2">
      {!somenteFrota && <div className="mx-4 mt-3 flex items-start gap-3 rounded-2xl bg-[#121214] p-3.5 text-white sm:mx-0">
        <Car size={18} className="mt-0.5 shrink-0 text-brand" aria-hidden="true" />
        <div className="min-w-0 flex-1 text-[13px]"><p>Escolha veículos e serviços opcionais da Turiva sem filtro de localização: valem na loja e nos pedidos compatíveis que você recebe nas cidades atendidas. Passeio compartilhado chega se você tem pelo menos um dos veículos dele. Os que aparecem como "Não liberado" dependem da administração.</p>
          {ADMIN_WHATSAPP && <a href={`https://wa.me/${ADMIN_WHATSAPP}?text=${waMsg}`} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1.5 font-semibold text-sky-400"><MessageCircle size={14} aria-hidden="true" />Solicitar mudança</a>}</div>
      </div>}
      {!veiculos.length && <Vazio Ic={Car} texto="Nenhum veículo liberado ainda." />}
      {config.isError && <p role="alert" className="my-3 rounded-xl bg-red-50 p-3 text-sm">Não foi possível consultar as modalidades. <button type="button" onClick={()=>config.refetch()} className="font-bold underline">Tentar novamente</button></p>}
      {config.isLoading && <PageSpinner/>}
      {config.data && <div className={embutido?'my-4 space-y-3':'mx-4 my-4 space-y-3 sm:mx-0 lg:grid lg:grid-cols-3 lg:items-start lg:gap-3 lg:space-y-0'}>
        <h3 className="text-sm font-bold text-gray-900 lg:col-span-3">Em que meios sua agência opera?</h3>
        <p className={'text-xs text-gray-600 '+(embutido?'':'lg:col-span-3 lg:-mt-2')}>Aceita pedidos combinados: <b>{config.data.aceita_combos?'Sim':'Não'}</b>. Definido pela administração.</p>
        {[...config.data.modais, {id:'outros', name:'Outros veículos'}, {id:'opcionais', name:'Serviços opcionais'}].map(m=>{
          const itens=veiculos.filter(v=>m.id==='opcionais'?v.is_transport===false:v.is_transport!==false&&(m.id==='outros'?!config.data.modais.some(x=>x.slug===v.modal):v.modal===m.slug))
          const especial=['outros','opcionais'].includes(m.id)
          if(especial&&!itens.length)return null
          const pref=preferencias.find(p=>p.entity_type==='modal'&&p.entity_id===m.id)
          const depende=m.liberado===false // modalidade exclusiva: só com liberação da Turiva
          const on=!depende&&pref?.is_active!==false
          const bloqueio=!on&&!depende&&pref?.notes!=='__agencia'
          const marcar=itens.filter(v=>!opera(v)&&daAgencia(v))
          return <div key={m.id} className={'rounded-2xl border border-gray-200 bg-white p-3 lg:p-4 '+(abertos[m.id]&&!embutido?'lg:col-span-3':'')}>
            <div className="flex items-center justify-between gap-3"><div><h4 className="text-sm font-bold">{m.name}</h4><p className="text-xs text-gray-500">{on||especial?`${itens.filter(opera).length}/${itens.length} selecionados`:depende?'Só com liberação da Turiva':'Fora da loja e dos pedidos'}</p></div>
            {!especial&&<div className="flex items-center gap-2"><span className="text-xs font-semibold">{bloqueio?'Bloqueado pelo Admin':depende?'Não liberado':on?'Opera':'Não opera'}</span><Chave ligada={on} disabled={bloqueio||depende||!config.data.editavel||mut.isPending} rotulo={m.name+' — '+(on?'Desativar modalidade':'Ativar modalidade')} onClick={()=>{if(!on)setAbertos(a=>({...a,[m.id]:true}));mut.mutate({tipo:'modal',id:m.id,ligar:!on})}}/></div>}</div>
            {depende&&<p className="mt-1 text-xs text-gray-500">É um serviço exclusivo: a administração da Turiva libera para quem opera. {ADMIN_WHATSAPP&&<a href={`https://wa.me/${ADMIN_WHATSAPP}?text=${encodeURIComponent('Olá! Minha agência opera '+m.name.toLowerCase()+' e gostaria da liberação.')}`} target="_blank" rel="noreferrer" className="font-semibold text-brand">Pedir liberação</a>}</p>}
            {!especial&&!on&&!depende&&<p className="mt-1 text-xs text-gray-500">Passeios, rotas e veículos desta modalidade não aparecem na sua loja nem no balcão, e os pedidos não chegam. Suas escolhas ficam guardadas.</p>}
            <button type="button" aria-expanded={!!abertos[m.id]} onClick={()=>setAbertos(a=>({...a,[m.id]:!a[m.id]}))} className="mt-3 min-h-10 w-full rounded-xl bg-gray-50 px-3 text-left text-sm font-semibold">{abertos[m.id]?'−':'+'} {m.id==='opcionais'?'Escolher serviços opcionais':'Escolher os veículos'}</button>
            {abertos[m.id]&&(on||especial)&&marcar.length>1&&<button type="button" disabled={mut.isPending} onClick={()=>marcar.forEach(v=>mut.mutate({tipo:'vehicle',id:v.id,ligar:true}))} className="mt-2 h-10 w-full rounded-xl border border-gray-200 text-sm font-bold text-gray-800 disabled:opacity-50 lg:w-auto lg:px-5">Marcar todos ({marcar.length})</button>}
            {on&&!especial&&itens.length>0&&!itens.some(opera)&&<p className="mt-2 text-xs font-semibold text-amber-700">Marque pelo menos um veículo para receber pedidos desta modalidade.</p>}
            {abertos[m.id]&&<div className="mt-3 space-y-2 lg:grid lg:grid-cols-2 lg:gap-2 lg:space-y-0 2xl:grid-cols-3">{itens.map(v=>{
              const ativo=opera(v);const pode=ativo||daAgencia(v)
              return <div key={v.id} className="flex items-center gap-3 rounded-xl border border-gray-100 p-2">{v.image_url?<img src={v.image_url} alt="" className="h-12 w-16 rounded-lg object-cover"/>:<Car size={20} className="shrink-0 text-gray-400"/>}<div className="min-w-0 flex-1"><p className="text-sm font-semibold">{v.name}</p><p className="text-xs text-gray-500">{v.is_transport===false?'Serviço opcional':v.seat_capacity+' lugares'} · {[v.is_tour_allowed!==false&&'Passeios',v.is_transfer_allowed!==false&&'Translados'].filter(Boolean).join(' · ')}</p></div>{pode?<Chave ligada={ativo} disabled={mut.isPending} rotulo={(ativo?'Deixar de trabalhar com ':'Trabalhar com ')+v.name} onClick={()=>mut.mutate({tipo:'vehicle',id:v.id,ligar:!ativo})}/>:<span className="text-xs text-gray-500">Não liberado</span>}</div>
            })}{!itens.length&&<p className="text-xs text-gray-500">Nenhum veículo cadastrado nesta modalidade.</p>}</div>}
          </div>
        })}
      </div>}
    </section>}
  </div>
}

// O que ficou fora da lista por falta de veículo, com o nome dos que resolvem.
function ForaDaFrota({ itens, tipo, veiculos }) {
  if (!itens.length) return null
  const servem = new Set(itens.flatMap((x) => x.veiculo_ids)), nomes = [...new Set(veiculos.filter((v) => servem.has(v.id)).map((v) => v.name))]
  const quantos = itens.length === 1 ? `1 ${tipo} não aparece` : `${itens.length} ${tipo}s não aparecem`
  return <p className="mx-4 mt-3 rounded-xl bg-gray-100 px-3 py-2 text-[13px] text-gray-600 sm:mx-0">{quantos} aqui porque nenhum veículo que {itens.length === 1 ? 'faz esse serviço' : 'faz esses serviços'} está marcado na sua frota{nomes.length ? `: ${nomes.slice(0, 3).join(', ')}${nomes.length > 3 ? ` e mais ${nomes.length - 3}` : ''}` : ''}.</p>
}

// Rodapé do cartão: a chave ou, no plano que não inclui o serviço, o motivo.
function Situacao({ on, bloqueado, nome, onClick }) {
  return <div className="mt-2 flex min-h-[33px] items-center justify-between border-t border-gray-100 pt-2">
    {bloqueado ? <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-500"><MinusCircle size={12} aria-hidden="true"/>Plano Completo</span>
      : <><span className={`text-[12px] font-semibold ${on ? 'text-brand' : 'text-gray-500'}`}>{on ? 'Ligado' : 'Desligado'}</span>
        <Chave ligada={on} rotulo={(on ? 'Desligar: ' : 'Ligar: ') + nome} onClick={onClick}/></>}
  </div>
}

function Vazio({ Ic, texto }) {
  return <div className="mx-4 mt-4 rounded-2xl bg-white py-10 text-center ring-1 ring-gray-100 sm:mx-0"><Ic size={30} className="mx-auto mb-2 text-gray-300" /><p className="text-sm text-gray-500">{texto}</p></div>
}
