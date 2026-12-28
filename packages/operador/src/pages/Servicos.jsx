import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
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

function Chave({ ligada, onClick, rotulo }) {
  return <button type="button" role="switch" aria-checked={ligada} aria-label={rotulo} onClick={onClick}
    className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${ligada ? 'bg-brand' : 'bg-gray-300'}`}>
    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${ligada ? 'left-[22px]' : 'left-0.5'}`} />
  </button>
}

function Fileira({ titulo, total, children }) {
  return <div className="mt-3 lg:mt-5">
    <Carrossel nome={titulo} margem="px-4 sm:px-0" trilha="scroll-px-4 px-4 sm:scroll-px-0 sm:px-0"
      cabeca={<><h3 className="text-[14px] font-bold text-gray-800">{titulo}</h3><span className="text-xs text-gray-400">{total}</span></>}>{children}</Carrossel>
  </div>
}

export default function Servicos() {
  const qc = useQueryClient()
  const [secao, setSecao] = useState(() => (['passeios', 'rotas', 'veiculos'].includes(window.location.hash.slice(1)) ? window.location.hash.slice(1) : 'passeios'))
  const [erro, setErro] = useState(null)
  const { passeios, rotas, veiculos, ligado, bloqueado, opera, daAgencia, contagem, soFixos, carregando, estados, erroEstado } = useServicosLigados({porEstado:true})
  const trocar = (tipo, id, linha) => qc.setQueryData(['operator-prefs'], (l = []) => [...l.filter((p) => p.entity_type !== tipo || p.entity_id !== id), ...(linha ? [linha] : [])])
  // A chave muda na hora e as gravações seguem em fila: dá para ajustar vários seguidos.
  const mut = useMutation({
    mutationKey: ['servicos'], scope: { id: 'servicos' },
    mutationFn: ({ tipo, id, ligar }) => api.setPreference(tipo, id, ligar),
    onMutate: async ({ tipo, id, ligar }) => {
      setErro(null)
      await qc.cancelQueries({ queryKey: ['operator-prefs'] })
      const antes = (qc.getQueryData(['operator-prefs']) || []).find((p) => p.entity_type === tipo && p.entity_id === id)
      trocar(tipo, id, { ...antes, entity_type: tipo, entity_id: id, is_active: ligar, notes: tipo === 'vehicle' ? (ligar ? null : '__agencia') : antes?.notes ?? null })
      return antes
    },
    onError: (e, { tipo, id }, antes) => { trocar(tipo, id, antes); setErro(e.message || 'Não foi possível salvar.') },
    onSettled: () => { if (qc.isMutating({ mutationKey: ['servicos'] }) > 1) return
      for (const k of ['operator-prefs', 'minha-loja', 'operator-bookings', 'quotes-pending', 'tour-quotes-pending']) qc.invalidateQueries({ queryKey: [k] }) },
  })
  if (carregando) return <PageSpinner />

  const ir = (id) => { setSecao(id); try { history.replaceState(null, '', '#' + id) } catch { /* sem histórico */ } }
  const waMsg = encodeURIComponent('Olá! Gostaria de solicitar uma mudança na frota liberada para meu operador.')

  return <div className="-mx-4 sm:mx-0">
    <div className="px-4 sm:px-0 lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-x-3 [&>p]:lg:col-span-2">
      <p className="flex items-start gap-2 text-sm text-gray-600"><Store size={17} className="mt-0.5 shrink-0 text-brand" aria-hidden="true"/><span><strong className="text-gray-900">Ligado: aparece na sua loja e você recebe os pedidos do site da Turiva nos municípios atendidos.</strong> Desligado: sai da loja e esses pedidos param de chegar. O que você já aceitou não muda.</span></p>
      <p className="mt-3 rounded-xl bg-orange-50 p-3 text-sm text-gray-700"><strong>Catálogo por estado:</strong> {estados.length?estados.join(', '):'nenhum estado definido'}. O atendimento e as reservas seguem os municípios selecionados no Perfil.</p>
      {erroEstado&&<p role="alert" className="mt-2 text-sm text-red-600">Não foi possível carregar o catálogo estadual. Tente novamente.</p>}
      <Link to="/catalogo" className="mt-3 flex items-center gap-3 rounded-2xl bg-[#121214] p-4 text-white lg:col-start-2 lg:row-start-2">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/10"><PackagePlus size={19} aria-hidden="true"/></span>
        <span className="min-w-0 flex-1"><span className="block text-[15px] font-bold">Meu catálogo</span><span className="block text-[12px] text-white/60">Crie os seus passeios, translados, veículos e temporadas</span></span>
        <ArrowRight size={18} className="shrink-0 text-white/50" aria-hidden="true"/>
      </Link>
      {/* Abas no estilo de app de banco: três quadrados com o total ativo */}
      <div className="mt-3 grid grid-cols-3 gap-2 lg:col-start-1 lg:row-start-2" role="tablist" aria-label="Tipo de serviço">
        {SECOES.map(([id, rot, Ic]) => <button key={id} type="button" role="tab" aria-selected={secao === id} onClick={() => ir(id)}
          className={`flex flex-col items-start gap-1 rounded-2xl p-3 text-left transition-colors ${secao === id ? 'bg-[#121214] text-white' : 'bg-white text-gray-700 ring-1 ring-gray-200'}`}>
          <Ic size={18} aria-hidden="true" className={secao === id ? 'text-brand' : 'text-gray-500'} />
          <span className="text-[13px] font-semibold">{rot}</span>
          <span className={`text-[12px] ${secao === id ? 'text-white/60' : 'text-gray-500'}`}>{contagem[id][0]} de {contagem[id][1]}</span>
        </button>)}
      </div>
      {soFixos && secao !== 'veiculos' && <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-[13px] text-amber-900">No plano Essencial a loja só mostra serviços de valor fixo. Os sob cotação fazem parte do Completo.</p>}
      {erro && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{erro}</p>}
    </div>

    {secao === 'passeios' && <section aria-label="Passeios" className="mt-2">
      {!passeios.length && <Vazio Ic={Compass} texto="Nenhum passeio no catálogo." />}
      {agrupar(passeios, (t) => t.categories?.name || 'Sem categoria').map(([cat, itens]) => <Fileira key={cat} titulo={cat} total={`${itens.filter((t) => ligado('tour', t)).length}/${itens.length}`}>
        {itens.map((t) => { const on = ligado('tour', t); const d = duracao(t.duration_hours)
          return <article key={t.id} className={`flex w-[164px] shrink-0 snap-start flex-col overflow-hidden rounded-2xl border bg-white transition-opacity lg:w-[190px] ${on ? 'border-gray-200' : 'border-gray-200 opacity-55'}`}>
            <div className="aspect-[4/3] bg-gradient-to-br from-orange-300 to-amber-200">{t.cover_image_url ? <img src={t.cover_image_url} alt="" loading="lazy" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-white/70"><Compass size={26} /></div>}</div>
            <div className="flex flex-1 flex-col p-2.5"><p className="line-clamp-2 min-h-[2.5em] text-[13px] font-semibold leading-tight text-gray-900">{t.name}</p>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[11.5px] text-gray-500">{d && <span className="inline-flex items-center gap-0.5"><Clock size={11} aria-hidden="true" />{d}</span>}{t.max_people && <span className="inline-flex items-center gap-0.5"><Users size={11} aria-hidden="true" />{t.max_people}</span>}{t.quote_only && <span className="font-semibold text-gray-700">Sob cotação</span>}</p>
              <div className="mt-auto"><Situacao on={on} bloqueado={bloqueado(t)} nome={t.name} onClick={() => mut.mutate({ tipo: 'tour', id: t.id, ligar: !on })}/></div></div>
          </article> })}
      </Fileira>)}
    </section>}

    {secao === 'rotas' && <section aria-label="Rotas" className="mt-2">
      {!rotas.length && <Vazio Ic={ArrowRight} texto="Nenhuma rota no catálogo." />}
      {agrupar(rotas, (r) => r.transfers?.name || r.transfer?.name || 'Sem categoria').map(([cat, itens]) => <Fileira key={cat} titulo={cat} total={`${itens.filter((r) => ligado('transfer', r)).length}/${itens.length}`}>
        {itens.map((r) => { const on = ligado('transfer', r)
          return <article key={r.id} className={`flex w-[200px] shrink-0 snap-start flex-col rounded-2xl border bg-white p-3 transition-opacity lg:w-[230px] ${on ? 'border-gray-200' : 'border-gray-200 opacity-55'}`}>
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-teal-50 text-teal-600"><RouteIcon size={18} aria-hidden="true" /></span>
            <p className="mt-2 text-[13px] font-semibold leading-snug text-gray-900">{r.origin_name}</p>
            <p className="flex items-center gap-1 text-[13px] font-semibold leading-snug text-gray-900"><ArrowRight size={13} className="shrink-0 text-gray-400" aria-hidden="true" />{r.destination_name}</p>
            <p className="mt-1 text-[12px] text-gray-500">{(!r.quote_only && brl(r.default_price)) || 'Sob cotação'}{r.night_fee ? <span className="ml-1 inline-flex items-center gap-0.5"><Moon size={11} aria-hidden="true" />+{brl(r.night_fee)}</span> : null}</p>
            <div className="mt-auto"><Situacao on={on} bloqueado={bloqueado(r)} nome={r.origin_name + ' para ' + r.destination_name} onClick={() => mut.mutate({ tipo: 'transfer', id: r.id, ligar: !on })}/></div>
          </article> })}
      </Fileira>)}
    </section>}

    {secao === 'veiculos' && <section aria-label="Veículos" className="mt-2">
      <div className="mx-4 mt-3 flex items-start gap-3 rounded-2xl bg-[#121214] p-3.5 text-white sm:mx-0">
        <Car size={18} className="mt-0.5 shrink-0 text-brand" aria-hidden="true" />
        <div className="min-w-0 flex-1 text-[13px]"><p>Escolha com quais veículos você trabalha: valem na loja e nos pedidos que você recebe. Passeio compartilhado chega se você tem pelo menos um dos veículos dele. Os que aparecem como "Não liberado" dependem da administração.</p>
          {ADMIN_WHATSAPP && <a href={`https://wa.me/${ADMIN_WHATSAPP}?text=${waMsg}`} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1.5 font-semibold text-sky-400"><MessageCircle size={14} aria-hidden="true" />Solicitar mudança</a>}</div>
      </div>
      {!veiculos.length && <Vazio Ic={Car} texto="Nenhum veículo liberado ainda." />}
      {agrupar(veiculos, (v) => TIPO_VEICULO[v.vehicle_type] || v.vehicle_type || 'Outro').map(([cat, itens]) => <Fileira key={cat} titulo={cat} total={`${itens.filter((v) => opera(v)).length}/${itens.length}`}>
        {itens.map((v) => { const on = opera(v)
          return <article key={v.id} className={`w-[164px] shrink-0 snap-start overflow-hidden rounded-2xl border border-gray-200 bg-white sm:w-[190px] ${on ? '' : 'opacity-60'}`}>
            <div className="aspect-[4/3] bg-gray-100">{v.image_url ? <img src={v.image_url} alt="" loading="lazy" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-gray-400"><Car size={28} /></div>}</div>
            <div className="p-2.5"><p className="truncate text-[13px] font-semibold text-gray-900">{v.name}</p>
              <p className="mt-0.5 inline-flex items-center gap-1 text-[11.5px] text-gray-500"><Users size={11} aria-hidden="true" />{v.seat_capacity} lugares</p>
              {on || daAgencia(v)
                ? <div className="mt-2 flex items-center justify-between border-t border-gray-100 pt-2"><span className={`text-[12px] font-semibold ${on ? 'text-brand' : 'text-gray-400'}`}>{on ? 'Trabalho' : 'Não trabalho'}</span>
                    <Chave ligada={on} rotulo={(on ? 'Deixar de trabalhar com ' : 'Trabalhar com ') + v.name} onClick={() => mut.mutate({ tipo: 'vehicle', id: v.id, ligar: !on })} /></div>
                : <p className="mt-2 inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-500"><MinusCircle size={12} aria-hidden="true" />Não liberado</p>}</div>
          </article> })}
      </Fileira>)}
    </section>}
  </div>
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
