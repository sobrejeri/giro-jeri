import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { ArrowLeftRight, Car, CheckCircle2, Clock, Hourglass, MessageCircle, Phone, StickyNote } from 'lucide-react'
import { papelExecutor } from '../operador/src/lib/papelExecutor.js'
import { foneLegivel } from '../operador/src/lib/fone.js'
import { LOGO_TURIVA } from '../operador/src/lib/logoTuriva.js'
import { identidadeOs } from '../operador/src/lib/identidadeOs.js'

// Conteúdo da Ordem de Serviço. Uma folha só para o link do WhatsApp (operador)
// e para o detalhe da reserva finalizada (app do cliente). Mesma ordem do PDF:
// o que foi contratado, quem atende, valores, passageiros e agência.
const reais = (centavos) => (Number(centavos || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

function dataEm(s, formato) {
  if (!s) return null
  try { return format(new Date(s + 'T12:00:00'), formato, { locale: ptBR }) } catch { return s }
}

// 0,25h -> "15 min" · 4,5h -> "4h30". Voo com pouso ocupa o dia; o motorista
// precisa disso para não marcar outra corrida em cima.
function duracao(h) {
  const n = Number(h)
  if (!n) return null
  if (n < 1) return `${Math.round(n * 60)} min`
  if (Number.isInteger(n)) return `${n}h`
  return `${Math.floor(n)}h${String(Math.round((n % 1) * 60)).padStart(2, '0')}`
}

const iniciais = (nome) => String(nome || '').split(/\s+/).filter((p) => /^[\p{L}\d]/u.test(p)).slice(0, 2).map((p) => p[0].toUpperCase()).join('') || '•'
const zap = (fone) => { const d = String(fone || '').replace(/\D/g, ''); return d ? `https://wa.me/${d.length <= 11 ? '55' + d : d}` : null }

const Rotulo = ({ children }) => <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">{children}</p>
const Cartao = ({ children }) => <section className="rounded-2xl bg-white p-5 shadow-sm">{children}</section>

function Pessoa({ foto, nome, children }) {
  return (
    <div className="flex items-center gap-3">
      {foto
        ? <img src={foto} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" />
        : <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gray-900 text-[14px] font-bold text-white">{iniciais(nome)}</span>}
      <div className="min-w-0 flex-1">
        <p className="break-words text-[15px] font-bold leading-snug text-gray-900">{nome}</p>
        {children}
      </div>
    </div>
  )
}

function Trajeto({ pontos }) {
  return (
    <ol className="mt-4">
      {pontos.map(([rotulo, lugar], i) => (
        <li key={rotulo} className="relative flex gap-3 pb-4 last:pb-0">
          {i < pontos.length - 1 && <span aria-hidden="true" className="absolute bottom-0 left-[5px] top-[18px] w-0.5 bg-gray-200" />}
          <span aria-hidden="true" className={`mt-[3px] h-3 w-3 shrink-0 rounded-full border-[3px] ${i ? '' : 'bg-white'}`} style={{borderColor:'var(--os-cor)', ...(i ? {backgroundColor:'var(--os-cor)'} : {})}} />
          <div className="min-w-0">
            <p className="text-[12px] leading-tight text-gray-500">{rotulo}</p>
            <p className="break-words text-[14px] font-semibold leading-snug text-gray-900">{lugar}</p>
          </div>
        </li>
      ))}
    </ol>
  )
}

function Valor({ rotulo, valor, estado }) {
  const pendente = estado === 'pendente', Icone = pendente ? Clock : CheckCircle2
  return (
    <div className={`flex items-center gap-2.5 rounded-xl px-3.5 py-3 ${pendente ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800'}`}>
      <Icone size={17} aria-hidden="true" className="shrink-0" />
      <span className="min-w-0 flex-1 text-[13px] leading-snug">{rotulo}</span>
      <span className="shrink-0 text-[14px] font-bold">{valor}</span>
    </div>
  )
}

const TRECHO = { ida: 'Ida', volta: 'Volta' }

// Ida e volta: cada trecho tem a própria OS; esta cita a outra.
function OutroTrecho({ outro }) {
  const pendente = outro.situacao === 'pendente'
  return (
    <Cartao>
      <div className="flex items-center justify-between gap-3">
        <Rotulo>{TRECHO[outro.direcao]} deste translado</Rotulo>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${pendente ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'}`}>
          {{ pendente: 'Ainda não confirmada', confirmada: 'Confirmada', finalizada: 'Finalizada' }[outro.situacao]}
        </span>
      </div>
      <div className="mt-3 flex gap-3">
        <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gray-100" style={{color:'var(--os-cor)'}}><ArrowLeftRight size={18} /></span>
        <div className="min-w-0">
          <p className="break-words text-[14px] font-bold leading-snug text-gray-900">{outro.origem || '—'} → {outro.destino || '—'}</p>
          <p className="mt-0.5 text-[13px] text-gray-500">{dataEm(outro.data, 'd MMM yyyy')}{outro.hora ? ` às ${outro.hora}` : ''}</p>
          <p className="text-[13px] text-gray-500">{outro.codigo ? `OS ${outro.codigo}` : 'Tem OS própria quando for confirmada'}</p>
        </div>
      </div>
    </Cartao>
  )
}

export default function FolhaOs({ dados }) {
  const { booking, assignment, operador, vehicles, dados_ordem: ordem } = dados
  const { saldo, trecho } = booking
  const papel = papelExecutor(assignment?.executor_role, assignment?.executor_titulo)
  const identidade = identidadeOs(operador)
  const translado = booking.service_type === 'transfer'
  const origem = booking.pickup_place_name || booking.origin_text
  const destino = booking.destination_place_name || booking.destination_text
  const cancelada = booking.status_commercial === 'cancelled' || booking.status_operational === 'cancelled'
  const situacao = cancelada ? ['Cancelada', 'bg-red-50 text-red-700'] : booking.status_operational === 'completed' ? ['Finalizada', 'bg-emerald-50 text-emerald-700'] : null
  const contratado = (vehicles || [])
    .map((v) => `${v.quantity > 1 ? v.quantity + 'x ' : ''}${v.vehicle_name_snapshot || ''}`.trim())
    .filter(Boolean).join(' + ')
  const pontos = [origem && ['Embarque', origem], destino && destino !== origem && [translado ? 'Destino' : 'Retorno / destino', destino]].filter(Boolean)
  const quadro = [
    ['Data', dataEm(booking.service_date, 'd MMM yyyy') || '—', dataEm(booking.service_date, 'EEEE')],
    ['Saída', booking.service_time ? booking.service_time.slice(0, 5) : 'A combinar', duracao(booking.service_duration_hours) && `Duração ${duracao(booking.service_duration_hours)}`],
    ['Pessoas', booking.people_count || '—', booking.booking_mode === 'shared' ? 'Compartilhado' : 'Privativo'],
  ]
  const cliente = ordem?.responsavel?.nome || booking.users?.full_name
  const viajantes = ordem ? [...(ordem.responsavel_viaja ? [ordem.responsavel] : []), ...(ordem.passageiros || [])] : []

  return (
    <div className="space-y-3" style={{'--os-cor': `rgb(${identidade.cor.join(',')})`}}>
      <Cartao>
        <Rotulo>Prestador responsável</Rotulo>
        <div className="mt-3">
          <Pessoa foto={identidade.turiva ? LOGO_TURIVA : identidade.foto} nome={identidade.nome}>
            <p className="mt-1 text-[13px] text-gray-600">{identidade.documento}</p>
            {identidade.endereco && <p className="mt-0.5 break-words text-[13px] text-gray-500">{identidade.endereco}</p>}
            {identidade.telefone && <p className="mt-0.5 text-[13px] text-gray-500">{foneLegivel(identidade.telefone)}</p>}
          </Pessoa>
        </div>
      </Cartao>
      <section className="overflow-hidden rounded-2xl bg-white shadow-sm">
        <div className="p-5">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] font-bold uppercase tracking-wider" style={{color:'var(--os-cor)'}}>{translado ? 'Translado' : 'Passeio'}{trecho ? ` · ${TRECHO[trecho.direcao]}` : ''}</p>
            {situacao && <span className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${situacao[1]}`}>{situacao[0]}</span>}
          </div>
          <h3 className="mt-1 break-words text-[20px] font-extrabold leading-tight text-gray-900">
            {booking.service_name || (translado ? [booking.origin_text, booking.destination_text].filter(Boolean).join(' → ') || 'Translado' : 'Passeio')}
          </h3>
          {/* Roteiro: quem lê a OS precisa saber por onde passa, não só o nome */}
          {booking.service_description && <p className="mt-1.5 text-[13px] leading-relaxed text-gray-500">{booking.service_description}</p>}
          {pontos.length > 0 && <Trajeto pontos={pontos} />}
        </div>
        {/* Picote do bilhete */}
        <div aria-hidden="true" className="relative border-t-2 border-dashed border-gray-200">
          <span className="absolute -left-2.5 -top-[11px] h-5 w-5 rounded-full bg-gray-50" />
          <span className="absolute -right-2.5 -top-[11px] h-5 w-5 rounded-full bg-gray-50" />
        </div>
        <dl className="grid grid-cols-[1.35fr_1fr_1.15fr] divide-x divide-gray-100 px-2 py-4">
          {quadro.map(([rotulo, valor, extra]) => (
            <div key={rotulo} className="min-w-0 px-3">
              <dt className="text-[12px] text-gray-500">{rotulo}</dt>
              <dd className="mt-0.5 text-[15px] font-bold leading-tight tracking-tight text-gray-900">{valor}</dd>
              {extra && <dd className="mt-0.5 text-[11px] leading-tight text-gray-500">{extra}</dd>}
            </div>
          ))}
        </dl>
      </section>

      {trecho?.outro && <OutroTrecho outro={trecho.outro} />}

      <Cartao>
        <Rotulo>{papel.nome}</Rotulo>
        <div className="mt-3">
          {assignment?.driver_name || assignment?.real_vehicle_text ? (
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <Pessoa nome={assignment.driver_name || papel.nome}>
                  {assignment.driver_phone && <p className="whitespace-nowrap text-[13px] text-gray-500">{foneLegivel(assignment.driver_phone)}</p>}
                </Pessoa>
              </div>
              {zap(assignment.driver_phone) && (
                <a href={zap(assignment.driver_phone)} target="_blank" rel="noreferrer" aria-label={`WhatsApp do ${papel.nome.toLowerCase()}`}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#25D366] text-white active:scale-95 transition-transform"><MessageCircle size={19} /></a>
              )}
            </div>
          ) : (
            <p className="flex items-center gap-2 text-[13px] text-gray-500"><Hourglass size={15} aria-hidden="true" />{booking.status_operational === 'completed' ? 'Sem dados do despacho.' : 'Ainda não despachado.'}</p>
          )}
        </div>
        {(assignment?.real_vehicle_text || contratado) && (
          <dl className="mt-4 space-y-1.5 rounded-xl bg-gray-50 px-3.5 py-3 text-[13px]">
            {[[papel.veiculo, assignment?.real_vehicle_text], ['Contratado', contratado]].filter(([, v]) => v).map(([r, v]) => (
              <div key={r} className="flex items-start gap-2">
                <Car size={15} aria-hidden="true" className="mt-px shrink-0 text-gray-400" />
                <dt className="shrink-0 text-gray-500">{r}</dt>
                <dd className="min-w-0 flex-1 break-words text-right font-semibold text-gray-900">{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {assignment?.dispatch_notes && (
          <div className="mt-3 flex gap-2 rounded-xl bg-amber-50 px-3.5 py-3 text-[13px] leading-snug text-amber-900">
            <StickyNote size={15} aria-hidden="true" className="mt-px shrink-0" />
            <p className="min-w-0 whitespace-pre-line break-words"><strong>Observações:</strong> {assignment.dispatch_notes}</p>
          </div>
        )}
      </Cartao>

      <Cartao>
        <div className="flex items-baseline justify-between gap-3">
          <Rotulo>Valor total</Rotulo>
          <p className="text-[22px] font-extrabold leading-none text-gray-900">{reais(ordem ? ordem.total_centavos : Number(booking.total_amount || 0) * 100)}</p>
        </div>
        {(ordem || saldo) && (
          <div className="mt-4 space-y-2">
            {ordem ? <>
              <Valor rotulo="Sinal confirmado" valor={reais(ordem.sinal_centavos)} />
              <Valor rotulo={ordem.saldo_recebido ? 'Saldo recebido pelo prestador' : 'Saldo direto ao prestador'} valor={reais(ordem.saldo_centavos)} estado={ordem.saldo_recebido ? 'pago' : 'pendente'} />
            </> : <>
              <Valor rotulo={saldo.saldo_centavos > 0 ? 'Sinal já pago' : 'Valor completo já pago'} valor={reais(saldo.sinal_centavos)} />
              {saldo.saldo_centavos > 0 && <Valor rotulo={saldo.saldo_recebido ? 'Saldo recebido no embarque' : 'Saldo a pagar no embarque'} valor={reais(saldo.saldo_centavos)} estado={saldo.saldo_recebido ? 'pago' : 'pendente'} />}
            </>}
          </div>
        )}
      </Cartao>

      {cliente && (
        <Cartao>
          <Rotulo>Cliente</Rotulo>
          <div className="mt-3">
            <Pessoa nome={cliente}>
              {booking.users?.phone && <p className="flex items-center gap-1.5 whitespace-nowrap text-[13px] text-gray-500"><Phone size={12} aria-hidden="true" />{foneLegivel(booking.users.phone)}</p>}
              {ordem?.responsavel?.cpf && <p className="text-[13px] text-gray-500">CPF {ordem.responsavel.cpf}</p>}
            </Pessoa>
          </div>
          {viajantes.length > 0 && (
            <div className="mt-4 border-t border-gray-100 pt-4">
              <Rotulo>Passageiros · {viajantes.length}</Rotulo>
              <ol className="mt-1 divide-y divide-gray-100">
                {viajantes.map((p, i) => (
                  <li key={i} className="flex items-center gap-3 py-2.5 last:pb-0">
                    <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gray-100 text-[12px] font-bold text-gray-600">{i + 1}</span>
                    <span className="min-w-0 flex-1 break-words text-[14px] font-semibold text-gray-900">{p.nome}</span>
                    <span className="shrink-0 text-[12px] text-gray-500">{p.cpf}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </Cartao>
      )}

      <p className="px-3 py-2 text-center text-[11px] leading-relaxed text-gray-500">Ordem emitida em nome de {identidade.nome}. O documento não comprova quitação de saldo pendente nem substitui documento fiscal.</p>
    </div>
  )
}
