import DuracaoInput from '../../../shared/DuracaoInput.jsx'
import { firstVehicleMatrixBody, usesFirstVehicleMatrix } from '../lib/jijocaFirstVehicleMatrix.js'
import { useState, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Route, ImagePlus, X, Car, Users, ChevronDown, ChevronUp, MapPin, ToggleLeft, ToggleRight, UserRound } from 'lucide-react'
import { api } from '../lib/api'
import { imageSeoName } from '../lib/imageSeoName.mjs'
import { PageSpinner } from '../components/ui/Spinner'
import Button from '../components/ui/Button'
import Modal from '../components/ui/Modal'
import Input, { Select, Textarea } from '../components/ui/Input'
import Card, { CardBody } from '../components/ui/Card'
import StatusCatalogo from '../components/ui/StatusCatalogo'
import { alterarStatusCatalogo, CHAVES_STATUS } from '../lib/statusCatalogo.mjs'
import MenuAcoes from '../components/ui/MenuAcoes'
import AluguelCatalogo from '../components/aluguel/AluguelCatalogo'
import ParadasPasseio from '../components/ParadasPasseio'
import LocalEmbarque from '../components/catalogo/LocalEmbarque'
import { COLUNA_OUTROS, EMBARQUE_SEM_NOME, colunasDoEmbarque, colunasDosOutros, embarquesDe, erroNosEmbarques } from '../../../api/src/lib/embarque.js'

// Horários pré-definidos para o limite de solicitação (30 em 30 min, 06h–22h).
// Categorias de um passeio: o array da 083 quando existe, senão a categoria
// única de sempre. Filtro e contagem precisam achar o passeio por QUALQUER uma
// delas — senão marcar duas categorias sumiria com ele de uma das listas.
const catsDoPasseio = (t) => (t.category_ids?.length ? t.category_ids : (t.category_id ? [t.category_id] : []))
const temCategoria  = (t, id) => catsDoPasseio(t).includes(id)

// Ordena uma lista com ATIVOS primeiro e inativos por último; dentro de cada
// grupo, ordem alfabética pelo rótulo escolhido (pt-BR, sem diferenciar acento
// nem maiúsculas). Usado em rotas, passeios e veículos para a mesma "fila":
// ao reativar, o item sobe; ao desativar, cai para o fim.
function ordenarAtivoAlfabetico(lista, rotulo) {
  return lista.slice().sort((a, b) => {
    const aAtivo = a.is_active !== false
    const bAtivo = b.is_active !== false
    if (aAtivo !== bAtivo) return aAtivo ? -1 : 1
    return String(rotulo(a) ?? '').localeCompare(String(rotulo(b) ?? ''), 'pt-BR', { sensitivity: 'base' })
  })
}

const CUTOFF_TIME_OPTIONS = (() => {
  const opts = []
  for (let h = 6; h <= 22; h++) {
    for (const m of ['00', '30']) {
      if (h === 22 && m === '30') break
      opts.push(`${String(h).padStart(2, '0')}:${m}`)
    }
  }
  return opts
})()

// Campo de tempo no formato Horas : Minutos, guardando o valor em horas
// decimais (ex.: 1.5 = 1h30). Aceita mais de 24h (antecedência), então não usa
// <input type="time">, que trava em 23:59. Vazio = "" (usa o padrão).
function HoraMinInput({ value, onChange, placeholderHoras = '0' }) {
  const num = value === '' || value === null || value === undefined ? null : Number(value)
  const h = num != null && !Number.isNaN(num) ? Math.floor(num) : ''
  const m = num != null && !Number.isNaN(num) ? Math.round((num - Math.floor(num)) * 60) : ''

  const emit = (hh, mm) => {
    const H = hh === '' ? null : Math.max(0, parseInt(hh, 10) || 0)
    const M = mm === '' ? null : Math.min(59, Math.max(0, parseInt(mm, 10) || 0))
    if (H == null && M == null) return onChange('')
    onChange(String((H || 0) + (M || 0) / 60))
  }

  const box = 'w-full bg-[#1a1a2e] border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-brand'
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1">
        <input type="number" min="0" step="1" inputMode="numeric" placeholder={placeholderHoras}
          value={h} onChange={(e) => emit(e.target.value, m === '' ? '' : String(m))} className={box} />
        <span className="block text-[10px] text-gray-500 mt-0.5 text-center">horas</span>
      </div>
      <span className="text-gray-400 font-bold pb-4">:</span>
      <div className="flex-1">
        <select value={m === '' ? '' : String(m)}
          onChange={(e) => emit(h === '' ? '' : String(h), e.target.value)} className={box}>
          <option value="">00</option>
          {[5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55].map((x) => <option key={x} value={x}>{String(x).padStart(2, '0')}</option>)}
        </select>
        <span className="block text-[10px] text-gray-500 mt-0.5 text-center">min</span>
      </div>
    </div>
  )
}

function slugify(text) {
  return text.toString().toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    + '-' + Date.now().toString(36)
}

// Redimensiona uma imagem no navegador. Mantém transparência para PNG/WEBP/GIF
// (saída PNG); os demais formatos (JPEG, HEIC do iPhone…) viram JPEG.
function fileToResizedDataUrl(file, max = 1280, quality = 0.82) {
  const keepAlpha = /png|webp|gif/i.test(file.type || '')
  const outType   = keepAlpha ? 'image/png' : 'image/jpeg'
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = reject
    reader.onload = (ev) => {
      const img = new Image()
      img.onerror = reject
      img.onload = () => {
        const scale  = Math.min(1, max / img.width)
        const canvas = document.createElement('canvas')
        canvas.width  = Math.round(img.width  * scale)
        canvas.height = Math.round(img.height * scale)
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL(outType, quality))
      }
      img.src = ev.target.result
    }
    reader.readAsDataURL(file)
  })
}

