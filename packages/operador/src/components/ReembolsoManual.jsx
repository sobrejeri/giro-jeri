import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import Modal from './ui/Modal'
import { api } from '../lib/api'
import { valorPropostaCentavos } from '../lib/propostaWhatsapp.mjs'

const meios = { pix: 'Pix', cartao: 'Cartão', gateway: 'Estorno no gateway', transferencia: 'Transferência', outro: 'Outro meio' }
const moeda = n => (Number(n || 0)/100).toLocaleString('pt-BR', {style:'currency',currency:'BRL'})
const hoje = () => new Intl.DateTimeFormat('sv-SE', {timeZone:'America/Fortaleza',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
const input = 'mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm'

export function BotaoReembolso({ resumo, onClick }) {
  const label = resumo?.valor > 0
    ? (resumo.valor >= resumo.teto ? 'Reembolso integral registrado' : 'Reembolso parcial registrado')
    : 'Registrar reembolso'
  return <button type="button" onClick={onClick}
    className={'rounded-lg border px-2.5 py-1.5 text-xs font-semibold '+(resumo?.valor?'border-emerald-200 text-emerald-800 bg-emerald-50':'border-gray-300 text-gray-800 bg-white')}>{label}</button>
}

export default function ReembolsoManual({ reserva, onClose }) {
  const qc = useQueryClient()
  const [valor,setValor] = useState('')
  const [data,setData] = useState(hoje)
  const [meio,setMeio] = useState('')
  const [referencia,setReferencia] = useState('')
  const [conferido,setConferido] = useState(false)
  const [enviando,setEnviando] = useState(false)
  const [erro,setErro] = useState('')
  const [aviso,setAviso] = useState('')
  const query = useQuery({queryKey:['reembolso-manual',reserva.id],queryFn:()=>api.reembolsoManual(reserva.id),staleTime:0,retry:false,gcTime:0})
  const info = query.data
  const centavos = valorPropostaCentavos(valor)
  const podeRegistrar = !query.isError && !query.isFetching && info?.estado === 'ok' && info.restante_centavos > 0
  async function registrar(e) {
    e.preventDefault()
    if (!podeRegistrar || !Number.isInteger(centavos) || centavos<=0 || centavos>info.restante_centavos || !data || data>hoje() || !meio || !referencia.trim() || !conferido || enviando) return
    setErro(''); setAviso(''); setEnviando(true)
    try {
      await api.registrarReembolsoManual(reserva.id,{valor_centavos:centavos,data,meio,referencia,ja_devolvido:true})
      setValor('');setMeio('');setReferencia('');setConferido(false)
      setAviso('Devolução registrada no histórico. Nenhum dinheiro foi movimentado.')
      await Promise.all([query.refetch(),qc.invalidateQueries({queryKey:['reembolsos-manuais-resumo']})])
    } catch(e) { setErro(e.message || 'Não foi possível registrar a devolução.') }
    finally {setEnviando(false)}
  }
  return <Modal open onClose={()=>{if(!enviando)onClose()}} title="Registrar reembolso" size="sm">
    <div className="space-y-3">
      <p className="text-sm font-semibold text-gray-800">Reserva {reserva.booking_code}</p>
      <p className="text-sm text-gray-600">Registre somente uma devolução já concluída. O Turiva não vai movimentar dinheiro. O saldo pago direto ao prestador fica fora deste registro.</p>
      {query.isPending && <p role="status" className="text-sm">Conferindo o pagamento original…</p>}
      {query.isError && <p role="alert" className="text-sm text-red-700">{query.error.message}</p>}
      {info?.aviso && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{info.aviso}</p>}
      {info?.direto && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Este sinal caiu na conta da agência no Mercado Pago. Para devolver, use Reservas no painel do Admin.</p>}
      {info?.estado === 'ok' && <div className="rounded-lg bg-gray-50 p-3 text-sm text-gray-800">
        <p>Pagamento comprovado na reserva: <strong>{moeda(info.teto_centavos)}</strong></p>
        <p>Devolução já registrada: <strong>{moeda(info.registrado_centavos)}</strong></p>
        <p>{info.restante_centavos > 0 ? 'Máximo disponível para registrar: ' + moeda(info.restante_centavos) : 'Reembolso integral registrado.'}</p>
      </div>}
      {info?.registros?.length>0 && <div aria-label="Histórico de reembolsos" className="space-y-2">
        <h3 className="text-sm font-semibold">Histórico de reembolsos</h3>
        <ul className="max-h-40 space-y-1 overflow-auto">
          {info.registros.map((item,i)=><li className="rounded-lg border px-3 py-2 text-xs" key={i}>
            <p>{moeda(item.valor_centavos)} · {item.data.split('-').reverse().join('/')} · {meios[item.meio]}</p>
            <p className="break-all text-gray-600">Comprovante: {item.referencia}</p>
          </li>)}
        </ul>
      </div>}
      {podeRegistrar && <form className="space-y-3" onSubmit={registrar}>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs font-semibold">Valor devolvido (R$)<input className={input} inputMode="decimal" required maxLength={20} value={valor} onChange={e=>setValor(e.target.value)}/></label>
          <label className="text-xs font-semibold">Data da devolução<input className={input} type="date" required max={hoje()} value={data} onChange={e=>setData(e.target.value)}/></label>
        </div>
        {Number.isInteger(centavos) && centavos>info.restante_centavos && <p className="text-xs text-red-700">O valor é maior que o restante da reserva.</p>}
        <label className="block text-xs font-semibold">Meio da devolução<select aria-label="Meio da devolução" className={input} required value={meio} onChange={e=>setMeio(e.target.value)}>
          <option value="">Selecione</option>{Object.entries(meios).map(([k,v])=><option key={k} value={k}>{v}</option>)}
        </select></label>
        <label className="block text-xs font-semibold">Código do comprovante de devolução
          <input className={input} required minLength={6} maxLength={80} value={referencia} autoComplete="off" onChange={e=>setReferencia(e.target.value)} placeholder="ID da devolução, sem dados do cartão"/>
        </label>
        <label className="flex items-start gap-2 text-sm text-gray-700"><input type="checkbox" className="mt-0.5" checked={conferido} onChange={e=>setConferido(e.target.checked)}/>Conferi o comprovante e o valor já foi devolvido.</label>
        <button type="submit" disabled={enviando||!conferido||!Number.isInteger(centavos)||centavos<=0||centavos>info.restante_centavos}
          className="w-full rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{enviando?'Registrando…':'Salvar registro de reembolso'}</button>
      </form>}
      {erro && <p role="alert" className="text-sm text-red-700">{erro}</p>}
      {aviso && <p role="status" className="text-sm text-emerald-800">{aviso}</p>}
    </div>
  </Modal>
}
