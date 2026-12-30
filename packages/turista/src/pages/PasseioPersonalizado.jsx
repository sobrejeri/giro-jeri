// ── PasseioPersonalizado.jsx — o cliente MONTA o próprio passeio (cotação) ────
//
// Mesmo fluxo do translado personalizado, mas para passeios: o cliente define o
// roteiro (embarque + paradas) + veículo + data/hora/pessoas SEM preço e envia.
// A cooperativa precifica (app do operador), o cliente aceita e paga em
// "Minhas reservas", e a cotação vira uma reserva normal (service_type='tour').
import { useState, useRef, useEffect, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { format, startOfDay, isToday, isSameDay, addDays } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import {
  ChevronLeft, ChevronDown, ChevronUp, Calendar, Clock, Users, Plus, Minus, X,
  Zap, Info, CheckCircle2, Car, Loader2, Send, Check, UserRound, Sparkles,
} from 'lucide-react'
import { PlaceInput } from './Transfers'
import DateSheet from '../components/DateSheet'
import SeletorDeParada from '../components/SeletorDeParada'
import { api } from '../lib/api'
import CodigoIndicacao from '../components/CodigoIndicacao'
import { useLoja } from '../loja/LojaContext'
import { somenteTransporte, somenteServicos } from '../lib/transporte'
import { pontosDaRegiao, normalizarLugar } from '../lib/pontosTuristicos'
import { useLocaisProximos } from '../lib/locaisProximos'
import { useAuth } from '../contexts/AuthContext'
import { useRegion } from '../contexts/RegionContext'
import { aceitaCotacao } from '../lib/lojaAberta'
import { roteiroDoPasseio, precisaDePartida } from '../lib/roteiroFixoPasseio'
import { embarquesDe, embarqueUnico } from '../lib/embarqueFixo'
import EscolherEmbarque from '../components/EscolherEmbarque'
import PontoDeEmbarque from '../components/PontoDeEmbarque'
import { ehSobCotacao } from '../lib/sobCotacao'
import { useVeiculosSobCotacao } from '../lib/veiculosSobCotacao'
import PedidoDividido from '../components/PedidoDividido'
import { divisaoDoErro, partesDaCotacao } from '../lib/pedidoDividido'
import { listaDaCotacao } from '../lib/pedirCotacao'
import { useCart } from '../contexts/CartContext'
import { avaliarPrazoCotacaoPasseio } from '../../../api/src/lib/tourQuoteSchedule.js'
import { TURIVA_WHATSAPP, waSupportLink } from '../lib/support'
import { CamposContato, CodigoWhatsApp, AvisoWhatsApp, contatoCompleto, pedirCodigo } from '../components/EntrarComWhatsApp'

// Próximo horário "redondo" (de 30 em 30 min) a partir de agora — usado quando
// a data é hoje e o horário escolhido já passou.
function proximoHorario() {
  const d = new Date()
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0)
  return format(d, 'HH:mm')
}

// Foto do veículo do catálogo (ou o ícone, se não tiver foto).
function FotoVeiculo({ v, className = 'w-10 h-10 rounded-lg', icone = 16, Icone = Car }) {
  return v.image_url
    ? <img src={v.image_url} alt="" className={`${className} object-cover shrink-0 bg-gray-100`} />
    : <span className={`${className} bg-gray-100 flex items-center justify-center shrink-0`}><Icone size={icone} className="text-gray-400" /></span>
}

// Um card por nome — o catálogo pode repetir o mesmo cadastro.
function umPorNome(lista) {
  const vistos = new Set()
  return lista.filter((v) => {
    const k = String(v.name || '').trim().toLowerCase()
    if (!k || vistos.has(k)) return false
    vistos.add(k)
    return true
  })
}

// Linha de um veículo com quantidade — mesmo padrão dos translados: "+" quando
// está fora; "− N +" quando escolhido (dá para pedir 2 buggies, por exemplo).
function VeiculoLinha({ v, qty, onMais, onMenos, nota }) {
  const cap = Number(v.seat_capacity) || 0
  return (
    <div className={`flex items-center gap-2.5 p-2 rounded-xl border transition-all ${qty > 0 ? 'border-brand bg-brand/5' : 'border-gray-200 bg-white'}`}>
      <FotoVeiculo v={v} />
      <div className="min-w-0 flex-1">
        <p className={`text-[13px] font-bold leading-tight truncate ${qty > 0 ? 'text-brand' : 'text-gray-900'}`}>{v.name}</p>
        {cap > 0 && <p className="text-[11px] text-gray-400 leading-tight mt-0.5">até {cap} {cap === 1 ? 'pessoa' : 'pessoas'}</p>}
        {nota && <p className="text-[11px] text-gray-500 leading-tight mt-0.5">{nota}</p>}
      </div>
      {qty === 0 ? (
        <button type="button" onClick={onMais} aria-label={`Adicionar ${v.name}`}
          className="w-8 h-8 rounded-full bg-brand flex items-center justify-center active:scale-95 transition-transform shrink-0">
          <Plus size={14} className="text-white" />
        </button>
      ) : (
        <div className="flex items-center gap-2 shrink-0">
          <button type="button" onClick={onMenos} aria-label={`Tirar um ${v.name}`}
            className="w-7 h-7 rounded-full border border-gray-200 bg-white flex items-center justify-center active:scale-95 transition-transform">
            <Minus size={11} className="text-gray-600" />
          </button>
          <span className="text-[14px] font-bold text-gray-900 w-4 text-center tabular-nums">{qty}</span>
          <button type="button" onClick={onMais} aria-label={`Adicionar mais um ${v.name}`}
            className="w-7 h-7 rounded-full bg-brand flex items-center justify-center active:scale-95 transition-transform">
            <Plus size={11} className="text-white" />
          </button>
        </div>
      )}
    </div>
  )
}