// Duração em horas decimais → texto curto (2 → "2h", 1.5 → "1h30", 0.42 → "25min").
// Sem isto o card mostraria "0.4166h" quando a duração tem minutos quebrados.
function fmtDur(horas) {
  const n = Number(horas)
  if (!Number.isFinite(n) || n <= 0) return null
  if (n < 1) return `${Math.round(n * 60)}min`
  const h = Math.floor(n)
  const m = Math.round((n - h) * 60)
  if (m === 60) return `${h + 1}h`
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`
}

const TOUR_EMPTY = {
  display_region_ids: null,
  category_id: '',
  category_ids: [],
  name: '', short_description: '', duration_hours: 2, max_people: 10,
  is_private_enabled: true, is_shared_enabled: false,
  shared_price_per_person: '', cover_image_url: '', is_active: true,
  latitude: null, longitude: null, service_radius_km: null,
  booking_cutoff_time: '', min_advance_hours: '', service_window_start: '', service_window_end: '',
  meeting_point_name: '', meeting_latitude: '', meeting_longitude: '', meeting_instructions: '',
  display_order: 0,
  // Sob cotação (migração 128): sem preço na vitrine; o cliente pede o valor no
  // "Montar meu passeio", que já abre com estas paradas.
  quote_only: false, quote_stops: [],
}
const TRANSFER_EMPTY = {
  name: '', short_description: '', pricing_mode: 'fixed_route', is_active: true,
  is_exclusive: false, modal: 'terrestre',
  latitude: null, longitude: null, service_radius_km: null,
  booking_cutoff_time: '', min_advance_hours: '', service_window_start: '', service_window_end: '', region_ids: [],
}
const ROUTE_EMPTY   = { display_region_ids: null, transfer_id: '', origin_name: '', destination_name: '', default_price: '', cover_image_url: '', description: '', is_active: true, is_featured: false, quote_only: false }
// Categoria de PASSEIO — o equivalente ao que `transfers` faz nos translados:
// agrupa e, marcada, vira carrossel próprio no app. Só o essencial para criar:
// nome, descrição, ordem e as duas caixas.
const CATEGORY_EMPTY = {
  name: '', description: '', is_active: true, is_exclusive: false,
  sort_order: 0, category_type: 'tour', modal: 'terrestre',
  region_ids: [],
}
const VEHICLE_EMPTY = {
  name: '', vehicle_type: 'buggy', description: '', modal: 'terrestre',
  seat_capacity: 4, luggage_capacity: 4,
  is_private_allowed: true, is_shared_allowed: false,
  is_transfer_allowed: false, is_tour_allowed: true,
  is_active: true, is_transport: true,
  latitude: null, longitude: null, service_radius_km: null,
  region_ids: [],
}

// Serviço adicional (guia, ingresso…): mesmo cadastro do veículo, mas não leva
// gente (is_transport = false, migration 089). O preço PADRÃO dele é uma regra
// do Motor de Preços sem passeio (service_id nulo) — vale em qualquer passeio, e
// a matriz continua podendo ajustar um passeio específico.
const ehServico = (v) => v?.is_transport === false
const regraPadraoDe = (rules, vehicleId) =>
  (rules || []).find((r) => r.vehicle_id === vehicleId && !r.service_id && !r.region_id) || null

// Modal (migrations 073 e 074). O segundo eixo da frota: cruzado com "serve
// para passeio / para transfer", dá as combinações reais do negócio — passeio
// terrestre, passeio aéreo, passeio aquático, e o mesmo nos translados.
// O veículo só é oferecido em serviço do MESMO modal, e quem define o modal do
// serviço é a categoria dele.
// A lista de modais vem do BANCO (migration 075), não daqui. Enquanto ela não
// carrega — ou se a 075 ainda não rodou — estes três seguram a tela para o
// select nunca aparecer vazio.
const MODAIS_PADRAO = [
  { slug: 'terrestre', name: 'Terrestre' },
  { slug: 'aereo',     name: 'Aéreo' },
  { slug: 'aquatico',  name: 'Aquático' },
]
const MODAL_EMPTY = {
  name: '', description: '', is_active: true, sort_order: 99,
  // Executor fixo (078): uma empresa executa TODO serviço deste meio, e quem
  // aceitar fica só com a comissão. Vazio = comportamento normal.
  executor_operator_id: '', acceptor_commission_pct: 0, platform_commission_pct: '',
}

// Simulação do rateio — os mesmos números que o pagamento usaria. Existe para o
// dono VER antes de ligar: o split de N recebedores do Mercado Pago nunca foi
// validado, e aqui o valor é alto.
function simularRateio(total, aceitePct, plataformaPct, comExecutor, executorAceitou) {
  const cent = Math.round(Number(total || 0) * 100)
  const plat = Number(plataformaPct) || 0
  const aceite = comExecutor && !executorAceitou ? (Number(aceitePct) || 0) : 0
  const pesos = comExecutor
    ? [aceite, plat, 100 - aceite - plat]
    : [plat, 100 - plat]
  const soma = pesos.reduce((a, b) => a + b, 0) || 1
  const bruto = pesos.map((w) => (cent * w) / soma)
  const cents = bruto.map((x) => Math.floor(x))
  const resto = cent - cents.reduce((a, b) => a + b, 0)
  const ordem = bruto.map((x, i) => ({ i, f: x - Math.floor(x) })).sort((a, b) => b.f - a.f)
  for (let k = 0; k < resto; k++) cents[ordem[k % cents.length].i] += 1
  const rotulos = comExecutor
    ? ['Quem aceitou', 'Plataforma', 'Quem executou']
    : ['Plataforma', 'Quem aceitou (executa)']
  return rotulos.map((r, i) => ({ rotulo: r, valor: cents[i] / 100 })).filter((x) => x.valor > 0)
}

const VEHICLE_TYPES = [
  { value: 'buggy',      label: 'Buggy' },
  { value: 'jardineira', label: 'Jardineira' },
  { value: 'hilux_4x4', label: 'Hilux 4x4' },
  { value: 'boat',       label: 'Barco' },
  { value: 'van',        label: 'Van' },
  { value: 'sedan',      label: 'Sedan' },
  { value: 'suv',        label: 'SUV' },
  { value: 'other',      label: 'Outro' },
]

const TABS = [
  { key: 'tours',    label: 'Passeios'  },
  { key: 'transfers', label: 'Transfers' },
  { key: 'vehicles', label: 'Veículos'  },
  // Lista de paradas do "Montar meu passeio" (o cliente escolhe nela).
  { key: 'paradas',  label: 'Paradas'   },
  { key: 'aluguel',  label: 'Aluguel'   },
]

// ─── Apresentação do catálogo (redesign) ─────────────────────
// Peças reutilizadas pelas três abas para a lista ler limpa e escanear bem no
// celular: resumo em números no topo, regiões colapsadas (em vez do muro de
// municípios), seção recolhível e ações atrás de um menu "⋯".

// "Valor fixo" ou "Sob cotação" (migração 128) — o mesmo controle no passeio e
// na rota: duas opções lado a lado, cada uma dizendo o que acontece no app.
function EscolhaPreco({ sobCotacao, onChange, textoFixo, textoCotacao }) {
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-medium text-gray-400">Preço</p>
      <div role="radiogroup" aria-label="Preço" className="grid grid-cols-2 gap-2">
        {[
          { valor: false, titulo: 'Valor fixo',  texto: textoFixo },
          { valor: true,  titulo: 'Sob cotação', texto: textoCotacao },
        ].map((op) => {
          const on = !!sobCotacao === op.valor
          return (
            <button key={op.titulo} type="button" role="radio" aria-checked={on} onClick={() => onChange(op.valor)}
              className={`text-left rounded-xl border p-3 transition-colors ${
                on ? 'border-brand bg-brand/10' : 'border-gray-700 hover:border-gray-500'
              }`}>
              <span className={`block text-sm font-semibold ${on ? 'text-brand' : 'text-gray-200'}`}>{op.titulo}</span>
              <span className="block text-[11px] text-gray-500 mt-0.5 leading-snug">{op.texto}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

// Selo "Sob cotação" nas listas do catálogo.
const SeloCotacao = () => (
  <span className="inline-flex items-center text-[10px] font-semibold leading-none px-1.5 py-1 rounded bg-sky-500/15 text-sky-300 align-middle whitespace-nowrap">
    Sob cotação
  </span>
)

// Paradas do roteiro de um passeio sob cotação: escolhidas da lista do admin
// (aba Paradas), na ordem em que chegam prontas ao "Montar meu passeio".
function ParadasDoRoteiro({ valor = [], opcoes = [], onChange }) {
  const usadas = new Set(valor.map((p) => p.stop_id).filter(Boolean))
  const disponiveis = opcoes.filter((o) => o.is_active !== false && !usadas.has(o.id))
  const mover = (i, d) => {
    const j = i + d
    if (j < 0 || j >= valor.length) return
    const nova = [...valor]; [nova[i], nova[j]] = [nova[j], nova[i]]
    onChange(nova)
  }
  return (
    <div className="space-y-2 rounded-xl border border-gray-700 bg-gray-900/40 p-3">
      <div>
        <p className="text-xs font-medium text-gray-300">Paradas do roteiro</p>
        <p className="text-[11px] text-gray-500 mt-0.5 leading-snug">
          Chegam prontas no "Montar meu passeio" do cliente, nesta ordem — ele ainda pode ajustar.
          A cooperativa recebe a cotação com o nome deste passeio.
        </p>
      </div>
      {valor.length > 0 && (
        <ol className="space-y-1.5">
          {valor.map((p, i) => (
            <li key={`${p.stop_id || p.name}-${i}`} className="flex items-center gap-2 rounded-lg bg-gray-800 px-2.5 py-1.5">
              <span className="w-5 h-5 rounded-full bg-brand/15 text-brand text-[11px] font-bold flex items-center justify-center shrink-0">{i + 1}</span>
              <span className="flex-1 min-w-0 text-sm text-gray-200">{p.name}</span>
              <button type="button" onClick={() => mover(i, -1)} disabled={i === 0} aria-label={`Subir ${p.name}`}
                className="p-1 text-gray-500 hover:text-gray-200 disabled:opacity-30"><ChevronUp size={14} /></button>
              <button type="button" onClick={() => mover(i, 1)} disabled={i === valor.length - 1} aria-label={`Descer ${p.name}`}
                className="p-1 text-gray-500 hover:text-gray-200 disabled:opacity-30"><ChevronDown size={14} /></button>
              <button type="button" onClick={() => onChange(valor.filter((_, k) => k !== i))} aria-label={`Tirar ${p.name}`}
                className="p-1 text-gray-500 hover:text-red-400"><X size={14} /></button>
            </li>
          ))}
        </ol>
      )}
      {opcoes.length === 0 ? (
        <p className="text-[11px] text-amber-400/90">Nenhuma parada cadastrada — cadastre na aba "Paradas".</p>
      ) : disponiveis.length > 0 && (
        <select value="" aria-label="Adicionar parada"
          onChange={(e) => {
            const o = opcoes.find((x) => x.id === e.target.value)
            if (o) onChange([...valor, { name: o.name, stop_id: o.id }])
          }}
          className="w-full bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-brand">
          <option value="">+ Adicionar parada…</option>
          {disponiveis.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      )}
    </div>
  )
}

// Resumo em números por aba (ex.: "18 passeios · 15 ativos · 5 categorias").
// Numa linha só também no celular: em 2×2 os quatro números ocupavam meia tela
// antes da lista.
function ResumoTab({ itens }) {
  return (
    <div className="grid grid-cols-4 gap-2">
      {itens.map((it) => (
        <div key={it.label} className="min-w-0 bg-gray-800 border border-gray-700 rounded-xl px-2 py-2 sm:px-3 sm:py-2.5">
          <p className={`text-base sm:text-lg font-bold leading-none ${it.alerta && it.value > 0 ? 'text-amber-400' : 'text-gray-100'}`}>{it.value}</p>
          <p className="text-[11px] text-gray-500 mt-1 truncate">{it.label}</p>
        </div>
      ))}
    </div>
  )
}

// Rótulo do modo de preço da categoria de translado (o banco guarda o código).
const MODO_PRECO = {
  fixed_route:  'Rota tabelada',
  by_vehicle:   'Por veículo',
  by_distance:  'Por distância',
  manual_quote: 'Cotação manual',
}

// Regiões colapsadas: até 2 aparecem inline; acima disso vira "N municípios"
// com toque para expandir — resolve o "muro de regiões" que dominava o card.
// `prefixo` (ex.: " · ") separa do texto anterior na mesma linha — sem ele o
// município saía grudado ("Passeio de BuggyJijoca de Jericoacoara").
function RegionBadge({ names = [], prefixo = '' }) {
  const [aberto, setAberto] = useState(false)
  if (!names.length) return null
  if (names.length <= 2) return <span className="text-[11px] text-gray-500">{prefixo}{names.join(' · ')}</span>
  return (
    <>
      {prefixo && <span className="text-[11px] text-gray-500">{prefixo}</span>}
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setAberto((v) => !v) }}
        className="inline-flex items-center gap-1 text-[11px] text-gray-500 hover:text-gray-300 align-middle"
      >
        <MapPin size={11} />
        {aberto ? names.join(' · ') : `${names.length} municípios`}
        <ChevronDown size={11} className={`transition-transform ${aberto ? 'rotate-180' : ''}`} />
      </button>
    </>
  )
}

// Fileira de filtros que rola para o lado. O degradê na borda direita avisa
// que há mais opções — sem ele o último botão parecia cortado por engano.
function FiltroRolavel({ children }) {
  return (
    <div className="relative">
      <div className="flex gap-1.5 overflow-x-auto pb-1 pr-6 scrollbar-thin">{children}</div>
      <span aria-hidden="true" className="pointer-events-none absolute right-0 top-0 bottom-1 w-8 bg-gradient-to-l from-gray-800 to-transparent" />
    </div>
  )
}

// Seção recolhível (categorias/modais): deixa a lista de itens respirar. O botão
// de ação (+ Novo) segue sempre visível no cabeçalho, mesmo recolhida, e nunca
// quebra em duas linhas (no celular, "Novo Modal" virava "Novo / Modal").
function Secao({ title, count, action, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <Card>
      <div className="px-4 sm:px-5 py-4 border-b border-gray-700">
        <div className="flex items-center justify-between gap-2">
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex items-center gap-2 min-w-0">
            <ChevronDown size={16} className={`text-gray-500 shrink-0 transition-transform ${open ? '' : '-rotate-90'}`} />
            <h2 className="text-sm font-semibold text-gray-300 truncate">
              {title}{count != null ? ` (${count})` : ''}
            </h2>
          </button>
          <div className="shrink-0 whitespace-nowrap">{action}</div>
        </div>
      </div>
      {open && children}
    </Card>
  )
}

export default function Catalogo() {
  const [tab, setTab]       = useState('tours')
  const [modal, setModal]   = useState(null)
  const [form, setForm]     = useState({})
  const [embarqueForm, setEmbarqueForm] = useState([])
  const [routeModal, setRouteModal] = useState(null)
  const [catModal, setCatModal] = useState(null)
  const [catForm, setCatForm]   = useState({})
  const [modalModal, setModalModal] = useState(null)   // cadastro de MODAL
  const [modalForm, setModalForm]   = useState({})
  const [mostrarAvancado, setMostrarAvancado] = useState(false)
  const [routeForm, setRouteForm]   = useState({})
  const [routeVehiclePrices, setRouteVehiclePrices] = useState({})
  const [vehicleModal, setVehicleModal] = useState(null)
  const [vehicleForm, setVehicleForm]   = useState({})
  const [precoServico, setPrecoServico] = useState('')   // preço padrão do serviço adicional
  const [imageFile, setImageFile]   = useState(null)
  const [imagePreview, setImagePreview] = useState(null)
  const [soSemFoto, setSoSemFoto]                = useState(false)
  const [tipoRota, setTipoRota]                  = useState('todos')
  const [catPasseio, setCatPasseio]              = useState('todos')
  const [routeImageFile, setRouteImageFile]       = useState(null)
  const [routeImagePreview, setRouteImagePreview] = useState(null)
  const [vehicleImageFile, setVehicleImageFile]   = useState(null)
  const [vehicleImagePreview, setVehicleImagePreview] = useState(null)
  const [uploading, setUploading]   = useState(false)
  const [filterRegion, setFilterRegion] = useState(null)
  const fileRef        = useRef(null)
  const routeFileRef   = useRef(null)
  const vehicleFileRef = useRef(null)
  const qc = useQueryClient()

  const { data: regionData } = useQuery({
    queryKey: ['regions'],
    queryFn:  () => api.getRegions(),
  })
  const regionId = regionData?.[0]?.id
  const allRegions = Array.isArray(regionData) ? regionData.filter((r) => r.is_active) : []

  const { data: tours = [], isLoading: l1 } = useQuery({
    queryKey: ['admin-tours'],
    queryFn:  () => api.getTours(),
  })
  const { data: transfers = [], isLoading: l2 } = useQuery({
    queryKey: ['admin-transfers'],
    queryFn:  () => api.getTransfers().then((r) => r.data || r),
  })
  const { data: routes = [], isLoading: l3 } = useQuery({
    queryKey: ['admin-routes'],
    queryFn:  () => api.getTransferRoutes(),
  })

  // Filtro por tipo de translado (terrestre, aéreo…). Sem ele as 34 rotas
  // ficam num monte só e não dá para saber o que é o quê.
  const rotasDoTipo = tipoRota === 'todos'
    ? routes
    : routes.filter((r) => r.transfer_id === tipoRota)

  // Contadores seguem o tipo escolhido — senão o cabeçalho falaria de rotas que
  // nem estão na tela.
  const rotasComFoto  = rotasDoTipo.filter((r) => r.cover_image_url).length
  const rotasSemFoto  = rotasDoTipo.length - rotasComFoto
  // ATIVAS primeiro, inativas por último, alfabético (origem → destino).
  const rotasVisiveis = ordenarAtivoAlfabetico(
    soSemFoto ? rotasDoTipo.filter((r) => !r.cover_image_url) : rotasDoTipo,
    (r) => `${r.origin_name} → ${r.destination_name}`,
  )
  const { data: vehicles = [], isLoading: l4 } = useQuery({
    queryKey: ['vehicles'],
    queryFn:  () => api.getVehicles(),
  })
  // Mesma consulta (e chave) do Motor de Preços: daqui sai o preço padrão de
  // cada serviço adicional.
  const { data: pricingRules = [] } = useQuery({
    queryKey: ['pricing-rules'],
    queryFn:  () => api.getPricingRules(),
  })
  // A matriz de preços dos translados é independente da de passeios: cada
  // veículo tem um preço por ROTA, editável no formulário de rota.
  const { data: transferPricingRules = [], isSuccess: transferPricingReady } = useQuery({
    queryKey: ['pricing-rules-transfer'],
    queryFn: () => api.getPricingRules({ service_type: 'transfer' }),
  })
  const veiculosDaRota = vehicles.filter((v) => {
    if (v.is_active === false || v.is_transfer_allowed !== true || v.is_transport === false) return false
    const modalRota = transfers.find((tr) => tr.id === routeForm.transfer_id)?.modal
    return !modalRota || !v.modal || v.modal === modalRota
  })

  // Modais de operação. Cadastráveis (075); a API já devolve os três padrões
  // se a migration ainda não rodou, então a tela nunca fica sem opção.
  const { data: modaisBrutos } = useQuery({
    queryKey: ['admin-modals'],
    queryFn:  () => api.getModals(),
  })
  // Operadores para escolher o executor fixo do modal.
  const { data: usuariosOp } = useQuery({
    queryKey: ['admin-operators-para-modal'],
    queryFn:  () => api.getUsers({ user_type: 'operator', limit: 200 }),
  })
  const operadores = (usuariosOp?.data || usuariosOp || [])
    .filter((u) => u?.id && u.is_active !== false)
  const modais = (Array.isArray(modaisBrutos) && modaisBrutos.length ? modaisBrutos : MODAIS_PADRAO)
  const modaisAtivos = modais.filter((m) => m.is_active !== false)
  // Nome do modal para exibir; cai no slug se o cadastro sumiu.
  const nomeDoModal = (slug) => modais.find((m) => m.slug === slug)?.name || slug || '—'

  // Categorias de PASSEIO. `category_type` só ganhou padrão na migration 071;
  // linha antiga vem nula e continua sendo de passeio (é o único uso da tabela).
  const { data: categoriasBrutas = [] } = useQuery({
    queryKey: ['admin-categories'],
    queryFn:  () => api.getCategories(),
  })
  const categorias = (Array.isArray(categoriasBrutas) ? categoriasBrutas : [])
    .filter((c) => !c.category_type || c.category_type === 'tour')
  // Desativada some da lista, mas continua no <select> se algum passeio ainda
  // aponta para ela — senão editar esse passeio apagaria a categoria em silêncio.
  const categoriasAtivas = categorias.filter((c) => c.is_active)

  // Paradas cadastradas (aba Paradas) — de onde sai o roteiro do passeio sob
  // cotação. Mesma consulta (e chave) da aba, então não busca duas vezes.
  const { data: paradasData } = useQuery({
    queryKey: ['tour-stops-admin'],
    queryFn:  () => api.getTourStopsAdmin(),
  })
  const paradasCadastradas = Array.isArray(paradasData?.data) ? paradasData.data : []
  const passeiosPorCategoria = (id) => tours.filter((t) => temCategoria(t, id)).length

  const byRegion = (item) => !filterRegion || (item.region_ids || []).includes(filterRegion)
  const filteredTours     = tours.filter(byRegion)
  // ATIVOS primeiro, inativos por último, alfabético pelo nome do passeio.
  const passeiosVisiveis = ordenarAtivoAlfabetico(
    catPasseio === 'todos' ? filteredTours
      : catPasseio === '__sem' ? filteredTours.filter((t) => catsDoPasseio(t).length === 0)
      : filteredTours.filter((t) => temCategoria(t, catPasseio)),
    (t) => t.name,
  )
  const filteredTransfers = transfers.filter(byRegion)
  const filteredVehicles  = vehicles.filter(byRegion)

  function RegionTags({ ids, prefixo }) {
    const names = (ids || []).map((id) => allRegions.find((r) => r.id === id)?.name).filter(Boolean)
    return <RegionBadge names={names} prefixo={prefixo} />
  }

  /* ── Tour mutations ──────────────────────────────────────── */
  const tourMut = useMutation({
    mutationFn: (body) =>
      modal?.isNew ? api.createTour(body) : api.updateTour(modal.id, body),
    onSuccess: (salvo, body) => {
      qc.invalidateQueries({ queryKey: ['admin-tours'] }); setModal(null)
      // Servidor ainda na versão anterior ignora os outros locais: avisa em vez de parecer que salvou.
      if (body[COLUNA_OUTROS]?.length && embarquesDe(salvo).length < 2) alert('O passeio foi salvo com o primeiro local. Os outros ainda não foram gravados: atualize a API no Render e salve de novo.')
    },
    // Sem isto, falha ao salvar passeio não dizia nada: o modal ficava aberto e
    // parecia que o botão não tinha funcionado.
    onError:   (err) => alert(err?.message || 'Erro ao salvar o passeio.'),
  })
  const deleteTourMut = useMutation({
    mutationFn: (id) => api.deleteTour(id),
    onSuccess:  () => qc.invalidateQueries({ queryKey: ['admin-tours'] }),
    // Sem isto o 409 ("tem reservas, desative") morria em silêncio: o clique
    // não fazia nada visível e parecia que a tela tinha travado.
    onError:    (err) => alert(err?.message || 'Não foi possível apagar o passeio.'),
  })

  /* ── Modal (meio de operação) mutations ──────────────────── */
  const modalMut = useMutation({
    mutationFn: (body) =>
      modalModal?.isNew ? api.createModal(body) : api.updateModal(modalModal.id, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-modals'] })
      setModalModal(null)
    },
    onError: (err) => alert(err?.message || 'Erro ao salvar o modal.'),
  })
  const deleteModalMut = useMutation({
    mutationFn: (id) => api.deleteModal(id),
    onSuccess:  () => qc.invalidateQueries({ queryKey: ['admin-modals'] }),
    // A API recusa remover modal em uso e diz quem usa — a mensagem é útil.
    onError:    (err) => alert(err?.message || 'Erro ao remover o modal.'),
  })

  /* ── Category mutations ──────────────────────────────────── */
  const catMut = useMutation({
    mutationFn: (body) =>
      catModal?.isNew ? api.createCategory(body) : api.updateCategory(catModal.id, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-categories'] })
      // O passeio guarda `category_id`; a lista precisa recarregar para o
      // nome novo aparecer no cartão.
      qc.invalidateQueries({ queryKey: ['admin-tours'] })
      setCatModal(null)
    },
    onError: (err) => alert(err?.message || 'Erro ao salvar a categoria.'),
  })
  const deleteCatMut = useMutation({
    mutationFn: (id) => api.deleteCategory(id),
    onSuccess:  () => {
      qc.invalidateQueries({ queryKey: ['admin-categories'] })
      qc.invalidateQueries({ queryKey: ['admin-tours'] })
    },
    onError: (err) => alert(err?.message || 'Não foi possível apagar a categoria.'),
  })

  /* ── Transfer mutations ──────────────────────────────────── */
  const transferMut = useMutation({
    mutationFn: (body) =>
      modal?.isNew ? api.createTransfer(body) : api.updateTransfer(modal.id, body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-transfers'] }); setModal(null) },
    onError:   (err) => alert(err?.message || 'Erro ao salvar o transfer.'),
  })
  const routeMut = useMutation({
    mutationFn: async ({ body, prices, firstMatrix }) => {
      if (firstMatrix) return api.saveFirstVehicleMatrix(routeModal.id, firstMatrix)
      const saved = routeModal?.isNew
        ? await api.createTransferRoute(body)
        : await api.updateTransferRoute(routeModal.id, body)
      // A rota já existe. Só grava o que o admin realmente mudou. Salva cada
      // preço na matriz transfer/route/vehicle; vazio desativa a oferta.
      // Erro mantém modal aberto, sem fingir que tudo foi concluído.
      if (prices && !routeModal?.isNew) {
        for (const v of veiculosDaRota) {
          const original = transferPricingRules.find((r) =>
            r.service_id === routeModal.id && r.vehicle_id === v.id && r.is_active !== false)
            || transferPricingRules.find((r) => r.service_id === routeModal.id && r.vehicle_id === v.id)
          const texto = String(prices[v.id] ?? '').trim().replace(',', '.')
          const novo = texto === '' ? null : Number(texto)
          if (novo != null && (!Number.isFinite(novo) || novo <= 0)) {
            throw new Error(`Preço inválido para ${v.name}. Informe um valor maior que zero ou deixe vazio para não oferecer.`)
          }
          if (novo == null && original) {
            await api.deletePricingRule(original.id)
          } else if (novo != null && original && (Number(original.base_price) !== novo || original.is_active === false)) {
            await api.updatePricingRule(original.id, { base_price: novo, is_active: true })
          } else if (novo != null && !original) {
            await api.createPricingRule({
              service_type: 'transfer', service_id: routeModal.id,
              vehicle_id: v.id, region_id: null, base_price: novo,
            })
          }
        }
      }
      return saved
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-routes'] })
      qc.invalidateQueries({ queryKey: ['pricing-rules-transfer'] })
      setRouteModal(null)
    },
    onError: (err) => {
      qc.invalidateQueries({ queryKey: ['pricing-rules-transfer'] })
      alert(err?.message || 'Não foi possível salvar todos os preços da rota. Confira antes de tentar novamente.')
    },
  })
  const deleteRouteMut = useMutation({
    mutationFn: (id) => api.deleteTransferRoute(id),
    onSuccess:  () => qc.invalidateQueries({ queryKey: ['admin-routes'] }),
    onError:    (err) => alert(err?.message || 'Não foi possível apagar a rota.'),
  })
  // Mesma ação em todas as listas, sem tocar em preços, fotos ou histórico.
  const statusMut = useMutation({
    mutationFn: (v) => alterarStatusCatalogo(api, v),
    onSuccess: (_, { tipo }) => Promise.all(CHAVES_STATUS[tipo].map((chave) => qc.invalidateQueries({ queryKey: [chave] }))),
    onError: (err) => alert(err?.message || 'Não foi possível alterar o status.'),
  })

  /* ── Vehicle mutations ───────────────────────────────────── */
  const vehicleMut = useMutation({
    mutationFn: async ({ body, preco }) => {
      const salvo = vehicleModal?.isNew
        ? await api.createVehicle(body)
        : await api.updateVehicle(vehicleModal.id, body)
      const id = salvo?.id || vehicleModal?.id
      if (ehServico(body) && id) {
        // Preço padrão = regra geral do Motor de Preços. Vazio remove a regra:
        // o serviço passa a aparecer só nos passeios com preço na matriz.
        const atual = regraPadraoDe(pricingRules, id)
        const valor = Number(String(preco).replace(',', '.'))
        if (valor > 0) {
          if (atual) await api.updatePricingRule(atual.id, { base_price: valor, is_active: true })
          else await api.createPricingRule({ vehicle_id: id, service_id: null, region_id: null, base_price: valor })
        } else if (atual) {
          await api.deletePricingRule(atual.id)
        }
      }
      return salvo
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['vehicles'] })
      qc.invalidateQueries({ queryKey: ['pricing-rules'] })
      setVehicleModal(null)
    },
    onError:   (err) => alert(`Erro ao salvar veículo: ${err.message}`),
  })
  const deleteVehicleMut = useMutation({
    mutationFn: (id) => api.deleteVehicle(id),
    onSuccess:  () => qc.invalidateQueries({ queryKey: ['vehicles'] }),
    onError:    (err) => alert(err?.message || 'Não foi possível apagar o veículo.'),
  })

  /* ── Open/close handlers ─────────────────────────────────── */
  // Locais já cadastrados: um toque repete o mesmo ponto em outro passeio.
  const locaisUsados = [...new Map(tours.flatMap(embarquesDe).filter((e) => e.nome !== EMBARQUE_SEM_NOME).map((e) => [e.nome.toLowerCase(), e])).values()].slice(0, 8)
  // Mais de um local por passeio depende da coluna nova no banco: sem ela, a opção não aparece.
  const variosLocais = tours.some((t) => COLUNA_OUTROS in t)
  const ehVoo = (t) => catsDoPasseio(t).some((id) => categorias.find((c) => c.id === id)?.modal === 'aereo')
  function openNewTour() {
    setForm(TOUR_EMPTY); setEmbarqueForm([]); setImageFile(null); setImagePreview(null)
    setModal({ isNew: true })
  }
  function openEditTour(t) {
    const [principal, ...outros] = embarquesDe(t)
    setEmbarqueForm(principal ? [{ ...principal, nome: t.meeting_point_name || '' }, ...outros] : [])
    setForm({
      ...t,
      region_ids: t.region_ids || [],
      display_region_ids: t.display_region_ids ?? null,
      // Passeio salvo antes da 083 só tem a categoria única — vira o array.
      category_ids: (t.category_ids?.length ? t.category_ids : (t.category_id ? [t.category_id] : [])),
    }); setImageFile(null); setImagePreview(t.cover_image_url || null)
    setModal(t)
  }
  function openNewModal()   { setModalForm(MODAL_EMPTY); setModalModal({ isNew: true }) }
  function openEditModal(m) { setModalForm({ ...MODAL_EMPTY, ...m }); setModalModal(m) }
  function handleModalSubmit(e) {
    e.preventDefault()
    if (!modalForm.name?.trim()) { alert('Informe o nome do modal.'); return }
    modalMut.mutate({
      name:        modalForm.name.trim(),
      description: modalForm.description || null,
      is_active:   !!modalForm.is_active,
      sort_order:  Number(modalForm.sort_order) || 99,
      executor_operator_id:    modalForm.executor_operator_id || null,
      // A % DA PLATAFORMA vale sempre (079): com a plataforma recebendo 100%, é
      // ela que define o que sobra de comissão para quem aceitou. Vazio = cai na
      // geral (`payment_split_admin_pct`).
      platform_commission_pct: modalForm.platform_commission_pct !== '' && modalForm.platform_commission_pct != null
                                 ? Number(modalForm.platform_commission_pct) : null,
      // A % DE QUEM ACEITA também vale sempre (082): com ela acima de zero, o
      // resto vira repasse para quem executou, mesmo sem executor fixo — é o
      // motorista que o operador declara na conclusão que recebe.
      acceptor_commission_pct: Number(modalForm.acceptor_commission_pct) || 0,
    })
  }

  // Categoria tem MODAL PRÓPRIO (`catModal`), separado do modal de passeio /
  // categoria-de-translado que compartilha `modal`+`form`. São formulários
  // diferentes; misturá-los já causou confusão de campo antes.
  function openNewCategory()   { setCatForm(CATEGORY_EMPTY); setCatModal({ isNew: true }) }
  function openEditCategory(c) { setCatForm({ ...CATEGORY_EMPTY, ...c, region_ids: c.region_ids || [] }); setCatModal(c) }
  function handleCategorySubmit(e) {
    e.preventDefault()
    if (!catForm.name?.trim()) { alert('Informe o nome da categoria.'); return }
    // A categoria é quem manda na localização: sem município ela não aparece
    // para ninguém no app, então exigimos ao menos um.
    if (!catForm.region_ids || catForm.region_ids.length === 0) {
      alert('Escolha ao menos um município de atuação para a categoria.'); return
    }
    catMut.mutate({
      name:          catForm.name.trim(),
      description:   catForm.description || null,
      is_active:     !!catForm.is_active,
      is_exclusive:  !!catForm.is_exclusive,
      sort_order:    Number(catForm.sort_order) || 0,
      category_type: 'tour',
      region_ids:    catForm.region_ids || [],
    })
  }

  function openNewTransfer()   { setForm(TRANSFER_EMPTY); setModal({ isNew: true, _type: 'transfer' }) }
  function openEditTransfer(t) { setForm({ ...t, region_ids: t.region_ids || [] }); setModal({ ...t, _type: 'transfer' }) }
  function openNewRoute() {
    // Pré-seleciona quando só existe um tipo: evita obrigar a escolher o óbvio.
    setRouteForm({ ...ROUTE_EMPTY, transfer_id: transfers.length === 1 ? transfers[0].id : '' })
    setRouteVehiclePrices({})
    setRouteImageFile(null); setRouteImagePreview(null)
    setRouteModal({ isNew: true })
  }
  function openEditRoute(r) {
    if (!transferPricingReady) {
      alert('Os preços por veículo ainda não carregaram. Tente abrir novamente.')
      return
    }
    setRouteForm({ ...r })
    const precos = {}
    for (const rule of transferPricingRules) {
      if (rule.service_id === r.id && rule.is_active !== false && rule.base_price != null) {
        // Prioriza o primeiro registro ativo para o veículo quando houver
        // múltiplas regras legadas.
        if (!(rule.vehicle_id in precos)) precos[rule.vehicle_id] = String(rule.base_price)
      }
    }
    setRouteVehiclePrices(precos)
    setRouteImageFile(null); setRouteImagePreview(r.cover_image_url || null)
    setRouteModal({ ...r, firstVehicleMatrix: usesFirstVehicleMatrix(r, transferPricingRules) })
  }

  function openNewVehicle() {
    setVehicleForm(VEHICLE_EMPTY)
    setPrecoServico('')
    setVehicleImageFile(null); setVehicleImagePreview(null)
    setVehicleModal({ isNew: true })
  }
  function openEditVehicle(v) {
    setVehicleForm({ ...v, region_ids: v.region_ids || [] })
    const padrao = regraPadraoDe(pricingRules, v.id)
    setPrecoServico(padrao?.is_active ? String(padrao.base_price) : '')
    setVehicleImageFile(null); setVehicleImagePreview(v.image_url || null)
    setVehicleModal(v)
  }

  /* ── Image handling ──────────────────────────────────────── */
  function handleFileChange(e) {
    const file = e.target.files[0]
    if (!file) return
    setImageFile(file)
    setImagePreview(URL.createObjectURL(file))
  }

  function handleRouteFileChange(e) {
    const file = e.target.files[0]
    if (!file) return
    setRouteImageFile(file)
    setRouteImagePreview(URL.createObjectURL(file))
  }

  function handleVehicleFileChange(e) {
    const file = e.target.files[0]
    if (!file) return
    setVehicleImageFile(file)
    setVehicleImagePreview(URL.createObjectURL(file))
  }

  async function uploadImage(file, folder = 'tours', ...subjects) {
    // Converte qualquer formato (inclui HEIC do iPhone) para JPEG redimensionado
    // e envia em base64. Evita o bucket rejeitar formatos não suportados.
    const dataUrl = await fileToResizedDataUrl(file, 1280)
    const result  = await api.uploadSiteImage(dataUrl, imageSeoName(folder, ...subjects))
    return result?.url || (typeof result === 'string' ? result : null)
  }

  /* ── Submit handlers ─────────────────────────────────────── */
  async function handleTourSubmit(e) {
    e.preventDefault()
    // Localização, destaque e exclusivo saíram do passeio: a localização agora é
    // da CATEGORIA (region_ids na categoria) e destaque/exclusivo foram removidos.
    // Não enviamos mais esses campos.
    const { is_featured: _if, is_exclusive: _ie, region_ids: _ri, region_id: _rid, ...rest } = form
    const erroLocal = erroNosEmbarques(embarqueForm)
    if (erroLocal) { alert(erroLocal); return }
    if (Array.isArray(form.display_region_ids) && !form.display_region_ids.length) { alert('Selecione os municípios de exibição ou use o padrão da categoria.'); return }
    let body = {
      ...rest,
      duration_hours: Number(form.duration_hours),
      max_people:     Number(form.max_people),
      display_order:  Number(form.display_order) || 0,
    }
    if (modal?.isNew) {
      body.slug      = slugify(form.name)
      body.region_id = regionId   // legado NOT NULL; a localização real vem da categoria
    }
    if (imageFile) {
      setUploading(true)
      try { body.cover_image_url = await uploadImage(imageFile, 'tours', form.name) }
      catch { alert('Erro ao fazer upload da imagem'); setUploading(false); return }
      setUploading(false)
    }
    tourMut.mutate(body)
  }

  function handleTransferSubmit(e) {
    e.preventDefault()
    // Remove objetos de relação (joins) e campos read-only antes de salvar
    const { transfer_routes: _tr, regions: _rg, id: _id, created_at: _ca, updated_at: _ua, ...clean } = form
    transferMut.mutate(clean)
  }

  function saveInitialMatrix() {
    try {
      routeMut.mutate({ firstMatrix: firstVehicleMatrixBody(routeModal, veiculosDaRota, routeVehiclePrices) })
    } catch (err) { alert(err.message) }
  }

  async function handleRouteSubmit(e) {
    e.preventDefault()
    if (!routeForm.transfer_id) { alert('Escolha a categoria da rota.'); return }
    if (routeModal?.firstVehicleMatrix && Object.values(routeVehiclePrices).some(value => String(value).trim())) {
      alert('Use “Salvar as duas tarifas” para cadastrar preços sem alterar a rota. Para editar os dados da rota, limpe os preços ainda não salvos.')
      return
    }
    if (Array.isArray(routeForm.display_region_ids) && !routeForm.display_region_ids.length) { alert('Selecione os municípios de exibição ou use o padrão da categoria.'); return }
    const body = { ...routeForm, default_price: Number(routeForm.default_price) }
    if (routeImageFile) {
      try { body.cover_image_url = await uploadImage(routeImageFile, 'routes', routeForm.origin_name, routeForm.destination_name) }
      catch (err) { alert('Erro ao enviar a foto: ' + (err?.message || 'tente novamente')); return }
    }
    // Remove joins/campos read-only vindos do SELECT (o id do registro a
    // atualizar vem de routeModal.id, não do corpo).
    const { transfers: _t, id: _id, created_at: _ca, updated_at: _ua, ...clean } = body
    if (!routeModal?.isNew && !transferPricingReady) {
      alert('Aguarde o carregamento dos preços antes de salvar a rota.')
      return
    }
    for (const v of veiculosDaRota) {
      const input = String(routeVehiclePrices[v.id] ?? '').trim().replace(',', '.')
      if (input && (!Number.isFinite(Number(input)) || Number(input) <= 0)) {
        alert(`Preço inválido para ${v.name}.`)
        return
      }
    }
    routeMut.mutate({ body: clean, prices: routeModal?.isNew || routeModal?.firstVehicleMatrix ? null : routeVehiclePrices })
  }

  async function handleVehicleSubmit(e) {
    e.preventDefault()

    if (!regionId) {
      alert('Nenhuma região encontrada. Execute o SQL de seed (migrations/005_seed_dados_reais.sql) no Supabase antes de criar veículos.')
      return
    }

    // Remove campos que não são colunas da tabela (joins, metadados auto)
    const { regions: _r, id: _id, created_at: _ca, updated_at: _ua, ...cleanForm } = vehicleForm
    const servico = ehServico(vehicleForm)
    let body = {
      ...cleanForm,
      is_transport:     !servico,
      // Serviço não tem lugares, mas a coluna é NOT NULL CHECK > 0 — fica 1 e
      // o app não o soma na capacidade (is_transport = false).
      seat_capacity:    servico ? (Number(vehicleForm.seat_capacity) || 1) : Number(vehicleForm.seat_capacity),
      luggage_capacity: servico ? 0 : (Number(vehicleForm.luggage_capacity) || 0),
      region_id:        regionId,
      region_ids:       vehicleForm.region_ids || [],
      // Serviço acompanha passeio privativo; translado e vaga compartilhada
      // são só transporte.
      ...(servico ? { is_transfer_allowed: false, is_shared_allowed: false } : {}),
    }
    if (vehicleModal?.isNew) {
      body.slug = slugify(vehicleForm.name)
    }
    if (vehicleImageFile) {
      setUploading(true)
      try {
        body.image_url = await uploadImage(vehicleImageFile, 'vehicles', vehicleForm.name)
      } catch {
        // Upload falhou — salva sem imagem
        console.warn('Upload de imagem falhou, salvando sem imagem')
      }
      setUploading(false)
    }
    vehicleMut.mutate({ body, preco: precoServico })
  }

  function CidadesSelector({ value, onChange }) {
    const selected  = value || []
    const [estado,setEstado]=useState('')
    const [busca,setBusca]=useState('')
    const normaliza=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase()
    const estados=[...new Set(allRegions.map(r=>r.state).filter(Boolean))].sort()
    const available = allRegions.filter((r) => !selected.includes(r.id)&&(!estado||r.state===estado)&&normaliza(r.name).includes(normaliza(busca)))

    return (
      <div>
        <p className="text-xs font-medium text-gray-400 mb-2">
          Municípios de atuação
          <span className="ml-1 font-normal text-gray-600">(onde o serviço aparece no app)</span>
        </p>
        {selected.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-2">
            {selected.map((id) => {
              const r = allRegions.find((r) => r.id === id)
              if (!r) return null
              return (
                <span key={id} className="inline-flex items-center gap-1 bg-brand/20 text-brand text-xs font-medium px-2.5 py-1 rounded-full">
                  {r.name}
                  <button type="button" onClick={() => onChange(selected.filter((x) => x !== id))} className="ml-0.5 text-brand/60 hover:text-brand">
                    <X size={11} />
                  </button>
                </span>
              )
            })}
          </div>
        )}
        <div className="flex gap-2 mb-2">
          <select aria-label="Estado" value={estado} onChange={e=>setEstado(e.target.value)} className="w-1/2 bg-[#1a1a2e] border border-gray-700 rounded-lg px-2 py-2 text-xs"><option value="">Todos estados</option>{estados.map(s=><option key={s}>{s}</option>)}</select>
          <input aria-label="Buscar município" placeholder="Buscar cidade" value={busca} onChange={e=>setBusca(e.target.value)} className="w-1/2 bg-[#1a1a2e] border border-gray-700 rounded-lg px-2 py-2 text-xs"/>
        </div>
        {available.length > 0 ? (
          <select
            className="w-full bg-[#1a1a2e] border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-400 focus:outline-none focus:border-brand"
            value=""
            onChange={(e) => { if (e.target.value) onChange([...selected, e.target.value]) }}
          >
            <option value="">+ Adicionar município…</option>
            {available.map((r) => <option key={r.id} value={r.id}>{r.name}{r.state ? ' · '+r.state : ''}</option>)}
          </select>
        ) : selected.length > 0 ? (
          <p className="text-xs text-gray-600">Todos os municípios adicionados</p>
        ) : (
          <p className="text-xs text-gray-600">Nenhum município disponível</p>
        )}
      </div>
    )
  }

  function LocaisExibicao({valor,padrao,onChange}) {
    return <fieldset className="rounded-lg border border-gray-700 p-3 space-y-2">
      <legend className="px-1 text-sm font-medium text-gray-200">Locais de exibição do serviço</legend>
      <p className="text-xs text-gray-400">Define onde aparece no catálogo, sem alterar os pontos de embarque, origem ou destino.</p>
      <label className="flex items-center gap-2 text-xs text-gray-300"><input type="checkbox" checked={valor == null} onChange={e=>onChange(e.target.checked?null:[...new Set(padrao||[])])}/> Usar locais da categoria</label>
      {valor==null ? <RegionTags ids={padrao}/> : <CidadesSelector value={valor} onChange={onChange}/>}
    </fieldset>
  }

  const isTransferModal = modal?._type === 'transfer'
  const loading = l1 || l2
  if (loading) return <PageSpinner />

  return (
    <div className="space-y-4">
      {/* Tabs — no celular ocupam a largura toda, divididas por igual (antes
          a barra passava da borda da tela e "Paradas" ficava cortado). */}
      <div className="flex gap-1 bg-gray-800 p-1 rounded-xl w-full sm:w-fit overflow-x-auto scrollbar-hide">
        {TABS.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)} aria-pressed={tab === t.key}
            className={`flex-1 sm:flex-none whitespace-nowrap px-2.5 sm:px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              tab === t.key ? 'bg-gray-700 text-gray-100 shadow-sm' : 'text-gray-500 hover:text-gray-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Filtro por município — uma linha só, rolável na horizontal (em vez de
          quebrar em 3-4 linhas e empurrar a lista para baixo). As paradas têm
          os municípios no próprio cadastro, então o filtro não vale lá. */}
      {allRegions.length > 0 && tab !== 'paradas' && tab !== 'aluguel' && (
        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin -mx-1 px-1">
          <button
            onClick={() => setFilterRegion(null)}
            className={`shrink-0 whitespace-nowrap px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
              !filterRegion ? 'bg-brand text-white border-brand' : 'border-gray-700 text-gray-400 hover:border-gray-500 hover:text-gray-200'
            }`}
          >
            Todos
          </button>
          {allRegions.map((r) => (
            <button
              key={r.id}
              onClick={() => setFilterRegion(filterRegion === r.id ? null : r.id)}
              className={`shrink-0 whitespace-nowrap px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                filterRegion === r.id ? 'bg-brand text-white border-brand' : 'border-gray-700 text-gray-400 hover:border-gray-500 hover:text-gray-200'
              }`}
            >
              {r.name}
            </button>
          ))}
        </div>
      )}

      {/* ── Tours ──────────────────────────────────────────────── */}
      {tab === 'tours' && (
        <>
        <ResumoTab itens={[
          { label: 'Passeios',   value: tours.length },
          { label: 'Ativos',     value: tours.filter((t) => t.is_active).length },
          { label: 'Categorias', value: categorias.length },
          { label: 'Sem foto',   value: tours.filter((t) => !t.cover_image_url).length, alerta: true },
        ]} />

        {/* A categoria agrupa os passeios e, marcada, vira um carrossel próprio
            no app. Recolhida por padrão para a lista de passeios respirar. */}
        <Secao
          title="Categorias"
          count={categorias.length}
          action={<Button size="sm" onClick={openNewCategory}><Plus size={14} /> Nova Categoria</Button>}
        >
          <div className="p-3 grid grid-cols-1 lg:grid-cols-2 gap-2">
            {categorias.map((c) => (
              <div key={c.id} className="flex items-center gap-3 p-3 rounded-xl bg-gray-900/40 border border-gray-700/60">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-200">{c.name}</p>
                  <p className="text-xs text-gray-500">
                    {passeiosPorCategoria(c.id)} passeio{passeiosPorCategoria(c.id) === 1 ? '' : 's'}
                    {c.is_exclusive && <span className="text-brand/80"> · Carrossel próprio</span>}
                  </p>
                </div>
                <StatusCatalogo ativo={c.is_active === true} nome={c.name} disabled={statusMut.isPending} onChange={(ativo) => statusMut.mutate({ tipo: 'categoria', id: c.id, ativo })} />
                <MenuAcoes
                  onEdit={() => openEditCategory(c)}
                  onDelete={c.is_active ? () => { if (confirm(`Apagar a categoria "${c.name}"?\n\nSó é possível se ela não tiver nenhum passeio.`)) deleteCatMut.mutate(c.id) } : undefined}
                  deleteLabel="Apagar"
                />
              </div>
            ))}
            {categorias.length === 0 && (
              <CardBody>
                <p className="text-sm text-gray-600">Nenhuma categoria.</p>
                <p className="text-xs text-gray-700 mt-1">
                  Sem categoria os passeios continuam na lista comum do app. Crie uma para separá-los em carrossel próprio.
                </p>
              </CardBody>
            )}
          </div>
        </Secao>

        <Secao
          title="Passeios"
          count={passeiosVisiveis.length !== tours.length ? `${passeiosVisiveis.length}/${tours.length}` : tours.length}
          action={<Button size="sm" onClick={openNewTour}><Plus size={14} /> Novo Passeio</Button>}
        >
          {/* Filtro por categoria — dentro da seção, numa linha rolável. */}
          {categoriasAtivas.length > 0 && (
            <div className="px-4 sm:px-5 pt-3">
              <FiltroRolavel>
                {[{ id: 'todos', name: `Todos (${filteredTours.length})` },
                  ...categoriasAtivas.map((c) => ({
                    id: c.id,
                    name: `${c.name} (${filteredTours.filter((t) => temCategoria(t, c.id)).length})`,
                  })),
                  { id: '__sem', name: `Sem categoria (${filteredTours.filter((t) => catsDoPasseio(t).length === 0).length})` },
                ].map((op) => (
                  <button
                    key={op.id}
                    onClick={() => setCatPasseio(op.id)}
                    className={`shrink-0 whitespace-nowrap text-xs font-semibold px-3 py-1.5 rounded-lg border transition-colors ${
                      catPasseio === op.id
                        ? 'bg-brand/15 border-brand/60 text-brand'
                        : 'border-gray-700 text-gray-400 hover:text-gray-200'
                    }`}
                  >
                    {op.name}
                  </button>
                ))}
              </FiltroRolavel>
            </div>
          )}
          <div className="p-3 grid grid-cols-1 lg:grid-cols-2 gap-2">
            {passeiosVisiveis.map((t) => (
              <div key={t.id} className="flex items-center gap-3 p-3 rounded-xl bg-gray-900/40 border border-gray-700/60">
                {t.cover_image_url ? (
                  <img src={t.cover_image_url} className="w-10 h-10 rounded-lg object-cover shrink-0" />
                ) : (
                  <div className="w-10 h-10 rounded-lg bg-gray-700 shrink-0" />
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-200">{t.name}{t.quote_only && <> <SeloCotacao /></>}</p>
                  <p className="text-xs text-gray-500">
                    {fmtDur(t.duration_hours)} · cap. {t.max_people}
                    {t.is_private_enabled && ' · Privativo'}
                    {t.is_shared_enabled && ' · Compartilhado'}
                    {/* Nome da categoria direto na linha: sem isto só dava para
                        saber a que grupo o passeio pertence abrindo a edição. */}
                    {t.categories?.name && <span className="text-brand/70"> · {t.categories.name}</span>}
                    <RegionTags ids={t.region_ids} prefixo=" · " />
                  </p>
                  {embarquesDe(t).length ? <p className="flex items-start gap-1 text-xs text-gray-400"><MapPin size={11} className="mt-0.5 shrink-0 text-brand" aria-hidden="true" /><span className="line-clamp-2">{embarquesDe(t).length > 1 ? `${embarquesDe(t).length} locais de embarque` : 'Embarque'}: {embarquesDe(t).map((e) => e.nome).join(' · ')}</span></p>
                    : ehVoo(t) && <p className="text-xs font-semibold text-amber-400">Sem local de embarque definido</p>}
                </div>
                <StatusCatalogo ativo={t.is_active === true} nome={t.name} disabled={statusMut.isPending} onChange={(ativo) => statusMut.mutate({ tipo: 'passeio', id: t.id, ativo })} />
                <MenuAcoes
                  onEdit={() => openEditTour(t)}
                  onDelete={() => { if (confirm(`Apagar o passeio "${t.name}"?\n\nNão tem como desfazer. Passeio com reservas ou avaliações é recusado — nesse caso, use o botão Desativar.`)) deleteTourMut.mutate(t.id) }}
                  deleteLabel="Apagar"
                />
              </div>
            ))}
            {passeiosVisiveis.length === 0 && (
              <CardBody><p className="text-sm text-gray-600">
                {catPasseio !== 'todos' ? 'Nenhum passeio nesta categoria'
                  : filterRegion ? 'Nenhum passeio neste município' : 'Nenhum passeio'}
              </p></CardBody>
            )}
          </div>
        </Secao>
        </>
      )}

      {/* ── Transfers ──────────────────────────────────────────── */}
      {tab === 'transfers' && (
        <>
          <ResumoTab itens={[
            { label: 'Rotas',      value: routes.length },
            { label: 'Ativas',     value: routes.filter((r) => r.is_active !== false).length },
            { label: 'Categorias', value: transfers.length },
            { label: 'Sem foto',   value: routes.filter((r) => !r.cover_image_url).length, alerta: true },
          ]} />

          {/* A categoria agrupa as rotas e vira um carrossel no app. Recolhida
              por padrão para a lista de rotas respirar. */}
          <Secao
            title="Categorias"
            count={filterRegion ? `${filteredTransfers.length}/${transfers.length}` : filteredTransfers.length}
            action={<Button size="sm" onClick={openNewTransfer}><Plus size={14} /> Nova Categoria</Button>}
          >
            <div className="p-3 grid grid-cols-1 lg:grid-cols-2 gap-2">
              {filteredTransfers.map((t) => (
                <div key={t.id} className="flex items-center gap-4 p-3 rounded-xl bg-gray-900/40 border border-gray-700/60">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-200">{t.name}</p>
                    <p className="text-xs text-gray-500">{MODO_PRECO[t.pricing_mode] || t.pricing_mode}<RegionTags ids={t.region_ids} prefixo=" · " /></p>
                  </div>
                  <StatusCatalogo ativo={t.is_active === true} nome={t.name} disabled={statusMut.isPending} onChange={(ativo) => statusMut.mutate({ tipo: 'transfer', id: t.id, ativo })} />
                  <MenuAcoes onEdit={() => openEditTransfer(t)} />
                </div>
              ))}
              {filteredTransfers.length === 0 && <CardBody><p className="text-sm text-gray-600">{filterRegion ? 'Nenhum transfer neste município' : 'Nenhum transfer'}</p></CardBody>}
            </div>
          </Secao>

          <Secao
            title="Rotas Tabeladas"
            count={tipoRota !== 'todos' ? `${rotasDoTipo.length}/${routes.length}` : routes.length}
            action={<Button size="sm" variant="secondary" onClick={openNewRoute}><Plus size={14} /> Nova Rota</Button>}
          >
            {/* Controles da lista (dentro da seção): status de foto e filtro por tipo. */}
            {(rotasDoTipo.length > 0 || transfers.length > 1) && (
              <div className="px-4 sm:px-5 pt-3 space-y-2">
                {rotasDoTipo.length > 0 && (
                  <div className="flex items-center gap-2 text-xs text-gray-500">
                    <span>{rotasComFoto} com foto{rotasSemFoto > 0 && <span className="text-amber-500/90"> · {rotasSemFoto} sem</span>}</span>
                    {rotasSemFoto > 0 && (
                      <button
                        onClick={() => setSoSemFoto((v) => !v)}
                        className={`shrink-0 whitespace-nowrap text-xs font-semibold px-2.5 py-1 rounded-lg border transition-colors ${
                          soSemFoto
                            ? 'bg-amber-900/30 border-amber-700/50 text-amber-300'
                            : 'border-gray-700 text-gray-400 hover:text-gray-200'
                        }`}
                      >
                        {soSemFoto ? 'Mostrar todas' : 'Só sem foto'}
                      </button>
                    )}
                  </div>
                )}
                {transfers.length > 1 && (
                  <FiltroRolavel>
                    {[{ id: 'todos', name: `Todas (${routes.length})` },
                      ...transfers.map((tr) => ({
                        id: tr.id,
                        name: `${tr.name} (${routes.filter((r) => r.transfer_id === tr.id).length})`,
                      }))].map((op) => (
                      <button
                        key={op.id}
                        onClick={() => { setTipoRota(op.id); setSoSemFoto(false) }}
                        className={`shrink-0 whitespace-nowrap text-xs font-semibold px-3 py-1.5 rounded-lg border transition-colors ${
                          tipoRota === op.id
                            ? 'bg-brand/15 border-brand/60 text-brand'
                            : 'border-gray-700 text-gray-400 hover:text-gray-200'
                        }`}
                      >
                        {op.name}
                      </button>
                    ))}
                  </FiltroRolavel>
                )}
              </div>
            )}
            <div className="p-3 grid grid-cols-1 lg:grid-cols-2 gap-2">
              {rotasVisiveis.map((r) => {
                const inativa = r.is_active === false
                return (
                <div key={r.id} className="flex items-start gap-3 p-3 rounded-xl bg-gray-900/40 border border-gray-700/60">
                  {/* EXATAMENTE a mesma miniatura da lista de passeios (mesmo
                      tamanho, mesmo cinza no vazio) — pedido do dono para as
                      duas listas se lerem do mesmo jeito. O `title` fica como
                      reforço para quem passa o mouse. */}
                  {r.cover_image_url ? (
                    <img
                      src={r.cover_image_url}
                      alt=""
                      loading="lazy"
                      className={`w-10 h-10 rounded-lg object-cover shrink-0 ${inativa ? 'opacity-50' : ''}`}
                    />
                  ) : (
                    <div title="Sem foto de capa" className="w-10 h-10 rounded-lg bg-gray-700 shrink-0" />
                  )}
                  {/* O nome da rota fica com a largura toda; preço e liga/desliga
                      descem para uma linha própria. Antes os quatro dividiam a
                      mesma linha e, no celular, o nome quebrava uma palavra por
                      linha e o preço ficava por cima dele. */}
                  <div className="flex-1 min-w-0">
                    <div className={inativa ? 'opacity-60' : ''}>
                      {/* Espaço inquebrável antes da seta: ela nunca abre linha sozinha. */}
                      <p className="text-sm font-medium text-gray-200 leading-snug">{r.origin_name}{'\u00a0'}→ {r.destination_name}</p>
                      <p className="text-xs text-gray-500 mt-0.5">{r.transfers?.name}</p>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      {r.quote_only ? (
                        <span className={inativa ? 'opacity-60' : ''}><SeloCotacao /></span>
                      ) : (
                        <span className={`text-sm font-bold text-brand ${inativa ? 'opacity-60' : ''}`}>
                          {Number(r.default_price || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                        </span>
                      )}
                      <StatusCatalogo ativo={!inativa} nome={r.origin_name + ' → ' + r.destination_name} disabled={statusMut.isPending} onChange={(ativo) => statusMut.mutate({ tipo: 'rota', id: r.id, ativo })} />
                    </div>
                  </div>
                  <MenuAcoes
                    onEdit={() => openEditRoute(r)}
                    onDelete={() => { if (confirm('Apagar esta rota?\n\nNão tem como desfazer. Rota com reservas é recusada — nesse caso, desative.')) deleteRouteMut.mutate(r.id) }}
                    deleteLabel="Apagar"
                  />
                </div>
                )
              })}
              {routes.length === 0 && <CardBody><p className="text-sm text-gray-600">Nenhuma rota</p></CardBody>}
            </div>
          </Secao>
        </>
      )}

      {/* ── Veículos ───────────────────────────────────────────── */}
      {tab === 'paradas' && <ParadasPasseio />}
      {tab === 'aluguel' && <AluguelCatalogo />}

      {tab === 'vehicles' && (
        <>
        <ResumoTab itens={[
          { label: 'Veículos', value: vehicles.length },
          { label: 'Ativos',   value: vehicles.filter((v) => v.is_active).length },
          { label: 'Modais',   value: modais.length },
          { label: 'Sem foto', value: vehicles.filter((v) => !v.image_url).length, alerta: true },
        ]} />

        {/* Modais de operação — a lista que alimenta o campo "Modal" do veículo
            e das duas categorias. Recolhida por padrão. */}
        <Secao
          title="Modais de operação"
          count={modais.length}
          action={<Button size="sm" onClick={openNewModal}><Plus size={14} /> Novo Modal</Button>}
        >
          <p className="px-5 pt-3 text-xs text-gray-500">
            O veículo só é oferecido em serviço do mesmo modal. Quem define o modal do serviço é a categoria dele.
          </p>
          <div className="p-3 grid grid-cols-1 lg:grid-cols-2 gap-2">
            {modais.map((m) => {
              const usoVeiculos = vehicles.filter((v) => v.modal === m.slug).length
              return (
                <div key={m.slug} className="flex items-center gap-3 p-3 rounded-xl bg-gray-900/40 border border-gray-700/60">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-200">{m.name}</p>
                    <p className="text-xs text-gray-500">
                      {usoVeiculos} veículo{usoVeiculos === 1 ? '' : 's'}
                      {m.description ? ` · ${m.description}` : ''}
                      {m.executor?.full_name && (
                        <span className="text-amber-400/80"> · executor fixo: {m.executor.full_name}</span>
                      )}
                    </p>
                  </div>
                  {m.id ? <StatusCatalogo ativo={m.is_active !== false} nome={m.name} disabled={statusMut.isPending} onChange={(ativo) => statusMut.mutate({ tipo: 'modal', id: m.id, ativo })} /> : <span className="text-xs text-gray-500">Não cadastrado</span>}
                  {m.id && (
                    <MenuAcoes
                      onEdit={() => openEditModal(m)}
                      onDelete={() => { if (confirm(`Remover o modal "${m.name}"?`)) deleteModalMut.mutate(m.id) }}
                      deleteLabel="Remover"
                    />
                  )}
                </div>
              )
            })}
          </div>
        </Secao>

        <Secao
          title="Veículos"
          count={filterRegion ? `${filteredVehicles.length}/${vehicles.length}` : vehicles.length}
          action={<Button size="sm" onClick={openNewVehicle}><Plus size={14} /> Novo Veículo</Button>}
        >
          {l4 ? (
            <CardBody><p className="text-sm text-gray-500">Carregando…</p></CardBody>
          ) : filteredVehicles.length === 0 ? (
            <CardBody>
              {vehicles.length === 0 ? (
                <div className="py-8 text-center">
                  <Car size={32} className="mx-auto text-gray-700 mb-2" />
                  <p className="text-sm text-gray-600">Nenhum veículo cadastrado.</p>
                  <p className="text-xs text-gray-700 mt-1">Cadastre veículos para que apareçam nos passeios privativos.</p>
                </div>
              ) : (
                <p className="text-sm text-gray-600">Nenhum veículo neste município.</p>
              )}
            </CardBody>
          ) : (
            <div>
              {(() => {
                // Agrupa por modal (Terrestre/Aéreo/Aquático), na ordem dos modais
                // cadastrados; veículo sem modal conhecido cai em "Outros". O modal
                // vira subtítulo do grupo, então sai da linha de meta do card.
                const ordem   = modais.map((m) => m.slug)
                const porSlug = new Map()
                const grupos  = []
                // ATIVOS primeiro, inativos por último, alfabético pelo nome —
                // dentro de cada grupo de modal (a ordem dos grupos não muda).
                for (const v of ordenarAtivoAlfabetico(filteredVehicles, (x) => x.name)) {
                  // Serviço adicional não tem modal: grupo próprio, no fim.
                  const slug = ehServico(v) ? '__servicos' : (v.modal || '__outros')
                  if (!porSlug.has(slug)) {
                    const nome = slug === '__servicos' ? 'Serviços adicionais' : v.modal ? nomeDoModal(v.modal) : 'Outros'
                    const g = { slug, nome, veiculos: [] }
                    porSlug.set(slug, g); grupos.push(g)
                  }
                  porSlug.get(slug).veiculos.push(v)
                }
                const posicao = (slug) => slug === '__servicos' ? 1000 : (ordem.indexOf(slug) === -1 ? 999 : ordem.indexOf(slug))
                grupos.sort((a, b) => posicao(a.slug) - posicao(b.slug))
                return grupos.map((grupo) => (
                  <div key={grupo.slug}>
                    <div className="px-4 pt-3 pb-0.5 flex items-center gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">{grupo.nome}</span>
                      {/* gray-700: a linha gray-800 sumia no fundo do cartão. */}
                      <span className="h-px flex-1 bg-gray-700" />
                      <span className="text-[11px] text-gray-600">{grupo.veiculos.length}</span>
                    </div>
                    <div className="p-3 grid grid-cols-1 lg:grid-cols-2 gap-2">
                      {grupo.veiculos.map((v) => (
                        <div key={v.id} className="flex items-center gap-3 p-3 rounded-xl bg-gray-900/40 border border-gray-700/60">
                          {v.image_url ? (
                            <img src={v.image_url} className="w-10 h-10 rounded-lg object-cover shrink-0" />
                          ) : (
                            <div className="w-10 h-10 rounded-lg bg-gray-700 flex items-center justify-center shrink-0">
                              {ehServico(v)
                                ? <UserRound size={16} className="text-gray-500" />
                                : <Car size={16} className="text-gray-500" />}
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-gray-200">{v.name}</p>
                            {/* Meta neutra (uma paleta só); o modal já é o título do grupo. */}
                            {ehServico(v) ? (
                              <div className="text-xs text-gray-500 mt-0.5">
                                {(() => {
                                  const padrao = regraPadraoDe(pricingRules, v.id)
                                  return padrao?.is_active
                                    ? <>Em qualquer passeio · <span className="text-gray-300">{Number(padrao.base_price).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</span></>
                                    : 'Só nos passeios com preço no Motor de Preços'
                                })()}
                              </div>
                            ) : (
                            <div className="flex items-center gap-x-1.5 gap-y-0.5 text-xs text-gray-500 flex-wrap mt-0.5">
                              <span className="text-gray-300">{VEHICLE_TYPES.find((t) => t.value === v.vehicle_type)?.label || v.vehicle_type}</span>
                              <span className="text-gray-600">·</span>
                              <span className="inline-flex items-center gap-1"><Users size={10} className="text-gray-500" />{v.seat_capacity} pax</span>
                              {(v.is_tour_allowed || v.is_transfer_allowed || v.is_shared_allowed) && (
                                <>
                                  <span className="text-gray-600">·</span>
                                  <span>{[v.is_tour_allowed && 'Passeios', v.is_transfer_allowed && 'Transfer', v.is_shared_allowed && 'Compart.'].filter(Boolean).join(' · ')}</span>
                                </>
                              )}
                            </div>
                            )}
                            {v.region_ids?.length > 0 && <div className="mt-0.5"><RegionTags ids={v.region_ids} /></div>}
                          </div>
                          <StatusCatalogo ativo={v.is_active === true} nome={v.name} disabled={statusMut.isPending} onChange={(ativo) => statusMut.mutate({ tipo: 'veiculo', id: v.id, ativo })} />
                          <MenuAcoes
                            onEdit={() => openEditVehicle(v)}
                            onDelete={() => { if (confirm(`Apagar "${v.name}" definitivamente?\n\nPara apenas retirar da vitrine, use Desativar. A exclusão não pode ser desfeita.`)) deleteVehicleMut.mutate(v.id) }}
                            deleteLabel="Apagar"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              })()}
            </div>
          )}
        </Secao>
        </>
      )}

      {/* ── Modal tour / transfer ──────────────────────────────── */}
      <Modal
        open={!!modal}
        onClose={() => setModal(null)}
        title={modal?.isNew
          ? (isTransferModal ? 'Nova Categoria' : 'Novo Passeio')
          : (isTransferModal ? 'Editar Categoria' : 'Editar Passeio')}
      >
        {isTransferModal ? (
          <form onSubmit={handleTransferSubmit} className="space-y-4">
            <Input label="Nome" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <Textarea label="Descrição" rows={2} value={form.short_description || ''} onChange={(e) => setForm({ ...form, short_description: e.target.value })} />

            {/* Modal da categoria de TRANSLADO: as rotas dela herdam. É o que
                faz a rota aérea listar só helicóptero. */}
            <div>
              <Select
                label="Modal"
                value={form.modal || 'terrestre'}
                onChange={(e) => setForm({ ...form, modal: e.target.value })}
              >
                {modaisAtivos.map((m) => (
                  <option key={m.slug} value={m.slug}>{m.name}</option>
                ))}
                {form.modal && !modaisAtivos.some((m) => m.slug === form.modal) && (
                  <option value={form.modal}>{nomeDoModal(form.modal)} (inativo)</option>
                )}
              </Select>
              <p className="text-[11px] text-gray-500 mt-1">
                As rotas desta categoria só oferecem veículos deste modal.
              </p>
            </div>
            {/* Para criar uma categoria bastam nome e as duas caixas abaixo.
                O resto são REGRAS DE OPERAÇÃO (preço, prazos, janela de
                horário, municípios) — úteis depois, não na hora de criar. Ficam
                recolhidas para o formulário não assustar; nada foi removido. */}
            <button
              type="button"
              onClick={() => setMostrarAvancado((v) => !v)}
              className="w-full flex items-center justify-between text-left px-3 py-2 rounded-xl border border-gray-700 text-gray-400 hover:text-gray-200 transition-colors"
            >
              <span className="text-xs font-semibold">Regras de operação (opcional)</span>
              <span className="text-xs">{mostrarAvancado ? 'Ocultar' : 'Mostrar'}</span>
            </button>

            {mostrarAvancado && (
            <div className="space-y-4 border-l-2 border-gray-800 pl-3">
            <Select label="Modo de precificação" value={form.pricing_mode || 'fixed_route'} onChange={(e) => setForm({ ...form, pricing_mode: e.target.value })}>
              <option value="fixed_route">Rota tabelada</option>
              <option value="by_vehicle">Por veículo</option>
              <option value="manual_quote">Cotação manual</option>
            </Select>
            {/* Horário limite */}
            <div>
              <label className="block text-xs font-medium text-gray-400 mb-1.5">
                Horário limite de solicitação
              </label>
              <select
                value={(form.booking_cutoff_time || '').slice(0, 5)}
                onChange={(e) => setForm({ ...form, booking_cutoff_time: e.target.value || null })}
                className="w-full bg-[#1a1a2e] border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-brand"
              >
                <option value="">Sem restrição</option>
                {(() => {
                  const cur  = (form.booking_cutoff_time || '').slice(0, 5)
                  const list = cur && !CUTOFF_TIME_OPTIONS.includes(cur)
                    ? [cur, ...CUTOFF_TIME_OPTIONS] : CUTOFF_TIME_OPTIONS
                  return list.map((t) => <option key={t} value={t}>{t}</option>)
                })()}
              </select>
              <p className="text-[11px] text-gray-500 mt-1">
                Após este horário, só aceita reservas a partir do dia seguinte. Deixe em branco para não restringir.
              </p>
            </div>

            {/* Antecedência mínima */}
            <div>
              <label className="block text-xs font-medium text-gray-400 mb-1.5">
                Antecedência mínima
              </label>
              <HoraMinInput value={form.min_advance_hours ?? ''}
                onChange={(v) => setForm({ ...form, min_advance_hours: v })} placeholderHoras="24" />
              <p className="text-[11px] text-gray-500 mt-1">
                Horas mínimas entre a reserva e o passeio. Deixe em branco para usar o padrão.
              </p>
            </div>

            {/* Janela de operação: fora dela o cliente não consegue agendar
                (ex.: buggy só sai das 06:00 às 12:00). Vazio = sem restrição. */}
            <div>
              <label className="block text-xs font-medium text-gray-400 mb-1">
                Horário de operação
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="time"
                  value={(form.service_window_start || '').slice(0, 5)}
                  onChange={(e) => setForm({ ...form, service_window_start: e.target.value || null })}
                  className="flex-1 bg-[#1a1a2e] border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-brand"
                />
                <span className="text-gray-500 text-sm">até</span>
                <input
                  type="time"
                  value={(form.service_window_end || '').slice(0, 5)}
                  onChange={(e) => setForm({ ...form, service_window_end: e.target.value || null })}
                  className="flex-1 bg-[#1a1a2e] border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-brand"
                />
                {(form.service_window_start || form.service_window_end) && (
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, service_window_start: null, service_window_end: null })}
                    className="text-[11px] text-gray-500 hover:text-gray-300 shrink-0"
                  >
                    limpar
                  </button>
                )}
              </div>
              <p className="text-[11px] text-gray-500 mt-1">
                Faixa de horário em que este serviço pode ser agendado. Em branco = qualquer horário.
              </p>
            </div>

            <CidadesSelector
              value={form.region_ids}
              onChange={(next) => setForm((f) => ({ ...f, region_ids: next }))}
            />
            </div>
            )}
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="w-4 h-4 accent-brand"
                checked={!!form.is_active}
                onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
              />
              <span className="text-sm text-gray-300">Ativo (visível para turistas)</span>
            </label>

            {/* É ESTE campo que cria o carrossel separado no app: a vitrine de
                translados filtra por `transfers.is_exclusive`. Antes ele não
                existia na tela — o "Translado Aéreo" só ficou exclusivo porque
                uma migration gravou direto no banco, e não havia como criar uma
                categoria nova com carrossel próprio pelo admin. */}
            <label className="flex items-start gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="w-4 h-4 accent-brand mt-0.5"
                checked={!!form.is_exclusive}
                onChange={(e) => setForm({ ...form, is_exclusive: e.target.checked })}
              />
              <span className="text-sm text-gray-300">
                Carrossel próprio no app
                <span className="block text-[11px] text-gray-500">
                  As rotas desta categoria aparecem num carrossel separado — como os
                  translados aéreos — em vez de entrarem na lista comum de rotas.
                  A reserva é direta: uma por vez, sem carrinho nem combo.
                </span>
              </span>
            </label>

            <Button type="submit" className="w-full" disabled={transferMut.isPending}>
              {transferMut.isPending ? 'Salvando…' : 'Salvar'}
            </Button>
          </form>
        ) : (
          <form onSubmit={handleTourSubmit} className="space-y-4">
            {/* Foto de capa */}
            <div>
              <p className="text-xs font-medium text-gray-400 mb-1.5">Foto de capa</p>
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
              {imagePreview ? (
                <div className="relative">
                  <img src={imagePreview} className="w-full h-32 object-cover rounded-xl" />
                  <button type="button"
                    onClick={() => { setImageFile(null); setImagePreview(null); setForm({ ...form, cover_image_url: '' }) }}
                    className="absolute top-2 right-2 w-6 h-6 bg-black/60 rounded-full flex items-center justify-center"
                  >
                    <X size={12} className="text-white" />
                  </button>
                </div>
              ) : (
                <button type="button" onClick={() => fileRef.current?.click()}
                  className="w-full h-24 border-2 border-dashed border-gray-700 rounded-xl flex flex-col items-center justify-center gap-1.5 text-gray-600 hover:border-gray-500 hover:text-gray-400 transition-colors"
                >
                  <ImagePlus size={20} />
                  <span className="text-xs">Clique para adicionar imagem</span>
                </button>
              )}
            </div>

            <Input label="Nome" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <Textarea label="Descrição" rows={2} value={form.short_description || ''} onChange={(e) => setForm({ ...form, short_description: e.target.value })} />

            {/* Faltava por completo: a coluna `tours.category_id` existe desde a
                001 e a API já a grava, mas não havia como escolher a categoria
                pelo painel. É ela que decide em qual carrossel o passeio entra. */}
            {/* Várias categorias por passeio (migration 083): o voo panorâmico é
                "Voos Panorâmicos" e também entra na vitrine de compartilhado.
                A PRIMEIRA marcada é a principal — é a que aparece como rótulo
                onde só cabe uma. */}
            <div>
              <label className="block text-sm font-medium text-gray-300 mb-1.5">Categorias</label>
              <div className="space-y-1.5 max-h-52 overflow-y-auto rounded-lg border border-gray-700 bg-gray-900 p-2">
                {categoriasAtivas.length === 0 && (
                  <p className="text-[12px] text-gray-500 px-1 py-1">Nenhuma categoria ativa cadastrada.</p>
                )}
                {categoriasAtivas.map((c) => {
                  const marcadas = form.category_ids || []
                  const on = marcadas.includes(c.id)
                  const principal = marcadas[0] === c.id
                  return (
                    <label key={c.id} className="flex items-center gap-2.5 px-1.5 py-1 rounded hover:bg-gray-800/60 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => setForm((f) => {
                          const atual = f.category_ids || []
                          const proximo = on ? atual.filter((x) => x !== c.id) : [...atual, c.id]
                          // category_id acompanha a principal para o app e o
                          // admin, que ainda leem a categoria única.
                          return { ...f, category_ids: proximo, category_id: proximo[0] || '' }
                        })}
                        className="accent-brand w-4 h-4 shrink-0"
                      />
                      <span className="text-sm text-gray-200">{c.name}</span>
                      {c.is_exclusive && <span className="text-[10px] text-brand">carrossel próprio</span>}
                      {principal && <span className="text-[10px] text-gray-500 ml-auto">principal</span>}
                    </label>
                  )
                })}
                {/* Categoria desativada só aparece se ESTE passeio já usa ela —
                    senão salvar o passeio apagaria o vínculo sem avisar. */}
                {(form.category_ids || [])
                  .filter((id) => !categoriasAtivas.some((c) => c.id === id))
                  .map((id) => (
                    <label key={id} className="flex items-center gap-2.5 px-1.5 py-1 rounded cursor-pointer">
                      <input
                        type="checkbox"
                        checked
                        onChange={() => setForm((f) => {
                          const proximo = (f.category_ids || []).filter((x) => x !== id)
                          return { ...f, category_ids: proximo, category_id: proximo[0] || '' }
                        })}
                        className="accent-brand w-4 h-4 shrink-0"
                      />
                      <span className="text-sm text-gray-400">
                        {categorias.find((c) => c.id === id)?.name || 'Categoria atual'} (inativa)
                      </span>
                    </label>
                  ))}
              </div>
              <p className="text-[11px] text-gray-500 mt-1">
                O passeio aparece na vitrine de cada categoria marcada. Categoria com carrossel próprio ganha
                uma vitrine só dela no app; sem nenhuma marcada, o passeio segue na lista comum.
              </p>
            </div>

            <LocaisExibicao valor={form.display_region_ids} padrao={categorias.filter(c=>(form.category_ids||[]).includes(c.id)).flatMap(c=>c.region_ids||[])} onChange={v=>setForm(f=>({...f,display_region_ids:v}))}/>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <DuracaoInput value={form.duration_hours ?? ''} maxHoras={999}
                onChange={v => setForm(f => ({ ...f, duration_hours: v }))} labelClass="text-xs font-medium text-gray-400 mb-1.5"
                className="w-full bg-[#1a1a2e] border border-gray-700 rounded-lg px-2 py-2 text-sm text-gray-200 focus:outline-none focus:border-brand" />
              <Input label="Capacidade máx." type="number" min={1}
                value={form.max_people || ''} onChange={(e) => setForm({ ...form, max_people: e.target.value })} />
            </div>

            <EscolhaPreco
              sobCotacao={form.quote_only}
              onChange={(v) => setForm({ ...form, quote_only: v })}
              textoFixo="O cliente reserva e paga o preço do Motor de Preços."
              textoCotacao="Sem preço na vitrine: o cliente pede o valor no Montar meu passeio, já com este roteiro."
            />

            {form.quote_only ? (
              <ParadasDoRoteiro
                valor={form.quote_stops || []}
                opcoes={paradasCadastradas}
                onChange={(lista) => setForm({ ...form, quote_stops: lista })}
              />
            ) : (<>
            <div className="space-y-2">
              <p className="text-xs font-medium text-gray-400">Modalidades</p>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" className="w-4 h-4 accent-brand"
                  checked={!!form.is_private_enabled}
                  onChange={(e) => setForm({ ...form, is_private_enabled: e.target.checked })} />
                <span className="text-sm text-gray-300">Privativo (preço por veículo)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" className="w-4 h-4 accent-brand"
                  checked={!!form.is_shared_enabled}
                  onChange={(e) => setForm({ ...form, is_shared_enabled: e.target.checked })} />
                <span className="text-sm text-gray-300">Compartilhado (preço por pessoa)</span>
              </label>
            </div>

            {form.is_shared_enabled && (
              <Input label="Preço por pessoa (compartilhado)" type="number" min={0} step={0.01}
                value={form.shared_price_per_person || ''}
                onChange={(e) => setForm({ ...form, shared_price_per_person: e.target.value })} />
            )}
            </>)}

            {/* Horário limite de solicitação */}
            <div>
              <label className="block text-xs font-medium text-gray-400 mb-1.5">
                Horário limite de solicitação
              </label>
              <select
                value={(form.booking_cutoff_time || '').slice(0, 5)}
                onChange={(e) => setForm({ ...form, booking_cutoff_time: e.target.value || null })}
                className="w-full bg-[#1a1a2e] border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 focus:outline-none focus:border-brand"
              >
                <option value="">Sem restrição</option>
                {(() => {
                  const cur  = (form.booking_cutoff_time || '').slice(0, 5)
                  const list = cur && !CUTOFF_TIME_OPTIONS.includes(cur)
                    ? [cur, ...CUTOFF_TIME_OPTIONS] : CUTOFF_TIME_OPTIONS
                  return list.map((t) => <option key={t} value={t}>{t}</option>)
                })()}
              </select>
              <p className="text-[11px] text-gray-500 mt-1">
                Após este horário, o sistema só aceita reservas a partir do dia seguinte. Deixe em branco para não restringir.
              </p>
            </div>

            {/* Antecedência mínima */}
            <div>
              <label className="block text-xs font-medium text-gray-400 mb-1.5">
                Antecedência mínima
              </label>
              <HoraMinInput value={form.min_advance_hours ?? ''}
                onChange={(v) => setForm({ ...form, min_advance_hours: v })} placeholderHoras="24" />
              <p className="text-[11px] text-gray-500 mt-1">
                Horas mínimas entre a reserva e o transfer. Deixe em branco para usar o padrão.
              </p>
            </div>

            {/* Definido aqui, o cliente só vê onde ir; sem ele, escolhe no carrinho. */}
            <LocalEmbarque locais={embarqueForm} varios={variosLocais} orientacaoAtual={form.meeting_instructions} sugestoes={locaisUsados} voo={ehVoo(form)}
              onChange={(l) => { setEmbarqueForm(l); setForm((f) => ({ ...f, ...colunasDoEmbarque(l[0]), ...colunasDosOutros(l[0], variosLocais ? l.slice(1) : undefined) })) }} />

            {/* Municípios de atuação saíram do passeio — a localização agora
                vem da CATEGORIA. Destaque e "Passeio exclusivo" também foram
                removidos. */}
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                className="w-4 h-4 accent-brand"
                checked={!!form.is_active}
                onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
              />
              <span className="text-sm text-gray-300">Ativo (visível para turistas)</span>
            </label>

            <Input
              label="Ordem de exibição (menor aparece primeiro)"
              type="number" min={0}
              value={form.display_order ?? 0}
              onChange={(e) => setForm({ ...form, display_order: e.target.value })}
            />

            <Button type="submit" className="w-full" disabled={tourMut.isPending || uploading}>
              {uploading ? 'Enviando imagem…' : tourMut.isPending ? 'Salvando…' : 'Salvar'}
            </Button>
          </form>
        )}
      </Modal>

      {/* ── Cadastro de MODAL de operação ──────────────────────── */}
      {/* Formulário próprio (`modalModal`), como o de categoria: são cadastros
          diferentes e juntá-los num só estado já causou edição no campo errado. */}
      <Modal
        open={!!modalModal}
        onClose={() => setModalModal(null)}
        title={modalModal?.isNew ? 'Novo Modal de Operação' : 'Editar Modal'}
        size="sm"
      >
        <form onSubmit={handleModalSubmit} className="space-y-4">
          <Input
            label="Nome"
            placeholder="Ex.: Aquático"
            value={modalForm.name || ''}
            onChange={(e) => setModalForm({ ...modalForm, name: e.target.value })}
            required
          />
          <Textarea
            label="Descrição (opcional)"
            rows={2}
            placeholder="Ex.: Barco, lancha, catamarã."
            value={modalForm.description || ''}
            onChange={(e) => setModalForm({ ...modalForm, description: e.target.value })}
          />
          <Input
            label="Ordem de exibição (menor aparece primeiro)"
            type="number" min={0}
            value={modalForm.sort_order ?? 99}
            onChange={(e) => setModalForm({ ...modalForm, sort_order: e.target.value })}
          />
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              className="w-4 h-4 accent-brand"
              checked={!!modalForm.is_active}
              onChange={(e) => setModalForm({ ...modalForm, is_active: e.target.checked })}
            />
            <span className="text-sm text-gray-300">Ativo (aparece na lista de escolha)</span>
          </label>

          {/* ── Executor fixo (078) ─────────────────────────────
              Para o aéreo: uma empresa voa, e quem aceitar fica só com a
              comissão. Vazio = normal (quem aceita executa e recebe). */}
          <div className="border-t border-gray-800 pt-4 space-y-3">
            <div>
              <Select
                label="Executor fixo (opcional)"
                value={modalForm.executor_operator_id || ''}
                onChange={(e) => setModalForm({ ...modalForm, executor_operator_id: e.target.value })}
              >
                <option value="">Sem executor fixo — quem aceita executa</option>
                {operadores.map((c) => (
                  <option key={c.id} value={c.id}>{c.full_name}</option>
                ))}
              </Select>
              <p className="text-[11px] text-gray-500 mt-1">
                Todo serviço deste meio é executado por ela, independente de quem aceitar.
              </p>
            </div>

            {/* As duas porcentagens valem com ou sem executor fixo. É a "% de
                quem aceita" que LIGA a divisão em três: com ela em zero, quem
                aceitou recebe tudo menos a plataforma e o executor não gera
                repasse — o comportamento de antes da 082. */}
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="% de quem aceita" type="number" min={0} max={100} step={0.5}
                value={modalForm.acceptor_commission_pct ?? 0}
                onChange={(e) => setModalForm({ ...modalForm, acceptor_commission_pct: e.target.value })}
              />
              <Input
                label="% da plataforma" type="number" min={0} max={100} step={0.5}
                placeholder="usa a geral"
                value={modalForm.platform_commission_pct ?? ''}
                onChange={(e) => setModalForm({ ...modalForm, platform_commission_pct: e.target.value })}
              />
            </div>
            <p className="text-[11px] text-gray-500 -mt-1">
              {Number(modalForm.acceptor_commission_pct) > 0 || modalForm.executor_operator_id
                ? 'O resto vai para quem EXECUTOU — a plataforma repassa direto a ele.'
                : 'Com 0% de aceite, quem aceitou fica com tudo menos a parte da plataforma e paga o próprio motorista.'}
            </p>

            {/* SIMULAÇÃO — os mesmos números que o repasse vai usar. */}
            {(() => {
              const execFixo = !!modalForm.executor_operator_id
              const plat = Number(modalForm.platform_commission_pct) || 0
              const aceite = Number(modalForm.acceptor_commission_pct) || 0
              // A divisão em três existe com executor fixo OU com comissão de
              // aceite configurada — aí o terceiro é o motorista declarado na
              // conclusão. É a mesma regra de `repartirReserva` no servidor.
              const divide = execFixo || aceite > 0
              const excede = aceite + plat > 100
              // Só o executor FIXO pode ser quem aceitou (a Frisonfly pegando o
              // próprio voo). Motorista declarado nunca é quem aceita.
              const cenarios = execFixo
                ? [['Outro operador aceitou', false], ['O próprio executor aceitou', true]]
                : [[null, false]]
              return (
                <div className="rounded-xl bg-gray-900/60 border border-gray-800 p-3">
                  <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-2">
                    Simulação — serviço de R$ 7.600
                  </p>
                  {excede ? (
                    <p className="text-[12px] text-red-400">
                      As comissões somam {aceite + plat}% — passam de 100% e o executor ficaria negativo.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {cenarios.map(([titulo, exec]) => (
                        <div key={titulo || 'unico'}>
                          {titulo && <p className="text-[11px] text-gray-500">{titulo}</p>}
                          {simularRateio(7600, aceite, plat, divide, exec).map((l) => (
                            <div key={l.rotulo} className="flex justify-between text-[12px] text-gray-300">
                              <span>{l.rotulo}</span>
                              <span className="tabular-nums">
                                {l.valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                              </span>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="text-[10.5px] text-gray-500 mt-2">
                    O cliente paga tudo na plataforma; estes valores viram repasses
                    em <span className="text-gray-400">Repasses → Operadores</span>.
                  </p>
                </div>
              )
            })()}
          </div>
          <p className="text-[11px] text-gray-500">
            Modal em uso não pode ser removido nem desativado — o painel diz quantos
            veículos e categorias dependem dele.
          </p>
          <Button type="submit" className="w-full" disabled={modalMut.isPending}>
            {modalMut.isPending ? 'Salvando…' : 'Salvar Modal'}
          </Button>
        </form>
      </Modal>

      {/* ── Modal categoria de passeio ─────────────────────────── */}
      {/* Só o essencial para criar — mesmo enxugamento pedido para a categoria
          de translado. Nome, descrição, ordem e as duas caixas. */}
      <Modal
        open={!!catModal}
        onClose={() => setCatModal(null)}
        title={catModal?.isNew ? 'Nova Categoria de Passeio' : 'Editar Categoria de Passeio'}
        size="sm"
      >
        <form onSubmit={handleCategorySubmit} className="space-y-4">
          <Input
            label="Nome"
            placeholder="Ex.: Passeios de barco"
            value={catForm.name || ''}
            onChange={(e) => setCatForm({ ...catForm, name: e.target.value })}
            required
          />
          <Textarea
            label="Descrição (opcional)"
            rows={2}
            value={catForm.description || ''}
            onChange={(e) => setCatForm({ ...catForm, description: e.target.value })}
          />
          <div>
            <Select
              label="Modal"
              value={catForm.modal || 'terrestre'}
              onChange={(e) => setCatForm({ ...catForm, modal: e.target.value })}
            >
              {modaisAtivos.map((m) => (
                <option key={m.slug} value={m.slug}>{m.name}</option>
              ))}
              {catForm.modal && !modaisAtivos.some((m) => m.slug === catForm.modal) && (
                <option value={catForm.modal}>{nomeDoModal(catForm.modal)} (inativo)</option>
              )}
            </Select>
            <p className="text-[11px] text-gray-500 mt-1">
              Os passeios desta categoria só oferecem veículos deste modal.
            </p>
          </div>

          {/* A categoria é quem manda na localização: os passeios dela só
              aparecem nos municípios escolhidos aqui. Obrigatório. */}
          <CidadesSelector
            value={catForm.region_ids}
            onChange={(next) => setCatForm((f) => ({ ...f, region_ids: next }))}
          />

          <Input
            label="Ordem de exibição (menor aparece primeiro)"
            type="number" min={0}
            value={catForm.sort_order ?? 0}
            onChange={(e) => setCatForm({ ...catForm, sort_order: e.target.value })}
          />

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              className="w-4 h-4 accent-brand"
              checked={!!catForm.is_active}
              onChange={(e) => setCatForm({ ...catForm, is_active: e.target.checked })}
            />
            <span className="text-sm text-gray-300">Ativa</span>
          </label>

          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              className="w-4 h-4 accent-brand mt-0.5"
              checked={!!catForm.is_exclusive}
              onChange={(e) => setCatForm({ ...catForm, is_exclusive: e.target.checked })}
            />
            <span className="text-sm text-gray-300">
              Carrossel próprio no app
              <span className="block text-[11px] text-gray-500">
                Os passeios desta categoria aparecem num carrossel separado, com o
                nome da categoria como título, em vez de entrarem na lista comum.
              </span>
            </span>
          </label>

          <Button type="submit" className="w-full" disabled={catMut.isPending}>
            {catMut.isPending ? 'Salvando…' : 'Salvar Categoria'}
          </Button>
        </form>
      </Modal>

      {/* ── Modal rota ─────────────────────────────────────────── */}
      <Modal open={!!routeModal} onClose={() => setRouteModal(null)} title={routeModal?.isNew ? 'Nova Rota' : 'Editar Rota'} size="sm">
        <form onSubmit={handleRouteSubmit} className="space-y-4">
          {/* Foto de capa — ilustra a rota no app (sem foto, cai no gradiente) */}
          <div>
            <p className="text-xs font-medium text-gray-400 mb-1.5">Foto de capa</p>
            <input ref={routeFileRef} type="file" accept="image/*" className="hidden" onChange={handleRouteFileChange} />
            {routeImagePreview ? (
              <div className="relative">
                <img src={routeImagePreview} className="w-full h-32 object-cover rounded-xl" />
                <button type="button"
                  onClick={() => { setRouteImageFile(null); setRouteImagePreview(null); setRouteForm({ ...routeForm, cover_image_url: '' }) }}
                  className="absolute top-2 right-2 w-6 h-6 bg-black/60 rounded-full flex items-center justify-center"
                >
                  <X size={12} className="text-white" />
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => routeFileRef.current?.click()}
                className="w-full h-24 border-2 border-dashed border-gray-700 rounded-xl flex flex-col items-center justify-center gap-1.5 text-gray-600 hover:border-gray-500 hover:text-gray-400 transition-colors"
              >
                <ImagePlus size={20} />
                <span className="text-xs">Adicionar foto da rota</span>
              </button>
            )}
          </div>
          {/* Faltava por completo. `transfer_routes.transfer_id` é NOT NULL, então
              criar rota nova por esta tela SEMPRE falhava — o formulário não
              mandava o campo. Na edição funcionava por acidente: o valor vinha
              junto no objeto da rota. */}
          <Select
            label="Categoria"
            value={routeForm.transfer_id || ''}
            onChange={(e) => setRouteForm({ ...routeForm, transfer_id: e.target.value })}
            required
          >
            <option value="" disabled>Selecione…</option>
            {transfers.map((tr) => (
              <option key={tr.id} value={tr.id}>{tr.name}</option>
            ))}
          </Select>
          <Input label="Origem" value={routeForm.origin_name || ''} onChange={(e) => setRouteForm({ ...routeForm, origin_name: e.target.value })} required />
          <Input label="Destino" value={routeForm.destination_name || ''} onChange={(e) => setRouteForm({ ...routeForm, destination_name: e.target.value })} required />
          <LocaisExibicao valor={routeForm.display_region_ids} padrao={transfers.filter(t=>t.id===routeForm.transfer_id).flatMap(t=>[t.region_id,...(t.region_ids||[])].filter(Boolean))} onChange={v=>setRouteForm(f=>({...f,display_region_ids:v}))}/>
          <EscolhaPreco
            sobCotacao={routeForm.quote_only}
            onChange={(v) => setRouteForm({ ...routeForm, quote_only: v })}
            textoFixo="O cliente escolhe a rota e paga conforme o veículo selecionado."
            textoCotacao="Na vitrine sem preço: abre o translado personalizado com origem e destino preenchidos."
          />
          {/* Sob cotação o preço não aparece nem é cobrado (o servidor recusa
              reservar pelo valor fixo) — o campo some para não confundir. */}
          {!routeForm.quote_only && (
            <div className="space-y-1.5">
              <Input label="Preço de referência da rota (R$)" type="number" min={0} step={0.01}
                value={routeForm.default_price ?? ''} onChange={(e) => setRouteForm({ ...routeForm, default_price: e.target.value })} required />
              <p className="text-[11px] text-gray-500">
                Usado somente enquanto a rota não tiver preços individuais. O cliente paga a soma dos veículos escolhidos.
              </p>
            </div>
          )}
          {!routeForm.quote_only && (
            <div className="space-y-3 rounded-xl border border-gray-700 p-3">
              <div>
                <p className="text-sm font-semibold text-gray-200">Preço por veículo nesta rota</p>
                <p className="text-[11px] text-gray-400 mt-1">
                  {routeModal?.firstVehicleMatrix
                    ? 'Preencha as duas tarifas para cadastrar a primeira tabela.'
                    : 'Depois de configurar a tabela, veículos sem preço não serão oferecidos.'}
                </p>
              </div>
              {routeModal?.isNew ? (
                <p className="text-[12px] text-amber-500">Salve a nova rota primeiro. Depois abra Editar Rota para cadastrar os preços por veículo.</p>
              ) : !transferPricingReady ? (
                <p className="text-xs text-gray-400">Carregando preços da rota…</p>
              ) : veiculosDaRota.length === 0 ? (
                <p className="text-xs text-gray-400">Cadastre veículos ativos e compatíveis com esta categoria.</p>
              ) : (
                veiculosDaRota.map((v) => (
                  <label key={v.id} className="flex items-center gap-3">
                    <span className="text-[12px] font-medium text-gray-300 flex-1 min-w-0 truncate">{v.name}</span>
                    <span className="text-xs text-gray-500">R$</span>
                    <input type="number" min="0.01" step="0.01" inputMode="decimal"
                      aria-label={`Preço ${v.name} nesta rota`}
                      placeholder={routeModal?.firstVehicleMatrix ? 'Obrigatório' : 'Não oferecido'}
                      value={routeVehiclePrices[v.id] ?? ''}
                      onChange={(e) => setRouteVehiclePrices((p) => ({ ...p, [v.id]: e.target.value }))}
                      className="w-[115px] bg-gray-900 text-sm text-gray-200 border border-gray-600 rounded-lg px-2 py-2 focus:border-brand outline-none" />
                  </label>
                ))
              )}
              {routeModal?.firstVehicleMatrix && transferPricingReady && (
                <div className="space-y-2">
                  <p className="text-xs text-gray-400">O cadastro inicial salva as duas tarifas de uma vez, sem alterar os demais dados da rota.</p>
                  <Button type="button" disabled={routeMut.isPending} onClick={saveInitialMatrix}>
                    Salvar as duas tarifas
                  </Button>
                </div>
              )}
            </div>
          )}
          <Textarea
            label="Descrição da rota"
            rows={3}
            value={routeForm.description || ''}
            onChange={(e) => setRouteForm({ ...routeForm, description: e.target.value })}
            placeholder="Texto próprio deste trecho (opcional). Em branco, o app usa a descrição da categoria."
          />
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              className="w-4 h-4 accent-brand mt-0.5"
              checked={!!routeForm.is_featured}
              onChange={(e) => setRouteForm({ ...routeForm, is_featured: e.target.checked })}
            />
            <span className="text-sm text-gray-300">
              Destaque na home
              <span className="block text-[11px] text-gray-500">Aparece no carrossel "Serviços em destaque" do app.</span>
            </span>
          </label>
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              className="w-4 h-4 accent-brand mt-0.5"
              checked={routeForm.is_active !== false}
              onChange={(e) => setRouteForm({ ...routeForm, is_active: e.target.checked })}
            />
            <span className="text-sm text-gray-300">
              Rota ativa
              <span className="block text-[11px] text-gray-500">Desmarque para tirar a rota da vitrine do app sem apagá-la.</span>
            </span>
          </label>
          <Button type="submit" className="w-full" disabled={routeMut.isPending}>
            {routeMut.isPending ? 'Salvando…' : 'Salvar Rota'}
          </Button>
        </form>
      </Modal>

      {/* ── Modal veículo ──────────────────────────────────────── */}
      <Modal
        open={!!vehicleModal}
        onClose={() => setVehicleModal(null)}
        title={vehicleModal?.isNew ? 'Novo Veículo' : 'Editar Veículo'}
      >
        <form onSubmit={handleVehicleSubmit} className="space-y-4">
          {/* Foto do veículo */}
          <div>
            <p className="text-xs font-medium text-gray-400 mb-1.5">Foto do veículo</p>
            <input ref={vehicleFileRef} type="file" accept="image/*" className="hidden" onChange={handleVehicleFileChange} />
            {vehicleImagePreview ? (
              <div className="relative">
                <img src={vehicleImagePreview} className="w-full h-28 object-cover rounded-xl" />
                <button type="button"
                  onClick={() => { setVehicleImageFile(null); setVehicleImagePreview(null); setVehicleForm({ ...vehicleForm, image_url: '' }) }}
                  className="absolute top-2 right-2 w-6 h-6 bg-black/60 rounded-full flex items-center justify-center"
                >
                  <X size={12} className="text-white" />
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => vehicleFileRef.current?.click()}
                className="w-full h-20 border-2 border-dashed border-gray-700 rounded-xl flex flex-col items-center justify-center gap-1.5 text-gray-600 hover:border-gray-500 hover:text-gray-400 transition-colors"
              >
                <ImagePlus size={18} />
                <span className="text-xs">Clique para adicionar imagem</span>
              </button>
            )}
          </div>

          <Input
            label="Nome"
            value={vehicleForm.name || ''}
            onChange={(e) => setVehicleForm({ ...vehicleForm, name: e.target.value })}
            required
          />

          {/* O guia não leva gente: fora da conta de lugares e oferecido em
              qualquer passeio, à parte da lista de veículos. */}
          <button
            type="button"
            onClick={() => setVehicleForm({ ...vehicleForm, is_transport: ehServico(vehicleForm) })}
            className={`w-full flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 border text-left transition-colors ${
              ehServico(vehicleForm) ? 'bg-brand/10 border-brand/40' : 'bg-gray-800/50 border-transparent'
            }`}
          >
            <span className="min-w-0">
              <span className="block text-sm text-gray-200">Serviço adicional (guia, ingresso…)</span>
              <span className="block text-[11px] text-gray-500 mt-0.5">
                Não transporta pessoas: não conta lugar e pode ser incluído em qualquer passeio.
              </span>
            </span>
            {ehServico(vehicleForm)
              ? <ToggleRight size={22} className="text-brand shrink-0" />
              : <ToggleLeft  size={22} className="text-gray-600 shrink-0" />}
          </button>

          {ehServico(vehicleForm) && (
            <div>
              <Input
                label="Preço por passeio (R$)"
                type="number" min={0} step={0.01}
                placeholder="ex: 150,00"
                value={precoServico}
                onChange={(e) => setPrecoServico(e.target.value)}
              />
              <p className="text-[11px] text-gray-500 mt-1">
                Vale para qualquer passeio. Para um valor diferente num passeio, ajuste a célula dele no Motor de Preços.
                Em branco, o serviço só aparece nos passeios com preço na matriz.
              </p>
            </div>
          )}

          {!ehServico(vehicleForm) && (
          <Select
            label="Tipo de veículo"
            value={vehicleForm.vehicle_type || 'buggy'}
            onChange={(e) => setVehicleForm({ ...vehicleForm, vehicle_type: e.target.value })}
          >
            {VEHICLE_TYPES.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </Select>
          )}

          {/* É este campo que impede o buggy de aparecer num voo — e o
              helicóptero num translado de estrada. */}
          {!ehServico(vehicleForm) && (
          <div>
            <Select
              label="Modal"
              value={vehicleForm.modal || 'terrestre'}
              onChange={(e) => setVehicleForm({ ...vehicleForm, modal: e.target.value })}
            >
              {modaisAtivos.map((m) => (
                <option key={m.slug} value={m.slug}>{m.name}</option>
              ))}
              {vehicleForm.modal && !modaisAtivos.some((m) => m.slug === vehicleForm.modal) && (
                <option value={vehicleForm.modal}>{nomeDoModal(vehicleForm.modal)} (inativo)</option>
              )}
            </Select>
            <p className="text-[11px] text-gray-500 mt-1">
              O veículo só é oferecido em serviços do mesmo modal.
            </p>
          </div>
          )}

          <Textarea
            label="Descrição"
            rows={2}
            value={vehicleForm.description || ''}
            onChange={(e) => setVehicleForm({ ...vehicleForm, description: e.target.value })}
          />

          {!ehServico(vehicleForm) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Capacidade (pax)"
              type="number" min={1}
              value={vehicleForm.seat_capacity || ''}
              onChange={(e) => setVehicleForm({ ...vehicleForm, seat_capacity: e.target.value })}
              required
            />
            <Input
              label="Bagagens"
              type="number" min={0}
              value={vehicleForm.luggage_capacity || ''}
              onChange={(e) => setVehicleForm({ ...vehicleForm, luggage_capacity: e.target.value })}
            />
          </div>
          )}

          <div className="space-y-2">
            <p className="text-xs font-medium text-gray-400">Disponível para</p>
            {(ehServico(vehicleForm)
              ? [{ key: 'is_tour_allowed', label: 'Passeios privativos' }]
              : [
                  { key: 'is_tour_allowed',     label: 'Passeios privativos' },
                  { key: 'is_shared_allowed',   label: 'Passeios compartilhados' },
                  { key: 'is_transfer_allowed', label: 'Transfer' },
                  { key: 'is_private_allowed',  label: 'Contratação privada' },
                ]
            ).map(({ key, label }) => (
              <label key={key} className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  className="w-4 h-4 accent-brand"
                  checked={!!vehicleForm[key]}
                  onChange={(e) => setVehicleForm({ ...vehicleForm, [key]: e.target.checked })}
                />
                <span className="text-sm text-gray-300">{label}</span>
              </label>
            ))}
          </div>

          <CidadesSelector
            value={vehicleForm.region_ids}
            onChange={(next) => setVehicleForm((f) => ({ ...f, region_ids: next }))}
          />
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              className="w-4 h-4 accent-brand"
              checked={!!vehicleForm.is_active}
              onChange={(e) => setVehicleForm({ ...vehicleForm, is_active: e.target.checked })}
            />
            <span className="text-sm text-gray-300">Ativo (visível para turistas)</span>
          </label>

          <Button type="submit" className="w-full" disabled={vehicleMut.isPending || uploading}>
            {uploading ? 'Enviando imagem…' : vehicleMut.isPending ? 'Salvando…' : 'Salvar Veículo'}
          </Button>
        </form>
      </Modal>
    </div>
  )
}
