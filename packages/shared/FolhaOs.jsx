import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { papelExecutor } from '../operador/src/lib/papelExecutor.js'
import { foneLegivel } from '../operador/src/lib/fone.js'

// Conteúdo da Ordem de Serviço. Uma folha só para o link do WhatsApp (operador)
// e para o detalhe da reserva finalizada (app do cliente).
const fmtMoney = (v) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

function fmtDate(s) {
  if (!s) return '—'
  try { return format(new Date(s + 'T12:00:00'), "dd 'de' MMMM 'de' yyyy", { locale: ptBR }) }
  catch { return s }
}

// 0,25h -> "15 minutos" · 4,5h -> "4h30". Voo com pouso ocupa o dia; o
// motorista precisa disso para não marcar outra corrida em cima.
function fmtDuracao(h) {
  const n = Number(h)
  if (!n) return null
  if (n < 1) return `${Math.round(n * 60)} minutos`
  if (Number.isInteger(n)) return `${n} hora(s)`
  return `${Math.floor(n)}h${String(Math.round((n % 1) * 60)).padStart(2, '0')}`
}

function Linha({ label, fone, children }) {
  if (!children) return null
  return (
    <div className="flex justify-between gap-4 py-2.5 border-b border-gray-100 last:border-0">
      <span className={`text-[13px] text-gray-500 ${fone ? '' : 'shrink-0'}`}>{label}</span>
      <span className={`text-[13px] font-semibold text-gray-900 text-right ${fone ? 'whitespace-nowrap' : ''}`}>{children}</span>
    </div>
  )
}

export default function FolhaOs({ dados }) {
  const { booking, assignment, vehicles, dados_ordem: ordem } = dados
  const { saldo } = booking
  const papel = papelExecutor(assignment?.executor_role)
  const veiculoCliente = (vehicles || [])
    .map((v) => `${v.quantity > 1 ? v.quantity + 'x ' : ''}${v.vehicle_name_snapshot || ''}`.trim())
    .filter(Boolean).join(' + ')
  const tipo = booking.service_type === 'transfer' ? 'Translado' : 'Passeio'
  const modo = booking.booking_mode === 'private' ? 'Privativo' : 'Compartilhado'

  return (
    <div className="space-y-3">
      <div className="bg-white rounded-2xl shadow-sm p-5">
        <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-2">Serviço</p>
        {booking.service_name && (
          <p className="text-[16px] font-bold text-gray-900 mb-1 leading-snug">{booking.service_name}</p>
        )}
        {/* Roteiro: quem lê a OS precisa saber por onde passa, não só o nome */}
        {booking.service_description && (
          <p className="text-[12px] text-gray-500 mb-2 leading-relaxed">{booking.service_description}</p>
        )}
        <Linha label="Tipo">{`${tipo} · ${modo}`}</Linha>
        <Linha label="Duração prevista">{fmtDuracao(booking.service_duration_hours)}</Linha>
        <Linha label="Data">{fmtDate(booking.service_date)}</Linha>
        <Linha label="Horário">{booking.service_time ? booking.service_time.slice(0, 5) : null}</Linha>
        <Linha label="Passageiros">{booking.people_count ? `${booking.people_count} pessoa(s)` : null}</Linha>
        <Linha label="Embarque">{booking.origin_text || booking.pickup_place_name}</Linha>
        <Linha label="Destino">{booking.destination_text || booking.destination_place_name}</Linha>
        <Linha label="Veículo contratado">{veiculoCliente}</Linha>
      </div>

      <div className="bg-white rounded-2xl shadow-sm p-5">
        <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-2">Atendimento</p>
        <Linha label={papel.veiculo}>{assignment?.real_vehicle_text}</Linha>
        <Linha label={papel.nome}>{assignment?.driver_name}</Linha>
        <Linha fone label={`WhatsApp do ${papel.nome.toLowerCase()}`}>{foneLegivel(assignment?.driver_phone)}</Linha>
        <Linha label="Observações">{assignment?.dispatch_notes}</Linha>
        {!assignment?.real_vehicle_text && !assignment?.driver_name && (
          <p className="text-[12px] text-gray-400 py-2">{booking.status_operational === 'completed' ? 'Sem dados do despacho.' : 'Ainda não despachado.'}</p>
        )}
      </div>

      <div className="bg-white rounded-2xl shadow-sm p-5">
        <p className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-2">Cliente</p>
        <Linha label="Responsável">{ordem?.responsavel?.nome || booking.users?.full_name}</Linha>
        {ordem && <Linha label="CPF">{ordem.responsavel?.cpf}</Linha>}
        <Linha fone label="Contato">{foneLegivel(booking.users?.phone)}</Linha>
        <Linha label="Valor total">{fmtMoney(booking.total_amount)}</Linha>
        {ordem && <>
          <Linha label="Sinal confirmado">{fmtMoney(ordem.sinal_centavos / 100)}</Linha>
          <Linha label={ordem.saldo_recebido ? 'Saldo recebido pelo prestador' : 'Saldo direto ao prestador'}>{fmtMoney(ordem.saldo_centavos / 100)}</Linha>
        </>}
        {!ordem && saldo && <>
          <Linha label={saldo.saldo_centavos > 0 ? 'Sinal já pago' : 'Valor completo já pago'}>{fmtMoney(saldo.sinal_centavos / 100)}</Linha>
          {saldo.saldo_centavos > 0 && <Linha label={saldo.saldo_recebido ? 'Saldo recebido no embarque' : 'Saldo a pagar no embarque'}>{fmtMoney(saldo.saldo_centavos / 100)}</Linha>}
        </>}
      </div>
      {ordem && <div className="bg-white rounded-2xl shadow-sm p-5">
        <h2 className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-2">Passageiros da reserva</h2>
        {[...(ordem.responsavel_viaja ? [ordem.responsavel] : []), ...ordem.passageiros].map((p,i)=>
          <Linha key={i} label={`Passageiro ${i+1}`}>{p.nome} · {p.cpf}</Linha>)}
      </div>}
    </div>
  )
}
