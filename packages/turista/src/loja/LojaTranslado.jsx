import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { addDays, format, isSameDay, isToday, startOfDay } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { ArrowRight, Calendar, ChevronLeft, Clock, Loader2, Minus, Plus, Send, X } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import { useRegion } from '../contexts/RegionContext'
import { HORAS_PADRAO_TRANSFER, primeiroReservavel } from '../lib/antecedencia'
import { useLocaisProximos } from '../lib/locaisProximos'
import DateSheet from '../components/DateSheet'
import { AvisoWhatsApp, CamposContato, CodigoWhatsApp, contatoCompleto, pedirCodigo } from '../components/EntrarComWhatsApp'
import { PlaceInput, shortPlace } from '../pages/Transfers'
import { PedidoEnviado, VeiculoLinha, umPorNome } from '../pages/PasseioPersonalizado'
import { Opcao } from '../components/OpcoesCotacaoTranslado'
import { somenteServicos, somenteTransporte } from '../lib/transporte'
import { useLoja } from './LojaContext'

const cartao = 'rounded-2xl border border-gray-100 bg-white p-4'
const rotulo = 'text-[13px] font-semibold text-gray-700'

// Translado pedido na loja: vai só para a agência, que responde com o valor.
export default function LojaTranslado() {
  const navigate = useNavigate()
  const { nome, trabalhaCom, loja } = useLoja()
  const { token, user } = useAuth()
  const { region } = useRegion()
  const proximos = useLocaisProximos()
  const [de, setDe] = useState(''), [deLugar, setDeLugar] = useState(null)
  const [para, setPara] = useState(''), [paraLugar, setParaLugar] = useState(null)
  const primeiro = useMemo(() => primeiroReservavel(HORAS_PADRAO_TRANSFER), [])
  const [dia, setDia] = useState(() => startOfDay(primeiro))
  const [hora, setHora] = useState('')
  const [pessoas, setPessoas] = useState(2)
  const [notas, setNotas] = useState('')
  const [qtd, setQtd] = useState({}) // id do veículo → quantidade
  const [extras, setExtras] = useState([]) // ids dos serviços opcionais
  const [verTodos, setVerTodos] = useState(false)
  const [contato, setContato] = useState({ nome: '', tel: '' })
  const [voltar, setVoltar] = useState(false)
  const [diaVolta, setDiaVolta] = useState(null)
  const [horaVolta, setHoraVolta] = useState('')
  const [idaFeita, setIdaFeita] = useState(false) // a ida entrou e a volta falhou
  const [calendario, setCalendario] = useState(null) // 'ida' | 'volta'
  const [codigo, setCodigo] = useState(null)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')
  const [feito, setFeito] = useState(null)
  useEffect(() => { window.scrollTo(0, 0) }, [feito])

  // Atalhos: os trechos que a Turiva já cadastrou, sem preço (quem dá é a agência).
  const { data } = useQuery({ queryKey: ['transfer-routes'], queryFn: () => api.getTransferRoutes(), staleTime: 300_000 })
  const trechos = useMemo(() => {
    const vistos = new Set()
    return (Array.isArray(data?.routes) ? data.routes : Array.isArray(data) ? data : []).filter(r => {
      const k = r.origin_name + '|' + r.destination_name
      return r.origin_name && r.destination_name && !vistos.has(k) && vistos.add(k)
    }).slice(0, 8)
  }, [data])

  const catalogo = useQuery({ queryKey: ['vehicles', 'tour-custom'], queryFn: () => api.getVehicles({ is_active: 'true' }), staleTime: 300_000 })
  const [veiculos, servicos] = useMemo(() => {
    const itens = (Array.isArray(catalogo.data) ? catalogo.data : catalogo.data?.data || []).filter(v => v.is_active !== false && trabalhaCom(v))
    return [umPorNome(somenteTransporte(itens).filter(v => v.is_transfer_allowed === true && v.modal === 'terrestre')), umPorNome(somenteServicos(itens).filter(v => v.is_transfer_allowed !== false))]
  }, [catalogo.data, loja.veiculos]) // eslint-disable-line react-hooks/exhaustive-deps
  const escolhidos = veiculos.filter(v => qtd[v.id] > 0)
  const lugares = escolhidos.reduce((t, v) => t + (Number(v.seat_capacity) || 0) * qtd[v.id], 0)
  const nomesVeiculos = escolhidos.map(v => `${qtd[v.id]}× ${String(v.name).replace(/\s+/g, ' ').trim()}`).join(', ')
  const servicosEscolhidos = servicos.filter(s => extras.includes(s.id)), nomesServicos = servicosEscolhidos.map(s => String(s.name).replace(/\s+/g, ' ').trim())
  // Todo pedido leva um veículo ou um serviço opcional. Só passa sem quando a
  // agência não tem nada para escolher no catálogo.
  const faltaItem = !escolhidos.length && !servicosEscolhidos.length && veiculos.length + servicos.length > 0
  const mudar = (id, n) => setQtd(q => ({ ...q, [id]: Math.min(20, Math.max(0, (q[id] || 0) + n)) }))

  const momento = (d, h) => { const [hh, m] = (h || '00:00').split(':').map(Number); const x = new Date(d); x.setHours(hh, m, 0, 0); return x }
  const cedo = !!hora && momento(dia, hora) < primeiro
  const volta = voltar && diaVolta && diaVolta >= dia ? diaVolta : dia
  const falta = catalogo.isPending ? 'Carregando os veículos…' : catalogo.isError ? 'Não foi possível carregar os veículos.' : de.trim().length < 2 ? 'Informe de onde você sai.' : para.trim().length < 2 ? 'Informe para onde você vai.' : !hora ? 'Escolha o horário.'
    : cedo ? `Peça com ${HORAS_PADRAO_TRANSFER} horas de antecedência.` : faltaItem ? 'Escolha um veículo ou um serviço opcional.' : voltar && !horaVolta ? 'Escolha o horário da volta.'
    : voltar && momento(volta, horaVolta) <= momento(dia, hora) ? 'A volta precisa ser depois da ida.' : !region?.id ? 'Carregando a região…' : !token && !contatoCompleto(contato.nome, contato.tel) ? 'Informe seu nome e WhatsApp.' : ''
  const diaTexto = (d) => isToday(d) ? 'Hoje' : isSameDay(d, addDays(startOfDay(new Date()), 1)) ? 'Amanhã' : format(d, 'EEEEEE, d MMM', { locale: ptBR })
  const porExtenso = (d, h) => `${format(d, 'EEEEEE, dd/MM', { locale: ptBR })} às ${h}`

  async function enviar() {
    setEnviando(true); setErro('')
    try {
      const lado = (tipo, texto, lugar) => ({ [tipo + '_place_name']: texto.trim(), [tipo + '_place_id']: lugar?.place_id || undefined, [tipo + '_latitude']: lugar?.lat ?? undefined, [tipo + '_longitude']: lugar?.lon ?? undefined, [tipo + '_address_text']: lugar?.address || undefined })
      const trecho = (o, d, data, h, aviso) => api.requestQuote({ region_id: region.id, ...o, ...d, service_date: format(data, 'yyyy-MM-dd'), service_time: h, people_count: pessoas, luggage_count: 0,
        special_notes: [nomesVeiculos && 'Veículos desejados: ' + nomesVeiculos, nomesServicos.length > 0 && 'Serviços adicionais: ' + nomesServicos.join(', '), notas.trim(), aviso].filter(Boolean).join('\n') || undefined })
      // Ida e volta são dois pedidos: a agência dá um valor para cada trecho.
      if (!idaFeita) await trecho(lado('origin', de, deLugar), lado('destination', para, paraLugar), dia, hora, voltar && `Também pediu a volta: ${porExtenso(volta, horaVolta)}.`)
      if (voltar) {
        setIdaFeita(true)
        try { await trecho(lado('origin', para, paraLugar), lado('destination', de, deLugar), volta, horaVolta, `Volta do translado de ${porExtenso(dia, hora)}.`) }
        catch (e) { throw new Error(`A ida já foi pedida. A volta não foi enviada: ${e.message || 'tente de novo.'}`) }
      }
      setFeito({ titulo: voltar ? 'Translado, ida e volta' : 'Translado', roteiro: `${de.trim()} → ${para.trim()}`, quando: porExtenso(dia, hora) + (voltar ? ` · volta ${porExtenso(volta, horaVolta)}` : ''), pessoas, veiculos: nomesVeiculos, servicos: nomesServicos })
    } catch (e) { setErro(e.message || 'Não foi possível enviar o pedido. Tente de novo.') }
    finally { setEnviando(false) }
  }
  async function pedir() {
    if (falta || enviando) return
    if (token) return enviar()
    setEnviando(true); setErro('')
    try { setCodigo(await pedirCodigo({ nome: contato.nome, telefone: contato.tel })) }
    catch (e) { setErro(e.message || 'Não foi possível enviar o código no WhatsApp. Confira o número.') }
    finally { setEnviando(false) }
  }
  const outro = () => { setFeito(null); setDe(''); setDeLugar(null); setPara(''); setParaLugar(null); setHora(''); setNotas(''); setVoltar(false); setDiaVolta(null); setHoraVolta(''); setIdaFeita(false); setQtd({}); setExtras([]); setVerTodos(false) }

  const dataHora = (qual, d, h, setH) => <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0"><p className={rotulo + ' mb-1.5'}>{qual === 'volta' ? 'Data da volta' : 'Data'}</p><button type="button" onClick={() => setCalendario(qual)} className="flex h-12 w-full items-center gap-2 rounded-xl bg-gray-50 px-3 text-[15px] text-gray-900"><Calendar size={16} className="shrink-0 text-brand" aria-hidden="true"/><span className="truncate">{diaTexto(d)}</span></button></div>
          <label className="min-w-0"><span className={rotulo + ' mb-1.5 block'}>{qual === 'volta' ? 'Horário da volta' : 'Horário'}</span><span className="flex h-12 items-center gap-2 rounded-xl bg-gray-50 px-3"><Clock size={16} className="shrink-0 text-brand" aria-hidden="true"/><input type="time" value={h} onChange={e => setH(e.target.value)} className="h-full w-full min-w-0 appearance-none bg-transparent text-[15px] text-gray-900 outline-none"/></span></label>
        </div>

  return <main className="mx-auto max-w-2xl px-4 pb-10 pt-4">
    <div className="mb-4 flex items-center gap-2"><button type="button" onClick={() => navigate('/')} aria-label="Voltar para a loja" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-gray-800 shadow-sm"><ChevronLeft size={22}/></button>
      <h1 className="text-[21px] font-extrabold text-gray-900">Pedir translado</h1></div>
    {feito ? <PedidoEnviado resumo={feito} telefone={user?.phone} onVer={() => navigate('/minhas-reservas')} onOutro={outro} outro="Pedir outro translado"/> : <div className="space-y-3">
      <p className="text-[14px] text-gray-600">Diga de onde e para onde. {nome} envia o valor e você decide se aceita.</p>
      <fieldset disabled={idaFeita} className="min-w-0 space-y-3 disabled:opacity-60">
      {trechos.length > 0 && <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{trechos.map(r => {
        const on = de === r.origin_name && para === r.destination_name
        return <button key={r.id} type="button" aria-pressed={on} onClick={() => { setDe(r.origin_name); setDeLugar(null); setPara(r.destination_name); setParaLugar(null) }}
          className={'flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-semibold ' + (on ? 'border-brand bg-brand/10 text-brand' : 'border-gray-200 bg-white text-gray-700')}>{shortPlace(r.origin_name)}<ArrowRight size={13} aria-hidden="true"/>{shortPlace(r.destination_name)}</button> })}</div>}
      <section className={cartao + ' space-y-3'}>
        <div><p className={rotulo + ' mb-1.5'}>De onde</p><PlaceInput value={de} onChange={setDe} onPick={setDeLugar} placeholder="Aeroporto, pousada, endereço" dotClass="bg-brand" sugestoes={{ tipo: 'proximos', ...proximos }}/></div>
        <div><p className={rotulo + ' mb-1.5'}>Para onde</p><PlaceInput value={para} onChange={setPara} onPick={setParaLugar} placeholder="Vila, pousada, endereço" dotClass="bg-gray-800" sugestoes={{ tipo: 'proximos', ...proximos }}/></div>
      </section>
      <section className={cartao}>
        {dataHora('ida', dia, hora, setHora)}
        <div className="mt-4 flex items-center justify-between"><span className={rotulo}>Pessoas</span><div className="flex items-center gap-3">
          <button type="button" disabled={pessoas <= 1} onClick={() => setPessoas(n => n - 1)} aria-label="Menos uma pessoa" className="grid h-10 w-10 place-items-center rounded-full border border-gray-200 disabled:opacity-40"><Minus size={16}/></button>
          <output aria-live="polite" className="w-6 text-center text-[17px] font-bold tabular-nums">{pessoas}</output>
          <button type="button" disabled={pessoas >= 50} onClick={() => setPessoas(n => n + 1)} aria-label="Mais uma pessoa" className="grid h-10 w-10 place-items-center rounded-full border border-gray-200 disabled:opacity-40"><Plus size={16}/></button></div></div>
      </section>
      {veiculos.length > 0 && <section className={cartao} aria-label="Veículos">
        <div className="mb-2.5 flex items-baseline gap-2"><h2 className="flex-1 text-[15px] font-bold text-gray-900">Escolha o veículo</h2><span className="text-[12px] font-semibold text-brand">{servicos.length ? 'veículo ou serviço' : 'obrigatório'}</span></div>
        <div className="space-y-2">{(verTodos ? veiculos : veiculos.filter((v, i) => i < 4 || qtd[v.id] > 0)).map(v => <VeiculoLinha key={v.id} v={v} qty={qtd[v.id] || 0} onMais={() => mudar(v.id, 1)} onMenos={() => mudar(v.id, -1)}/>)}</div>
        {veiculos.length > 4 && <button type="button" onClick={() => setVerTodos(t => !t)} className="mt-2 h-11 w-full rounded-xl bg-gray-50 text-[13px] font-semibold text-gray-700">{verTodos ? 'Ver menos' : `Ver todos (${veiculos.length})`}</button>}
        <p role="status" className={'mt-2 text-[12.5px] ' + (lugares > 0 && lugares < pessoas ? 'font-semibold text-amber-700' : 'text-gray-500')}>{!escolhidos.length ? 'Dá para escolher mais de um.' : lugares >= pessoas ? `Cabem até ${lugares} pessoas.` : `Cabem ${lugares} de ${pessoas} pessoas. Aumente a quantidade ou escolha outro.`}</p>
      </section>}
      {servicos.length > 0 && <section className={cartao} aria-label="Serviços opcionais">
        <div className="mb-2.5 flex items-baseline gap-2"><h2 className="flex-1 text-[15px] font-bold text-gray-900">Serviços opcionais</h2><span className="text-[12px] text-gray-500">{escolhidos.length ? 'se quiser' : 'ou escolha só o serviço'}</span></div>
        <div className="space-y-2">{servicos.map(s => <Opcao key={s.id} item={s} extra ligado={extras.includes(s.id)} onClick={() => setExtras(x => x.includes(s.id) ? x.filter(i => i !== s.id) : [...x, s.id])}/>)}</div>
      </section>}
      {catalogo.isError && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">Não foi possível carregar os veículos. <button type="button" onClick={() => catalogo.refetch()} className="underline">Tentar de novo</button></p>}
      </fieldset>
      <section className={cartao}>
        <button type="button" role="switch" aria-checked={voltar} disabled={idaFeita} onClick={() => setVoltar(v => !v)} className="flex min-h-[44px] w-full items-center gap-3 text-left disabled:opacity-60">
          <span className="min-w-0 flex-1"><span className="block text-[15px] font-bold text-gray-900">Quero a volta também</span><span className="block text-[12.5px] text-gray-500">{nome} envia um valor para cada trecho.</span></span>
          <span aria-hidden="true" className={'relative h-7 w-12 shrink-0 rounded-full transition-colors ' + (voltar ? 'bg-brand' : 'bg-gray-300')}><span className={'absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-[left] ' + (voltar ? 'left-6' : 'left-1')}/></span></button>
        {voltar && <div className="mt-3 border-t border-gray-100 pt-3">{dataHora('volta', volta, horaVolta, setHoraVolta)}</div>}
      </section>
      <label className={cartao + ' block'}><span className={rotulo}>Observações (opcional)</span>
        <textarea rows={2} maxLength={1000} value={notas} onChange={e => setNotas(e.target.value)} placeholder="Número do voo, malas, criança…" className="mt-1.5 w-full resize-none rounded-xl bg-gray-50 px-3 py-2.5 text-[15px] text-gray-900 outline-none focus:ring-2 focus:ring-brand/20"/></label>
      {!token && <section className={cartao + ' space-y-3'}><h2 className="text-[15px] font-bold text-gray-900">Seu contato</h2>
        <CamposContato compacto nome={contato.nome} telefone={contato.tel} onNome={v => setContato(c => ({ ...c, nome: v }))} onTelefone={v => setContato(c => ({ ...c, tel: v }))}/><AvisoWhatsApp/></section>}
      {erro && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{erro}</p>}
      <button type="button" onClick={pedir} disabled={!!falta || enviando} className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-brand text-[15px] font-bold text-white disabled:bg-gray-200 disabled:text-gray-500">
        {enviando ? <Loader2 size={18} className="animate-spin" aria-hidden="true"/> : <Send size={16} aria-hidden="true"/>}{enviando ? 'Enviando…' : idaFeita ? 'Pedir só a volta' : token ? (voltar ? 'Pedir valor da ida e volta' : 'Pedir valor do translado') : 'Receber código e pedir'}</button>
      <p className="text-center text-[12.5px] text-gray-500">{falta || 'Você só paga se aceitar o valor.'}</p>
    </div>}
    {calendario && <DateSheet value={calendario === 'volta' ? volta : dia} onChange={calendario === 'volta' ? setDiaVolta : setDia} onClose={() => setCalendario(null)} minDate={calendario === 'volta' ? dia : startOfDay(primeiro)} seasons={[]} highSeasonMonths={new Set()}/>}
    {codigo && !feito && createPortal(<div className="fixed inset-0 z-[130] flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-modal="true" aria-label="Confirmar WhatsApp">
      <div className="relative w-full rounded-t-3xl bg-white px-6 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] pt-5 sm:max-w-sm sm:rounded-3xl">
        <button type="button" onClick={() => setCodigo(null)} aria-label="Fechar" className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full bg-gray-50"><X size={16}/></button>
        <CodigoWhatsApp envio={codigo} nome={contato.nome} telefone={contato.tel} textoBotao="Confirmar e pedir" onTrocarNumero={() => setCodigo(null)} onEntrou={async () => { setCodigo(null); await enviar() }}/>
      </div></div>, document.body)}
  </main>
}
