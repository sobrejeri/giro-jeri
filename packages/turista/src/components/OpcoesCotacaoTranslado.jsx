import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Calendar, Car, Plus, Check } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import DateSheet from './DateSheet'
import { conferirCotacaoIdaVolta, prepararCotacaoIdaVolta } from '../lib/cotacaoIdaVolta'
import { api } from '../lib/api'
import { somenteTransporte, somenteServicos, veiculosParaTransladoPersonalizado } from '../lib/transporte'
import { lojaAberta } from '../lib/lojaAberta'
import { ehSobCotacao } from '../lib/sobCotacao'
import { useVeiculosSobCotacao } from '../lib/veiculosSobCotacao'
import { divisaoDoErro, partesDaCotacao } from '../lib/pedidoDividido'
import PedidoDividido from './PedidoDividido'

const lista = (r) => Array.isArray(r) ? r : Array.isArray(r?.data) ? r.data : []
const frotaValida = (r) => somenteTransporte(lista(r)).filter(v => v.is_active !== false && v.is_transfer_allowed !== false)
const nomeLimpo = (item) => String(item.name || '').replace(/\s+/g, ' ').trim()

export function useOpcoesCotacaoTranslado(rota, regionId, dataIda, horaIda, ativo) {
  const [escolha, setEscolha] = useState({ veiculos: [], extras: [] })
  const [pedidoExtra, setPedidoExtra] = useState('')
  const [idaVolta, setIdaVolta] = useState(false)
  const [dataVolta, setDataVolta] = useState('')
  const [horaVolta, setHoraVolta] = useState('')
  useEffect(() => {
    if (dataVolta && dataIda && dataVolta < dataIda) {
      setDataVolta('')
      setHoraVolta('')
    }
  }, [dataIda, dataVolta])
  const voltaValida = !idaVolta || (!!dataVolta && !!horaVolta && !!dataIda && !!horaIda
    && `${dataVolta}T${horaVolta}` > `${dataIda}T${horaIda}`)
  const chavesGrupo = useRef(new Map())
  const montarPedido = (ida) => prepararCotacaoIdaVolta(ida, rota && idaVolta ? { data: dataVolta, hora: horaVolta } : null, chavesGrupo.current)
  const resetar = useCallback(() => {
    chavesGrupo.current.clear()
    setEscolha({ veiculos: [], extras: [] })
    setPedidoExtra('')
    setIdaVolta(false)
    setDataVolta('')
    setHoraVolta('')
  }, [])
  // Veio de "Cotar": o veículo já chega marcado.
  const marcar = useCallback((ids) => setEscolha({ veiculos: ids, extras: [] }), [])
  // Rota com valor: aqui só porque o veículo escolhido não tem preço nela.
  const comValor = !!rota && !ehSobCotacao(rota)
  const loja = lojaAberta()
  const semValor = useVeiculosSobCotacao('transfer', rota?.id, regionId, ativo)
  const frota = useQuery({
    queryKey: ['transfer-quote-fleet', rota?.id, regionId, loja?.id || null],
    queryFn: async () => {
      if (regionId) {
        const locais = frotaValida(await api.getRouteVehicles(rota.id, { region_id: regionId }))
        if (locais.length) return locais
      }
      // A região selecionada no app é a de navegação, não a do trecho.
      // Reconsulta só a frota da mesma rota, com os filtros de modal e de
      // translado da API, quando aquela região não tem opções cadastradas.
      return frotaValida(await api.getRouteVehicles(rota.id))
    },
    enabled: ativo && !!rota?.id,
  })
  const adicionais = useQuery({
    queryKey: ['transfer-quote-catalog', loja?.id || null, regionId || null],
    // `cotar_em`: só o que alguma agência desta cidade tem.
    queryFn: () => api.getVehicles({ is_active: 'true', ...(regionId ? { cotar_em: regionId } : {}) }),
    enabled: ativo,
  })
  const daFrota = frota.data || []
  const cotaveis = somenteTransporte(semValor.lista)
  const veiculos = rota ? (!cotaveis.length ? daFrota
    : comValor ? [...cotaveis, ...daFrota.filter(v => !cotaveis.some(c => c.id === v.id)).map(v => ({ ...v, temValor: true }))] : cotaveis)
    : veiculosParaTransladoPersonalizado(lista(adicionais.data), !!loja)
  const extras = somenteServicos(lista(adicionais.data)).filter(v => v.is_active !== false && v.is_transfer_allowed !== false)
  const alternar = (grupo, id) => setEscolha(prev => ({
    ...prev, [grupo]: prev[grupo].includes(id) ? prev[grupo].filter(item => item !== id) : [...prev[grupo], id],
  }))
  const veiculosEscolhidos = veiculos.filter(v => escolha.veiculos.includes(v.id))
  const extrasEscolhidos = extras.filter(v => escolha.extras.includes(v.id))
  const escolhas = [...veiculosEscolhidos, ...extrasEscolhidos]
  // `parte`: só estas escolhas, quando o pedido é dividido entre agências.
  const especificar = (notas, parte = escolhas) => {
    const daParte = (lista) => lista.filter(v => parte.some(p => p.id === v.id)).map(nomeLimpo)
    return [
      daParte(veiculosEscolhidos).length ? 'Veículos desejados: ' + daParte(veiculosEscolhidos).join(', ') : '',
      daParte(extrasEscolhidos).length ? 'Serviços adicionais: ' + daParte(extrasEscolhidos).join(', ') : '',
      rota && idaVolta && voltaValida
        ? `Ida e volta (mesmos passageiros, veículos e adicionais). Volta: ${rota.destination_name} → ${rota.origin_name}, ${dataVolta.split('-').reverse().join('/')} às ${horaVolta} (Fortaleza).`
        : '',
      pedidoExtra.trim() ? 'Serviço opcional solicitado (sujeito a confirmação): ' + pedidoExtra.trim() : '',
      notas.trim(),
    ].filter(Boolean).join('\n') || undefined
  }
  // Todo pedido leva um veículo ou um serviço opcional. Só passa sem quando o
  // catálogo não tem nada para escolher.
  const faltaItem = !rota && !(veiculosEscolhidos.length || extrasEscolhidos.length)
    && (adicionais.isPending || adicionais.isError || veiculos.length + extras.length > 0)
  // O botão parado diz o que falta, em vez de só ficar cinza.
  const pendencia = faltaItem ? 'Escolha um veículo ou serviço'
    : rota && !veiculosEscolhidos.length ? 'Escolha o veículo'
      : rota && !voltaValida ? 'Escolha data e horário da volta' : null
  return {
    pendencia, faltaItem, marcar, veiculosEscolhidos,
    // O servidor confere se alguma agência faz a rota com eles.
    pedidos: (parte = escolhas) => (rota && cotaveis.length ? veiculosEscolhidos.filter(v => parte.some(p => p.id === v.id)).map(v => ({ vehicle_id: v.id, qty: 1 })) : undefined),
    escolhas,
    // Ida e volta no mesmo pedido: rota sob cotação ou, na loja da agência, qualquer uma.
    aceitaVolta: !!rota && (!comValor || !!lojaAberta()),
    veiculos, extras, escolha, alternar, especificar, pedidoExtra, setPedidoExtra,
    resetar, montarPedido, rota, dataIda, horaIda, idaVolta, setIdaVolta, dataVolta, setDataVolta, horaVolta, setHoraVolta, voltaValida,
    podeCotar: rota ? (veiculosEscolhidos.length > 0 && !frota.isError && voltaValida) : !faltaItem,
    carregando: rota ? frota.isPending || !semValor.pronto : adicionais.isPending,
    falhou: rota ? frota.isError : adicionais.isError,
    refazer: rota ? frota.refetch : adicionais.refetch,
  }
}

