import { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Trash2, Tag, Car, ToggleLeft, ToggleRight, Sun, Plus, Search, Download, SlidersHorizontal, ChevronDown } from 'lucide-react'
import { api } from '../lib/api'
import { baixarXlsx } from '../lib/xlsx'
import { PageSpinner } from '../components/ui/Spinner'
import Button from '../components/ui/Button'
import Modal from '../components/ui/Modal'
import Input from '../components/ui/Input'
import Card, { CardBody } from '../components/ui/Card'

const fmt = (v) =>
  v != null && v !== ''
    ? Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
    : '—'

// Sentinela do modo "Global" no seletor de região (preço sem região).
const GLOBAL_REGION = '__global__'

function getSeasonPct(seasons) {
  if (!seasons?.length) return null
  const today = new Date().toISOString().slice(0, 10)
  const active = seasons.find((s) => s.is_active && s.start_date <= today && s.end_date >= today)
  if (active) return { pct: Number(active.additional_value), name: active.name }
  const upcoming = seasons
    .filter((s) => s.is_active && s.start_date > today)
    .sort((a, b) => a.start_date.localeCompare(b.start_date))[0]
  if (upcoming) return { pct: Number(upcoming.additional_value), name: upcoming.name }
  return null
}

// Um passeio pode estar em várias categorias (migration 083); sem o array, a
// categoria única de sempre.
const catsDoPasseio = (t) => (t.category_ids?.length ? t.category_ids : (t.category_id ? [t.category_id] : []))

