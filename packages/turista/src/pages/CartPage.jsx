import { logoDaMarca, nomeDaMarca, lojaAberta, diaFechado } from '../lib/lojaAberta'
import { useTelas } from '../lib/useTelas'
import SinalDaLoja from '../components/SinalDaLoja'
import { useState, useEffect, useMemo, useRef } from 'react'
import ServicosAdicionais from '../components/ServicosAdicionais'
import VeiculosSobCotacao from '../components/VeiculosSobCotacao'
import { useVeiculosSobCotacao } from '../lib/veiculosSobCotacao'
import { abrirCotacao, marcadosParaCotar } from '../lib/pedirCotacao'
import SharedPassengerInput, { nextSharedPassengerCount } from '../components/tours/SharedPassengerInput'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useQueries, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  ShoppingCart, Trash2, Calendar, Clock, Users, Car, MapPin, Pencil,
  CheckCircle2, AlertTriangle, Loader2, Send, X, Plus, Minus, ChevronRight, ChevronLeft, ChevronDown, ChevronUp, Sparkles,
  Check,
} from 'lucide-react'
import SeloDaLoja from '../components/SeloDaLoja'
import { draftFromTour } from '../lib/cartDraft'
import { camposDaEscolha, embarqueDoItem, embarqueEscolhido, embarqueNoItem, embarquesDe, embarqueUnico, itemComEmbarqueDoCadastro } from '../lib/embarqueFixo'
import EscolherEmbarque from '../components/EscolherEmbarque'
import PontoDeEmbarque from '../components/PontoDeEmbarque'
import { ehSobCotacao, linkCotacaoDoPasseio } from '../lib/sobCotacao'
import { useRegion } from '../contexts/RegionContext'
import { useCart } from '../contexts/CartContext'
import { useAuth } from '../contexts/AuthContext'
import { api, consultaTemporadas } from '../lib/api'
import { duracao } from '../lib/formato'
import { lerOferta } from '../lib/oferta'
import { useTelaPc } from '../lib/telaPc'
import { reais } from '../lib/sinal'
import { itemMissing, requestPayloadFor, resumoDosVeiculos } from '../lib/cartCheckout'
import { getPartner as getPartnerAttribution } from '../lib/partner'
import { getPreferredOp } from '../lib/preferredOp'
import { getAffiliate as getAffiliateAttribution } from '../lib/affiliate'
import { indicarPorCodigo } from '../lib/indicacao'
import { lojaAtual } from '../lib/lojaAtual'
import { PlaceInput } from './Transfers'
import { format, startOfDay } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import DateSheet from '../components/DateSheet'
import RoteiroTrilha, { extrairParadas } from '../components/RoteiroTrilha'
import PedidoDividido from '../components/PedidoDividido'
import { divisaoDoErro, emPartes } from '../lib/pedidoDividido'
import { highSeasonMonthSet, acrescimoDoDia, rotuloDoDia } from '../lib/season'
import './ToursVisual2026.css'

const fmt = reais
const todayIso = () => format(new Date(), 'yyyy-MM-dd')
const base = import.meta.env.BASE_URL

/* ── Cabeçalho da marca no carrinho ─────────────────────────────
   Logo + assinatura da Turiva, com um degradê suave de areia/pôr do sol —
   dá o tom "viagem" logo na abertura. Quando a reserva veio pelo link de um
   operador, mostra "Reservando com <nome>", que é a promessa da venda direta. */
function CartHeader({ count, partnerName }) {
  const navigate = useNavigate(), { linha } = useTelas()
  return (
    <header className="t2026-cart-header relative overflow-hidden bg-gradient-to-b from-[#FFF3E6] to-white">
      {/* Sol/brilho decorativo, discreto, à direita */}
      <div className="pointer-events-none absolute -top-10 -right-10 w-32 h-32 rounded-full bg-gradient-to-br from-[#FFB067]/40 to-transparent blur-2xl" />
      <div className="relative px-4 pt-3 pb-2.5 lg:mx-auto lg:flex lg:max-w-[1080px] lg:items-center lg:gap-3 lg:px-6 lg:py-4">
        <div className="flex items-center justify-between lg:contents">
          <div className="flex items-center gap-2 min-w-0">
            <button
              onClick={() => navigate(-1)}
              aria-label="Voltar"
              className="w-8 h-8 rounded-full bg-white/80 shadow-sm flex items-center justify-center active:scale-95 transition-transform shrink-0"
            >
              <ChevronLeft size={18} className="text-gray-700" />
            </button>
            <img src={logoDaMarca()} alt="" className="w-8 h-8 rounded-lg shrink-0 lg:hidden" />
            <div className="min-w-0 leading-none lg:hidden">
              <p className="font-giro font-bold text-[15px] text-gray-900 tracking-[0.02em]">{nomeDaMarca('TURIVA')}<SeloDaLoja /></p>
              <p className="text-[10px] text-brand font-semibold mt-0.5">{lojaAberta() ? linha : 'Viagens que ficam'}</p>
            </div>
          </div>
          {count > 0 && (
            <span className="t2026-cart-count shrink-0 inline-flex items-center gap-1.5 bg-white shadow-sm rounded-full pl-2.5 pr-3 py-1 lg:order-last lg:ml-auto">
              <ShoppingCart size={13} className="text-brand" />
              <span className="text-[13px] font-extrabold text-gray-900">{count}</span>
              <span className="text-[11px] text-gray-500">{count === 1 ? 'serviço' : 'serviços'}</span>
            </span>
          )}
        </div>

        {/* Título compacto na mesma linha da assinatura — o "Meu carrinho"
            grande com respiro comia meia dobra numa tela já comprida. */}
        <div className="mt-2 flex items-baseline gap-2 flex-wrap lg:mt-0">
          <h1 className="font-giro font-bold text-[19px] lg:text-[22px] text-gray-900 leading-tight">Meu carrinho</h1>
          <p className="text-[12px] text-gray-500">
            {count > 0 ? '· Tudo pronto para viver Jeri?' : '· Monte a sua viagem'}
          </p>
        </div>

        {partnerName && (
          <div className="mt-1.5 inline-flex items-center gap-2 bg-emerald-50 text-emerald-700 rounded-full px-2.5 py-1">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            <span className="text-[11.5px] font-semibold">Reservando com <b>{partnerName}</b></span>
          </div>
        )}
      </div>
    </header>
  )
}