/**
 * Envia a cotação. Quando nenhuma agência tem tudo, devolve a folha com as partes; ao
 * confirmar, vai uma cotação para cada. `montar(escolhas, pessoas)`: o corpo do pedido.
 */
export function useEnvioDaCotacao({ opcoes, pessoas, montar, aoEnviar }) {
  const { t } = useTranslation()
  const [partes, setPartes] = useState(null)
  const quantos = useRef(0) // em quantos pedidos saiu, mesmo que um falhe no meio
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')
  const limpar = useCallback(() => setErro(''), [])
  const mandar = async (parte, quantas) => {
    const pedido = opcoes.montarPedido(montar(parte, quantas))
    conferirCotacaoIdaVolta(pedido, await api.requestQuote(pedido))
    return pedido
  }
  async function enviar() {
    setEnviando(true); setErro('')
    try {
      aoEnviar(await mandar(opcoes.escolhas, pessoas))
    } catch (err) {
      const divisao = divisaoDoErro(err), emPartes = divisao && partesDaCotacao(divisao, opcoes.escolhas, pessoas)
      if (emPartes) { quantos.current = emPartes.length; setPartes(emPartes) }
      else setErro(err.message || t('transfersPg.quoteError'))
    } finally { setEnviando(false) }
  }
  // Se uma parte falhar, fica na folha só o que ainda falta.
  async function confirmar() {
    let faltam = partes, pedido = null
    setEnviando(true); setErro('')
    try {
      while (faltam.length) {
        pedido = await mandar(faltam[0].escolhas, faltam[0].people_count)
        faltam = faltam.slice(1)
        if (faltam.length) setPartes(faltam)
      }
      setPartes(null)
      aoEnviar(pedido, quantos.current)
    } catch (err) {
      const motivo = err.message || t('transfersPg.quoteError')
      setErro(faltam.length < partes.length ? t('pedidoDividido.faltou', { motivo }) : motivo)
    } finally { setEnviando(false) }
  }
  const folha = partes && (
    <PedidoDividido grupos={[{ partes }]} cotacao enviando={enviando} erro={erro} onConfirmar={confirmar} onMudar={() => { setPartes(null); setErro('') }} />
  )
  return { enviar, enviando, erro: partes ? '' : erro, limpar, folha }
}

