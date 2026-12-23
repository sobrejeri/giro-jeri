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
import { PedidoEnviado } from '../pages/PasseioPersonalizado'
import { useLoja } from './LojaContext'

const cartao = 'rounded-2xl border border-gray-100 bg-white p-4'
const rotulo = 'text-[13px] font-semibold text-gray-700'

// Translado pedido na loja: vai só para a agência, que responde com o valor.
export default function LojaTranslado() {
  const navigate = useNavigate()
  const { nome } = useLoja()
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
  const [contato, setContato] = useState({ nome: '', tel: '' })
  const [calendario, setCalendario] = useState(false)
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

  const quando = (() => { const [h, m] = (hora || '00:00').split(':').map(Number); const d = new Date(dia); d.setHours(h, m, 0, 0); return d })()
  const cedo = !!hora && quando < primeiro
  const falta = de.trim().length < 2 ? 'Informe de onde você sai.' : para.trim().length < 2 ? 'Informe para onde você vai.' : !hora ? 'Escolha o horário.'
    : cedo ? `Peça com ${HORAS_PADRAO_TRANSFER} horas de antecedência.` : !region?.id ? 'Carregando a região…' : !token && !contatoCompleto(contato.nome, contato.tel) ? 'Informe seu nome e WhatsApp.' : ''
  const diaTexto = isToday(dia) ? 'Hoje' : isSameDay(dia, addDays(startOfDay(new Date()), 1)) ? 'Amanhã' : format(dia, 'EEE, d MMM', { locale: ptBR })

  async function enviar() {
    setEnviando(true); setErro('')
    try {
      await api.requestQuote({
        region_id: region.id,
        origin_place_name: de.trim(), origin_place_id: deLugar?.place_id || undefined, origin_latitude: deLugar?.lat ?? undefined, origin_longitude: deLugar?.lon ?? undefined, origin_address_text: deLugar?.address || undefined,
        destination_place_name: para.trim(), destination_place_id: paraLugar?.place_id || undefined, destination_latitude: paraLugar?.lat ?? undefined, destination_longitude: paraLugar?.lon ?? undefined, destination_address_text: paraLugar?.address || undefined,
        service_date: format(dia, 'yyyy-MM-dd'), service_time: hora, people_count: pessoas, luggage_count: 0, special_notes: notas.trim() || undefined,
      })
      setFeito({ titulo: 'Translado', roteiro: `${de.trim()} → ${para.trim()}`, quando: `${format(dia, 'EEE, dd/MM', { locale: ptBR })} às ${hora}`, pessoas, veiculos: '', servicos: [] })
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
  const outro = () => { setFeito(null); setDe(''); setDeLugar(null); setPara(''); setParaLugar(null); setHora(''); setNotas('') }

  return <main className="mx-auto max-w-2xl px-4 pb-10 pt-4">
    <div className="mb-4 flex items-center gap-2"><button type="button" onClick={() => navigate('/')} aria-label="Voltar para a loja" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-gray-800 shadow-sm"><ChevronLeft size={22}/></button>
      <h1 className="text-[21px] font-extrabold text-gray-900">Pedir translado</h1></div>
    {feito ? <PedidoEnviado resumo={feito} telefone={user?.phone} onVer={() => navigate('/minhas-reservas')} onOutro={outro} outro="Pedir outro translado"/> : <div className="space-y-3">
      <p className="text-[14px] text-gray-600">Diga de onde e para onde. {nome} envia o valor e você decide se aceita.</p>
      {trechos.length > 0 && <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{trechos.map(r => {
        const on = de === r.origin_name && para === r.destination_name
        return <button key={r.id} type="button" aria-pressed={on} onClick={() => { setDe(r.origin_name); setDeLugar(null); setPara(r.destination_name); setParaLugar(null) }}
          className={'flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-semibold ' + (on ? 'border-brand bg-brand/10 text-brand' : 'border-gray-200 bg-white text-gray-700')}>{shortPlace(r.origin_name)}<ArrowRight size={13} aria-hidden="true"/>{shortPlace(r.destination_name)}</button> })}</div>}
      <section className={cartao + ' space-y-3'}>
        <div><p className={rotulo + ' mb-1.5'}>De onde</p><PlaceInput value={de} onChange={setDe} onPick={setDeLugar} placeholder="Aeroporto, pousada, endereço" dotClass="bg-brand" sugestoes={{ tipo: 'proximos', ...proximos }}/></div>
        <div><p className={rotulo + ' mb-1.5'}>Para onde</p><PlaceInput value={para} onChange={setPara} onPick={setParaLugar} placeholder="Vila, pousada, endereço" dotClass="bg-gray-800" sugestoes={{ tipo: 'proximos', ...proximos }}/></div>
      </section>
      <section className={cartao}>
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0"><p className={rotulo + ' mb-1.5'}>Data</p><button type="button" onClick={() => setCalendario(true)} className="flex h-12 w-full items-center gap-2 rounded-xl bg-gray-50 px-3 text-[15px] text-gray-900"><Calendar size={16} className="shrink-0 text-brand" aria-hidden="true"/><span className="truncate">{diaTexto}</span></button></div>
          <label className="min-w-0"><span className={rotulo + ' mb-1.5 block'}>Horário</span><span className="flex h-12 items-center gap-2 rounded-xl bg-gray-50 px-3"><Clock size={16} className="shrink-0 text-brand" aria-hidden="true"/><input type="time" value={hora} onChange={e => setHora(e.target.value)} className="h-full w-full min-w-0 appearance-none bg-transparent text-[15px] text-gray-900 outline-none"/></span></label>
        </div>
        <div className="mt-4 flex items-center justify-between"><span className={rotulo}>Pessoas</span><div className="flex items-center gap-3">
          <button type="button" disabled={pessoas <= 1} onClick={() => setPessoas(n => n - 1)} aria-label="Menos uma pessoa" className="grid h-10 w-10 place-items-center rounded-full border border-gray-200 disabled:opacity-40"><Minus size={16}/></button>
          <output aria-live="polite" className="w-6 text-center text-[17px] font-bold tabular-nums">{pessoas}</output>
          <button type="button" disabled={pessoas >= 50} onClick={() => setPessoas(n => n + 1)} aria-label="Mais uma pessoa" className="grid h-10 w-10 place-items-center rounded-full border border-gray-200 disabled:opacity-40"><Plus size={16}/></button></div></div>
      </section>
      <label className={cartao + ' block'}><span className={rotulo}>Observações (opcional)</span>
        <textarea rows={2} maxLength={1000} value={notas} onChange={e => setNotas(e.target.value)} placeholder="Número do voo, malas, criança…" className="mt-1.5 w-full resize-none rounded-xl bg-gray-50 px-3 py-2.5 text-[15px] text-gray-900 outline-none focus:ring-2 focus:ring-brand/20"/></label>
      {!token && <section className={cartao + ' space-y-3'}><h2 className="text-[15px] font-bold text-gray-900">Seu contato</h2>
        <CamposContato compacto nome={contato.nome} telefone={contato.tel} onNome={v => setContato(c => ({ ...c, nome: v }))} onTelefone={v => setContato(c => ({ ...c, tel: v }))}/><AvisoWhatsApp/></section>}
      {erro && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{erro}</p>}
      <button type="button" onClick={pedir} disabled={!!falta || enviando} className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-brand text-[15px] font-bold text-white disabled:bg-gray-200 disabled:text-gray-500">
        {enviando ? <Loader2 size={18} className="animate-spin" aria-hidden="true"/> : <Send size={16} aria-hidden="true"/>}{enviando ? 'Enviando…' : token ? 'Pedir valor do translado' : 'Receber código e pedir'}</button>
      <p className="text-center text-[12.5px] text-gray-500">{falta || 'Você só paga se aceitar o valor.'}</p>
    </div>}
    {calendario && <DateSheet value={dia} onChange={setDia} onClose={() => setCalendario(false)} minDate={startOfDay(primeiro)} seasons={[]} highSeasonMonths={new Set()}/>}
    {codigo && !feito && createPortal(<div className="fixed inset-0 z-[130] flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-modal="true" aria-label="Confirmar WhatsApp">
      <div className="relative w-full rounded-t-3xl bg-white px-6 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] pt-5 sm:max-w-sm sm:rounded-3xl">
        <button type="button" onClick={() => setCodigo(null)} aria-label="Fechar" className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full bg-gray-50"><X size={16}/></button>
        <CodigoWhatsApp envio={codigo} nome={contato.nome} telefone={contato.tel} textoBotao="Confirmar e pedir" onTrocarNumero={() => setCodigo(null)} onEntrou={async () => { setCodigo(null); await enviar() }}/>
      </div></div>, document.body)}
  </main>
}