// Relógio de referência das regras de antecedência: America/Fortaleza (UTC-3),
// o mesmo fuso que o servidor usa para validar cutoff e antecedência mínima.
function fortalezaNow() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Fortaleza',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date())
  const get = (t) => parts.find((x) => x.type === t)?.value
  return {
    todayIso: `${get('year')}-${get('month')}-${get('day')}`,
    minutes:  Number(get('hour')) * 60 + Number(get('minute')),
  }
}
const toMin = (hhmm) => hhmm ? Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5)) : null
const fromMin = (m) => `${String(Math.floor((m % 1440) / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const nextDayIso = (iso) => format(new Date(new Date(`${iso}T12:00:00`).getTime() + 86400000), 'yyyy-MM-dd')

// Antecedência mínima para o MESMO dia: transfers 4h (transfer_min_advance_hours),
// passeios 30min. Passeio também respeita o cutoff (padrão meio-dia).
const LEAD_MINUTES = { transfer: 240, tour: 30 }

function dayLabel(iso) {
  if (!iso) return '—'
  try { return format(new Date(`${iso}T12:00:00`), "d 'de' MMM", { locale: ptBR }) }
  catch { return iso }
}

// Campos que faltam (itemMissing) → chips de ação. Agrupa variações de veículo
// e não repete o mesmo campo. Cada chip abre o editor para preencher e fechar.
function missingChips(miss = []) {
  const out = []
  const add = (key, Icon, label) => { if (!out.some((c) => c.key === key)) out.push({ key, Icon, label }) }
  for (const m of miss) {
    if (m === 'data') add('data', Calendar, 'Escolher data')
    else if (m === 'horário') add('hora', Clock, 'Escolher horário')
    else if (m === 'pessoas') add('pessoas', Users, 'Nº de pessoas')
    else if (m.startsWith('veículo')) add('veiculo', Car, 'Selecionar veículo')
    else if (m === 'local de saída' || m === 'origem') add('origem', MapPin, 'Local de saída')
    else if (m === 'destino') add('destino', MapPin, 'Destino')
    else add(m, AlertTriangle, m)
  }
  return out
}

// Seletor de Privativo × Compartilhado direto no card (passeios): é a escolha
// que muda o PREÇO, então fica à mão, sem abrir o editor. Só troca o modo do
// item (e zera veículos no compartilhado); o valor final é calculado ao
// completar os detalhes. Modo indisponível aparece desabilitado, com o motivo.
function ModoCard({ item, onChange }) {
  if (item.kind === 'transfer') return null
  const allowsPrivate = item.allows_private !== false
  const allowsShared  = !!item.allows_shared
  if (!allowsPrivate && !allowsShared) return null
  const mode = item.mode === 'shared' ? 'shared' : 'private'
  const pp = Number(item.shared_price_per_person) || 0
  const opts = [
    { id: 'private', label: 'Privativo',     Icon: Car,   ok: allowsPrivate, hint: 'Veículo só para o seu grupo' },
    { id: 'shared',  label: 'Compartilhado', Icon: Users, ok: allowsShared,  hint: pp ? `${fmt(pp)} por pessoa` : 'Preço por pessoa' },
  ]
  return (
    <div className="px-3 pt-2">
      <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wide mb-1.5">Tipo de passeio</p>
      <div className="grid grid-cols-2 gap-2">
        {opts.map(({ id, label, Icon, ok, hint }) => (
          <button
            key={id}
            onClick={() => ok && onChange(id)}
            disabled={!ok}
            className={`rounded-xl border px-2.5 py-2 text-left transition-colors ${
              !ok ? 'border-gray-100 bg-gray-50 opacity-60 cursor-not-allowed'
                : mode === id ? 'border-brand bg-brand/5' : 'border-gray-200 bg-white'
            }`}
          >
            <span className={`inline-flex items-center gap-1.5 text-[12.5px] font-bold ${
              !ok ? 'text-gray-400' : mode === id ? 'text-brand' : 'text-gray-700'
            }`}>
              <Icon size={13} /> {label}
            </span>
            <span className="block text-[10px] text-gray-400 leading-snug mt-0.5">
              {ok ? hint : 'Não disponível neste passeio'}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

/* ── Edição de um item (bottom sheet) ───────────────────────────
   Obrigatórios: data, horário, pessoas, veículo(s) e (passeio) local de
   saída. Aumentou pessoas → precisa de capacidade: o Salvar só ativa quando
   tudo está preenchido E os veículos comportam o grupo. */
function EditSheet({ item, onSave, onClose, inline = false, focus = null }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { region } = useRegion()
  const isTransfer = item.kind === 'transfer'
  const [dateIso, setDateIso]   = useState(item.dateIso || '')
  const [time, setTime]         = useState(item.time || '')
  const [people, setPeople]     = useState(item.people || 1)
  const [originText, setOrigin] = useState(item.origin_text || '')
  // Coordenadas do ponto de embarque quando o cliente ESCOLHE um lugar da lista
  // do buscador. Alimentam o pin de localização que o motorista recebe no
  // WhatsApp. Texto livre (sem escolher da lista) fica sem coordenada → sem pin.
  const [originGeo, setOriginGeo] = useState(() =>
    item.pickup_latitude != null
      ? { lat: item.pickup_latitude, lon: item.pickup_longitude, name: item.pickup_place_name || item.origin_text || '' }
      : null)
  const [vehicles, setVehicles] = useState(() => (item.vehicles || []).map((v) => ({ ...v })))
  // Privativo x compartilhado mudou de lugar: era um seletor no topo da tela
  // de Passeios, hoje é decisão por item, aqui, junto do que ela muda.
  const [mode, setMode] = useState(item.mode === 'shared' ? 'shared' : 'private')
  const compartilhado = !isTransfer && mode === 'shared'
  // Com os veículos saindo da vitrine, o carrinho virou o único lugar de
  // escolha: rascunho sem veículo já abre com a lista aberta, senão o turista
  // via só um link discreto e não sabia onde escolher.
  const [showExtras, setShowExtras] = useState(
    () => (item.vehicles || []).filter((v) => v.qty > 0 && !v.servico).length === 0,
  )

  // Capacidades/preços reais vêm da API — rascunhos antigos podem não ter a
  // capacidade gravada, e sem ela a regra "pessoas × lugares" não fecha.
  // Também alimenta o "Adicionar outro veículo".
  const { data: tourVehiclesData, isFetched: tvFetched } = useQuery({
    queryKey: ['cart-edit-tour-vehicles', item.id, region?.id],
    queryFn:  () => api.getTourVehicles(item.id),
    enabled:  !isTransfer,
    staleTime: 5 * 60 * 1000,
  })
  // Quais modos o passeio aceita e quanto custa por pessoa: a fonte é o
  // catálogo, não o rascunho. Rascunho salvo antes destes campos existirem não
  // os traz, e sem isto o seletor de modo nunca apareceria para quem já tinha
  // itens no carrinho. Mesma chave do CartItemDetails — a consulta é uma só.
  const { data: tourInfo } = useQuery({
    queryKey: ['cart-item-detail', item.id],
    queryFn:  () => api.getTour(item.id),
    enabled:  !isTransfer,
    staleTime: 5 * 60 * 1000,
  })
  // Local de embarque do cadastro: aparece pronto. Com vários, o cliente escolhe um
  // deles; sem nenhum, informa de onde sai.
  const locais = isTransfer ? [] : tourInfo ? embarquesDe(tourInfo) : item.embarque_opcoes || []
  const variosLocais = locais.length > 1
  const embarque = isTransfer || variosLocais ? null : tourInfo ? embarqueUnico(tourInfo) : embarqueDoItem(item)
  const temLocal = !!embarque || (variosLocais ? !!embarqueEscolhido(locais, originText) : !!originText.trim())
  const perdeuEmbarque = !!tourInfo && !embarque && (!!item.embarque_fixo || (!!item.embarque_opcoes && !variosLocais))
  useEffect(() => { if (perdeuEmbarque) { setOrigin(''); setOriginGeo(null) } }, [perdeuEmbarque])
  const localDeSaida = embarque
    ? (tourInfo ? embarqueNoItem(tourInfo) : {})
    : variosLocais ? camposDaEscolha(locais, originText)
    : { embarque_fixo: false, embarque_opcoes: null, embarque_orientacao: null, origin_text: originText.trim(), pickup_latitude: originGeo?.lat ?? null, pickup_longitude: originGeo?.lon ?? null, pickup_place_name: originGeo?.name || null }
  const allowsPrivate = tourInfo ? tourInfo.is_private_enabled !== false : item.allows_private !== false
  const allowsShared  = tourInfo ? !!tourInfo.is_shared_enabled        : !!item.allows_shared
  // O bloco aparece em TODO passeio, mesmo quando só um modo é vendido: a
  // opção indisponível fica desabilitada com o motivo. Escondendo o bloco
  // inteiro, quem procurava a escolha não sabia se o passeio não aceita ou se
  // o app estava com defeito.
  const mostraModo = !isTransfer && (allowsPrivate || allowsShared)

  // Frota da ROTA (matriz veículo × rota), não a frota inteira.
  //
  // O carrinho listava todo veículo com `is_transfer_allowed`, para qualquer
  // rota: no trecho aéreo apareciam Hilux e Jardineira ao lado do helicóptero.
  // Além de confundir, a solicitação seguia para o operador errado — o
  // filtro de frota olha os veículos da reserva. A vitrine de Translados já
  // consultava esta rota (`/routes/:id/vehicles`); o carrinho ficou para trás,
  // e agora ele é o único lugar onde se escolhe veículo.
  const { data: routeVehiclesData, isFetched: rvFetched } = useQuery({
    queryKey: ['cart-edit-route-vehicles', item.id, item.region_id],
    queryFn:  () => api.getRouteVehicles(item.id, item.region_id ? { region_id: item.region_id } : {}),
    enabled:  isTransfer,
    staleTime: 5 * 60 * 1000,
  })

  // A lista geral só socorre o PASSEIO sem matriz própria. Para transfer não há
  // recuo: a própria API já devolve a frota comum quando a rota não tem regra
  // (tirando os veículos restritos, como o helicóptero). Cair na lista geral
  // aqui traria o problema de volta.
  // Serviço adicional (o guia, is_transport = false) vem na mesma lista do
  // passeio, mas não é transporte: um passeio só com o guia na matriz ainda
  // está "sem veículo" e usa a lista geral, como antes.
  // (memo: entra nas dependências de `available`, que dispara a hidratação)
  const transporteDoPasseio = useMemo(
    () => (tourVehiclesData || []).filter((v) => v.is_transport !== false),
    [tourVehiclesData],
  )
  // Os que fazem o serviço e não têm valor saem por cotação, nunca por R$ 0: a
  // lista geral só entra quando também não há nenhum desses.
  const { lista: semValor, pronto: semValorLido } = useVeiculosSobCotacao(isTransfer ? 'transfer' : 'tour', item.id, region?.id || item.region_id, !compartilhado)
  const cotaveis = semValor.some((v) => v.is_transport !== false)
  const needAll = !isTransfer && tvFetched && transporteDoPasseio.length === 0 && semValorLido && !cotaveis
  const { data: allVehiclesData } = useQuery({
    queryKey: ['cart-edit-all-vehicles'],
    queryFn:  () => api.getVehicles({ is_active: 'true' }),
    enabled:  needAll,
    staleTime: 5 * 60 * 1000,
  })

  // Rascunho vindo da vitrine ainda não tem veículo; o preço da rota vem em
  // `unit_price`. Sem essa reserva, todo veículo adicionado sairia por R$ 0.
  const unitPrice = isTransfer ? (Number(item.unit_price) || 0) : null
  const available = useMemo(() => {
    const all = Array.isArray(allVehiclesData) ? allVehiclesData : (allVehiclesData?.vehicles || [])
    if (isTransfer) {
      const daRota = Array.isArray(routeVehiclesData) ? routeVehiclesData : (routeVehiclesData?.vehicles || [])
      // O preço é da combinação ROTA × VEÍCULO, devolvido pela API. Rotas
      // antigas sem matriz recebem base_price=default_price da própria API.
      // Nunca copiar para a Hilux o valor que veio da Jardineira (nem vice-versa).
      return daRota
        .filter((v) => v.is_transfer_allowed !== false && v.is_active !== false && v.is_transport !== false)
        .map((v) => ({
          id: v.id, name: v.name,
          price: v.base_price != null ? Number(v.base_price) : unitPrice,
          cap: v.seat_capacity || null, image_url: v.image_url || null,
        }))
    }
    // Serviço só com o preço do passeio (matriz ou preço padrão do serviço): na
    // lista geral não há preço, e ele sairia por R$ 0.
    const transporte = transporteDoPasseio.length || !needAll ? transporteDoPasseio : all.filter((v) => v.is_transport !== false)
    const servicos = (tourVehiclesData || []).filter((v) => v.is_transport === false)
    return [...transporte, ...servicos]
      .filter((v) => v.is_tour_allowed !== false && v.is_private_allowed !== false && v.is_active !== false)
      .map((v) => {
        const servico = v.is_transport === false
        return { id: v.id, name: v.name, price: Number(v.base_price) || 0, cap: servico ? null : (v.seat_capacity || null), image_url: v.image_url || null, servico }
      })
  }, [isTransfer, tourVehiclesData, transporteDoPasseio, routeVehiclesData, allVehiclesData, unitPrice, needAll])

  // Preenche capacidade/preço que faltarem nos veículos já escolhidos. Também
  // reconhece o guia escolhido como veículo num rascunho antigo: vira serviço
  // (sem lugar, um por passeio).
  useEffect(() => {
    if (!available.length && !(isTransfer && rvFetched) && !semValor.length) return
    setVehicles((prev) => prev
      // Em translados, veículo retirado da matriz da rota não pode continuar
      // no carrinho com um preço antigo salvo no localStorage.
      .filter((v) => !isTransfer || !rvFetched || available.some((a) => a.id === v.id))
      // Perdeu o valor: agora só por cotação.
      .filter((v) => !semValor.some((s) => s.id === v.id))
      .map((v) => {
        const src = available.find((a) => a.id === v.id)
        if (!src) return v
        return {
          ...v,
          servico: src.servico,
          cap: src.servico ? null : (Number(v.cap) > 0 ? v.cap : src.cap),
          price: isTransfer ? src.price : (Number(v.price) > 0 ? v.price : src.price),
          image_url: v.image_url || src.image_url || null,
          ...(src.servico && v.qty > 1 ? { qty: 1 } : {}),
        }
      }))
  }, [available, isTransfer, rvFetched, semValor])

  // Passeio de modo único (o voo panorâmico só existe compartilhado): alinha o
  // rascunho ao que ele realmente aceita, senão sairia com modo e valor errados.
  useEffect(() => {
    if (isTransfer || !tourInfo) return
    if (mode === 'private' && !allowsPrivate && allowsShared) setMode('shared')
    else if (mode === 'shared' && !allowsShared && allowsPrivate) setMode('private')
  }, [isTransfer, tourInfo, allowsPrivate, allowsShared, mode])

  // Transporte e serviço adicional andam na mesma lista (vão juntos para a
  // reserva e para o preço), mas só o transporte conta lugar e "veículo".
  const transportes = vehicles.filter((v) => !v.servico)
  const extras = available.filter((a) => !a.servico && !vehicles.some((v) => v.id === a.id))
  const servicosDisponiveis = available.filter((a) => a.servico)
  // Serviço já escolhido que saiu da oferta continua à vista, para poder sair.
  const servicosLista = [
    ...servicosDisponiveis,
    ...vehicles.filter((v) => v.servico && !servicosDisponiveis.some((a) => a.id === v.id)),
  ]
  const servicoEscolhido = (id) => vehicles.some((v) => v.id === id && v.qty > 0)

  // Compartilhado cobra por pessoa; privativo soma os veículos escolhidos.
  const precoPorPessoa = Number(tourInfo?.shared_price_per_person ?? item.shared_price_per_person) || 0
  const totalVeiculos = vehicles.reduce((s, v) => s + (Number(v.price) || 0) * (v.qty || 0), 0)
  const subtotal = compartilhado ? precoPorPessoa * people : totalVeiculos
  const qtyTotal = transportes.reduce((s, v) => s + (v.qty || 0), 0)
  const capsKnown = transportes.length > 0 && transportes.every((v) => Number(v.cap) > 0)
  const capacity  = capsKnown ? transportes.reduce((s, v) => s + (Number(v.cap) || 0) * (v.qty || 0), 0) : null
  const capacityOk = compartilhado || !capsKnown || capacity >= people

  // Sugestão quando falta lugar: o menor veículo que cobre o déficit
  // (senão o maior disponível) — existente ou do catálogo.
  const suggestion = useMemo(() => {
    if (capacityOk || !capsKnown) return null
    const deficit = people - capacity
    const pool = [...transportes, ...extras].filter((v) => Number(v.cap) > 0)
    if (!pool.length) return null
    const fits = pool.filter((v) => v.cap >= deficit).sort((a, b) => a.cap - b.cap)
    return fits[0] || pool.sort((a, b) => b.cap - a.cap)[0]
  }, [capacityOk, capsKnown, people, capacity, transportes, extras])

  // Sem valor: sai do carrinho para o pedido de cotação, com o que já foi
  // preenchido. Rascunho sem veículo escolhido sai do carrinho quando o pedido vai.
  function cotar(v) {
    abrirCotacao(navigate, isTransfer ? 'transfer' : 'tour', item.id, {
      marcados: marcadosParaCotar(v, vehicles, people), data: dateIso, hora: time, pessoas: people,
      origem: !embarque && originText.trim() ? { nome: originText.trim(), lat: originGeo?.lat ?? null, lon: originGeo?.lon ?? null } : null,
      ...(transportes.some((x) => x.qty > 0) ? {} : { carrinho: item.id }),
    })
  }

  function addVehicle(a) {
    setVehicles((prev) => {
      const i = prev.findIndex((v) => v.id === a.id)
      if (i >= 0) return prev.map((v, j) => j === i ? { ...v, qty: (v.qty || 0) + 1 } : v)
      return [...prev, { id: a.id, name: a.name, qty: 1, price: a.price, cap: a.cap, image_url: a.image_url || null }]
    })
  }

  // Serviço adicional: liga/desliga, um por passeio.
  function toggleServico(s) {
    setVehicles((prev) => (prev.some((v) => v.id === s.id && v.qty > 0)
      ? prev.filter((v) => v.id !== s.id)
      : [...prev.filter((v) => v.id !== s.id),
         { id: s.id, name: s.name, qty: 1, price: s.price, cap: null, image_url: s.image_url || null, servico: true }]))
  }

  // Alta temporada (cor no calendário) — mesmas regras das telas de seleção.
  const { data: seasonsData } = useQuery({
    ...consultaTemporadas(item.region_id, isTransfer ? 'transfer' : 'tour', item.id, { conferir: item.kind !== 'parking' }),
    staleTime: 10 * 60 * 1000,
    retry: 3,               // API pode estar “acordando” (Render) — não desistir na 1ª
    refetchOnWindowFocus: true,
  })
  const highSeasonMonths = highSeasonMonthSet(seasonsData || [])

  // Acréscimo de data (alta temporada OU feriado) com a MESMA conta do
  // servidor. Sem isto o carrinho somava só os veículos: o cliente via R$ 500
  // num feriado de +20% e o servidor cobrava R$ 600 no checkout — a diferença
  // só aparecia depois de ele decidir comprar.
  const acrescimoData = acrescimoDoDia(dateIso, seasonsData || [], subtotal)
  const rotuloData    = acrescimoData > 0 ? rotuloDoDia(dateIso, seasonsData || []) : null
  const total         = Math.round((subtotal + acrescimoData) * 100) / 100

  // Chip "Escolher data" já abre o calendário: quando o editor entra focado
  // na data, o DateSheet nasce aberto — um toque a menos.
  const [showDate, setShowDate] = useState(() => focus === 'date')

  // Regras de antecedência (mesmo relógio do servidor — America/Fortaleza):
  // • Transfer: 4h de antecedência. • Passeio: cutoff do serviço (padrão
  //   meio-dia) + 30min de folga. Se o mínimo passa da meia-noite, rola p/ amanhã.
  const { todayIso: fToday, minutes: nowMin } = fortalezaNow()
  const cutoffMin  = toMin(item.booking_cutoff_time || null) ?? (isTransfer ? null : 720)
  // Antecedência por serviço (admin define no catálogo). Se ausente, usa o padrão.
  const perServiceLead = item.min_advance_hours != null ? Number(item.min_advance_hours) * 60 : null
  const lead       = perServiceLead ?? LEAD_MINUTES[isTransfer ? 'transfer' : 'tour']
  const earliestTodayMin = nowMin + lead
  const afterCutoff = cutoffMin != null && nowMin >= cutoffMin
  const rollsToTomorrow = afterCutoff || earliestTodayMin >= 1440
  const minDateIso = rollsToTomorrow ? nextDayIso(fToday) : fToday
  const minDate    = startOfDay(new Date(`${minDateIso}T12:00:00`))

  // Janela de operação do serviço (migration 069): ex.: buggy só sai das 06:00
  // às 12:00. Nula = qualquer horário. Combina com a antecedência: no MESMO
  // dia o horário mínimo é o mais restritivo entre os dois.
  const winStart = toMin(item.service_window_start || tourInfo?.service_window_start || null)
  const winEnd   = toMin(item.service_window_end   || tourInfo?.service_window_end   || null)
  const sameDay  = dateIso === fToday
  // Se hoje a janela já passou, não há horário possível — empurra para amanhã.
  const semHorarioHoje = winEnd != null && sameDay && earliestTodayMin > winEnd

  // ── Horários OFERECIDOS (lista, não roda livre) ─────────────────────────
  // O seletor nativo de horário (iOS) ignora min/max e deixava rolar até 23:58
  // — dava para agendar passeio de madrugada, e só o "Salvar" barrava depois.
  // Uma LISTA de horários válidos resolve na origem: o que não pode nem aparece.
  //
  // Faixa: a janela do serviço (admin) quando existe; senão um padrão. Passeio
  // sem janela usa horário DIURNO (05:00–18:00) — não se faz passeio à noite.
  // Translado sem janela fica livre: transfer de aeroporto de madrugada é real.
  const SLOT_STEP = 30
  const faixaIni = winStart ?? (isTransfer ? 0 : 5 * 60)
  const faixaFim = winEnd   ?? (isTransfer ? 23 * 60 + 30 : 18 * 60)
  // No mesmo dia, respeita também a antecedência mínima.
  const primeiroSlot = Math.max(faixaIni, sameDay ? earliestTodayMin : 0)
  const horariosDisponiveis = (() => {
    const out = []
    const ini = Math.ceil(primeiroSlot / SLOT_STEP) * SLOT_STEP
    for (let m = ini; m <= faixaFim; m += SLOT_STEP) out.push(fromMin(m))
    return out
  })()
  // Preserva um horário já salvo fora da grade (ex.: escolhido antes desta
  // regra), para não sumir da tela sem o cliente perceber.
  const opcoesHorario = time && !horariosDisponiveis.includes(time)
    ? [time, ...horariosDisponiveis]
    : horariosDisponiveis

  const dateOk = !!dateIso && !diaFechado(dateIso, seasonsData) && dateIso >= minDateIso && !semHorarioHoje
  const dentroDaJanela = !time || (
    (winStart == null || toMin(time) >= winStart) &&
    (winEnd   == null || toMin(time) <= winEnd)
  )
  const timeOk = !!time && (!sameDay || toMin(time) >= earliestTodayMin) && dentroDaJanela

  const janelaLabel = (winStart != null && winEnd != null)
    ? `${fromMin(winStart)} às ${fromMin(winEnd)}`
    : winStart != null ? `a partir das ${fromMin(winStart)}`
    : winEnd   != null ? `até as ${fromMin(winEnd)}` : null

  let timeHint = null
  if (semHorarioHoje) {
    timeHint = `Este serviço opera ${janelaLabel} — não há mais horário para hoje. Escolha a partir de ${dayLabel(nextDayIso(fToday))}.`
  } else if (dateIso && !dateOk && afterCutoff) {
    timeHint = t('cartPg.editSheet.timeHintCutoff', { cutoff: item.booking_cutoff_time.slice(0, 5), date: dayLabel(minDateIso) })
  } else if (time && !dentroDaJanela) {
    timeHint = `Este serviço opera ${janelaLabel}. Escolha um horário dentro desse período.`
  } else if (time && sameDay && !timeOk && earliestTodayMin < 1440) {
    timeHint = t('cartPg.editSheet.timeHintLead', { time: fromMin(earliestTodayMin), lead: perServiceLead != null ? `${item.min_advance_hours}h` : isTransfer ? '4h' : '30min' })
  } else if (time && sameDay && !timeOk) {
    timeHint = t('cartPg.editSheet.timeHintNoMore', { date: dayLabel(nextDayIso(fToday)) })
  } else if (janelaLabel && !time) {
    // Ainda sem horário escolhido: mostra a janela como orientação, não erro.
    timeHint = `Horário de operação: ${janelaLabel}.`
  }

  const missing = []
  if (!dateOk) missing.push(t('cartPg.editSheet.missingDate'))
  if (!time) missing.push(t('cartPg.editSheet.missingTime'))
  else if (!timeOk) missing.push(t('cartPg.editSheet.missingTimeLead'))
  if (!(people >= 1)) missing.push(t('cartPg.editSheet.missingPeople'))
  if (!compartilhado && qtyTotal < 1) missing.push(t('cartPg.editSheet.missingVehicle'))
  if (!isTransfer && !temLocal) missing.push(t('cartPg.editSheet.missingOrigin'))
  const canSave = missing.length === 0 && capacityOk
  // Editor focado num só campo (chip do card): salva parcial. O botão fica
  // sempre ativo — o que o cliente escolheu ali é gravado, e o restante segue
  // pendente no card. Sem foco (editor completo) mantém a trava de tudo cheio.
  const podeSalvar = focus ? true : canSave

  function bump(idx, delta) {
    setVehicles((prev) => prev.map((v, i) => i === idx ? { ...v, qty: Math.max(0, (v.qty || 0) + delta) } : v))
  }

  function save() {
    if (!podeSalvar) return
    onSave({
      ...item,
      dateIso, time, people,
      ...(isTransfer ? {} : { mode, ...localDeSaida }),
      // No compartilhado o veículo não faz parte do pedido — guardar os que
      // sobraram de uma passagem pelo privativo mandaria veículo no payload.
      vehicles: compartilhado ? [] : vehicles,
      total,
    })
  }

  // Portal para o <body>: dentro da árvore da página, um ancestral com
  // transform vira o bloco de contenção do position:fixed e a folha ia parar
  // abaixo da dobra — o fundo escurecia e nada aparecia. No celular ela ocupa
  // a viewport inteira (dvh acompanha a barra do navegador); em telas grandes
  // continua o cartão centralizado.
  // Check verde ao lado do rótulo quando o campo está preenchido/válido — é o
  // "fica verdinho" pedido, para o cliente ver de relance o que já resolveu.
  const Ok = ({ on }) => on
    ? <CheckCircle2 size={12} className="text-emerald-500 shrink-0" />
    : null
  const LBL = 'text-[11px] font-bold text-gray-500 uppercase tracking-wide inline-flex items-center gap-1'

  // ── Foco num único campo (chip do card) ────────────────────────────────
  // O chip abre DIRETO o seu seletor — nada de tela cheia com um campo só.
  // Data → calendário; horário → lista de horários; local → buscador;
  // veículo → contador de pessoas + veículos. Salva e fecha na escolha.
  if (focus) {
    // Total parcial recalculado com o acréscimo da data efetiva.
    const totalCom = (dISO) => {
      const acr = acrescimoDoDia(dISO ?? dateIso, seasonsData || [], subtotal)
      return Math.round((subtotal + acr) * 100) / 100
    }
    const commit = (patch = {}) => onSave({
      ...item,
      dateIso, time, people,
      ...(isTransfer ? {} : { mode, ...localDeSaida }),
      vehicles: compartilhado ? [] : vehicles,
      total: totalCom(patch.dateIso),
      ...patch,
    })

    // Data: o próprio calendário, sem invólucro extra. Escolheu → salva → fecha.
    if (focus === 'date') {
      return (
        <DateSheet
          value={dateIso ? new Date(`${dateIso}T12:00:00`) : minDate}
          onChange={(d) => commit({ dateIso: format(d, 'yyyy-MM-dd') })}
          onClose={onClose}
          minDate={minDate}
          seasons={seasonsData || []}
          highSeasonMonths={highSeasonMonths}
        />
      )
    }

    const podeVeiculo = people >= 1 && (compartilhado || (qtyTotal >= 1 && capacityOk))
    const titulo = focus === 'time' ? 'Escolher horário'
      : focus === 'local' ? (variosLocais ? t('tourDetailPg.fixedBoardingLabel') : t('cartPg.editSheet.originLabel'))
      : 'Pessoas e veículos'

    return createPortal(
      <>
        <div className="fixed inset-0 bg-black/40 z-[80]" onClick={onClose} />
        <div className={`fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] bg-white rounded-t-3xl z-[80] flex flex-col ${focus === 'local' && !variosLocais ? 'h-[88dvh]' : 'max-h-[85dvh]'}`}>
          <div className="flex justify-center pt-3 pb-1"><div className="w-10 h-1 bg-gray-200 rounded-full" /></div>
          <div className="flex items-center justify-between px-5 py-2 shrink-0">
            <p className="text-[16px] font-bold text-gray-900">{titulo}</p>
            <button onClick={onClose} aria-label={t('cartPg.editSheet.closeAria')} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center active:scale-95">
              <X size={14} className="text-gray-500" />
            </button>
          </div>

          <div className={`px-5 pb-[max(20px,env(safe-area-inset-bottom))] space-y-3 ${focus === 'local' && !variosLocais ? 'flex-1 overflow-visible' : 'overflow-y-auto'}`}>
            {/* ── Horário: grade de horários válidos; toca e fecha ── */}
            {focus === 'time' && (
              <>
                {timeHint && (
                  <p className="text-[11.5px] font-semibold text-amber-600 flex items-start gap-1.5">
                    <AlertTriangle size={13} className="shrink-0 mt-0.5" /> {timeHint}
                  </p>
                )}
                {opcoesHorario.length === 0 ? (
                  <p className="text-[13px] text-gray-500 py-4 text-center">Sem horário disponível para a data escolhida.</p>
                ) : (
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    {opcoesHorario.map((h) => (
                      <button
                        key={h}
                        onClick={() => commit({ time: h })}
                        className={`rounded-xl border px-2 py-3 text-[14px] font-bold active:scale-95 transition-transform ${
                          time === h ? 'border-brand bg-brand/5 text-brand' : 'border-gray-200 text-gray-800'
                        }`}
                      >
                        {h}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            {/* ── Sai de mais de um lugar: toca em um deles e fecha ── */}
            {focus === 'local' && variosLocais && (
              <EscolherEmbarque opcoes={locais} valor={originText} onChange={(e) => commit(camposDaEscolha(locais, e.nome))} className="pb-1" />
            )}

            {/* ── Local de saída: buscador; confirma e fecha ── */}
            {focus === 'local' && !variosLocais && (
              <>
                <PlaceInput
                  value={originText}
                  onChange={(v) => { setOrigin(v); setOriginGeo(null) }}
                  onPick={(p) => { if (p) { setOrigin(p.label || p.address || ''); setOriginGeo(p.lat != null ? { lat: p.lat, lon: p.lon, name: p.label || p.address } : null) } }}
                  placeholder={t('cartPg.editSheet.originPlaceholder')}
                  dotClass="bg-brand"
                />
                <button
                  onClick={() => commit({ origin_text: originText.trim() })}
                  disabled={!originText.trim()}
                  className="w-full bg-brand text-white font-bold rounded-2xl py-3.5 text-[14px] active:scale-[0.98] transition-transform disabled:opacity-50"
                >
                  {t('cartPg.editSheet.save')}
                </button>
              </>
            )}

            {/* ── Veículo: nº de pessoas + seleção de veículos ── */}
            {focus === 'vehicle' && (
              <>
                <div>
                  <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">{t('cartPg.editSheet.peopleLabel')}</label>
                  <div className="mt-1 flex items-center gap-4 bg-gray-50 rounded-xl px-4 py-3 w-fit">
                    <button onClick={() => setPeople((p) => Math.max(1, p - 1))} aria-label={t('cartPg.editSheet.lessPeopleAria')}
                      className="w-8 h-8 rounded-full border border-gray-300 flex items-center justify-center active:scale-95">
                      <Minus size={13} className="text-gray-600" />
                    </button>
                    {compartilhado ? (<SharedPassengerInput value={people} onChange={setPeople} label={t('cartPg.editSheet.peopleLabel')} />) : (<span className="text-[16px] font-bold text-gray-900 w-6 text-center tabular-nums">{people}</span>)}
                    <button onClick={() => setPeople(p => compartilhado ? nextSharedPassengerCount(p) : p + 1)} aria-label={t('cartPg.editSheet.morePeopleAria')}
                      className="w-8 h-8 rounded-full bg-brand flex items-center justify-center active:scale-95">
                      <Plus size={13} className="text-white" />
                    </button>
                  </div>
                </div>

                {compartilhado ? (
                  <div className="bg-gray-50 rounded-2xl px-4 py-3">
                    <p className="text-[12.5px] text-gray-600 leading-snug">
                      No compartilhado você paga por pessoa e viaja com outros hóspedes —
                      o veículo é definido pelo operador que atender.
                    </p>
                    {precoPorPessoa > 0 && (
                      <p className="text-[12.5px] text-gray-700 font-semibold mt-1.5">
                        {fmt(precoPorPessoa)} × {people} {people === 1 ? 'pessoa' : 'pessoas'} = {fmt(subtotal)}
                      </p>
                    )}
                  </div>
                ) : (
                  <div>
                    <label className={LBL}>{t('cartPg.editSheet.vehiclesLabel')} <Ok on={qtyTotal >= 1 && capacityOk} /></label>
                    <div className="mt-1 space-y-2">
                      {/* Índice da lista inteira (o bump usa); o guia sai daqui
                          e aparece em "Serviços adicionais". */}
                      {vehicles.map((v, i) => v.servico ? null : (
                        <div key={v.id} className="flex items-center gap-3 bg-gray-50 rounded-xl px-3 py-2.5">
                          {v.image_url
                            ? <img src={v.image_url} alt="" className="w-8 h-8 rounded-lg object-contain shrink-0 bg-white" />
                            : <Car size={15} className="text-brand shrink-0" />}
                          <div className="flex-1 min-w-0">
                            <p className="text-[13px] font-semibold text-gray-800 truncate">{v.name}</p>
                            <p className="text-[11px] text-gray-400">
                              {fmt(v.price)}{t('cartPg.editSheet.perVehicle')}{Number(v.cap) > 0 ? ` · ${t('cartPg.editSheet.upToPeople', { cap: v.cap })}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button onClick={() => bump(i, -1)} aria-label={t('cartPg.editSheet.lessVehicleAria', { name: v.name })}
                              className="w-7 h-7 rounded-full border border-gray-300 flex items-center justify-center active:scale-95">
                              <Minus size={11} className="text-gray-600" />
                            </button>
                            <span className="text-[14px] font-bold text-gray-900 w-4 text-center tabular-nums">{v.qty || 0}</span>
                            <button onClick={() => bump(i, +1)} aria-label={t('cartPg.editSheet.moreVehicleAria', { name: v.name })}
                              className="w-7 h-7 rounded-full bg-brand flex items-center justify-center active:scale-95">
                              <Plus size={11} className="text-white" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    {!capacityOk && (
                      <div className="mt-2 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5 space-y-2">
                        <p className="text-[11.5px] font-semibold text-amber-700 flex items-start gap-1.5">
                          <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                          {t('cartPg.editSheet.insufficientCapacity', { count: capacity, people })}
                        </p>
                        {suggestion && (
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[12px] text-amber-800">
                              {t('cartPg.editSheet.suggestionLabel')} <span className="font-bold">+1x {suggestion.name}</span>
                              {Number(suggestion.cap) > 0 ? ` ${t('cartPg.editSheet.suggestionCapacity', { cap: suggestion.cap })}` : ''}
                            </p>
                            <button onClick={() => addVehicle(suggestion)}
                              className="shrink-0 bg-brand text-white text-[11.5px] font-bold px-3 py-1.5 rounded-lg active:scale-95 transition-transform">
                              {t('cartPg.add')}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                    {!available.some((a) => !a.servico) && transportes.length === 0 && !cotaveis && (
                      <p className="mt-2 text-[12px] text-gray-500 leading-snug">
                        {(isTransfer ? !rvFetched : !tvFetched) || !semValorLido
                          ? t('cartPg.editSheet.vehiclesLoading')
                          : t('cartPg.editSheet.vehiclesNone')}
                      </p>
                    )}
                    {extras.length > 0 && (
                      <div className="mt-2">
                        {/* Nada escolhido ainda: a lista aberta É a escolha, não "outros". */}
                        {!(showExtras && transportes.length === 0) && (
                        <button onClick={() => setShowExtras((s) => !s)}
                          className="inline-flex items-center gap-1 text-[12px] font-bold text-brand active:scale-95 transition-transform">
                          {showExtras ? <ChevronUp size={13} /> : <Plus size={13} />} {showExtras
                            ? t('cartPg.editSheet.hideOtherVehicles')
                            : (transportes.length === 0 ? 'Escolher veículo' : t('cartPg.editSheet.addOtherVehicle'))}
                        </button>
                        )}
                        {showExtras && (
                          <div className="mt-2 space-y-2">
                            {extras.map((a) => (
                              <div key={a.id} className="flex items-center gap-3 bg-white border border-gray-100 rounded-xl px-3 py-2.5">
                                {a.image_url
                                  ? <img src={a.image_url} alt="" className="w-8 h-8 rounded-lg object-contain shrink-0 bg-white" />
                                  : <Car size={15} className="text-gray-400 shrink-0" />}
                                <div className="flex-1 min-w-0">
                                  <p className="text-[13px] font-semibold text-gray-800 truncate">{a.name}</p>
                                  <p className="text-[11px] text-gray-400">
                                    {fmt(a.price)}{t('cartPg.editSheet.perVehicle')}{Number(a.cap) > 0 ? ` · ${t('cartPg.editSheet.upToPeople', { cap: a.cap })}` : ''}
                                  </p>
                                </div>
                                <button onClick={() => addVehicle(a)} aria-label={t('cartPg.editSheet.addVehicleAria', { name: a.name })}
                                  className="w-7 h-7 rounded-full bg-brand flex items-center justify-center shrink-0 active:scale-95">
                                  <Plus size={11} className="text-white" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {!compartilhado && (
                  <ServicosAdicionais lista={servicosLista} escolhido={servicoEscolhido} onToggle={toggleServico} />
                )}
                {!compartilhado && <VeiculosSobCotacao lista={semValor} onCotar={cotar} />}

                <button
                  onClick={() => commit()}
                  disabled={!podeVeiculo}
                  className="w-full bg-brand text-white font-bold rounded-2xl py-3.5 text-[14px] active:scale-[0.98] transition-transform disabled:opacity-50"
                >
                  {t('cartPg.editSheet.save')}
                </button>
              </>
            )}
          </div>
        </div>
      </>,
      document.body,
    )
  }

  // Um só corpo de editor, usado inline (dentro do card do carrinho) e em folha
  // (fallback). MESMA lógica de preço/capacidade/modo — só muda o invólucro.
  const conteudo = (
    <>
      {!inline && (
        <div
          className="flex items-center justify-between px-5 pb-3 border-b border-gray-100 shrink-0 lg:pt-4"
          style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))' }}
        >
          <p className="font-bold text-gray-900 text-[15px] leading-tight flex-1 pr-2">{item.name}</p>
          <button onClick={onClose} aria-label={t('cartPg.editSheet.closeAria')} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center active:scale-95">
            <X size={15} className="text-gray-600" />
          </button>
        </div>
      )}

        <div className={inline ? 'px-3 pt-3 pb-1 space-y-4' : 'overflow-y-auto px-5 py-4 space-y-4 flex-1'}>
          {!focus && mostraModo && (
            <div>
              <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">Tipo de passeio</label>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                {[
                  { id: 'private', label: t('toursPg.mode.private'), Icon: Car,
                    ok: allowsPrivate, hint: 'Veículo só para o seu grupo' },
                  { id: 'shared',  label: t('toursPg.mode.shared'),  Icon: Users,
                    ok: allowsShared,
                    hint: precoPorPessoa ? `${fmt(precoPorPessoa)} por pessoa` : 'Preço por pessoa' },
                ].map(({ id, label, Icon, ok, hint }) => (
                  <button
                    key={id}
                    onClick={() => ok && setMode(id)}
                    disabled={!ok}
                    className={`rounded-2xl border px-3 py-2.5 text-left transition-colors ${
                      !ok ? 'border-gray-100 bg-gray-50 opacity-60 cursor-not-allowed'
                        : mode === id ? 'border-brand bg-brand/5' : 'border-gray-200 bg-white'
                    }`}
                  >
                    <span className={`inline-flex items-center gap-1.5 text-[13px] font-bold ${
                      !ok ? 'text-gray-400' : mode === id ? 'text-brand' : 'text-gray-700'
                    }`}>
                      <Icon size={14} /> {label}
                    </span>
                    <span className="block text-[10.5px] text-gray-400 leading-snug mt-0.5">
                      {ok ? hint : 'Não disponível neste passeio'}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {!focus && isTransfer && (
            <div className="flex items-center gap-2 bg-gray-50 rounded-xl px-3 py-2.5 text-[12.5px] text-gray-700">
              <MapPin size={13} className="text-brand shrink-0" />
              <span className="font-semibold">{item.origin}</span>
              <ChevronRight size={12} className="text-gray-400" />
              <span className="font-semibold">{item.dest}</span>
            </div>
          )}

          {!focus && embarque && <PontoDeEmbarque embarque={embarque} />}
          {(!focus || focus === 'local') && variosLocais && (
            <EscolherEmbarque opcoes={locais} valor={originText} onChange={(e) => { setOrigin(e.nome); setOriginGeo(null) }} />
          )}
          {(!focus || focus === 'local') && !isTransfer && !embarque && !variosLocais && (
            <div>
              <label className={LBL}>{t('cartPg.editSheet.originLabel')} <Ok on={!!originText.trim()} /></label>
              <div className="mt-1">
                <PlaceInput
                  value={originText}
                  onChange={(v) => { setOrigin(v); setOriginGeo(null) }}
                  onPick={(p) => { if (p) { setOrigin(p.label || p.address || ''); setOriginGeo(p.lat != null ? { lat: p.lat, lon: p.lon, name: p.label || p.address } : null) } }}
                  placeholder={t('cartPg.editSheet.originPlaceholder')}
                  dotClass="bg-brand"
                />
              </div>
            </div>
          )}

          {(!focus || focus === 'date' || focus === 'time') && (
          <div className={focus === 'date' || focus === 'time' ? '' : 'grid grid-cols-2 gap-3'}>
            {(!focus || focus === 'date') && (
            <div>
              <label className={LBL}>{t('cartPg.editSheet.dateLabel')} <Ok on={dateOk} /></label>
              <button type="button" onClick={() => setShowDate(true)}
                className="mt-1 w-full text-left bg-gray-50 rounded-xl px-3 py-3 text-[14px] text-gray-800 outline-none focus:ring-2 focus:ring-brand/30">
                {dateIso ? dayLabel(dateIso) : t('cartPg.editSheet.chooseDate')}
              </button>
            </div>
            )}
            {(!focus || focus === 'time') && (
            <div>
              <label className={LBL}>{t('cartPg.editSheet.timeLabel')} <Ok on={timeOk} /></label>
              <select
                value={time}
                onChange={(e) => setTime(e.target.value)}
                disabled={horariosDisponiveis.length === 0}
                className="mt-1 w-full bg-gray-50 rounded-xl px-3 py-3 text-[14px] text-gray-800 outline-none focus:ring-2 focus:ring-brand/30 disabled:opacity-60"
              >
                <option value="">{horariosDisponiveis.length === 0 ? 'Sem horário hoje' : t('cartPg.editSheet.chooseTime', 'Escolher horário')}</option>
                {opcoesHorario.map((h) => (
                  <option key={h} value={h}>{h}</option>
                ))}
              </select>
            </div>
            )}
          </div>
          )}

          {showDate && (
            <DateSheet
              value={dateIso ? new Date(`${dateIso}T12:00:00`) : minDate}
              onChange={(d) => setDateIso(format(d, 'yyyy-MM-dd'))}
              onClose={() => setShowDate(false)}
              minDate={minDate}
              seasons={seasonsData || []}
              highSeasonMonths={highSeasonMonths}
            />
          )}

          {(!focus || focus === 'date' || focus === 'time') && timeHint && (
            <p className="text-[11.5px] font-semibold text-amber-600 flex items-start gap-1.5 -mt-1">
              <AlertTriangle size={13} className="shrink-0 mt-0.5" /> {timeHint}
            </p>
          )}

          {(!focus || focus === 'vehicle') && (
          <div>
            <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">{t('cartPg.editSheet.peopleLabel')}</label>
            <div className="mt-1 flex items-center gap-4 bg-gray-50 rounded-xl px-4 py-3 w-fit">
              <button onClick={() => setPeople((p) => Math.max(1, p - 1))} aria-label={t('cartPg.editSheet.lessPeopleAria')}
                className="w-8 h-8 rounded-full border border-gray-300 flex items-center justify-center active:scale-95">
                <Minus size={13} className="text-gray-600" />
              </button>
              {compartilhado ? (<SharedPassengerInput value={people} onChange={setPeople} label={t('cartPg.editSheet.peopleLabel')} />) : (<span className="text-[16px] font-bold text-gray-900 w-6 text-center tabular-nums">{people}</span>)}
              <button onClick={() => setPeople(p => compartilhado ? nextSharedPassengerCount(p) : p + 1)} aria-label={t('cartPg.editSheet.morePeopleAria')}
                className="w-8 h-8 rounded-full bg-brand flex items-center justify-center active:scale-95">
                <Plus size={13} className="text-white" />
              </button>
            </div>
          </div>
          )}

          {(!focus || focus === 'vehicle') && (compartilhado ? (
            <div className="bg-gray-50 rounded-2xl px-4 py-3">
              <p className="text-[12.5px] text-gray-600 leading-snug">
                No compartilhado você paga por pessoa e viaja com outros hóspedes —
                o veículo é definido pelo operador que atender.
              </p>
              {precoPorPessoa > 0 && (
                <p className="text-[12.5px] text-gray-700 font-semibold mt-1.5">
                  {fmt(precoPorPessoa)} × {people} {people === 1 ? 'pessoa' : 'pessoas'} = {fmt(subtotal)}
                </p>
              )}
            </div>
          ) : (
          <div>
            <label className={LBL}>{t('cartPg.editSheet.vehiclesLabel')} <Ok on={qtyTotal >= 1 && capacityOk} /></label>
            <div className="mt-1 space-y-2">
              {vehicles.map((v, i) => v.servico ? null : (
                <div key={v.id} className="flex items-center gap-3 bg-gray-50 rounded-xl px-3 py-2.5">
                  {v.image_url
                    ? <img src={v.image_url} alt="" className="w-8 h-8 rounded-lg object-contain shrink-0 bg-white" />
                    : <Car size={15} className="text-brand shrink-0" />}
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] font-semibold text-gray-800 truncate">{v.name}</p>
                    <p className="text-[11px] text-gray-400">
                      {fmt(v.price)}{t('cartPg.editSheet.perVehicle')}{Number(v.cap) > 0 ? ` · ${t('cartPg.editSheet.upToPeople', { cap: v.cap })}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button onClick={() => bump(i, -1)} aria-label={t('cartPg.editSheet.lessVehicleAria', { name: v.name })}
                      className="w-7 h-7 rounded-full border border-gray-300 flex items-center justify-center active:scale-95">
                      <Minus size={11} className="text-gray-600" />
                    </button>
                    <span className="text-[14px] font-bold text-gray-900 w-4 text-center tabular-nums">{v.qty || 0}</span>
                    <button onClick={() => bump(i, +1)} aria-label={t('cartPg.editSheet.moreVehicleAria', { name: v.name })}
                      className="w-7 h-7 rounded-full bg-brand flex items-center justify-center active:scale-95">
                      <Plus size={11} className="text-white" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {!capacityOk && (
              <div className="mt-2 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2.5 space-y-2">
                <p className="text-[11.5px] font-semibold text-amber-700 flex items-start gap-1.5">
                  <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                  {t('cartPg.editSheet.insufficientCapacity', { count: capacity, people })}
                </p>
                {suggestion && (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[12px] text-amber-800">
                      {t('cartPg.editSheet.suggestionLabel')} <span className="font-bold">+1x {suggestion.name}</span>
                      {Number(suggestion.cap) > 0 ? ` ${t('cartPg.editSheet.suggestionCapacity', { cap: suggestion.cap })}` : ''}
                    </p>
                    <button onClick={() => addVehicle(suggestion)}
                      className="shrink-0 bg-brand text-white text-[11.5px] font-bold px-3 py-1.5 rounded-lg active:scale-95 transition-transform">
                      {t('cartPg.add')}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* A frota agora vem da rota/passeio, então "lista vazia" virou um
                desfecho possível — e sem aviso o cliente ficaria olhando um
                campo obrigatório sem nenhuma opção e sem saber por quê. */}
            {!available.some((a) => !a.servico) && transportes.length === 0 && !cotaveis && (
              <p className="mt-2 text-[12px] text-gray-500 leading-snug">
                {(isTransfer ? !rvFetched : !tvFetched) || !semValorLido
                  ? t('cartPg.editSheet.vehiclesLoading')
                  : t('cartPg.editSheet.vehiclesNone')}
              </p>
            )}

            {extras.length > 0 && (
              <div className="mt-2">
                {/* Nada escolhido ainda: a lista aberta É a escolha, não "outros". */}
                {!(showExtras && transportes.length === 0) && (
                <button onClick={() => setShowExtras((s) => !s)}
                  className="inline-flex items-center gap-1 text-[12px] font-bold text-brand active:scale-95 transition-transform">
                  {showExtras ? <ChevronUp size={13} /> : <Plus size={13} />} {showExtras
                    ? t('cartPg.editSheet.hideOtherVehicles')
                    : (transportes.length === 0 ? 'Escolher veículo' : t('cartPg.editSheet.addOtherVehicle'))}
                </button>
                )}
                {showExtras && (
                  <div className="mt-2 space-y-2">
                    {extras.map((a) => (
                      <div key={a.id} className="flex items-center gap-3 bg-white border border-gray-100 rounded-xl px-3 py-2.5">
                        {a.image_url
                          ? <img src={a.image_url} alt="" className="w-8 h-8 rounded-lg object-contain shrink-0 bg-white" />
                          : <Car size={15} className="text-gray-400 shrink-0" />}
                        <div className="flex-1 min-w-0">
                          <p className="text-[13px] font-semibold text-gray-800 truncate">{a.name}</p>
                          <p className="text-[11px] text-gray-400">
                            {fmt(a.price)}{t('cartPg.editSheet.perVehicle')}{Number(a.cap) > 0 ? ` · ${t('cartPg.editSheet.upToPeople', { cap: a.cap })}` : ''}
                          </p>
                        </div>
                        <button onClick={() => addVehicle(a)} aria-label={t('cartPg.editSheet.addVehicleAria', { name: a.name })}
                          className="w-7 h-7 rounded-full bg-brand flex items-center justify-center shrink-0 active:scale-95">
                          <Plus size={11} className="text-white" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          ))}

          {(!focus || focus === 'vehicle') && !compartilhado && (
            <ServicosAdicionais lista={servicosLista} escolhido={servicoEscolhido} onToggle={toggleServico} />
          )}
          {(!focus || focus === 'vehicle') && !compartilhado && <VeiculosSobCotacao lista={semValor} onCotar={cotar} />}
        </div>

        <div className={inline ? 'px-3 py-3 mt-2 border-t border-gray-100 space-y-2' : 'px-5 py-4 border-t border-gray-100 pb-[max(16px,env(safe-area-inset-bottom))] space-y-2 shrink-0'}>
          {/* O acréscimo aparece como linha, não embutido no total: preço que
              sobe sem explicação é o que faz o cliente desistir na hora de
              pagar. */}
          {acrescimoData > 0 && (
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-amber-600 font-semibold">{rotuloData}</span>
              <span className="text-gray-500">
                {fmt(subtotal)} + {fmt(acrescimoData)}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between">
            <p className="text-[11px] text-gray-400 uppercase font-bold tracking-wide">{t('cartPg.editSheet.itemTotal')}</p>
            <p className={`font-extrabold ${total > 0 ? 'text-[18px] text-brand' : 'text-[14px] text-gray-400'}`}>{total > 0 ? fmt(total) : 'A calcular'}</p>
          </div>
          <button
            onClick={save}
            disabled={!podeSalvar}
            className="w-full bg-brand text-white font-bold rounded-2xl py-3.5 text-[14px] active:scale-[0.98] transition-transform disabled:opacity-50 disabled:active:scale-100"
          >
            {t('cartPg.editSheet.save')}
          </button>
          {!focus && !canSave && (
            <p className="text-[10.5px] text-gray-400 text-center">
              {!capacityOk ? t('cartPg.editSheet.adjustVehicles') : t('cartPg.editSheet.fillMissing', { missing: missing.join(', ') })}
            </p>
          )}
        </div>
    </>
  )

  // Inline: sem portal, sem overlay — o editor vive dentro do card.
  if (inline) return <div className="border-t border-gray-100">{conteudo}</div>

  // Portal para o <body>: dentro da árvore da página, um ancestral com
  // transform vira o bloco de contenção do position:fixed e a folha ia parar
  // abaixo da dobra. No celular ocupa a viewport; em telas grandes é um cartão.
  return createPortal(
    <>
      <div className="fixed inset-0 bg-black/40 z-[80]" onClick={onClose} />
      <div className="fixed inset-0 h-[100dvh] z-[80] flex flex-col bg-white lg:inset-auto lg:h-auto lg:top-1/2 lg:left-1/2 lg:-translate-x-1/2 lg:-translate-y-1/2 lg:rounded-3xl lg:max-w-xl lg:w-full lg:max-h-[88dvh] lg:shadow-2xl">
        {conteudo}
      </div>
    </>,
    document.body,
  )
}

/* ── Descrição do serviço (expande ao clicar no card) ──────────
   Passeio: busca o detalhe completo (full_description, duração, incluídos).
   Transfer: mostra a rota e a descrição curta guardada no rascunho. */
function CartItemDetails({ item }) {
  const { t } = useTranslation()
  const isTransfer = item.kind === 'transfer'

  // Estacionamento tem detalhe próprio (período + veículo + diárias).
  if (item.kind === 'parking') {
    const dt = (s) => { try { return new Date(s).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) } catch { return s } }
    return (
      <div className="px-3 pb-3 border-t border-gray-50">
        <div className="pt-3 space-y-1.5 text-[12.5px] text-gray-600">
          <p className="inline-flex items-center gap-1.5"><MapPin size={12} className="text-brand shrink-0" /> {item.region_name || 'Jericoacoara'}</p>
          <p className="inline-flex items-center gap-1.5"><Clock size={12} className="text-brand shrink-0" /> {dt(item.start_at)} → {dt(item.end_at)}</p>
          {Array.isArray(item.parking_vehicles) && item.parking_vehicles.length > 0 ? (
            <>
              {item.vehicles_summary && <p className="font-semibold text-gray-700">{item.vehicles_summary} · {item.diarias} diária(s)</p>}
              <ul className="space-y-0.5">
                {item.parking_vehicles.map((v, i) => (
                  <li key={i} className="capitalize text-gray-500">{v.vehicle_type} · {v.plate || 'placa a informar'}</li>
                ))}
              </ul>
            </>
          ) : (
            <p className="capitalize">{item.vehicle_type} · {item.diarias} diária(s){item.plate ? ` · ${item.plate}` : ''}</p>
          )}
        </div>
      </div>
    )
  }

  const { data: tour, isLoading } = useQuery({
    queryKey: ['cart-item-detail', item.id],
    queryFn:  () => api.getTour(item.id),
    enabled:  !isTransfer,
    staleTime: 5 * 60 * 1000,
  })

  const desc     = isTransfer
    ? (item.short_description || null)
    : (tour?.full_description || tour?.short_description || item.short_description || null)
  const paradas  = isTransfer ? [] : extrairParadas(desc || '')
  const includes = !isTransfer ? tour?.includes_text : null
  const excludes = !isTransfer ? tour?.excludes_text : null
  const route    = isTransfer && (item.origin || item.dest)
    ? `${item.origin || ''}${item.dest ? ` → ${item.dest}` : ''}` : null

  return (
    <div className="px-3 pb-3 border-t border-gray-50">
      <div className="pt-3 space-y-2.5 text-[12.5px] text-gray-600 leading-relaxed">
        {route && (
          <p className="inline-flex items-center gap-1.5 font-semibold text-gray-700">
            <MapPin size={12} className="text-brand shrink-0" /> {route}
          </p>
        )}
        {!isTransfer && tour?.duration_hours && (
          <p className="inline-flex items-center gap-1.5">
            <Clock size={12} className="text-brand shrink-0" /> {duracao(tour.duration_hours)}
          </p>
        )}
        {isLoading && !isTransfer ? (
          <p className="text-gray-400 inline-flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> {t('cartPg.details.loading')}</p>
        ) : desc ? (
          // Roteiro em prosa vira uma trilha ilustrada com pinos; sem paradas
          // reconhecíveis (ex.: transfer), mostra o texto normal.
          paradas.length >= 2 ? (
            <>
              <RoteiroTrilha stops={paradas} />
              <p className="text-gray-500">{desc}</p>
            </>
          ) : (
            <p className="whitespace-pre-line">{desc}</p>
          )
        ) : (
          <p className="text-gray-400 italic">{t('cartPg.details.none')}</p>
        )}
        {includes && (
          <div>
            <p className="font-bold text-gray-800 mb-1">{t('tourDetailPg.included')}</p>
            <ul className="space-y-1">
              {includes.split(',').map((x, i) => (
                <li key={i} className="flex items-start gap-1.5"><CheckCircle2 size={12} className="text-emerald-500 mt-0.5 shrink-0" />{x.trim()}</li>
              ))}
            </ul>
          </div>
        )}
        {excludes && (
          <div>
            <p className="font-bold text-gray-800 mb-1">{t('tourDetailPg.notIncluded')}</p>
            <ul className="space-y-1">
              {excludes.split(',').map((x, i) => (
                <li key={i} className="flex items-start gap-1.5"><X size={12} className="text-gray-300 mt-0.5 shrink-0" />{x.trim()}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  )
}

// Translado com pousada informada, ou passeio em que o cliente escolheu de onde sai.
const saidaEscolhida = (item) => (item.kind === 'transfer'
  ? (item.pickup_place_name && item.pickup_place_name !== item.origin ? item.pickup_place_name : null)
  : item.kind === 'tour' ? item.origin_text || null : null)

/* ── Página do carrinho (estilo Mercado Livre) ─────────────────
   Prévia de todos os serviços (foto, valores, veículos) + Editar por item.
   "Solicitar tudo" só habilita quando TODOS os itens estão com os dados
   completos; envia cada item como uma solicitação própria, com progresso. */
export default function CartPage() {
  const { t } = useTranslation()
  const { items, total, upsertItem, removeItem } = useCart()
  const { user } = useAuth()
  const navigate = useNavigate()

  const [editing, setEditing] = useState(null)       // item em edição (folha)
  const [editFocus, setEditFocus] = useState(null)   // chip → só aquele campo
  // Cada chip abre o editor mirando só a sua função: data→calendário,
  // horário→relógio, local→buscador, veículo→pessoas+veículos.
  const CHIP_FOCUS = { data: 'date', hora: 'time', pessoas: 'vehicle', veiculo: 'vehicle', origem: 'local', destino: 'local' }
  const abrirEditor = (item, foco = null) => { setEditFocus(foco); setEditing(item) }
  const [expandedId, setExpandedId] = useState(null) // item com descrição aberta
  const [results, setResults] = useState({})       // id → {status, code?, msg?}
  const [batch, setBatch] = useState(null)         // snapshot durante envio
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState(null)
  // Veículos de agências diferentes: { itens, divisao } até o cliente confirmar.
  const [dividido, setDividido] = useState(null)
  const [parkEdit, setParkEdit] = useState(null)   // item de estacionamento em edição
  const [done, setDone] = useState(false)

  // Altura REAL do rodapé fixo, para o conteúdo terminar acima dele.
  // Era `pb-40` (160px) no chute, mas o rodapé passa disso: fica 64px acima da
  // barra de menu e ainda cresce com o cupom aplicado, o aviso de pendência e a
  // mensagem de erro. O resultado era o último bloco da página aparecendo
  // cortado por baixo do "Total". Medido, não estimado.
  // No computador o resumo não flutua: é a coluna da direita, parada ao rolar.
  const pc = useTelaPc()
  const footerRef = useRef(null)
  const [footerH, setFooterH] = useState(0)
  useEffect(() => {
    if (pc) { setFooterH(32); return } // nada flutua por cima: só um respiro no fim
    const el = footerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    // `innerHeight - top` é o quanto o rodapé come da tela por baixo — vale
    // tanto no celular (bottom-16, acima do menu) quanto no desktop (bottom-0).
    const medir = () => setFooterH(Math.max(0, window.innerHeight - el.getBoundingClientRect().top))
    medir()
    const ro = new ResizeObserver(medir)
    ro.observe(el)
    window.addEventListener('resize', medir)
    return () => { ro.disconnect(); window.removeEventListener('resize', medir) }
    // Só quando o rodapé entra ou sai da tela: mudanças de ALTURA (cupom
    // aplicado, aviso de pendência, erro) já chegam pelo ResizeObserver.
  }, [items.length > 0, done, pc])

  const { region } = useRegion()
  const [adicionandoPasseio, setAdicionandoPasseio] = useState(null)
  const [erroPasseio, setErroPasseio] = useState('')
  const { data: toursData } = useQuery({
    queryKey: ['cart-suggested-tours', region?.id || null],
    queryFn: () => api.getTours(region?.id ? { region_id: region.id } : {}),
    enabled: items.length > 0 && !done,
    staleTime: 5 * 60_000,
  })
  // O carrinho fica guardado no aparelho: confere no cadastro se o passeio tem local
  // de embarque definido (ou deixou de ter) antes de cobrar isso do cliente.
  const passeios = items.filter(i => i.kind === 'tour')
  const cadastros = useQueries({ queries: passeios.map(i => ({
    queryKey: ['cart-item-detail', i.id], queryFn: () => api.getTour(i.id), staleTime: 5 * 60_000, enabled: !done,
  })) })
  const acertos = submitting || batch ? [] : passeios.map((i, n) => itemComEmbarqueDoCadastro(i, cadastros[n]?.data)).filter(Boolean)
  const acertoKey = acertos.map(i => i.id + i.origin_text).join()
  useEffect(() => { acertos.forEach(upsertItem) }, [acertoKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const cartIds = new Set(items.map(i => i.id))
  const catalogo = (Array.isArray(toursData) ? toursData : toursData?.data || toursData?.tours || [])
    .filter(tour => tour?.id && tour.is_active !== false && !cartIds.has(tour.id))
  const ehAereo = tour => [tour.categories, ...(tour.categorias || [])].some(cat => cat && (
    cat.modal === 'aereo' || /panoramic|aere/.test(String(cat.slug || '').toLowerCase())
  ))
  const passeioAereo = catalogo.find(tour => !ehSobCotacao(tour) && ehAereo(tour)) || catalogo.find(ehAereo)
  const suggestedTours = catalogo.filter(tour => tour.id !== passeioAereo?.id).slice(0, 8)

  async function adicionarPasseio(tour) {
    if (adicionandoPasseio || cartIds.has(tour.id)) return
    if (ehSobCotacao(tour)) {
      navigate(linkCotacaoDoPasseio(tour))
      return
    }
    setAdicionandoPasseio(tour.id)
    setErroPasseio('')
    try {
      const detalhe = await api.getTour(tour.id)
      if (!detalhe || detalhe.id !== tour.id || detalhe.is_active === false) throw new Error()
      if (ehSobCotacao(detalhe)) {
        navigate(linkCotacaoDoPasseio(detalhe))
        return
      }
      const item = draftFromTour({ ...tour, ...detalhe }, { region_id: region?.id || null })
      upsertItem(item)
      abrirEditor(item, null)
    } catch {
      setErroPasseio('Não foi possível abrir este passeio. Tente novamente.')
    } finally {
      setAdicionandoPasseio(null)
    }
  }

  /* ── Cupom de desconto no carrinho ──────────────────────
     Valida contra os tipos presentes (passeio/transfer); no envio o código
     vai só nos itens elegíveis — o servidor reaplica com autoridade
     (percentual em cada item elegível; valor fixo desconta uma vez). */
  const [couponInput,   setCouponInput]   = useState('')
  const vezDoCupom = useRef(0)
  const [appliedCoupon, setAppliedCoupon] = useState(null) // {code, discount, applicable}
  const [couponErr,     setCouponErr]     = useState('')
  const [couponBusy,    setCouponBusy]    = useState(false)
  const [indicadoPor,   setIndicadoPor]   = useState('') // código de afiliado digitado no campo de cupom
  // O campo de cupom fica escondido atrás de um "Tem cupom?" — a maioria não
  // usa, e o input ocupava uma linha inteira do resumo numa tela já comprida.
  const [showCoupon,    setShowCoupon]    = useState(false)

  // Cupom que chegou por WhatsApp: já vem preenchido, senão o cliente teria de
  // decorar o código da mensagem e digitar na mão — é aí que a oferta se perde.
  // Nesse caso o campo já abre, senão o código preenchido ficaria escondido.
  useEffect(() => {
    const guardado = lerOferta()
    if (guardado) { setCouponInput(guardado); setShowCoupon(true) }
  }, [])


  const couponEligible = (it) =>
    !appliedCoupon?.applicable ||
    (appliedCoupon.applicable === 'transfer' ? it.kind === 'transfer' : it.kind !== 'transfer')

  // O servidor diz o desconto dos serviços que o cupom atende, passeios e
  // translados juntos: é a mesma conta que ele faz ao receber o pedido.
  const comPreco = items.filter((i) => i.kind !== 'parking' && Number(i.total) > 0)
  const contaDoCupom = comPreco.map((i) => `${i.id}:${i.total}`).join('|')
  // Serviço incluído, tirado ou com outro valor: o desconto é refeito.
  useEffect(() => { if (appliedCoupon) applyCartCoupon(appliedCoupon.code) }, [contaDoCupom]) // eslint-disable-line react-hooks/exhaustive-deps

  async function applyCartCoupon(refazer) {
    const refaz = typeof refazer === 'string'
    const code = refaz ? refazer : couponInput.trim()
    if (!code || (couponBusy && !refaz)) return
    if (!user) { navigate('/login', { state: { from: '/carrinho' } }); return }
    if (!comPreco.length) { vezDoCupom.current++; setCouponBusy(false); setAppliedCoupon(null); return }
    const vez = ++vezDoCupom.current // só a última resposta conta
    setCouponBusy(true); setCouponErr('')
    try {
      const tipo = (i) => (i.kind === 'transfer' ? 'transfer' : 'tour')
      const r = await api.validateCoupon({
        coupon_code: code, service_type: tipo(comPreco[0]),
        region_id: comPreco.find((i) => i.region_id)?.region_id || undefined,
        subtotal: comPreco.reduce((s, i) => s + Number(i.total), 0),
        itens: comPreco.map((i) => ({ id: i.id, tipo: tipo(i), subtotal: Number(i.total) })),
      })
      if (vez !== vezDoCupom.current) return
      setAppliedCoupon({
        code: code.toUpperCase(),
        discount: Number(r?.discount) || 0,
        applicable: r?.coupon?.applicable_service_type || null,
      })
    } catch (err) {
      const quem = refaz ? null : await indicarPorCodigo(code)
      if (vez !== vezDoCupom.current) return
      setAppliedCoupon(null)
      if (quem?.nome) { setIndicadoPor(quem.nome); setCouponInput(''); return }
      setCouponErr(quem ? t('miscPg.affiliateLink.ownCode') : err?.message || t('cartPg.invalidCoupon'))
      setShowCoupon(true)
    } finally {
      if (vez === vezDoCupom.current) setCouponBusy(false)
    }
  }

  const list = batch || items
  const temResumo = items.length > 0 || done
  const allComplete = items.length > 0 && items.every((i) => itemMissing(i).length === 0)
  const okCount  = Object.values(results).filter((r) => r.status === 'ok').length
  const errCount = Object.values(results).filter((r) => r.status === 'error').length

  // Operador da venda direta (link /c/<slug>), para o "Reservando com <nome>".
  const partnerName = lojaAberta() ? null : getPartnerAttribution()?.name || null
  // Definido × pendente — alimenta o resumo ("X com valor definido / Y a calcular").
  const definedCount = items.filter((i) => itemMissing(i).length === 0).length
  const pendingCount = items.length - definedCount

  async function submitAll(divisao = null) {
    if (submitting || !allComplete) return
    if (!user) { navigate('/login', { state: { from: '/carrinho' } }); return }
    const snapshot = [...items]
    setBatch(snapshot)
    setSubmitting(true)
    setSubmitError(null)
    const res = {}
    snapshot.forEach((it) => { res[it.id] = { status: 'sending' } })
    setResults({ ...res })
    try {
      // Estacionamento é vertical própria: cada item vira uma SOLICITAÇÃO
      // INDEPENDENTE pelo endpoint do estacionamento (sem combo/grupo). Os
      // demais (passeio/translado) seguem pelo carrinho universal.
      const parkingItems = snapshot.filter((i) => i.kind === 'parking')
      const outros       = snapshot.filter((i) => i.kind !== 'parking')

      // Normaliza as datas para RFC3339 (o servidor exige datetime com fuso) e
      // recupera o lot_id (uuid) do próprio id quando o campo estiver ausente/
      // malformado em itens antigos (id = park-<lot_id>-<start>-<end>-<veículo>).
      const isoFuso = (v) => { const d = new Date(v); return isNaN(d) ? null : d.toISOString() }
      const ehUuid = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v || '')
      for (const it of parkingItems) {
        try {
          const start = isoFuso(it.start_at), end = isoFuso(it.end_at)
          const lotId = ehUuid(it.lot_id) ? it.lot_id : (String(it.id || '').match(/park-([0-9a-f-]{36})/i)?.[1] || null)
          if (!ehUuid(lotId) || !start || !end) {
            res[it.id] = { status: 'error', message: 'Item antigo incompleto — remova (X) e adicione de novo pela aba Vagas.' }
            continue
          }
          // Um veículo = uma reserva (1 vaga). Vários veículos do mesmo item
          // nascem no MESMO grupo (batch_ref) para ficarem vinculados.
          const grupo = String(it.id).slice(0, 56)
          const veiculos = Array.isArray(it.parking_vehicles) && it.parking_vehicles.length
            ? it.parking_vehicles
            : [{ vehicle_type: it.vehicle_type || 'carro', plate: it.plate || undefined }]
          for (let i = 0; i < veiculos.length; i++) {
            const v = veiculos[i]
            await api.parkingReserve({
              lot_id: lotId, vehicle_type: v.vehicle_type || 'carro',
              start_at: start, end_at: end,
              plate: v.plate || undefined,
              batch_ref: `${grupo}#${i + 1}`.slice(0, 64),
            })
          }
          res[it.id] = { status: 'ok' }
          removeItem(it.id)
        } catch (e) {
          res[it.id] = { status: 'error', message: e?.message }
        }
      }
      setResults({ ...res })

      // Só estacionamento no carrinho: encerra aqui (cada um já virou solicitação).
      if (outros.length === 0) {
        const falhou = parkingItems.some((it) => res[it.id]?.status === 'error')
        if (falhou) {
          const msg = parkingItems.map((it) => res[it.id]?.message).find(Boolean)
          setSubmitError(msg ? `Não foi possível enviar: ${msg}` : 'Alguns itens não foram enviados. Tente de novo.')
          return
        }
        navigate('/minhas-reservas')
        return
      }

      // Carrinho universal: 1 chamada → N reservas no MESMO grupo (atômico).
      // Com link de operador ativo, o grupo inteiro nasce atribuído a ela.
      const partner = getPartnerAttribution()
      const affiliate = getAffiliateAttribution()
      const preferredOp = getPreferredOp()
      const enviados = emPartes(outros.map((it) => ({
        ...requestPayloadFor(it),
        ...(appliedCoupon && couponEligible(it) ? { coupon_code: appliedCoupon.code } : {}),
        // Prioridade da lojinha (janela de 45s) — só quando não é venda direta.
        ...(!partner?.slug && preferredOp?.id ? { preferred_operator_id: preferredOp.id } : {}),
      })), divisao)
      let created
      try {
        created = await api.cartRequest(enviados.map((e) => e.payload), {
          ...(partner?.slug ? { partner_slug: partner.slug } : {}),
          ...(affiliate?.code ? { affiliate_code: affiliate.code } : {}),
        })
      } catch (err) {
        // Nada foi criado: o cliente confere as partes e confirma.
        const nova = divisaoDoErro(err)
        if (!nova) throw err
        setBatch(null); setResults({})
        setDividido({ itens: outros, divisao: nova })
        return
      }
      setDividido(null)
      // Casa cada reserva ao item: pela posição em que foi enviado ou, sem ela, por
      // service_id (o mesmo serviço repetido no carrinho é consumido em ordem).
      const byService = new Map()
      for (const e of enviados) byService.set(outros[e.i].id, [...(byService.get(outros[e.i].id) || []), e])
      const deQual = new Map((created?.bookings || []).map((b) => [b, enviados[b.item] || byService.get(b.service_id)?.shift()]))
      for (const it of outros) {
        const b = [...deQual].find(([, e]) => e && outros[e.i] === it)?.[0]
        res[it.id] = { status: 'ok', code: b?.booking_code }
        removeItem(it.id)
      }
      setResults({ ...res })

      // Não fica no carrinho: vai direto pra tela de "aguardando um operador
      // aceitar" (mesma do fluxo de item único). Mostra a 1ª reserva + a lista
      // do lote quando há mais de uma.
      const bookings = created?.bookings || []
      if (bookings.length) {
        const primeiro = bookings[0]
        const itemPrim = outros.find((it) => it.id === primeiro.service_id) || outros[0]
        const batchResults = bookings.map((b) => {
          const e = deQual.get(b), it = e ? outros[e.i] : outros.find((x) => x.id === b.service_id)
          return {
            booking_code: b.booking_code,
            booking_id:   b.booking_id || b.id,
            order_group_id: b.order_group_id || created?.order_group_id || null,
            name:         [it?.name || 'Reserva', e?.rotulo].filter(Boolean).join(' · '),
            quando:       it?.dateIso ? [dayLabel(it.dateIso), it.time].filter(Boolean).join(' às ') : null,
            service_type: it?.kind === 'transfer' ? 'transfer' : 'tour',
            amount:       Number(b.amount) || Number(it?.total) || 0,
          }
        })
        navigate('/checkout/solicitado', {
          state: {
            service_name:    itemPrim?.name,
            service_date:    itemPrim?.dateIso ? dayLabel(itemPrim.dateIso) : undefined,
            service_time:    itemPrim?.time || undefined,
            people_count:    itemPrim?.people,
            cover_image_url: itemPrim?.cover_image_url || undefined,
            booking_code:    primeiro.booking_code,
            booking_id:      primeiro.id || primeiro.booking_id,
            // ID do grupo — a tela de "aguardando aceite" acompanha o pedido
            // inteiro e libera o pagamento total assim que os operadores aceitam.
            order_group_id:  created?.order_group_id || undefined,
            display_total:   Number(itemPrim?.total) || undefined,
            batchResults,
          },
        })
        return
      }
      setDone(true)
    } catch (err) {
      // Atômico: nada foi criado. Mantém os itens no carrinho para reenvio.
      setBatch(null)
      setSubmitError(err?.message || t('cartPg.submitError'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-screen turiva-tours-visual2026 t2026-cart" style={{ paddingBottom: footerH ? footerH + 16 : 160 }}>
      {dividido && (
        <PedidoDividido
          grupos={dividido.divisao.map((d) => ({ nome: dividido.itens[d.item]?.name, partes: d.partes }))}
          total={dividido.divisao.length === dividido.itens.length && dividido.divisao.every((d) => d.partes.every((p) => p.valor > 0))
            ? dividido.divisao.flatMap((d) => d.partes).reduce((soma, p) => soma + p.valor, 0) : null}
          cupom={appliedCoupon?.code} enviando={submitting} erro={submitError}
          onConfirmar={() => submitAll(dividido.divisao)} onMudar={() => { setDividido(null); setSubmitError(null) }} />
      )}
      {/* `turiva-tours-visual2026 t2026-cart`: visual novo da Lojinha (só no
          celular — as regras ficam no @media do CSS; o PC não muda). */}
      <CartHeader count={items.length} partnerName={partnerName} />

      <div className={temResumo ? 'lg:mx-auto lg:grid lg:max-w-[1080px] lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-5 lg:px-6 lg:pt-5' : ''}>
      <div className="min-w-0">
      {list.length === 0 && !done ? (
        <div className="t2026-cart-empty px-6 pt-20 text-center">
          <div className="w-16 h-16 mx-auto rounded-full bg-gray-100 flex items-center justify-center mb-4">
            <ShoppingCart size={26} className="text-gray-300" />
          </div>
          <p className="text-[15px] font-bold text-gray-700">{t('cartPg.empty.title')}</p>
          <p className="text-[12.5px] text-gray-400 mt-1">{t('cartPg.empty.subtitle')}</p>
          <button
            onClick={() => navigate('/passeios')}
            className="t2026-cart-cta mt-5 bg-brand text-white font-bold text-[13px] px-6 py-3 rounded-2xl active:scale-95 transition-transform"
          >
            {t('cartPg.empty.cta')}
          </button>
        </div>
      ) : (
        <div className="t2026-cart-list px-4 pt-4 space-y-3 lg:p-0">
          {list.map((item) => {
            const miss = itemMissing(item)
            const st = results[item.id]
            const complete = miss.length === 0
            return (
              <div key={item.id} className={`t2026-cart-item bg-white rounded-2xl border shadow-sm overflow-hidden ${st?.status === 'ok' ? 'border-emerald-200' : st?.status === 'error' ? 'border-red-200' : 'border-gray-100'}`}>
                {/* Toca no card → mostra/esconde a descrição do serviço */}
                <div
                  onClick={() => setExpandedId((cur) => cur === item.id ? null : item.id)}
                  className="flex gap-3 p-3 cursor-pointer active:bg-gray-50/60 transition-colors"
                >
                  {/* Foto */}
                  <div className="t2026-cart-thumb w-[86px] h-[86px] rounded-xl overflow-hidden shrink-0 bg-gray-100">
                    {item.cover_image_url ? (
                      <img src={item.cover_image_url} alt={item.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className={`w-full h-full flex items-center justify-center ${item.kind === 'transfer' ? 'bg-gradient-to-br from-[#155e75] to-[#22b8cf]' : 'bg-gradient-to-br from-orange-400 to-amber-300'}`}>
                        <Car size={26} className="text-white/70" />
                      </div>
                    )}
                  </div>

                  {/* Infos */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[13.5px] font-bold text-gray-900 leading-tight">{item.name}</p>
                      {!batch && (
                        <button onClick={(e) => { e.stopPropagation(); removeItem(item.id) }} aria-label={t('cartPg.card.removeAria')}
                          className="w-7 h-7 rounded-lg bg-gray-50 flex items-center justify-center shrink-0 active:scale-95">
                          <Trash2 size={13} className="text-gray-400" />
                        </button>
                      )}
                      {st?.status === 'sending' && <Loader2 size={16} className="text-brand animate-spin shrink-0" />}
                      {st?.status === 'ok' && <CheckCircle2 size={17} className="text-emerald-500 shrink-0" />}
                      {st?.status === 'error' && <AlertTriangle size={16} className="text-red-500 shrink-0" />}
                    </div>

                    {item.kind === 'parking' ? (
                      <div className="flex items-center gap-2.5 mt-1 text-[11px] text-gray-500 flex-wrap">
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold">Estacionamento</span>
                        <span className="inline-flex items-center gap-1 capitalize"><Car size={10} className="text-brand" />{item.vehicles_summary || item.vehicle_type}</span>
                        <span className="inline-flex items-center gap-1">{item.diarias} diária(s)</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2.5 mt-1 text-[11px] text-gray-500 flex-wrap">
                        <span className="inline-flex items-center gap-1"><Calendar size={10} className="text-brand" />{dayLabel(item.dateIso)}</span>
                        <span className="inline-flex items-center gap-1"><Clock size={10} className="text-brand" />{item.time || '—'}</span>
                        <span className="inline-flex items-center gap-1"><Users size={10} className="text-brand" />{item.people}</span>
                      </div>
                    )}
                    {item.vehicles?.length > 0 && (
                      <p className="text-[11.5px] text-gray-600 mt-1 truncate">
                        {resumoDosVeiculos(item.vehicles)}
                      </p>
                    )}
                    <div className="flex items-center justify-between gap-2 mt-1">
                      <p className={`font-extrabold ${item.total > 0 ? 'text-[16px] text-gray-900' : 'text-[13px] text-gray-400'}`}>{item.total > 0 ? fmt(item.total) : 'Valor a calcular'}</p>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand shrink-0">
                        {expandedId === item.id ? t('cartPg.details.hide') : t('cartPg.details.show')}
                        <ChevronDown size={13} className={`transition-transform ${expandedId === item.id ? 'rotate-180' : ''}`} />
                      </span>
                    </div>
                  </div>
                </div>

                {/* Descrição (expande/recolhe ao clicar no card) */}
                {expandedId === item.id && <CartItemDetails item={item} />}

                {/* De onde sai: o local do cadastro, com mapa, ou o que o cliente escolheu. */}
                {embarqueDoItem(item) ? (
                  <PontoDeEmbarque embarque={embarqueDoItem(item)} className="mx-3 mb-3" />
                ) : saidaEscolhida(item) && (
                  <p className="flex items-start gap-1.5 px-3 pb-3 text-[12px] leading-snug text-gray-600">
                    <MapPin size={13} className="mt-px shrink-0 text-brand" />
                    <span className="min-w-0 break-words">{t('checkoutPg.labels.origin')}: <b className="font-semibold text-gray-800">{saidaEscolhida(item)}</b></span>
                  </p>
                )}

                {/* Rodapé do card: status + editar. Item incompleto ganha os
                    campos que faltam como CHIPS (Escolher data, horário…) — cada
                    um abre o editor. Deixa claro o que falta, em vez de um
                    "Faltam: data, horário" corrido. */}
                {st?.status === 'ok' ? (
                  <div className="px-3 pb-3">
                    <span className="text-[11px] font-bold text-emerald-600">{t('cartPg.card.requestSent', { code: st.code })}</span>
                  </div>
                ) : st?.status === 'error' ? (
                  <div className="px-3 pb-3">
                    <span className="text-[11px] font-bold text-red-500">{st.msg}</span>
                  </div>
                ) : complete ? (
                  <div className="flex items-center justify-between px-3 pb-3">
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 bg-emerald-50 px-2.5 py-1 rounded-full">
                      <CheckCircle2 size={12} /> {t('cartPg.card.complete')}
                    </span>
                    {!batch && (
                      <button
                        onClick={() => item.kind === 'parking' ? setParkEdit(item) : abrirEditor(item, null)}
                        className="inline-flex items-center gap-1.5 text-[12px] font-bold px-3.5 py-2 rounded-xl border border-brand/30 text-brand active:scale-95 transition-transform"
                      >
                        <Pencil size={12} /> {t('cartPg.card.edit')}
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="pb-3">
                    <div className="px-3">
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-600">
                        <AlertTriangle size={12} /> Faltam detalhes
                      </span>
                    </div>

                    {/* Privativo × Compartilhado: escolha que muda o preço,
                        direto no card (passeios). */}
                    {!batch && (
                      <ModoCard
                        item={item}
                        onChange={(mode) => upsertItem({
                          ...item, mode,
                          ...(mode === 'shared' ? { vehicles: [] } : {}),
                        })}
                      />
                    )}

                    {/* Chips compactos: cada um abre o editor para preencher e
                        fechar. Some o de veículo no compartilhado (não se
                        escolhe veículo — o preço é por pessoa). */}
                    {!batch && (
                      <div className="px-3 pt-2">
                        <div className="grid grid-cols-2 gap-2">
                          {(() => {
                            let chips = missingChips(miss)
                              .filter((c) => !(item.mode === 'shared' && c.key === 'veiculo'))
                              .map((c) => (c.key === 'origem' && item.embarque_opcoes ? { ...c, label: 'Embarque' } : c))
                            // Compartilhado: sem veículo, o que define o preço é o
                            // Nº de pessoas (R$ x por pessoa). Entra no lugar do
                            // chip de veículo, mesmo já havendo um número.
                            if (item.mode === 'shared' && !chips.some((c) => c.key === 'pessoas')) {
                              chips = [...chips, { key: 'pessoas', Icon: Users, label: 'Nº de pessoas' }]
                            }
                            return chips.map((c) => (
                            <button
                              key={c.key}
                              onClick={() => abrirEditor(item, CHIP_FOCUS[c.key] || null)}
                              className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-gray-700 border border-gray-200 rounded-xl px-3 py-2.5 active:scale-95 transition-transform"
                            >
                              <c.Icon size={14} className="text-brand shrink-0" />
                              <span className="truncate">{c.label}</span>
                              <ChevronRight size={13} className="text-gray-300 ml-auto shrink-0" />
                            </button>
                            ))
                          })()}
                        </div>
                        <button
                          onClick={() => abrirEditor(item, null)}
                          className="t2026-cart-cta mt-2 w-full inline-flex items-center justify-center gap-1.5 text-[13px] font-bold px-3.5 py-3 rounded-2xl bg-brand text-white shadow-sm shadow-brand/20 active:scale-[0.98] transition-transform"
                        >
                          <Pencil size={13} /> Completar detalhes
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* ── Sugestões: complete a viagem com passeios ──
          Fica no FIM da tela, depois do pedido e separada dele por uma linha e
          um respiro grande. Colada nos itens, ela entrava no meio da leitura
          "confiro o que pedi → finalizo", e uma vitrine de outros passeios bem
          na hora de solicitar tira o cliente do fluxo em vez de ajudar.
          É um convite para DEPOIS de fechar, não parte do pedido. */}
      {items.length > 0 && !done && (
        <div className="t2026-cart-suggest mt-10 pt-6 border-t border-gray-200/70 lg:mt-8 lg:[&>*]:mx-0 lg:[&>*]:px-0">
          <div className="px-4 flex items-center gap-2">
            <Sparkles size={15} className="text-brand" />
            <p className="text-[14px] font-extrabold text-gray-900">{t('cartPg.suggestions.title')}</p>
          </div>
          <p className="px-4 text-[12px] text-gray-400 mt-0.5 mb-3">{t('cartPg.suggestions.subtitle')}</p>
          <div className="mx-4 mb-3 space-y-2">
            <button type="button" onClick={() => navigate('/passeios')} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-brand/30 px-3 text-sm font-bold text-brand">
              <Plus size={16} /> Adicionar outro passeio
            </button>
            <p className="text-xs text-gray-600">Escolha uma data e um horário para cada passeio.</p>
            {passeioAereo && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand/20 bg-brand/5 p-3">
                <div><p className="text-xs font-bold text-brand">Passeio aéreo opcional</p><p className="text-sm font-bold text-gray-900">{passeioAereo.name}</p>{ehSobCotacao(passeioAereo) && <p className="text-xs text-gray-600">Cotação à parte, sem alterar o carrinho.</p>}</div>
                <button type="button" disabled={!!adicionandoPasseio} onClick={() => adicionarPasseio(passeioAereo)} className="min-h-11 rounded-xl bg-white px-3 text-sm font-bold text-brand">{ehSobCotacao(passeioAereo) ? 'Pedir cotação do passeio aéreo' : 'Adicionar passeio aéreo'}</button>
              </div>
            )}
            {erroPasseio && <p role="alert" className="text-xs text-red-700">{erroPasseio}</p>}
          </div>
          <div className="flex gap-3 overflow-x-auto px-4 pb-2 scrollbar-hide">
            {suggestedTours.map((tour) => (
              <button
                key={tour.id}
                onClick={() => adicionarPasseio(tour)}
                disabled={!!adicionandoPasseio}
                className="shrink-0 w-[150px] bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden text-left active:scale-[0.97] transition-transform"
              >
                <div className="h-[90px] bg-gray-100">
                  {tour.cover_image_url
                    ? <img src={tour.cover_image_url} alt={tour.name} className="w-full h-full object-cover" />
                    : <div className="w-full h-full bg-gradient-to-br from-orange-400 to-amber-300" />}
                </div>
                <div className="p-2.5">
                  <p className="text-[12px] font-bold text-gray-900 leading-tight line-clamp-2 min-h-[30px]">{tour.name}</p>
                  <span className="inline-flex items-center gap-1 mt-1.5 text-[11px] font-bold text-brand">
                    <Plus size={12} /> {ehSobCotacao(tour) ? 'Pedir cotação à parte' : t('cartPg.add')}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      </div>

      {/* Resumo FLUTUANTE (celular) — cartão solto sobre a página, não uma faixa colada
          na borda de baixo. Continua sempre visível (o Total não pode sumir na
          rolagem), mas com cantos arredondados, margem nas laterais e sombra,
          para se ler como algo POR CIMA do conteúdo — e não como o fim da tela.
          Mesmo desenho do resumo flutuante da tela de Passeios.
          `pointer-events-none` no invólucro: a folga em volta do cartão não
          pode roubar o toque do que está atrás dela.

          PORTAL para o document.body, e não é detalhe: o wrapper do
          PullToRefresh usa `transform`, e um ancestral com transform vira o
          bloco de contenção do `position: fixed` — o "fixo" passa a se prender
          à PÁGINA, não à tela. Media era isso: com a lista mais longa o cartão
          ia parar embaixo do menu, com o botão cortado. A tela de Passeios já
          tinha resolvido assim; o carrinho ficou para trás. */}
      {temResumo && (pc ? (c) => c : (c) => createPortal(c, document.body))(
        <div
          ref={footerRef}
          className="t2026-cart-footer fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] px-3 pb-[max(10px,env(safe-area-inset-bottom))] z-30 pointer-events-none lg:sticky lg:bottom-auto lg:left-auto lg:top-20 lg:z-auto lg:max-w-none lg:translate-x-0 lg:p-0"
        >
        <div className="pointer-events-auto bg-white rounded-3xl border border-gray-100 shadow-[0_10px_34px_rgba(0,0,0,0.16)] px-3.5 py-3 space-y-2 lg:space-y-3 lg:rounded-2xl lg:border-gray-200 lg:p-4 lg:shadow-sm">
          {done ? (
            <>
              <p className="text-[13px] text-gray-600 text-center">
                {okCount > 0 && <span className="font-bold text-emerald-600">{t('cartPg.footer.requestsSent', { count: okCount })}</span>}
                {okCount > 0 && errCount > 0 && ' · '}
                {errCount > 0 && <span className="font-bold text-red-500">{t('cartPg.footer.errorsRemain', { count: errCount })}</span>}
              </p>
              <button
                onClick={() => navigate('/minhas-reservas')}
                className="t2026-cart-cta w-full bg-brand text-white font-bold rounded-2xl py-3.5 text-[14px] active:scale-[0.98] transition-transform"
              >
                {t('cartPg.footer.trackOrders')}
              </button>
            </>
          ) : (
            <>
              {appliedCoupon ? (
                <div className="flex items-center justify-between">
                  <p className="text-[12px] text-emerald-600 font-bold">
                    {t('cartPg.footer.couponApplied', { code: appliedCoupon.code })}
                    {appliedCoupon.applicable && (
                      <span className="text-gray-400 font-semibold"> · {t('cartPg.footer.couponScope', { scope: appliedCoupon.applicable === 'transfer' ? t('cartPg.footer.scopeTransfers') : t('cartPg.footer.scopeTours') })}</span>
                    )}
                    <button
                      onClick={() => { vezDoCupom.current++; setCouponBusy(false); setAppliedCoupon(null); setCouponInput('') }}
                      className="ml-2 text-[11px] text-gray-400 underline"
                    >
                      {t('cartPg.footer.remove')}
                    </button>
                  </p>
                  <p className="text-[13px] font-bold text-emerald-600">− {fmt(appliedCoupon.discount)}</p>
                </div>
              ) : showCoupon ? (
                <div>
                  <div className="flex items-center gap-2">
                    <input
                      value={couponInput}
                      autoFocus
                      onChange={(e) => { setCouponInput(e.target.value.toUpperCase()); setCouponErr('') }}
                      placeholder={lojaAtual() ? t('cartPg.footer.couponPlaceholder') : t('miscPg.affiliateLink.couponOrCode')}
                      className="min-w-0 flex-1 bg-gray-50 rounded-xl px-3 py-2 text-[12.5px] text-gray-800 uppercase tracking-wide outline-none focus:ring-2 focus:ring-brand/30 placeholder:normal-case placeholder:tracking-normal"
                    />
                    <button
                      onClick={applyCartCoupon}
                      disabled={!couponInput.trim() || couponBusy || items.length === 0}
                      className="shrink-0 border border-brand/40 text-brand text-[12px] font-bold px-3.5 py-2 rounded-xl active:scale-95 disabled:opacity-40"
                    >
                      {couponBusy ? '…' : t('cartPg.footer.apply')}
                    </button>
                  </div>
                  {couponErr && <p className="text-[11px] text-red-500 mt-1">{couponErr}</p>}
                  {indicadoPor && !couponErr && <p role="status" className="mt-1 text-[12px] font-semibold text-emerald-600">{t('miscPg.affiliateLink.registered', { name: indicadoPor })}</p>}
                </div>
              ) : (
                <button
                  onClick={() => setShowCoupon(true)}
                  className="text-[12px] font-semibold text-brand active:scale-95 transition-transform"
                >
                  {lojaAtual() ? t('miscPg.affiliateLink.haveCoupon') : t('miscPg.affiliateLink.haveCouponOrCode')}
                </button>
              )}
              {/* Resumo definido × pendente numa linha só: quando há item sem
                  valor, o total é PARCIAL — deixar explícito evita a surpresa
                  de ver o preço subir depois de completar o serviço. */}
              {pendingCount > 0 && (
                <div className="flex items-center justify-between text-[11.5px]">
                  <span className="text-gray-500">{definedCount} com valor · <span className="text-amber-600 font-semibold">{pendingCount} a calcular</span></span>
                  <span className="text-[10px] text-gray-400">Valores ilustrativos</span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <p className="text-[12px] text-gray-500 font-semibold">
                  {pendingCount > 0 ? 'Subtotal parcial' : t('cartPg.footer.total')}
                </p>
                <div className="text-right">
                  {appliedCoupon && appliedCoupon.discount > 0 ? (
                    <>
                      <p className="text-[11px] text-gray-400 line-through">{fmt(total)}</p>
                      <p className="text-[19px] font-extrabold text-gray-900">{fmt(Math.max(0, total - appliedCoupon.discount))}</p>
                    </>
                  ) : (
                    <p className={`font-extrabold ${total > 0 ? 'text-[19px] text-gray-900' : 'text-[14px] text-gray-400'}`}>{total > 0 ? fmt(total) : 'A calcular'}</p>
                  )}
                </div>
              </div>
              <SinalDaLoja itens={items} />
              <button
                onClick={() => submitAll()}
                disabled={!allComplete || submitting}
                className="t2026-cart-cta w-full inline-flex items-center justify-center gap-2 bg-brand text-white font-bold rounded-2xl py-3 text-[14px] active:scale-[0.98] transition-transform disabled:opacity-50 disabled:active:scale-100"
              >
                {submitting
                  ? <><Loader2 size={16} className="animate-spin" /> {t('cartPg.footer.sending')}</>
                  : <><Send size={15} /> {t('cartPg.footer.submitAll', { count: items.length })}</>}
              </button>
              {submitError && (
                <p className="text-[11px] text-red-600 font-semibold text-center">{submitError}</p>
              )}
              {!allComplete && items.length > 0 && (
                <p className="text-[10.5px] text-amber-600 font-semibold text-center">
                  {t('cartPg.footer.completeAllHint')}
                </p>
              )}
            </>
          )}
        </div>
        </div>,
      )}
      </div>

      {editing && (
        <EditSheet
          item={editing}
          focus={editFocus}
          onClose={() => { setEditing(null); setEditFocus(null) }}
          onSave={(updated) => { upsertItem(updated); setEditing(null); setEditFocus(null) }}
        />
      )}

      {parkEdit && (
        <ParkingEditSheet
          item={parkEdit}
          onClose={() => setParkEdit(null)}
          onSave={(updated) => {
            if (updated.id !== parkEdit.id) removeItem(parkEdit.id) // id muda com o período
            upsertItem(updated); setParkEdit(null)
          }}
        />
      )}
    </div>
  )
}

// ── Editor de item de estacionamento (período, veículo, placa) ────────────────
function ParkingEditSheet({ item, onClose, onSave }) {
  const fmtMoney = (v) => `R$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
  // Instante ISO (-03:00) → partes de data/hora no fuso de Jeri para os inputs.
  const partes = (iso) => {
    const d = new Date(iso)
    if (isNaN(d)) return { date: '', time: '10:00' }
    const z = new Date(d.getTime() - 3 * 3600_000)
    return { date: z.toISOString().slice(0, 10), time: z.toISOString().slice(11, 16) }
  }
  const ini = partes(item.start_at), fim = partes(item.end_at)
  const [entradaD, setEntradaD] = useState(ini.date)
  const [entradaH, setEntradaH] = useState(ini.time || '10:00')
  const [saidaD, setSaidaD]     = useState(fim.date)
  const [saidaH, setSaidaH]     = useState(fim.time || '10:00')
  const [veiculo, setVeiculo]   = useState(item.vehicle_type || 'carro')
  const [placa, setPlaca]       = useState(item.plate || '')
  const [erro, setErro]         = useState('')

  // Item com vários veículos → edita só o período; a lista de veículos é preservada.
  const multi = Array.isArray(item.parking_vehicles) && item.parking_vehicles.length > 0
  const contagem = useMemo(() => {
    const m = {}
    for (const v of (item.parking_vehicles || [])) m[v.vehicle_type] = (m[v.vehicle_type] || 0) + 1
    return m
  }, [item.parking_vehicles])

  const isoFuso = (d, t) => (d && t ? `${d}T${t}:00-03:00` : null)
  const startAt = isoFuso(entradaD, entradaH)
  const endAt = isoFuso(saidaD, saidaH)
  const periodoOk = startAt && endAt && Date.parse(endAt) > Date.parse(startAt)

  const { data: lot } = useQuery({ queryKey: ['parking-lot', item.lot_id], queryFn: () => api.parkingLot(item.lot_id) })
  const tarifas = lot?.tariffs || []

  // Single: cotação do veículo escolhido. Multi: cotação por tipo (mapa) para somar.
  const { data: cot, isFetching } = useQuery({
    queryKey: ['parking-quote', item.lot_id, veiculo, startAt, endAt],
    queryFn: () => api.parkingQuote({ lot_id: item.lot_id, vehicle_type: veiculo, start_at: startAt, end_at: endAt }),
    enabled: !!(periodoOk && item.lot_id && !multi),
    retry: false,
  })
  const tiposMulti = Object.keys(contagem).join(',')
  const { data: quotesMulti, isFetching: fetchingMulti } = useQuery({
    queryKey: ['parking-quotes-edit', item.lot_id, tiposMulti, startAt, endAt],
    enabled: !!(periodoOk && item.lot_id && multi),
    retry: false,
    queryFn: async () => {
      const entradas = await Promise.all(Object.keys(contagem).map(async (tp) => {
        const q = await api.parkingQuote({ lot_id: item.lot_id, vehicle_type: tp, start_at: startAt, end_at: endAt })
        return [tp, q]
      }))
      return Object.fromEntries(entradas)
    },
  })
  const multiDiarias = quotesMulti ? Object.values(quotesMulti)[0]?.diarias : null
  const multiTotal = useMemo(() => {
    if (!quotesMulti) return 0
    return Object.entries(contagem).reduce((s, [tp, n]) => s + (Number(quotesMulti[tp]?.total) || 0) * n, 0)
  }, [quotesMulti, contagem])
  const calculando = multi ? fetchingMulti : isFetching
  const prontoCot = multi ? !!quotesMulti : !!cot

  function salvar() {
    setErro('')
    if (!periodoOk) { setErro('Escolha entrada e saída (a saída deve ser depois da entrada).'); return }
    if (!prontoCot) { setErro('Aguarde a cotação ou revise o período.'); return }
    if (multi) {
      onSave({
        ...item,
        id: `park-${item.lot_id}-${startAt}-${endAt}`,
        start_at: startAt, end_at: endAt,
        diarias: multiDiarias, total: multiTotal,
      })
      return
    }
    onSave({
      ...item,
      id: `park-${item.lot_id}-${startAt}-${endAt}-${veiculo}`,
      vehicle_type: veiculo,
      plate: placa.trim() || null,
      start_at: startAt, end_at: endAt,
      diarias: cot.diarias, total: cot.total,
    })
  }

  const campo = 'w-full border border-gray-200 rounded-lg px-3 h-11 text-sm outline-none focus:border-brand'
  // Estacionamento é 24h → lista de meias horas (sem roda nativa type=time).
  const horas = []
  for (let m = 0; m < 24 * 60; m += 30) horas.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`)
  return createPortal(
    <div className="fixed inset-0 z-[100] bg-black/50 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div className="bg-white rounded-t-3xl sm:rounded-3xl w-full max-w-md max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 h-14 border-b border-gray-100 sticky top-0 bg-white">
          <h2 className="font-bold text-gray-900">Editar estacionamento</h2>
          <button onClick={onClose} className="p-2 text-gray-400"><X size={20} /></button>
        </div>
        <div className="p-5 space-y-3">
          <p className="text-[13px] font-semibold text-gray-700">{item.lot_name || item.name}</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-[11px] font-semibold text-gray-500">Entrada
              <input type="date" value={entradaD} onChange={(e) => setEntradaD(e.target.value)} className={`${campo} mt-1`} />
            </label>
            <label className="text-[11px] font-semibold text-gray-500">Horário
              <select value={entradaH} onChange={(e) => setEntradaH(e.target.value)} className={`${campo} mt-1`}>
                {horas.map((h) => <option key={h} value={h}>{h}</option>)}
              </select>
            </label>
            <label className="text-[11px] font-semibold text-gray-500">Saída
              <input type="date" value={saidaD} onChange={(e) => setSaidaD(e.target.value)} className={`${campo} mt-1`} />
            </label>
            <label className="text-[11px] font-semibold text-gray-500">Horário
              <select value={saidaH} onChange={(e) => setSaidaH(e.target.value)} className={`${campo} mt-1`}>
                {horas.map((h) => <option key={h} value={h}>{h}</option>)}
              </select>
            </label>
          </div>
          {multi ? (
            <div>
              <p className="text-[11px] font-semibold text-gray-500 mb-1">Veículos</p>
              <ul className="space-y-0.5 text-[12.5px] text-gray-600">
                {item.parking_vehicles.map((v, i) => (
                  <li key={i} className="capitalize">{v.vehicle_type} · {v.plate || 'placa a informar'}</li>
                ))}
              </ul>
              <p className="text-[11px] text-gray-400 mt-1">Para mudar os veículos, remova (X) e adicione de novo pela aba Vagas.</p>
            </div>
          ) : (
            <>
              {tarifas.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold text-gray-500 mb-1">Veículo</p>
                  <div className="flex flex-wrap gap-2">
                    {tarifas.map((tf) => (
                      <button key={tf.vehicle_type} onClick={() => setVeiculo(tf.vehicle_type)}
                        className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold border capitalize ${veiculo === tf.vehicle_type ? 'border-brand text-brand bg-brand/5' : 'border-gray-200 text-gray-600'}`}>
                        {tf.vehicle_type} · {fmtMoney(tf.price_per_unit)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <input value={placa} onChange={(e) => setPlaca(e.target.value)} placeholder="Placa (opcional)" className={`${campo} uppercase`} maxLength={12} />
            </>
          )}
          <div className="rounded-xl bg-gray-50 p-3 text-[13px] flex items-center justify-between">
            <span className="text-gray-500">{calculando ? 'Calculando…' : prontoCot ? `${multi ? multiDiarias : cot.diarias} diária(s)` : 'Período'}</span>
            <span className="font-extrabold text-brand">{prontoCot ? fmtMoney(multi ? multiTotal : cot.total) : '—'}</span>
          </div>
          {erro && <p className="text-[12px] text-red-500">{erro}</p>}
        </div>
        <div className="px-5 py-4 border-t border-gray-100 sticky bottom-0 bg-white flex gap-2">
          <button onClick={onClose} className="flex-1 border border-gray-200 text-gray-700 font-semibold rounded-xl py-2.5 text-sm">Cancelar</button>
          <button onClick={salvar} disabled={!periodoOk || calculando || !prontoCot}
            className="flex-1 flex items-center justify-center gap-2 bg-brand text-white font-bold rounded-xl py-2.5 text-sm disabled:opacity-50">
            <CheckCircle2 size={15} /> Salvar
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