function Opcao({ item, ligado, onClick, extra = false }) {
  return (
    <button type="button" aria-pressed={ligado} onClick={onClick}
      className={`flex min-h-11 w-full items-center gap-3 rounded-xl border p-2.5 text-left ${ligado ? 'border-brand bg-brand/5' : 'border-gray-200 bg-white'}`}>
      {item.image_url
        ? <img src={item.image_url} alt="" className="h-10 w-10 shrink-0 rounded-lg bg-gray-50 object-contain" />
        : <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand"><Car size={19} /></span>}
      <span className="min-w-0 flex-1 text-sm font-bold text-gray-900">{item.name}
        {item.temValor && <span className="block text-xs font-normal text-gray-500">Já tem valor: dá para reservar na hora</span>}
      </span>
      <span className="flex shrink-0 items-center gap-1 text-xs font-bold text-brand">
        {ligado ? <Check size={16} /> : <Plus size={16} />}
        {extra ? (ligado ? 'Incluído' : 'Adicionar') : (ligado ? 'Selecionado' : 'Selecionar')}
      </span>
    </button>
  )
}

export default function OpcoesCotacaoTranslado({ opcoes }) {
  return (
    <>
      <section aria-label="Veículos desejados" className="space-y-2 rounded-2xl border border-gray-100 bg-white p-4">
        <div className="flex justify-between gap-2"><h2 className="text-xs font-bold uppercase text-gray-500">Veículos desejados</h2><span className="text-xs font-semibold text-brand">{opcoes.rota ? 'obrigatório' : 'veículo ou serviço'}</span></div>
        {opcoes.carregando ? <p className="text-sm text-gray-600">Carregando veículos da rota…</p>
          : opcoes.falhou ? <p className="text-sm text-gray-600">Não foi possível carregar os veículos. <button type="button" className="font-bold text-brand" onClick={() => opcoes.refazer()}>Tentar de novo</button></p>
          : opcoes.veiculos.length ? (
            <details className="rounded-xl border border-gray-200 px-3 py-2">
              <summary className="min-h-9 cursor-pointer py-2 text-sm font-bold text-gray-800">{opcoes.veiculosEscolhidos.length ? opcoes.veiculosEscolhidos.map(nomeLimpo).join(', ') : 'Escolher veículos'} <span className="text-brand">{opcoes.veiculosEscolhidos.length ? '· Ver todos ' : ''}({opcoes.veiculos.length})</span></summary>
              <div className="space-y-2 pb-1">
                {opcoes.veiculos.map(v => <Opcao key={v.id} item={v} ligado={opcoes.escolha.veiculos.includes(v.id)} onClick={() => opcoes.alternar('veiculos', v.id)} />)}
              </div>
            </details>
          ) : <p className="text-sm text-gray-600">{opcoes.rota ? 'Nenhum veículo está disponível para esta rota.' : 'Nenhum veículo está disponível para seleção. Você ainda pode solicitar a cotação.'}</p>}
      </section>
      <section aria-label="Serviços adicionais" className="space-y-2 rounded-2xl border border-gray-100 bg-white p-4">
          <div className="flex justify-between gap-2"><h2 className="text-xs font-bold uppercase text-gray-500">Serviços adicionais</h2><span className="text-xs text-gray-500">opcional</span></div>
        {opcoes.extras.map(item => <Opcao key={item.id} item={item} extra ligado={opcoes.escolha.extras.includes(item.id)} onClick={() => opcoes.alternar('extras', item.id)} />)}
        <label className="block text-sm font-semibold text-gray-800">Pedir um serviço adicional
          <input type="text" maxLength={120} value={opcoes.pedidoExtra} onChange={e => opcoes.setPedidoExtra(e.target.value)}
            placeholder="Ex.: cadeirinha ou serviço especial" className="mt-1 block min-h-11 w-full rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm" />
        </label>
        <p className="text-xs text-gray-600">Incluído no pedido de cotação, sujeito a confirmação.</p>
      </section>
    </>
  )
}

export function VoltaCotacaoTranslado({ opcoes }) {
  const [calendarioVoltaAberto, setCalendarioVoltaAberto] = useState(false)
  const minDataVolta = opcoes.dataIda ? parseISO(opcoes.dataIda) : undefined
  return (
    <>
      {opcoes.aceitaVolta && <section aria-label="Ida ou ida e volta" className="space-y-2 rounded-2xl border border-gray-100 bg-white p-4">
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-bold text-gray-900">
          <input type="checkbox" checked={opcoes.idaVolta} onChange={e => opcoes.setIdaVolta(e.target.checked)} className="h-5 w-5 accent-orange-600" />
          Incluir volta
        </label>
        {opcoes.idaVolta && (
          <div className="space-y-2">
            <p className="text-xs text-gray-600">Dois trechos no mesmo pedido. Cada trecho terá seu próprio status.</p>
            <p className="text-sm font-bold text-gray-800">{opcoes.rota.destination_name} → {opcoes.rota.origin_name}</p>
            <div className="grid min-w-0 grid-cols-2 gap-2">
              <div className="min-w-0 text-xs font-semibold text-gray-600">Data da volta
                <button type="button" aria-label="Escolher data da volta" disabled={!minDataVolta} onClick={() => setCalendarioVoltaAberto(true)}
                  className="mt-1 flex min-h-11 w-full min-w-0 items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm disabled:opacity-50">
                  <Calendar size={14} className="shrink-0 text-brand" />
                  {opcoes.dataVolta ? format(parseISO(opcoes.dataVolta), 'dd/MM/yyyy') : 'Selecionar'}
                </button>
              </div>
              <label className="min-w-0 text-xs font-semibold text-gray-600">Horário da volta
                <input type="time" value={opcoes.horaVolta} min={opcoes.dataVolta && opcoes.dataVolta === opcoes.dataIda ? opcoes.horaIda : undefined} onChange={e => opcoes.setHoraVolta(e.target.value)} className="mt-1 block min-h-11 w-full min-w-0 rounded-xl border border-gray-200 bg-gray-50 px-2 text-sm" />
              </label>
            </div>
            <p className="text-xs text-gray-600">Mesmos passageiros, veículos desejados e adicionais. A cotação inclui os dois trechos.</p>
            {!opcoes.voltaValida && <p className="text-xs text-amber-800">Escolha data e horário da volta posteriores à ida.</p>}
          </div>
        )}
      </section>}
      {opcoes.rota && opcoes.idaVolta && calendarioVoltaAberto && minDataVolta && (
        <DateSheet minDate={minDataVolta} value={opcoes.dataVolta ? parseISO(opcoes.dataVolta) : undefined}
          onClose={() => setCalendarioVoltaAberto(false)}
          onChange={dia => {
            const iso = format(dia, 'yyyy-MM-dd')
            if (iso >= opcoes.dataIda) opcoes.setDataVolta(iso)
          }} />
      )}
    </>
  )
}