export default function PasseioPersonalizado() {
  const navigate = useNavigate()
  const { token, user } = useAuth()
  const { t } = useTranslation()
  const loja = useLoja() // pedido feito dentro da loja de uma agência
  const { region } = useRegion()
  // Partida: busca de lugar, com os lugares perto da localização escolhida
  // (pousadas, mercados, praças…) — é onde o cliente está.
  const proximos = useLocaisProximos()

  // Paradas: a LISTA DO ADMIN (Catálogo → Paradas), não uma busca de mapa — o
  // admin controla para onde os roteiros vão. Fora dela, "Outro destino".
  // Sem a migração 127 (ou sem a API), vale a lista que o app já tinha.
  const { data: paradasData, isLoading: paradasLoading, isError: paradasErro } = useQuery({
    queryKey:  ['tour-stops', region?.id || null],
    queryFn:   () => api.getTourStops(region?.id ? { region_id: region.id } : {}),
    staleTime: 5 * 60_000,
  })
  const opcoesParadas = useMemo(() => {
    if (paradasErro || paradasData?.indisponivel) return pontosDaRegiao(region).map((name) => ({ id: null, name }))
    return paradasData?.data || []
  }, [paradasData, paradasErro, region])

  // Cada parada tem um id ESTÁVEL: a chave do React acompanha a parada mesmo
  // ao remover outra. stopId = parada da lista; outro = destino escrito.
  const nextId = useRef(1)
  function novaParada() { return { id: nextId.current++, name: '', stopId: null, outro: false } }

  // Veio de "Cotar" num passeio COM valor: o veículo escolhido não tem preço nele.
  // Chega com o que a pessoa já tinha preenchido (router state).
  const [params] = useSearchParams()
  const passeioId = params.get('passeio')
  const { state: navState } = useLocation()
  const vindo = passeioId ? navState?.cotacao : null
  const partida = vindo?.origem || null
  const [origin, setOrigin] = useState(partida?.nome || '')
  const [originMeta, setOriginMeta] = useState(partida?.lat != null ? { lat: partida.lat, lon: partida.lon } : null)
  const [stops, setStops] = useState(() => [novaParada()])

  // Passeio SOB COTAÇÃO escolhido na vitrine (?passeio=<id>, migração 128):
  // roteiro do catálogo fixo, sem editor duplicado no formulário. O cliente
  // escolhe veículo, serviços, data e pessoas; a cooperativa recebe o tour_id.
  const { data: passeio, isLoading: carregandoPasseio, isError: erroPasseio } = useQuery({
    queryKey:  ['tour', passeioId, region?.id],
    queryFn:   () => api.getTour(passeioId),
    enabled:   !!passeioId,
    staleTime: 5 * 60_000,
  })
  const { removeItem: tirarDoCarrinho } = useCart()
  const comValor = !!passeio?.id && !ehSobCotacao(passeio)
  const semValor = useVeiculosSobCotacao('tour', passeio?.id, region?.id)
  const { data: precificados, isLoading: precificadosLoading } = useQuery({
    queryKey:  ['tour-vehicles', passeioId, region?.id],
    queryFn:   () => api.getTourVehicles(passeioId, region?.id),
    enabled:   comValor,
    staleTime: 5 * 60_000,
  })
  const pedePartida = precisaDePartida(passeio)
  const variosLocais = embarquesDe(passeio).length > 1
  const roteiroFixo = useMemo(
    () => roteiroDoPasseio(passeio, { nome: origin, lat: originMeta?.lat, lon: originMeta?.lon }),
    [passeio, origin, originMeta],
  )
  const [qtdVeiculos, setQtdVeiculos] = useState({})   // id do veículo → quantidade
  const [verVeiculos, setVerVeiculos] = useState(false) // lista de veículos aberta ("Ver tudo")
  const [servicosOn, setServicosOn] = useState({})     // id do serviço (guia) → incluído
  const [vehicleText, setVehicleText] = useState('')   // só se a região não tiver catálogo
  const [date, setDate] = useState(() => { const d = params.get('data') || vindo?.data; return /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? new Date(d + 'T00:00:00') : startOfDay(new Date()) })
  const [time, setTime] = useState(vindo?.hora || '08:00')
  const [agoraMs, setAgoraMs] = useState(() => Date.now())
  const [people, setPeople] = useState(() => Math.min(50, Math.max(1, parseInt(params.get('pessoas') || vindo?.pessoas, 10) || 2)))
  const [notes, setNotes] = useState('')
  // Pedido sem cadastro: nome + WhatsApp, confirmado por código.
  const [contatoNome, setContatoNome] = useState('')
  const [contatoTel,  setContatoTel]  = useState('')
  const [envioCodigo, setEnvioCodigo] = useState(null)
  const [partes, setPartes] = useState(null) // nenhuma agência tem tudo: o pedido em partes, até o cliente confirmar
  const pedidoEm = useRef(0) // em quantas partes o pedido saiu, mesmo que uma falhe no meio
  const [showDate, setShowDate] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const timeRef = useRef(null)

  // Regra de antecedência e corte no fuso de Fortaleza, calculada no
  // MESMO helper puro usado pela API. Se o usuário deixar a tela aberta,
  // revalidamos a cada minuto e quando voltar ao aplicativo.
  useEffect(() => {
    const atualizar = () => setAgoraMs(Date.now())
    const intervalo = setInterval(atualizar, 60_000)
    document.addEventListener('visibilitychange', atualizar)
    return () => { clearInterval(intervalo); document.removeEventListener('visibilitychange', atualizar) }
  }, [])
  const dataIso = format(date, 'yyyy-MM-dd')
  const prazo = avaliarPrazoCotacaoPasseio({
    date: dataIso, time,
    tour: passeioId ? passeio : null,
    nowMs: agoraMs,
  })
  const minDate = new Date(`${prazo.minDateIso}T00:00:00`)
  const minTime = dataIso === prazo.minDateIso ? prazo.minTime : '00:00'
  const dateLabel = isToday(date) ? 'Hoje'
    : isSameDay(date, addDays(startOfDay(new Date()), 1)) ? 'Amanhã'
    : format(date, 'd MMM', { locale: ptBR })

  // Nunca permitir data anterior à antecedência/cutoff; se o horário mínimo
  // avança dentro do dia, o relógio escolhido acompanha automaticamente.
  useEffect(() => {
    if (dataIso < prazo.minDateIso) {
      setDate(minDate)
      return
    }
    if (dataIso === prazo.minDateIso && time < minTime) setTime(minTime)
  }, [dataIso, prazo.minDateIso, minTime, time]) // eslint-disable-line react-hooks/exhaustive-deps

  // Veículos CADASTRADOS na plataforma — o catálogo inteiro, não só o da
  // região: as regiões são municípios (Jijoca, Cruz…) e cada veículo fica
  // cadastrado num só, então quem estava em Cruz via a lista vazia (e o pedido
  // vai para todas as cooperativas de qualquer forma). Só ativos e liberados
  // para passeio; quem transporta gente vai para "Veículos" e o serviço
  // adicional (guia), para a seção dele — mesmo critério do resto do app.
  const { data: veiculosData, isLoading: catalogoLoading } = useQuery({
    queryKey:  ['vehicles', 'tour-custom', region?.id || null],
    // `cotar_em`: só o que alguma agência desta cidade tem.
    queryFn:   () => api.getVehicles({ is_active: 'true', ...(region?.id ? { cotar_em: region.id } : {}) }),
    staleTime: 5 * 60_000,
  })
  // Passeio escolhido: os veículos e serviços que fazem ELE. Montagem livre (ou
  // passeio sem lista própria): o catálogo, como sempre.
  const doPasseio = useMemo(
    () => (passeio?.id ? listaDaCotacao(passeio, semValor.lista, precificados || []) : null),
    [passeio, semValor.lista, precificados],
  )
  const veiculosLoading = catalogoLoading || (!!passeioId && (carregandoPasseio || !semValor.pronto || precificadosLoading))
  const catalogo = useMemo(
    () => (Array.isArray(veiculosData) ? veiculosData : (veiculosData?.data || []))
      .filter((v) => v.is_tour_allowed !== false && v.is_active !== false),
    [veiculosData],
  )
  const veiculos = useMemo(() => (doPasseio ? somenteTransporte(doPasseio) : umPorNome(somenteTransporte(catalogo))), [catalogo, doPasseio])
  // Serviço adicional (o guia): não leva gente, então fica fora da conta de
  // lugares e entra à parte — acompanha qualquer passeio.
  const servicos = useMemo(() => (doPasseio ? somenteServicos(doPasseio) : umPorNome(somenteServicos(catalogo))), [catalogo, doPasseio])

  // O que veio marcado de "Cotar", uma vez só, quando a lista chega.
  const marcou = useRef(false)
  useEffect(() => {
    if (marcou.current || veiculosLoading || !vindo?.marcados?.length) return
    marcou.current = true
    const de = (lista) => vindo.marcados.filter((m) => lista.some((v) => v.id === m.id))
    setQtdVeiculos(Object.fromEntries(de(veiculos).map((m) => [m.id, Number(m.qty) || 1])))
    setServicosOn(Object.fromEntries(de(servicos).map((m) => [m.id, true])))
  }, [veiculosLoading, veiculos, servicos, vindo])

  // O catálogo mudou e algum veículo/serviço escolhido saiu da lista → tira da escolha.
  useEffect(() => {
    const manter = (lista) => (m) => {
      const ids = new Set(lista.map((v) => v.id))
      const limpo = Object.fromEntries(Object.entries(m).filter(([id]) => ids.has(id)))
      return Object.keys(limpo).length === Object.keys(m).length ? m : limpo
    }
    setQtdVeiculos(manter(veiculos))
    setServicosOn(manter(servicos))
  }, [veiculos, servicos])
  const servicosEscolhidos = servicos.filter((s) => servicosOn[s.id])
  const alternarServico = (id) => setServicosOn((m) => {
    const { [id]: ligado, ...resto } = m
    return ligado ? resto : { ...resto, [id]: true }
  })

  // Escolha atual (na ordem do catálogo) e quantos lugares ela soma.
  const escolhidos     = veiculos.filter((v) => (qtdVeiculos[v.id] || 0) > 0).map((v) => ({ ...v, qty: qtdVeiculos[v.id] }))
  const totalVeiculos  = escolhidos.reduce((s, v) => s + v.qty, 0)
  const escolhas       = [...escolhidos, ...servicosEscolhidos.map((s) => ({ ...s, qty: 1 }))]
  const lugares        = escolhidos.reduce((s, v) => s + v.qty * (Number(v.seat_capacity) || 0), 0)
  const faltamLugares  = Math.max(0, people - lugares)
  const mudarQtd = (id, delta) => setQtdVeiculos((m) => {
    const n = Math.max(0, Math.min(20, (m[id] || 0) + delta))
    const { [id]: _antigo, ...resto } = m
    return n > 0 ? { ...resto, [id]: n } : resto
  })
  // Passeio selecionado: a rota vem do cadastro e, sem local de embarque definido
  // nele, o cliente informa de onde sai. Montagem livre: ponto de partida obrigatório.
  const veiculoEscolhido = escolhidos.length > 0
    || (!veiculosLoading && veiculos.length === 0 && vehicleText.trim().length >= 2)
  // Só o guia (sem transporte) também vale; o que não pode é pedir sem nada.
  const temItem   = veiculoEscolhido || servicosEscolhidos.length > 0
  const canSubmit = !!region?.id && temItem && prazo.ok
    && (!!token || contatoCompleto(contatoNome, contatoTel))
    && (passeioId ? !!roteiroFixo : origin.trim().length >= 2)

  // Setter funcional: nunca sobrescreve uma parada com um valor antigo.
  const setStop     = (id, patch) => setStops((arr) => arr.map((s) => (s.id === id ? { ...s, ...patch } : s)))
  const addStop     = () => setStops((arr) => [...arr, novaParada()])
  const removeStop  = (id) => setStops((arr) => (arr.length > 1 ? arr.filter((s) => s.id !== id) : [novaParada()]))

  function resetForm() {
    setOrigin(''); setOriginMeta(null); setStops([novaParada()])
    setQtdVeiculos({}); setVerVeiculos(false); setServicosOn({}); setVehicleText(''); setPeople(2); setNotes('')
    setSuccess(false); setError('')
    // "Montar outro passeio" começa do zero, sem o passeio da vitrine.
    if (passeioId) navigate('/passeio-personalizado', { replace: true })
  }

  async function handleSubmit() {
    // O prazo pode vencer entre a exibição e o clique; a API valida novamente.
    const regraAtual = avaliarPrazoCotacaoPasseio({
      date: format(date, 'yyyy-MM-dd'), time, tour: passeioId ? passeio : null,
    })
    if (!regraAtual.ok) {
      setAgoraMs(Date.now())
      setError(regraAtual.error)
      return
    }
    if (!canSubmit) return
    // Sem conta: nada de cadastro. Manda o código no WhatsApp informado; ao
    // confirmar, a pessoa já entra e o pedido sai na sequência (folha abaixo).
    if (!token) {
      setLoading(true); setError('')
      try {
        setEnvioCodigo(await pedirCodigo({ nome: contatoNome, telefone: contatoTel }))
      } catch (err) {
        setError(err.message || 'Não foi possível enviar o código no WhatsApp. Confira o número.')
      } finally { setLoading(false) }
      return
    }
    await enviarPedido()
  }

  // Uma cotação para cada parte. Se uma falhar, fica na folha só o que ainda falta.
  async function enviarPartes() {
    let faltam = partes
    const emQuantas = pedidoEm.current || partes.length
    pedidoEm.current = emQuantas
    setLoading(true); setError('')
    try {
      while (faltam.length) {
        await api.requestTourQuote(montarPedido(faltam[0].escolhas, faltam[0].people_count))
        faltam = faltam.slice(1)
        if (faltam.length) setPartes(faltam)
      }
      setPartes(null); pedidoEm.current = 0
      pedidoEnviado(emQuantas)
    } catch (err) {
      const motivo = err.message || 'Não foi possível enviar o pedido. Tente novamente.'
      setError(faltam.length < partes.length ? t('pedidoDividido.faltou', { motivo }) : motivo)
    } finally { setLoading(false) }
  }

  // O pedido com estas escolhas (veículos e serviços opcionais).
  function montarPedido(escolhas, pessoas) {
    const escolhidos = escolhas.filter((v) => v.is_transport !== false), servicosEscolhidos = escolhas.filter((v) => v.is_transport === false)
    const totalVeiculos = escolhidos.reduce((s, v) => s + v.qty, 0)
    // Veículos para a cooperativa: "2× Buggy + 1× Quadriciclo". O campo aceita
    // até 80 caracteres; se a lista não couber, vai um resumo curto nele e a
    // lista completa segue nas observações (nada se perde).
    const listaVeiculos = escolhidos.map((v) => `${v.qty}× ${v.name}`).join(' + ')
    const cabe = listaVeiculos.length <= 80
    const vehicleType = escolhidos.length
      ? (cabe ? listaVeiculos : `${totalVeiculos} veículos (ver observações)`)
      : (vehicleText.trim() || undefined)
    // Serviços (o guia) vão nas observações: o pedido não tem campo próprio, e
    // é ali que a cooperativa lê o que precisa entrar no valor.
    const observacoes = [
      // Alguns passeios antigos (como Pôr do Sol na Duna) têm descrição,
      // mas quote_stops/meeting_point ainda vazios. A descrição acompanha o
      // pedido sem virar paradas inventadas.
      roteiroFixo && passeio?.short_description?.trim()
        ? `Descrição do passeio: ${passeio.short_description.trim()}` : null,
      escolhidos.length && !cabe ? `Veículos: ${listaVeiculos}` : null,
      servicosEscolhidos.length
        ? `Serviços: ${servicosEscolhidos.map((s) => s.name).join(' + ')}${vehicleType ? '' : ' (sem transporte)'}` : null,
      notes.trim() || null,
    ].filter(Boolean).join(' · ').slice(0, 2000) || undefined
    return {
      region_id: region.id,
      // Sob cotação na vitrine: usa o roteiro do cadastro, sem pedir que o
      // turista preencha novamente. Montagem livre preserva o editor antigo.
      ...(roteiroFixo || {
        origin_place_name: origin.trim(),
        origin_latitude: originMeta?.lat ?? undefined,
        origin_longitude: originMeta?.lon ?? undefined,
        stops: stops.filter((s) => s.name.trim()).map((s) => ({
          name: s.name.trim(), lat: null, lng: null,
          ...(s.stopId ? { stop_id: s.stopId } : {}),
          ...(s.outro ? { outro: true } : {}),
        })),
      }),
      vehicle_type:  vehicleType,
      services:      servicosEscolhidos.map((s) => s.name),
      service_date:  format(date, 'yyyy-MM-dd'),
      service_time:  time,
      people_count:  pessoas,
      special_notes: observacoes,
      // Etiqueta do passeio da vitrine (sob cotação), quando veio de um.
      ...(passeio?.id ? { tour_id: passeio.id } : {}),
      // O servidor confere se alguma agência faz o passeio com eles.
      ...(doPasseio ? { vehicles: [...escolhidos.map((v) => ({ vehicle_id: v.id, qty: v.qty })), ...servicosEscolhidos.map((s) => ({ vehicle_id: s.id, qty: 1 }))] } : {}),
    }
  }

  // O que foi pedido: sai do carrinho e abre "aguardando a Turiva".
  function pedidoEnviado(emQuantas = 1) {
    if (vindo?.carrinho && vindo.carrinho === passeio?.id) tirarDoCarrinho(passeio.id)
    setSuccess({
      titulo:   passeio?.name || 'Passeio personalizado',
      roteiro:  roteiroFixo ? (passeio?.short_description?.trim() || '') : [origin.trim(), ...stops.map((x) => x.name.trim()).filter(Boolean)].join(' → '),
      quando:   `${format(date, "EEE, dd/MM", { locale: ptBR })} às ${time}`,
      pessoas:  people,
      partes:   emQuantas,
      veiculos: montarPedido(escolhas, people).vehicle_type || '',
      servicos: servicosEscolhidos.map((x) => x.name),
    })
  }

  async function enviarPedido() {
    setLoading(true); setError('')
    try {
      await api.requestTourQuote(montarPedido(escolhas, people))
      pedidoEnviado()
    } catch (err) {
      const divisao = divisaoDoErro(err), emPartes = divisao && partesDaCotacao(divisao, escolhas, people)
      if (emPartes) { pedidoEm.current = 0; setPartes(emPartes); return }
      setError(err.message || 'Não foi possível enviar o pedido. Tente novamente.')
    } finally {
      setLoading(false)
    }
  }

  // Ninguém responde cotação nesta cidade: segue para os serviços com preço.
  if (!aceitaCotacao()) return <Navigate to="/passeios" replace />
  // Passeio com valor e nenhum veículo sob cotação: reserva na hora, na página dele.
  if (comValor && semValor.pronto && !semValor.lista.length && !success) return <Navigate to={`/passeios/${passeio.id}`} replace />

  return (
    <div className="min-h-full pb-28 bg-gray-50 lg:bg-transparent">
      {/* Header */}
      <header className="fundo-cheio bg-white px-4 pt-5 pb-3 sticky top-0 lg:top-[57px] z-40 shadow-[0_1px_0_rgba(0,0,0,0.06)]">
        <div className="relative flex items-center justify-center min-h-[32px] lg:max-w-6xl lg:mx-auto lg:px-6">
          <button onClick={() => navigate(-1)}
            className="absolute left-0 w-8 h-8 rounded-full bg-gray-50 flex items-center justify-center active:scale-95 transition-transform"
            aria-label="Voltar">
            <ChevronLeft size={20} className="text-gray-700" />
          </button>
          <h1 className="font-giro font-semibold text-[20px] text-gray-900 tracking-wide">{comValor ? 'Pedir cotação' : 'Montar meu passeio'}</h1>
        </div>
      </header>

      {/* PC: formulário à esquerda e "Como funciona" fixo à direita. No celular, coluna única como sempre. */}
      <div className="lg:max-w-6xl lg:mx-auto lg:px-6 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6 lg:items-start">
      <div className="px-4 pt-4 space-y-3 lg:px-0 min-w-0">
        {success ? (
          <PedidoEnviado resumo={success} telefone={user?.phone}
            onVer={() => navigate('/minhas-reservas')} onOutro={resetForm} />
        ) : (
          <>
            {/* Passeio escolhido na vitrine: a etiqueta que acompanha o pedido. */}
            {passeio?.id && (
              <section className="t2026-quote-tag bg-white rounded-2xl border border-brand/25 p-3 flex items-center gap-3">
                {passeio.cover_image_url
                  ? <img src={passeio.cover_image_url} alt="" className="w-14 h-14 rounded-xl object-cover shrink-0 bg-gray-100" />
                  : <span className="w-14 h-14 rounded-xl bg-brand/10 flex items-center justify-center shrink-0"><Sparkles size={20} className="text-brand" /></span>}
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-brand">Passeio escolhido · sob cotação</p>
                  <p className="text-[14px] font-extrabold text-gray-900 leading-snug">{passeio.name}</p>
                  <p className="text-[11px] text-gray-500 leading-snug mt-0.5">
                    {passeio.short_description?.trim() || (loja ? 'Roteiro definido.' : 'Roteiro definido. Você recebe o valor pelo WhatsApp.')}
                  </p>
                </div>
              </section>
            )}

            <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 flex items-start gap-3">
              <Zap size={14} className="text-amber-500 shrink-0 mt-0.5" />
              <p className="text-[12px] text-amber-700 leading-relaxed">
                {comValor ? `Escolha os detalhes. ${loja ? loja.nome : 'A Turiva'} envia o valor e você decide se aceita.` : loja ? `Monte seu roteiro. ${loja.nome} envia o valor e você decide se aceita.` : roteiroFixo || pedePartida
                  ? 'Escolha os detalhes do passeio. A Turiva envia a proposta pelo WhatsApp oficial, sem compromisso.'
                  : passeioId
                    ? (carregandoPasseio ? 'Carregando o passeio selecionado…' : 'Confira se o passeio está disponível para cotação.')
                    : 'Monte seu roteiro. A Turiva envia a proposta pelo WhatsApp oficial e você decide se aceita.'}
              </p>
            </div>

            {passeioId && erroPasseio && (
              <p role="alert" className="text-[12px] text-red-500 bg-red-50 rounded-xl px-4 py-2.5">
                Não foi possível carregar o passeio. Volte e selecione novamente.
              </p>
            )}

            {/* Montagem livre: só aqui o cliente precisa escolher partida e paradas. */}
            {!passeioId && (
              <section className="bg-white rounded-2xl border border-gray-100 relative overflow-visible">
              <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide px-4 pt-3 pb-2">Roteiro</p>
              <div className="px-4 pb-4 space-y-3">
                <div>
                  <label className="text-[10px] text-gray-400 font-semibold uppercase tracking-wide">Ponto de partida</label>
                  <div className="mt-1">
                    <PlaceInput value={origin} onChange={setOrigin} onPick={setOriginMeta}
                      placeholder="Onde o passeio começa?" dotClass="bg-brand"
                      sugestoes={{ tipo: 'proximos', ...proximos }} />
                  </div>
                </div>

                {stops.map((s, i) => (
                  <div key={s.id}>
                    {/* div, NÃO <label>: um label sem `for` rotula o primeiro
                        controle dentro dele — tocar em "Parada N" acionava o
                        botão remover e apagava a parada. */}
                    <div className="text-[10px] text-gray-400 font-semibold uppercase tracking-wide flex items-center justify-between">
                      <span>Parada {i + 1}</span>
                      {(stops.length > 1 || s.name) && (
                        <button type="button" onClick={() => removeStop(s.id)}
                          aria-label={`Remover parada ${i + 1}`}
                          className="text-red-400 flex items-center gap-0.5 normal-case tracking-normal font-medium">
                          <X size={11} /> remover
                        </button>
                      )}
                    </div>
                    <div className="mt-1">
                      <SeletorDeParada
                        valor={s}
                        rotulo={`Parada ${i + 1}`}
                        opcoes={opcoesParadas}
                        carregando={paradasLoading}
                        usadas={new Set(stops.filter((o) => o.id !== s.id && o.name && !o.outro).map((o) => normalizarLugar(o.name)))}
                        onChange={(patch) => setStop(s.id, patch)} />
                    </div>
                  </div>
                ))}

                <button type="button" onClick={addStop}
                  className="w-full flex items-center justify-center gap-1.5 text-[13px] font-semibold text-brand border border-dashed border-brand/40 rounded-xl py-2.5 active:scale-95 transition-transform">
                  <Plus size={14} /> Adicionar parada
                </button>
              </div>
              </section>
            )}

            {/* Local de embarque do cadastro; com vários, o cliente escolhe; sem nenhum, diz de onde sai. */}
            <PontoDeEmbarque embarque={embarqueUnico(passeio)} />
            {variosLocais && (
              <EscolherEmbarque opcoes={embarquesDe(passeio)} valor={origin} className="rounded-2xl border border-gray-100 bg-white p-4"
                onChange={(e) => { setOrigin(e.nome); setOriginMeta(e.lat != null ? { lat: e.lat, lon: e.lon } : null) }} />
            )}
            {pedePartida && (
              <section className="bg-white rounded-2xl border border-gray-100 relative overflow-visible">
                <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide px-4 pt-3 pb-2">Onde buscamos você?</p>
                <div className="px-4 pb-4">
                  <PlaceInput value={origin} onChange={setOrigin} onPick={setOriginMeta}
                    placeholder="Nome da pousada ou endereço" dotClass="bg-brand"
                    sugestoes={{ tipo: 'proximos', ...proximos }} />
                </div>
              </section>
            )}

            {/* Veículos — catálogo da plataforma, com quantidade */}
            <section className="bg-white rounded-2xl border border-gray-100">
              <div className="flex items-baseline justify-between px-4 pt-3 pb-2">
                <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide">Veículos desejados</p>
                {escolhidos.length > 0
                  ? <button type="button" onClick={() => setQtdVeiculos({})} className="text-[11px] font-semibold text-red-400">limpar</button>
                  : <span className="text-[10px] font-semibold text-brand">{servicosEscolhidos.length ? 'opcional' : 'veículo ou serviço'}</span>}
              </div>
              <div className="px-4 pb-4 space-y-2.5">
                {veiculosLoading ? (
                  <div className="flex items-center gap-2 text-[12px] text-gray-400 py-2">
                    <Loader2 size={13} className="animate-spin" /> Carregando veículos…
                  </div>
                ) : veiculos.length > 0 ? (
                  verVeiculos ? (
                    // Aberto: um veículo por linha, com quantidade. Não fecha a
                    // cada toque (dá para montar "2 buggies + 1 quadriciclo");
                    // fecha em "Concluir".
                    <>
                      <div className="space-y-2">
                        {veiculos.map((v) => (
                          <VeiculoLinha key={v.id} v={v} qty={qtdVeiculos[v.id] || 0}
                            nota={comValor && !v.sob_cotacao ? 'Já tem valor: dá para reservar na hora' : null}
                            onMais={() => mudarQtd(v.id, 1)} onMenos={() => mudarQtd(v.id, -1)} />
                        ))}
                      </div>
                      <button type="button" onClick={() => setVerVeiculos(false)} aria-expanded
                        className={`w-full flex items-center justify-center gap-1 rounded-xl py-2.5 text-[13px] font-bold transition-transform active:scale-[0.98] ${
                          escolhidos.length ? 'bg-brand text-white' : 'text-gray-500'
                        }`}>
                        {escolhidos.length
                          ? <><Check size={15} /> Concluir · {totalVeiculos} {totalVeiculos === 1 ? 'veículo' : 'veículos'}</>
                          : <>Ver menos <ChevronUp size={14} /></>}
                      </button>
                    </>
                  ) : (
                    // Recolhido (padrão): o resumo da escolha, se houver, e o "Ver tudo".
                    <>
                      {escolhidos.length > 0 && (
                        <button type="button" onClick={() => setVerVeiculos(true)}
                          className="w-full text-left rounded-xl border border-brand bg-brand/5 p-2 space-y-1.5 active:scale-[0.99] transition-transform">
                          {escolhidos.map((v) => (
                            <span key={v.id} className="flex items-center gap-2.5">
                              <FotoVeiculo v={v} className="w-8 h-8 rounded-lg" icone={14} />
                              <span className="flex-1 min-w-0 text-[13px] font-bold text-brand truncate">{v.qty}× {v.name}</span>
                            </span>
                          ))}
                        </button>
                      )}
                      <button type="button" onClick={() => setVerVeiculos(true)} aria-expanded={false}
                        className="w-full flex items-center gap-2.5 border border-gray-200 rounded-xl px-3 py-2 active:scale-[0.98] transition-transform">
                        <span className="flex -space-x-2 shrink-0" aria-hidden>
                          {veiculos.slice(0, 4).map((v) => (
                            <FotoVeiculo key={v.id} v={v} className="w-7 h-7 rounded-full ring-2 ring-white" icone={12} />
                          ))}
                        </span>
                        <span className="flex-1 min-w-0 text-left">
                          <span className="block text-[13px] font-semibold text-gray-800 leading-tight truncate">
                            {escolhidos.length ? 'Alterar veículos' : 'Escolher veículos'}
                          </span>
                          <span className="block text-[11px] font-bold text-brand leading-tight mt-0.5">
                            Ver tudo ({veiculos.length})
                          </span>
                        </span>
                        <ChevronDown size={16} className="text-brand shrink-0" />
                      </button>
                    </>
                  )
                ) : (
                  // Catálogo sem veículo de passeio cadastrado: o cliente descreve.
                  <input value={vehicleText} onChange={(e) => setVehicleText(e.target.value)} maxLength={80}
                    placeholder="Descreva o veículo (ex.: buggy, 4x4)"
                    className="w-full text-[13px] text-gray-700 bg-gray-50 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-1 focus:ring-brand/30 placeholder-gray-400" />
                )}

                {!temItem && !veiculosLoading && (
                  <p className="text-[11px] text-amber-700 bg-amber-50 rounded-lg px-3 py-2">
                    {servicos.length
                      ? 'Escolha ao menos um veículo ou um serviço adicional (ex.: só o guia).'
                      : 'Selecione ao menos um veículo para pedir a cotação.'}
                  </p>
                )}
                {!veiculoEscolhido && servicosEscolhidos.length > 0 && (
                  <p className="text-[11px] text-sky-700 bg-sky-50 rounded-lg px-3 py-2">
                    Pedido sem transporte: a cotação será só de {servicosEscolhidos.map((s) => s.name.toLowerCase()).join(' e ')}.
                  </p>
                )}
                {/* Lugares da escolha × pessoas do grupo */}
                {escolhidos.length > 0 && lugares > 0 && (faltamLugares === 0 ? (
                  <p className="text-[11px] text-emerald-700 bg-emerald-50 rounded-lg px-3 py-2 flex items-center gap-1.5">
                    <Check size={12} className="shrink-0" /> {lugares} lugares para {people} {people === 1 ? 'pessoa' : 'pessoas'}
                  </p>
                ) : (
                  <p className="text-[11px] text-amber-700 bg-amber-50 rounded-lg px-3 py-2 leading-relaxed">
                    {faltamLugares === 1 ? 'Falta 1 lugar' : `Faltam ${faltamLugares} lugares`} para {people} pessoas — adicione mais um veículo, ou a cooperativa ajusta no valor.
                  </p>
                ))}
              </div>
            </section>

            {/* Serviços adicionais (o guia): não é veículo — não conta lugar e
                vale para qualquer roteiro. Liga/desliga; a linha toda é o botão. */}
            {servicos.length > 0 && (
              <section className="bg-white rounded-2xl border border-gray-100">
                <div className="flex items-baseline justify-between px-4 pt-3 pb-2">
                  <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide">Serviços adicionais</p>
                  <span className="text-[10px] text-gray-400">{veiculoEscolhido ? 'opcional' : 'pode pedir só o serviço'}</span>
                </div>
                <div className="px-4 pb-4 space-y-2">
                  {servicos.map((s) => {
                    const on = !!servicosOn[s.id]
                    return (
                      <button key={s.id} type="button" onClick={() => alternarServico(s.id)} aria-pressed={on}
                        className={`w-full flex items-center gap-2.5 p-2 rounded-xl border text-left transition-all active:scale-[0.99] ${
                          on ? 'border-brand bg-brand/5' : 'border-gray-200 bg-white'
                        }`}>
                        <FotoVeiculo v={s} Icone={UserRound} />
                        <span className="min-w-0 flex-1">
                          <span className={`block text-[13px] font-bold leading-tight truncate ${on ? 'text-brand' : 'text-gray-900'}`}>{s.name}</span>
                          <span className="block text-[11px] text-gray-400 leading-snug mt-0.5 line-clamp-2">
                            {s.description?.trim() || 'Acompanha o grupo durante o passeio'}
                          </span>
                        </span>
                        <span className={`shrink-0 inline-flex items-center gap-1 text-[11.5px] font-bold px-3 py-1.5 rounded-lg ${
                          on ? 'bg-brand text-white' : 'border border-brand text-brand'
                        }`}>
                          {on ? <Check size={12} /> : <Plus size={12} />}
                          {on ? 'Incluído' : 'Adicionar'}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </section>
            )}

            {/* Data & Horário */}
            <section className="bg-white rounded-2xl border border-gray-100">
              <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide px-4 pt-3 pb-2">Data e horário</p>
              <div className="flex gap-2 px-4 pb-4">
                <button type="button" onClick={() => setShowDate(true)}
                  className="flex-1 flex items-center gap-2 bg-gray-50 rounded-xl px-3 py-2.5 active:scale-95 transition-transform">
                  <Calendar size={13} className="text-brand" />
                  <div className="text-left">
                    <p className="text-[9px] text-gray-400 leading-none">Data</p>
                    <p className="text-[12px] font-semibold text-gray-800 mt-0.5">{dateLabel}</p>
                  </div>
                </button>
                <button type="button" onClick={() => timeRef.current?.showPicker?.() || timeRef.current?.focus()}
                  className="flex-1 flex items-center gap-2 bg-gray-50 rounded-xl px-3 py-2.5 active:scale-95 transition-transform relative">
                  <Clock size={13} className="text-brand" />
                  <div className="text-left flex-1">
                    <p className="text-[9px] text-gray-400 leading-none">Horário</p>
                    <p className="text-[12px] font-semibold text-gray-800 mt-0.5">{time || 'Selecionar'}</p>
                  </div>
                  <input ref={timeRef} type="time" value={time} min={minTime}
                    onChange={(e) => setTime(e.target.value)}
                    className="absolute inset-0 opacity-0 w-full cursor-pointer" />
                </button>
              </div>
              <p className="text-[11px] text-gray-500 px-4 pb-3 leading-relaxed">
                Antecedência mínima: {prazo.hours} hora(s). Solicitações para o mesmo dia até {prazo.cutoff} (Fortaleza).
              </p>
              {!prazo.ok && (
                <p role="alert" className="text-[11px] text-amber-700 bg-amber-50 rounded-lg px-3 py-2 mx-4 mb-3">
                  {prazo.error}
                </p>
              )}
            </section>

            {/* Pessoas */}
            <section className="bg-white rounded-2xl border border-gray-100">
              <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide px-4 pt-3 pb-2">Pessoas</p>
              <div className="flex items-center justify-between px-4 pb-4">
                <div className="flex items-center gap-2">
                  <Users size={16} className="text-brand" />
                  <p className="text-[13px] font-bold text-gray-900">{people} {people === 1 ? 'pessoa' : 'pessoas'}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setPeople((p) => Math.max(1, p - 1))}
                    className="w-8 h-8 rounded-full border border-gray-200 flex items-center justify-center active:scale-95 transition-transform">
                    <Minus size={12} className="text-gray-600" />
                  </button>
                  <span className="text-[15px] font-bold text-gray-900 w-5 text-center tabular-nums">{people}</span>
                  <button type="button" onClick={() => setPeople((p) => Math.min(50, p + 1))}
                    className="w-8 h-8 rounded-full bg-brand flex items-center justify-center active:scale-95 transition-transform">
                    <Plus size={12} className="text-white" />
                  </button>
                </div>
              </div>
            </section>

            {/* Observações */}
            <section className="bg-white rounded-2xl border border-gray-100">
              <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide px-4 pt-3 pb-2">Observações</p>
              <div className="px-4 pb-4">
                <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)}
                  placeholder="Conte detalhes do passeio: pontos de interesse, paradas para fotos, almoço…"
                  className="w-full text-[13px] text-gray-700 bg-gray-50 rounded-xl px-3 py-2.5 resize-none focus:outline-none focus:ring-1 focus:ring-brand/30 placeholder-gray-400" />
              </div>
            </section>

            <CodigoIndicacao />

            {/* Contato — só para quem ainda não entrou. Sem cadastro: o número
                é confirmado por código e vira a "conta" da pessoa. */}
            {!token && (
              <section className="bg-white rounded-2xl border border-gray-100">
                <div className="flex items-baseline justify-between px-4 pt-3 pb-2">
                  <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide">Seu contato</p>
                  <span className="text-[10px] font-semibold text-[#1DA851]">sem cadastro</span>
                </div>
                <div className="px-4 pb-4 space-y-3">
                  <CamposContato compacto nome={contatoNome} telefone={contatoTel}
                    onNome={(v) => { setError(''); setContatoNome(v) }} onTelefone={(v) => { setError(''); setContatoTel(v) }} />
                  <AvisoWhatsApp />
                </div>
              </section>
            )}

            {error && (
              <p className="text-[12px] text-red-500 bg-red-50 rounded-xl px-4 py-2.5">{error}</p>
            )}

            <div className="flex items-start gap-2 px-1">
              <Info size={13} className="text-blue-400 shrink-0 mt-0.5" />
              <p className="text-[11px] text-gray-400 leading-relaxed">
                {loja ? `${loja.nome} responde com o valor em Reservas. Você só paga se aceitar.` : 'Após enviar, a Turiva te chama no WhatsApp oficial com a proposta. Você só paga se aceitar.'}
              </p>
            </div>

            {/* Ação no FIM do formulário (não fixa): uma barra presa embaixo
                ficava atrás do menu inferior e disputava espaço com os botões
                flutuantes ("Código", carrinho). O pb-28 da página garante que
                ela role acima deles. */}
            <div className="pt-1 space-y-1.5">
              <button type="button" onClick={handleSubmit} disabled={loading || !canSubmit}
                className={`w-full flex items-center justify-center gap-2 font-bold py-3.5 rounded-2xl text-[15px] transition-all ${
                  canSubmit ? 'bg-brand text-white active:scale-[0.98] shadow-md shadow-brand/20' : 'bg-gray-200 text-gray-400 cursor-not-allowed'
                }`}>
                {loading ? <Loader2 size={18} className="animate-spin" /> : <Send size={16} />}
                {loading ? 'Enviando…' : token ? 'Pedir cotação do passeio' : 'Receber código e pedir cotação'}
              </button>
              {!canSubmit && !loading && (
                <p className="text-[11px] text-gray-400 text-center">
                  {!region?.id ? (loja ? 'Carregando a região…' : 'Selecione uma região no topo do app.')
                    : !temItem ? 'Selecione um veículo ou um serviço adicional para continuar.'
                    : !token && !contatoCompleto(contatoNome, contatoTel) ? 'Informe seu nome e WhatsApp para receber a cotação.'
                    : !prazo.ok ? prazo.error
                    : pedePartida && !roteiroFixo ? 'Informe onde buscamos você para pedir a cotação.'
                    : variosLocais && !roteiroFixo ? 'Escolha o local de embarque para pedir a cotação.'
                    : passeioId && !roteiroFixo ? 'Aguarde o carregamento do passeio para pedir a cotação.'
                    : 'Informe o ponto de partida para pedir a cotação.'}
                </p>
              )}
            </div>
          </>
        )}

        {showDate && (
          <DateSheet value={date} onChange={setDate} onClose={() => setShowDate(false)}
            minDate={minDate} seasons={[]} highSeasonMonths={new Set()} />
        )}

        {/* Código do WhatsApp: confirmou → já entra e o pedido sai em seguida. */}
        {partes && !success && (
          <PedidoDividido grupos={[{ nome: passeio?.name, partes }]} cotacao enviando={loading} erro={error}
            onConfirmar={enviarPartes} onMudar={() => { setPartes(null); setError('') }} />
        )}
        {envioCodigo && !success && createPortal(
          <div className="fixed inset-0 z-[130] flex items-end sm:items-center justify-center bg-black/40" role="dialog" aria-modal="true" aria-label="Confirmar WhatsApp">
            <div className="w-full sm:max-w-sm bg-white rounded-t-3xl sm:rounded-3xl px-6 pt-5 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] relative">
              <button type="button" onClick={() => setEnvioCodigo(null)} aria-label="Fechar"
                className="absolute right-4 top-4 w-8 h-8 rounded-full bg-gray-50 flex items-center justify-center"><X size={16} className="text-gray-500" /></button>
              <CodigoWhatsApp envio={envioCodigo} nome={contatoNome} telefone={contatoTel}
                textoBotao="Confirmar e pedir cotação"
                onTrocarNumero={() => setEnvioCodigo(null)}
                onEntrou={async () => { setEnvioCodigo(null); await enviarPedido() }} />
            </div>
          </div>,
          document.body,
        )}
      </div>
      {!success && <ComoFuncionaPC />}
      </div>
    </div>
  )
}

// Só no PC: explica o pedido sob cotação ao lado do formulário (ocupa o
// espaço que sobrava e dá confiança para pedir).
function ComoFuncionaPC() {
  const loja = useLoja()
  const passos = [
    ['Monte o roteiro', 'Ponto de partida, paradas, veículo e data.'],
    loja ? [`${loja.nome} envia o valor`, 'A resposta aparece em Reservas.'] : ['A Turiva te chama no WhatsApp', 'Do número oficial, com o valor do passeio.'],
    ['Você decide', 'Só paga se a proposta servir para você.'],
  ]
  return (
    <aside className="hidden lg:block sticky top-[140px] mt-4 space-y-3">
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
        <p className="text-[11px] font-bold uppercase tracking-wide text-brand">Como funciona</p>
        <ol className="mt-3 space-y-3.5">
          {passos.map(([t, d], i) => (
            <li key={t} className="flex gap-3">
              <span className="w-7 h-7 rounded-full bg-brand/10 text-brand text-[13px] font-extrabold flex items-center justify-center shrink-0">{i + 1}</span>
              <div>
                <p className="text-[14px] font-bold text-gray-900 leading-snug">{t}</p>
                <p className="text-[12px] text-gray-500 leading-snug mt-0.5">{d}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
      <a href={loja?.zap('Olá! Quero ajuda para montar um passeio.') || waSupportLink('Olá! Quero ajuda para montar um passeio.')} target="_blank" rel="noreferrer"
        className="flex items-center gap-3 bg-white rounded-2xl border border-gray-100 shadow-sm p-4 hover:border-[#25D366]/50 transition-colors">
        <span className="w-10 h-10 rounded-xl bg-[#25D366]/10 flex items-center justify-center shrink-0"><Send size={17} className="text-[#128C7E]" /></span>
        <span className="min-w-0">
          <span className="block text-[13px] font-bold text-gray-900">Prefere falar com a gente?</span>
          <span className="block text-[12px] text-gray-500">Chame {loja ? loja.nome : 'a Turiva'} no WhatsApp</span>
        </span>
      </a>
      <p className="flex items-center gap-1.5 text-[12px] text-gray-500 px-1"><CheckCircle2 size={14} className="text-emerald-500" /> Sem cadastro e sem compromisso.</p>
    </aside>
  )
}

// ── Tela de "aguardando a Turiva" ───────────────────────────────────────────
// A negociação segue no WhatsApp OFICIAL da Turiva (lib/support.js).
// O pedido saiu; o próximo passo acontece no WhatsApp. Mostra o que foi pedido,
// em que etapa está e o que vem depois — sem deixar a pessoa olhando um vazio.
function mascararTelefone(tel) {
  const d = String(tel || '').replace(/\D/g, '')
  if (d.length < 10) return ''
  const local = d.startsWith('55') ? d.slice(2) : d
  return `(${local.slice(0, 2)}) •••••-${local.slice(-4)}`
}

export function PedidoEnviado({ resumo, telefone, onVer, onOutro, outro = 'Montar outro passeio' }) {
  const loja = useLoja(), partes = !loja && resumo.partes > 1 ? resumo.partes : 0 // agências diferentes, uma cotação para cada
  // Entra no lugar do formulário, na mesma tela: sem subir, quem tocou no botão
  // lá embaixo não via o "Pedido enviado!".
  useEffect(() => { window.scrollTo(0, 0) }, [])
  const tel = mascararTelefone(telefone)
  const numeroOficial = `(${TURIVA_WHATSAPP.slice(2, 4)}) ${TURIVA_WHATSAPP.slice(4, 9)}-${TURIVA_WHATSAPP.slice(9)}`
  const etapas = loja ? [
    { t: 'Pedido recebido', d: `Já está com ${loja.nome}. Só ela recebeu.`, estado: 'feito' },
    { t: `${loja.nome} envia o valor`, d: 'A resposta aparece em Reservas.', estado: 'agora' },
    { t: 'Você aceita e paga', d: 'Só se o valor servir para você.', estado: 'depois' },
    { t: 'Tudo confirmado', d: 'Os detalhes ficam em Reservas.', estado: 'depois' },
  ] : [
    { t: 'Pedido recebido', d: 'Já está com a equipe Turiva.', estado: 'feito' },
    { t: 'A Turiva te chama no WhatsApp', d: tel ? `Do nosso número oficial para o seu ${tel}, com o valor ${partes ? 'de cada parte' : 'do passeio'}.` : `Do nosso número oficial, com o valor ${partes ? 'de cada parte' : 'do passeio'}.`, estado: 'agora' },
    { t: partes ? 'Você aceita e paga cada parte' : 'Você aceita e paga', d: 'Só se a proposta servir para você.', estado: 'depois' },
    { t: 'Passeio confirmado', d: 'Tudo fica em "Minhas reservas".', estado: 'depois' },
  ]
  return (
    <div className="pt-2 pb-4 space-y-3">
      <div className="rounded-3xl bg-gradient-to-br from-emerald-500 to-emerald-600 text-white px-5 py-6 text-center shadow-md shadow-emerald-600/20">
        <div className="w-14 h-14 rounded-2xl bg-white/20 flex items-center justify-center mx-auto mb-3">
          <CheckCircle2 size={30} className="text-white" />
        </div>
        <p className="text-[20px] font-extrabold leading-tight">{partes ? `${partes} pedidos enviados!` : 'Pedido enviado!'}</p>
        <p className="text-[13px] text-white/90 mt-1.5 leading-relaxed">{loja ? `${loja.nome} vai conferir e enviar o valor.` : partes ? 'Cada agência envia o valor da sua parte, e a Turiva te chama no WhatsApp oficial.' : 'Agora é com a Turiva: vamos te chamar no nosso WhatsApp oficial com o valor.'}</p>
      </div>

      <section className="bg-white rounded-2xl border border-gray-100 px-4 py-3.5">
        <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide mb-2">Seu pedido</p>
        <p className="text-[15px] font-bold text-gray-900 leading-snug">{resumo.titulo}</p>
        {resumo.roteiro && <p className="text-[12px] text-gray-500 mt-0.5 leading-relaxed line-clamp-2">{resumo.roteiro}</p>}
        <div className="flex flex-wrap gap-1.5 mt-3">
          <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-gray-700 bg-gray-50 rounded-full px-2.5 py-1"><Calendar size={12} className="text-brand" /> {resumo.quando}</span>
          <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-gray-700 bg-gray-50 rounded-full px-2.5 py-1"><Users size={12} className="text-brand" /> {resumo.pessoas} {resumo.pessoas === 1 ? 'pessoa' : 'pessoas'}</span>
          {resumo.veiculos && (
            <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-gray-700 bg-gray-50 rounded-full px-2.5 py-1"><Car size={12} className="text-brand" /> {resumo.veiculos}</span>
          )}
          {resumo.servicos.map((it) => (
            <span key={it} className="inline-flex items-center gap-1 text-[12px] font-semibold text-gray-700 bg-gray-50 rounded-full px-2.5 py-1"><UserRound size={12} className="text-brand" /> {it}</span>
          ))}
        </div>
      </section>

      <section className="bg-white rounded-2xl border border-gray-100 px-4 py-3.5">
        <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wide mb-3">O que acontece agora</p>
        <ol className="space-y-0">
          {etapas.map((e, i) => (
            <li key={e.t} className="flex gap-3">
              <div className="flex flex-col items-center">
                <span className={`relative w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                  e.estado === 'feito' ? 'bg-emerald-500 text-white' : e.estado === 'agora' ? 'bg-brand text-white' : 'bg-gray-100 text-gray-400'}`}>
                  {e.estado === 'feito' ? <Check size={13} /> : i + 1}
                  {e.estado === 'agora' && <span className="absolute inset-0 rounded-full bg-brand/40 animate-ping motion-reduce:hidden" />}
                </span>
                {i < etapas.length - 1 && <span className={`w-0.5 flex-1 min-h-[18px] my-1 ${e.estado === 'feito' ? 'bg-emerald-300' : 'bg-gray-100'}`} />}
              </div>
              <div className="pb-3 min-w-0">
                <p className={`text-[14px] font-bold leading-tight ${e.estado === 'depois' ? 'text-gray-400' : 'text-gray-900'}`}>
                  {e.t}{e.estado === 'agora' && <span className="ml-1.5 align-middle text-[10px] font-bold text-brand bg-brand/10 rounded-full px-2 py-0.5">aguardando</span>}
                </p>
                <p className={`text-[12px] mt-0.5 leading-relaxed ${e.estado === 'depois' ? 'text-gray-400' : 'text-gray-500'}`}>{e.d}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {loja ? <a href={loja.zap(`Olá, ${loja.nome}! Acabei de pedir na sua loja: ${resumo.titulo} — ${resumo.quando}, ${resumo.pessoas} ${resumo.pessoas === 1 ? 'pessoa' : 'pessoas'}.`)}
        target="_blank" rel="noopener noreferrer" className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#1DA851] text-[14px] font-bold text-white">Falar com {loja.nome} no WhatsApp</a>
      : <div className="rounded-2xl bg-[#25D366]/[0.08] border border-[#25D366]/20 px-4 py-3.5">
        <p className="text-[11px] font-bold text-[#1A8F47] uppercase tracking-wide">WhatsApp oficial da Turiva</p>
        <p className="text-[18px] font-extrabold text-gray-900 mt-0.5 tracking-wide">{numeroOficial}</p>
        <p className="text-[12px] text-gray-600 leading-relaxed mt-1">
          Salve este número: a proposta chega por ele. Desconfie de valores enviados por outro número.
        </p>
        <a href={waSupportLink(`Olá, Turiva! Acabei de pedir uma cotação: ${resumo.titulo} — ${resumo.quando}, ${resumo.pessoas} ${resumo.pessoas === 1 ? 'pessoa' : 'pessoas'}.`)}
          target="_blank" rel="noopener noreferrer"
          className="mt-3 w-full flex items-center justify-center gap-2 bg-[#1DA851] text-white font-bold rounded-xl py-2.5 text-[14px] active:scale-[0.98] transition-transform">
          💬 Falar com a Turiva agora
        </a>
        <p className="text-[11px] text-gray-500 mt-2 text-center">Para voltar aqui depois, entre com o seu WhatsApp — sem senha.</p>
      </div>}

      <button onClick={onVer}
        className="w-full bg-brand text-white font-bold rounded-2xl py-3.5 text-[15px] active:scale-[0.98] transition-transform shadow-md shadow-brand/20">
        Ver minhas cotações
      </button>
      <button onClick={onOutro} className="w-full text-[13px] font-semibold text-gray-500 py-2">
        {outro}
      </button>
    </div>
  )
}