export default function Precos() {
  const [editing, setEditing] = useState(null) // { vehicle, tour, rule? }
  const [base, setBase]       = useState('')
  const [active, setActive]   = useState(true)
  const [fillRow, setFillRow] = useState(false)
  const [saving, setSaving]   = useState(false)
  const [search, setSearch]   = useState('')
  const [regionId, setRegionId] = useState('')
  const [catId, setCatId]       = useState('')  // '' = todas · '__sem' = sem categoria
  const [statusTour, setStatusTour] = useState('ativos')  // 'ativos' | 'inativos' | 'todos'
  const [statusVeic, setStatusVeic] = useState('ativos')  // idem, para os veículos (linhas)
  // Filtros (status de passeios/veículos e categoria) num painel que abre e
  // fecha — eram três fileiras de botões soltas acima da grade.
  const [verFiltros, setVerFiltros] = useState(false)
  const qc = useQueryClient()

  const { data: rules = [],    isLoading: l1 } = useQuery({ queryKey: ['pricing-rules'], queryFn: () => api.getPricingRules() })
  const { data: vehicles = [], isLoading: l2 } = useQuery({ queryKey: ['vehicles'],      queryFn: () => api.getVehicles() })
  const { data: tours = [],    isLoading: l3 } = useQuery({ queryKey: ['admin-tours'],   queryFn: () => api.getTours().then((r) => r.data || r) })
  const { data: regions = [],  isLoading: l4 } = useQuery({ queryKey: ['regions'],       queryFn: () => api.getRegions() })
  const { data: seasons = [] }                  = useQuery({ queryKey: ['seasons'],       queryFn: () => api.getSeasons() })
  const { data: catsCadastro = [] }             = useQuery({ queryKey: ['categories'],    queryFn: () => api.getCategories() })

  const season = useMemo(() => getSeasonPct(seasons), [seasons])

  const multiRegion     = regions.length > 1
  // "Global": preço sem região (region_id = null) que vale em TODAS as regiões,
  // no PC e no mobile. effectiveRegion = null nesse modo → o save cria regra
  // global e a matriz mostra só as regras globais.
  const isGlobal        = regionId === GLOBAL_REGION
  const effectiveRegion = isGlobal ? null : ((multiRegion ? (regionId || regions[0]?.id) : regions[0]?.id) || null)

  const toggleMut = useMutation({
    mutationFn: ({ id, is_active }) => api.updatePricingRule(id, { is_active }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pricing-rules'] }),
  })

  // Matriz [vehicle_id][tour_id] = rule (filtrada pela região quando há +de 1)
  const matrix = useMemo(() => {
    const m = {}
    for (const r of rules) {
      if (!r.vehicle_id || !r.service_id) continue
      if (multiRegion && r.region_id && r.region_id !== effectiveRegion) continue
      if (!m[r.vehicle_id]) m[r.vehicle_id] = {}
      m[r.vehicle_id][r.service_id] = r
    }
    return m
  }, [rules, multiRegion, effectiveRegion])

  // Veículos (linhas) por status — base: só os liberados para passeio
  // (is_tour_allowed). O padrão "ativos" preserva o comportamento de antes.
  const veicBase      = vehicles.filter((v) => v.is_tour_allowed)
  const nVeicAtivos   = veicBase.filter((v) => v.is_active).length
  const nVeicInativos = veicBase.length - nVeicAtivos
  const eligibleVehicles =
    statusVeic === 'inativos' ? veicBase.filter((v) => !v.is_active)
    : statusVeic === 'todos'  ? veicBase
    : veicBase.filter((v) => v.is_active)
  // Passeios por status. A /api/catalog/tours devolve ativos E inativos; o
  // padrão "ativos" preserva o comportamento de antes, e o filtro deixa ver/
  // precificar também os inativos (ex.: passeio sazonal desligado).
  const nAtivos   = tours.filter((t) => t.is_active !== false).length
  const nInativos = tours.length - nAtivos
  const eligibleTours =
    statusTour === 'inativos' ? tours.filter((t) => t.is_active === false)
    : statusTour === 'todos'  ? tours
    : tours.filter((t) => t.is_active !== false)

  // Categorias que realmente têm passeio ativo, com a contagem. 19 colunas numa
  // grade só não deixam achar nada; por categoria, cada recorte cabe na tela.
  const categorias = useMemo(() => {
    const nomes = new Map(catsCadastro.map((c) => [c.id, c.name]))
    const m = new Map()
    let semCategoria = 0
    for (const t of eligibleTours) {
      const ids = catsDoPasseio(t)
      if (!ids.length) { semCategoria++; continue }
      for (const id of ids) {
        const nome = nomes.get(id) || (t.categories?.id === id ? t.categories.name : null)
        if (!nome) continue
        const atual = m.get(id) || { id, name: nome, count: 0 }
        atual.count++
        m.set(id, atual)
      }
    }
    const lista = [...m.values()].sort((a, b) => a.name.localeCompare(b.name))
    if (semCategoria) lista.push({ id: '__sem', name: 'Sem categoria', count: semCategoria })
    return lista
  }, [eligibleTours, catsCadastro])

  const q = search.trim().toLowerCase()
  const visibleTours = useMemo(() => {
    let lista = eligibleTours
    if (catId === '__sem')  lista = lista.filter((t) => catsDoPasseio(t).length === 0)
    else if (catId)         lista = lista.filter((t) => catsDoPasseio(t).includes(catId))
    if (q) lista = lista.filter((t) => t.name.toLowerCase().includes(q))
    return lista
  }, [eligibleTours, catId, q])

  // Estatísticas acompanham o recorte à vista: com um filtro ligado, "54/133"
  // do catálogo inteiro não diz nada sobre a categoria que está sendo ajustada.
  const filtrando   = !!catId || !!q
  const idsVisiveis = useMemo(() => new Set(visibleTours.map((t) => t.id)), [visibleTours])
  const allRules    = Object.values(matrix)
    .flatMap((o) => Object.entries(o))
    .filter(([tourId]) => !filtrando || idsVisiveis.has(tourId))
    .map(([, r]) => r)
  const configured  = allRules.length
  const activeRules  = allRules.filter((r) => r.is_active)
  const avgPrice     = activeRules.length
    ? activeRules.reduce((s, r) => s + Number(r.base_price || 0), 0) / activeRules.length
    : 0
  const totalCombos  = eligibleVehicles.length * (filtrando ? visibleTours.length : eligibleTours.length)
  const coveragePct  = totalCombos ? Math.round((configured / totalCombos) * 100) : 0

  // Exporta o que está À VISTA — mesma categoria, mesma busca, mesma região.
  // Baixar sempre a grade inteira seria contraintuitivo: quem filtrou "Voos
  // Panorâmicos" e clicou em baixar espera os voos, não as 19 linhas.
  //
  // Duas abas de propósito. A MATRIZ é o retrato da tela, boa para conferir. A
  // LISTA é uma linha por preço — é ela que serve para filtrar, ordenar e fazer
  // tabela dinâmica no Excel, o que a matriz não permite.
  function exportar() {
    const nomeCat = new Map(catsCadastro.map((c) => [c.id, c.name]))
    const catsNome = (t) => catsDoPasseio(t).map((id) => nomeCat.get(id)).filter(Boolean).join(', ')
    const comSeason = (p) => (season && p ? Math.round(Number(p) * (1 + season.pct / 100)) : null)
    const regiao = isGlobal
      ? 'Todas as regiões (global)'
      : (regions.find((r) => r.id === effectiveRegion)?.name || 'Padrão')

    const matrizLinhas = [
      ['Veículo', ...visibleTours.map((t) => t.name)].map((v) => ({ v, estilo: 1 })),
      ['', ...visibleTours.map((t) => catsNome(t) || '—')],
      ...eligibleVehicles.map((v) => [
        v.name,
        ...visibleTours.map((t) => {
          const r = matrix[v.id]?.[t.id]
          if (!r) return ''
          // Preço desligado continua cadastrado. Sai como texto, não número:
          // some da soma de uma coluna (que é o que se quer) e deixa claro que
          // a célula não está simplesmente vazia.
          if (!r.is_active) return { v: `${Number(r.base_price)} (inativo)`, tipo: 's' }
          return { v: Number(r.base_price), estilo: 2 }
        }),
      ]),
    ]

    const lista = [[
      'Veículo', 'Capacidade', 'Passeio', 'Categoria',
      'Preço base', season ? `Alta temporada (+${season.pct}%)` : 'Alta temporada',
      'Ativo', 'Região',
    ].map((v) => ({ v, estilo: 1 }))]
    for (const v of eligibleVehicles) {
      for (const t of visibleTours) {
        const r = matrix[v.id]?.[t.id]
        if (!r) continue
        const pico = comSeason(r.base_price)
        lista.push([
          v.name,
          Number(v.seat_capacity) || '',
          t.name,
          catsNome(t) || 'Sem categoria',
          { v: Number(r.base_price), estilo: 2 },
          pico ? { v: pico, estilo: 2 } : '',
          r.is_active ? 'Sim' : 'Não',
          regiao,
        ])
      }
    }

    if (lista.length === 1) { alert('Não há preços cadastrados neste recorte para exportar.'); return }

    const hoje = new Date().toISOString().slice(0, 10)
    const sufixo = catId && catId !== '__sem'
      ? `-${(categorias.find((c) => c.id === catId)?.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
      : ''
    baixarXlsx(`motor-de-precos${sufixo}-${hoje}`, [
      { nome: 'Lista de preços', linhas: lista,
        larguras: [26, 12, 34, 26, 14, 20, 8, 24] },
      { nome: 'Matriz', linhas: matrizLinhas,
        larguras: [26, ...visibleTours.map(() => 18)] },
    ])
  }

  function openCell(vehicle, tour, rule) {
    setEditing({ vehicle, tour, rule })
    setBase(rule?.base_price != null ? String(rule.base_price) : '')
    setActive(rule ? rule.is_active : true)
    setFillRow(false)
  }

  function closeCell() {
    setEditing(null)
    setBase('')
    setActive(true)
    setFillRow(false)
  }

  async function handleSave(e) {
    e.preventDefault()
    if (!editing) return
    const value = base.trim()
    if (!value || Number(value) <= 0) {
      alert('Informe um preço válido.')
      return
    }
    setSaving(true)
    try {
      if (editing.rule) {
        // Edita a célula existente
        await api.updatePricingRule(editing.rule.id, {
          base_price: Number(value),
          is_active:  active,
        })
      } else if (fillRow) {
        // Preenche todos os passeios AINDA vazios deste veículo
        const emptyTours = eligibleTours.filter((t) => !matrix[editing.vehicle.id]?.[t.id])
        for (const t of emptyTours) {
          await api.saveTourPricing(t.id, effectiveRegion, [{
            vehicle_id: editing.vehicle.id, base_price: Number(value), existing_id: null,
          }])
        }
      } else {
        // Cria uma única célula
        await api.saveTourPricing(editing.tour.id, effectiveRegion, [{
          vehicle_id:  editing.vehicle.id,
          base_price:  Number(value),
          existing_id: null,
        }])
        if (!active) {
          const fresh = await api.getPricingRules()
          const created = fresh.find((r) => r.vehicle_id === editing.vehicle.id && r.service_id === editing.tour.id)
          if (created) await api.updatePricingRule(created.id, { is_active: false })
        }
      }
      qc.invalidateQueries({ queryKey: ['pricing-rules'] })
      closeCell()
    } catch (err) {
      alert(`Erro ao salvar: ${err.message}`)
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!editing?.rule) return
    if (!confirm('Remover este preço?')) return
    setSaving(true)
    try {
      await api.deletePricingRule(editing.rule.id)
      qc.invalidateQueries({ queryKey: ['pricing-rules'] })
      closeCell()
    } catch (err) {
      alert(`Erro ao remover: ${err.message}`)
    } finally {
      setSaving(false)
    }
  }

  if (l1 || l2 || l3 || l4) return <PageSpinner />

  if (eligibleTours.length === 0 || eligibleVehicles.length === 0) {
    return (
      <Card>
        <CardBody>
          <div className="py-12 text-center">
            <Tag size={36} className="mx-auto text-gray-700 mb-3" />
            <p className="text-gray-500 text-sm">
              {eligibleTours.length === 0 ? 'Nenhum passeio cadastrado.' : 'Nenhum veículo cadastrado.'}
            </p>
            <p className="text-gray-600 text-xs mt-1">Cadastre em Catálogo primeiro.</p>
          </div>
        </CardBody>
      </Card>
    )
  }

  const baseNum  = Number(base || 0)
  const autoPeak = season && baseNum > 0 ? Math.round(baseNum * (1 + season.pct / 100)) : null
  const emptyForVehicle = editing && !editing.rule
    ? eligibleTours.filter((t) => !matrix[editing.vehicle.id]?.[t.id]).length
    : 0

  const thBase = 'px-3 py-3 text-left text-[11px] font-semibold text-gray-400 uppercase tracking-wide bg-gray-900'

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold text-gray-200">Motor de Preços</h2>
        <p className="text-xs text-gray-500 mt-0.5">
          Linhas = veículos · Colunas = passeios. Clique numa célula para definir ou editar.
          Célula vazia: o veículo aparece para o cliente sob cotação. Para não oferecer, defina um valor e desative.
          {season && (
            <span className="ml-2 text-amber-400">· Alta temporada: +{season.pct}% ({season.name})</span>
          )}
        </p>
        {isGlobal && (
          <p className="text-[11px] text-brand mt-1.5 inline-flex items-center gap-1.5 bg-brand/10 border border-brand/20 rounded-lg px-2.5 py-1">
            🌐 Modo global: estes preços valem em <strong>todas as regiões</strong> (PC e mobile).
            Onde existir um preço específico de região, ele tem preferência sobre o global.
          </p>
        )}
      </div>

      {/* Busca · região · planilha */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar passeio…"
            className="w-full bg-gray-900 border border-gray-700 rounded-lg pl-9 pr-3 py-2 text-sm text-gray-200 placeholder-gray-600 outline-none focus:border-brand/60"
          />
        </div>
        {multiRegion && (
          <select
            value={isGlobal ? GLOBAL_REGION : (effectiveRegion || '')}
            onChange={(e) => setRegionId(e.target.value)}
            aria-label="Região"
            className="min-w-0 max-w-[60%] sm:max-w-none bg-gray-900 border border-gray-700 rounded-lg px-3 py-2 text-sm text-gray-200 outline-none focus:border-brand/60"
          >
            {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            <option value={GLOBAL_REGION}>🌐 Todas as regiões (global)</option>
          </select>
        )}
        <button
          onClick={exportar}
          title="Baixar a grade à vista em .xlsx"
          aria-label="Baixar a grade à vista em .xlsx"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-700 bg-gray-900 text-sm text-gray-300 hover:text-gray-100 hover:border-brand/60 transition-colors"
        >
          <Download size={14} />
          <span className="hidden sm:inline">Baixar .xlsx</span>
        </button>
      </div>

      {/* Resumo da grade: números e cobertura num cartão só */}
      <div className="rounded-xl border border-gray-800 bg-gray-900/40 px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-gray-400">
          <span>Configurados <strong className="text-gray-100">{configured}</strong>/{totalCombos}</span>
          <span>Ativos <strong className="text-green-400">{activeRules.length}</strong></span>
          <span>Médio <strong className="text-brand">{fmt(avgPrice)}</strong></span>
        </div>
        <div className="flex items-center gap-3 mt-2">
          <div className="flex-1 h-1.5 rounded-full bg-gray-800 overflow-hidden">
            <div className="h-full bg-gradient-to-r from-brand to-amber-400" style={{ width: `${coveragePct}%` }} />
          </div>
          <span className="text-[11px] text-gray-500 shrink-0">
            {coveragePct}% {filtrando ? 'deste recorte preenchido' : 'da grade preenchida'}
          </span>
        </div>
      </div>

      {/* Filtros: recolhidos, com o que está valendo no próprio botão */}
      {(() => {
        const rot = { ativos: 'ativos', inativos: 'inativos', todos: 'todos' }
        const catNome = catId ? (categorias.find((c) => c.id === catId)?.name || 'categoria') : 'todas as categorias'
        const resumo = `Passeios ${rot[statusTour]} · Veículos ${rot[statusVeic]} · ${catNome}`
        const ligados = (statusTour !== 'ativos') + (statusVeic !== 'ativos') + (catId !== '')
        return (
          <div>
            <button
              type="button"
              onClick={() => setVerFiltros((v) => !v)}
              aria-expanded={verFiltros}
              aria-controls="filtros-precos"
              className="w-full sm:w-auto inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-gray-700 bg-gray-900 text-sm text-gray-300 hover:border-gray-600 transition-colors"
            >
              <SlidersHorizontal size={15} className="text-gray-500 shrink-0" />
              <span className="font-medium text-gray-200">Filtros</span>
              {ligados > 0 && <span className="text-[11px] font-semibold px-1.5 rounded bg-brand text-white">{ligados}</span>}
              <span className="text-xs text-gray-500 truncate min-w-0 flex-1 text-left">{resumo}</span>
              <ChevronDown size={15} className={`text-gray-500 shrink-0 transition-transform ${verFiltros ? 'rotate-180' : ''}`} />
            </button>
            {verFiltros && (
              <div id="filtros-precos" className="mt-2 rounded-xl border border-gray-800 bg-gray-900/40 p-3 space-y-3">
              {/* Filtros de status: passeios (colunas) e veículos (linhas) */}
              <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-5 text-[12px]">
                <div className="flex items-center gap-2">
                  <span className="text-gray-500 shrink-0 w-16">Passeios</span>
                  <div className="inline-flex rounded-full border border-gray-700 overflow-hidden">
                    {[
                      { id: 'ativos',   label: 'Ativos',   n: nAtivos },
                      { id: 'inativos', label: 'Inativos', n: nInativos },
                      { id: 'todos',    label: 'Todos',    n: tours.length },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        onClick={() => { setStatusTour(opt.id); setCatId('') }}
                        className={`px-3 py-1.5 font-medium transition-colors ${
                          statusTour === opt.id ? 'bg-brand text-white' : 'bg-gray-900 text-gray-300 hover:text-gray-100'
                        }`}
                      >
                        {opt.label} <span className={statusTour === opt.id ? 'text-white/70' : 'text-gray-500'}>{opt.n}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-gray-500 shrink-0 w-16">Veículos</span>
                  <div className="inline-flex rounded-full border border-gray-700 overflow-hidden">
                    {[
                      { id: 'ativos',   label: 'Ativos',   n: nVeicAtivos },
                      { id: 'inativos', label: 'Inativos', n: nVeicInativos },
                      { id: 'todos',    label: 'Todos',    n: veicBase.length },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        onClick={() => setStatusVeic(opt.id)}
                        className={`px-3 py-1.5 font-medium transition-colors ${
                          statusVeic === opt.id ? 'bg-brand text-white' : 'bg-gray-900 text-gray-300 hover:text-gray-100'
                        }`}
                      >
                        {opt.label} <span className={statusVeic === opt.id ? 'text-white/70' : 'text-gray-500'}>{opt.n}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Filtro por categoria — só aparece se houver categoria cadastrada */}
              {categorias.length > 0 && (
                <div className="flex gap-2 overflow-x-auto pb-1" style={{ scrollbarWidth: 'none' }}>
                  <button
                    onClick={() => setCatId('')}
                    className={`shrink-0 px-3 py-1.5 rounded-full text-[12px] font-medium border transition-colors ${
                      catId === '' ? 'bg-brand text-white border-brand' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-600'
                    }`}
                  >
                    Todas <span className={catId === '' ? 'text-white/70' : 'text-gray-500'}>{eligibleTours.length}</span>
                  </button>
                  {categorias.map((c) => (
                    <button
                      key={c.id}
                      onClick={() => setCatId((v) => (v === c.id ? '' : c.id))}
                      className={`shrink-0 px-3 py-1.5 rounded-full text-[12px] font-medium border transition-colors ${
                        catId === c.id ? 'bg-brand text-white border-brand' : 'bg-gray-900 text-gray-300 border-gray-700 hover:border-gray-600'
                      }`}
                    >
                      {c.name} <span className={catId === c.id ? 'text-white/70' : 'text-gray-500'}>{c.count}</span>
                    </button>
                  ))}
                </div>
              )}

              </div>
            )}
          </div>
        )
      })()}

      <Card>
        <div className="overflow-auto max-h-[70vh] rounded-2xl">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-gray-800">
                <th className={`sticky left-0 top-0 z-30 ${thBase} w-[170px] min-w-[170px] max-w-[170px] sm:w-[228px] sm:min-w-[228px] sm:max-w-[228px]`}>Veículo</th>
                {visibleTours.map((t) => (
                  <th key={t.id} className={`sticky top-0 z-20 ${thBase} w-[150px] min-w-[150px] max-w-[150px] align-bottom`}>
                    <span className="block line-clamp-2 leading-snug" title={t.name}>{t.name}</span>
                    {t.is_active === false && (
                      <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-gray-700 text-gray-300 text-[9px] font-medium normal-case">inativo</span>
                    )}
                    {(() => {
                      const nomes = new Map(catsCadastro.map((c) => [c.id, c.name]))
                      const rotulo = catsDoPasseio(t).map((id) => nomes.get(id)).filter(Boolean).join(' · ')
                        || t.categories?.name || ''
                      return rotulo ? (
                        <span className="block mt-0.5 text-[9.5px] font-normal text-gray-500 normal-case truncate" title={rotulo}>
                          {rotulo}
                        </span>
                      ) : null
                    })()}
                  </th>
                ))}
                {visibleTours.length === 0 && (
                  <th className={`sticky top-0 z-20 ${thBase} text-gray-600 normal-case`}>
                    {q
                      ? `Nenhum passeio para “${search}”.`
                      : statusTour === 'inativos'
                        ? 'Nenhum passeio inativo.'
                        : catId
                          ? 'Nenhum passeio nesta categoria.'
                          : 'Nenhum passeio.'}
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {eligibleVehicles.map((v) => {
                const rowCount = visibleTours.filter((t) => matrix[v.id]?.[t.id]).length
                return (
                  <tr key={v.id} className="border-b border-gray-800 hover:bg-gray-800/30">
                    {/* Coluna fixa: veículo */}
                    <td className="sticky left-0 z-10 bg-gray-900 px-3 py-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-lg bg-gray-700 flex items-center justify-center shrink-0 overflow-hidden">
                          {v.image_url
                            ? <img src={v.image_url} className="w-full h-full object-cover" alt="" />
                            : <Car size={14} className="text-gray-500" />}
                        </div>
                        <div className="w-[100px] sm:w-[158px] min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="text-sm font-medium text-gray-200 truncate min-w-0" title={v.name}>{v.name}</p>
                            {!v.is_active && (
                              <span className="shrink-0 px-1 py-0.5 rounded bg-gray-700 text-gray-300 text-[9px] font-medium">inativo</span>
                            )}
                          </div>
                          {/* Serviço adicional (guia) não tem lugares; o que
                              importa é o preço padrão, que vale nos passeios
                              sem célula própria. */}
                          <p className="text-[11px] text-gray-500 truncate">
                            {v.is_transport === false
                              ? (() => {
                                  const padrao = rules.find((r) => r.vehicle_id === v.id && !r.service_id && !r.region_id && r.is_active)
                                  return padrao ? `Serviço · demais passeios ${fmt(padrao.base_price)}` : `Serviço · ${rowCount}/${visibleTours.length}`
                                })()
                              : `Até ${v.seat_capacity} pax · ${rowCount}/${visibleTours.length}`}
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* Colunas: cada passeio */}
                    {visibleTours.map((t) => {
                      const rule = matrix[v.id]?.[t.id]
                      const calcPeak = season && rule?.base_price
                        ? Math.round(Number(rule.base_price) * (1 + season.pct / 100))
                        : null
                      return (
                        <td key={t.id} className="px-3 py-3">
                          {rule ? (
                            <div className={`group flex items-center gap-2 transition-opacity ${rule.is_active ? '' : 'opacity-40'}`}>
                              <button
                                onClick={() => openCell(v, t, rule)}
                                className="flex-1 text-left hover:bg-gray-800 rounded-lg px-2 py-1.5 transition-colors"
                              >
                                <p className="text-sm font-semibold text-brand">{fmt(rule.base_price)}</p>
                                {calcPeak && (
                                  <p className="text-[10px] text-amber-400/70">
                                    <Sun size={8} className="inline mr-0.5" />{fmt(calcPeak)}
                                  </p>
                                )}
                              </button>
                              <button
                                onClick={() => toggleMut.mutate({ id: rule.id, is_active: !rule.is_active })}
                                title={rule.is_active ? 'Desativar' : 'Ativar'}
                                className="shrink-0"
                              >
                                {rule.is_active
                                  ? <ToggleRight size={18} className="text-brand" />
                                  : <ToggleLeft  size={18} className="text-gray-600" />}
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => openCell(v, t, null)}
                              className="w-full flex items-center justify-center gap-1 px-2 py-2 text-xs text-gray-600 hover:text-brand hover:bg-gray-800 rounded-lg transition-colors"
                            >
                              <Plus size={11} /> Adicionar
                            </button>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Modal de edição da célula */}
      <Modal
        open={!!editing}
        onClose={closeCell}
        title={editing ? `${editing.vehicle.name} · ${editing.tour.name}` : ''}
        size="sm"
      >
        {editing && (
          <form onSubmit={handleSave} className="space-y-4">
            <Input
              label="Preço normal (R$)"
              type="number" min={0} step={0.01}
              placeholder="ex: 350,00"
              value={base}
              onChange={(e) => setBase(e.target.value)}
              autoFocus
              required
            />

            {season && (
              <div className="bg-amber-900/20 border border-amber-800/40 rounded-xl px-3.5 py-2.5 flex items-center gap-2">
                <Sun size={14} className="text-amber-400 shrink-0" />
                <p className="text-xs text-amber-300 flex-1">
                  Alta temporada (+{season.pct}%): <strong>{autoPeak ? fmt(autoPeak) : '—'}</strong>
                </p>
              </div>
            )}

            {/* Preenchimento em lote — só ao criar */}
            {!editing.rule && emptyForVehicle > 1 && (
              <button
                type="button"
                onClick={() => setFillRow(!fillRow)}
                className={`w-full flex items-center justify-between rounded-xl px-3.5 py-2.5 border transition-colors ${fillRow ? 'bg-brand/10 border-brand/40' : 'bg-gray-800/50 border-transparent'}`}
              >
                <span className="text-sm text-gray-200 text-left">
                  Preencher os <strong>{emptyForVehicle}</strong> passeios vazios deste veículo
                </span>
                {fillRow
                  ? <ToggleRight size={22} className="text-brand shrink-0" />
                  : <ToggleLeft  size={22} className="text-gray-600 shrink-0" />}
              </button>
            )}

            {!fillRow && (
              <button
                type="button"
                onClick={() => setActive(!active)}
                className="w-full flex items-center justify-between bg-gray-800/50 rounded-xl px-3.5 py-2.5"
              >
                <span className="text-sm text-gray-200">
                  {active ? 'Ativo neste passeio' : 'Inativo neste passeio'}
                </span>
                {active
                  ? <ToggleRight size={22} className="text-brand" />
                  : <ToggleLeft  size={22} className="text-gray-600" />}
              </button>
            )}

            <div className="flex gap-2 pt-1">
              {editing.rule && (
                <Button type="button" variant="secondary" onClick={handleDelete} disabled={saving}>
                  <Trash2 size={14} /> Remover
                </Button>
              )}
              <Button type="submit" className="flex-1" disabled={saving}>
                {saving ? 'Salvando…' : fillRow ? `Aplicar a ${emptyForVehicle} passeios` : 'Salvar'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  )
}
