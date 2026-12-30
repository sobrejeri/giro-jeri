import { saldoDireto } from '../lib/saldoDireto'
import { useState, useEffect, useRef } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { MessageCircle, UsersRound } from 'lucide-react'
import { api } from '../lib/api'
import Modal from './ui/Modal'
import InputDinheiro from './ui/InputDinheiro'
import Input, { Textarea, Select } from './ui/Input'
import Button from './ui/Button'
import { orderPDFBase64 } from '../lib/orderPDF'
import { TIPOS_PIX } from './ConfirmarExecutor'
import { nomeServico, pessoas } from '../lib/textos'
import { useAuth } from '../contexts/AuthContext'
import { ehVendedor } from '../lib/vendedores'
import { PAPEIS, papelExecutor, papelSugerido } from '../lib/papelExecutor'
import { casa, naFila } from '../lib/cooperativa'
import { Avatar } from './vendedores/pecas'

const fmt = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const FORM_VAZIO = {
  executor_role: 'driver',
  real_vehicle_text: '', driver_name: '', dispatch_notes: '', driver_phone: '',
  driver_document: '', driver_pix_key: '', driver_pix_key_type: '', driver_payout_amount: '',
}

const foneCurto = (t) => { const d = String(t).replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''); return d.length >= 10 ? `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}` : t }

// Uma fonte só de verdade para habilitar o botão e para o submit.
// Guia não tem veículo: placa/aeronave só é exigida de motorista e piloto.
function podeDespachar(f, direto) {
  const precisaVeiculo = !!papelExecutor(f.executor_role).campoVeiculo
  return !!(
    (!precisaVeiculo || f.real_vehicle_text.trim()) && f.driver_name.trim() && f.driver_phone.trim() &&
    (direto || (f.driver_document.trim() && f.driver_pix_key.trim() && f.driver_pix_key_type.trim()))
  )
}

// Veículo(s) que o cliente escolheu na solicitação (ex.: "2x Buggy").
function veiculoDaReserva(b) {
  return (b?.booking_vehicles || [])
    .map((v) => `${v.quantity > 1 ? v.quantity + 'x ' : ''}${v.vehicle_name_snapshot || ''}`.trim())
    .filter(Boolean)
    .join(' + ')
}

// Modal de despacho compartilhado entre a tela Despacho e a tela Operações
// (Dashboard) — mesmas informações, campos e botões.
export default function DespacharModal(props) {
  const { booking } = props
  if (!booking) return null
  if (booking.service_type !== 'transfer' || booking.private_fleet_dispatch !== true) return <ManualDispatchModal key={booking.id} {...props} />
  return <TransferDispatchModal key={booking.id} {...props} />
}

const fleetMessage = {
  already_dispatched: 'Este transfer já foi despachado pela agenda.',
  disabled: 'O despacho pela agenda está desativado.',
  payment_not_approved: 'Aguardando confirmação do pagamento.',
  manual_review: 'Esta reserva precisa de revisão antes do despacho.',
  resource_unavailable: 'O motorista ou veículo reservado não está mais disponível.',
}

function TransferDispatchModal(props) {
  const { booking, onClose, onDone } = props
  const option = useQuery({
    queryKey: ['transfer-fleet-option', booking.id], queryFn: () => api.getFleetDispatch(booking.id),
    retry: false, gcTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: false, refetchOnReconnect: false,
  })
  const dispatch = useMutation({
    mutationFn: ({ driver_resource_id, vehicle_resource_id }) => api.dispatchFleet(booking.id, { driver_resource_id, vehicle_resource_id }),
    onSuccess: (result) => {
      if (!['dispatched', 'already_dispatched'].includes(result?.state)) return
      onDone?.()
      onClose?.()
    },
  })
  const value = option.data
  const ready = !option.isError && !option.isFetching && value?.state === 'ready'

  return (
    <Modal open onClose={() => { if (!dispatch.isPending) onClose?.() }} title={`Despacho pela agenda — ${booking.booking_code || ''}`} size="sm">
      <div className="space-y-4">
        {option.isFetching && <p className="text-sm text-gray-600" role="status">Consultando a agenda…</p>}
        {option.isError && <p className="text-sm text-red-700" role="alert">Não foi possível consultar a agenda. Nenhum despacho foi feito.</p>}
        {!option.isError && !option.isFetching && !ready && <p className="text-sm text-amber-800" role="status">{fleetMessage[value?.state] || 'Não foi possível confirmar o despacho pela agenda.'}</p>}
        {ready && (
          <>
            <dl className="rounded-lg bg-slate-50 p-3 text-sm">
              <dt className="text-gray-500">Motorista reservado</dt>
              <dd className="font-medium">{value.driver_name || 'Motorista cadastrado'}</dd>
              <dt className="mt-2 text-gray-500">Veículo reservado</dt>
              <dd className="font-medium">{value.vehicle_plate} · {value.seats} lugares</dd>
            </dl>
            <p className="text-sm text-gray-600">A disponibilidade será conferida novamente ao confirmar. Este passo não envia ordem de serviço.</p>
          </>
        )}
        {dispatch.isError && <p className="text-sm text-red-700" role="alert">{dispatch.error?.message || 'Não foi possível despachar.'}</p>}
        {dispatch.isSuccess && !['dispatched', 'already_dispatched'].includes(dispatch.data?.state) && (
          <p className="text-sm text-red-700" role="alert">O despacho não foi confirmado. Confira a agenda antes de tentar novamente.</p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {(!ready || dispatch.isError || dispatch.isSuccess) && (
            <Button type="button" variant="secondary" disabled={option.isFetching || dispatch.isPending}
              onClick={() => { dispatch.reset(); option.refetch() }}>Consultar novamente</Button>
          )}
          {ready && (
            <Button type="button" disabled={dispatch.isPending || dispatch.isError || dispatch.isSuccess}
              onClick={() => dispatch.mutate(value)}>{dispatch.isPending ? 'Confirmando…' : 'Confirmar despacho'}</Button>
          )}
        </div>
      </div>
    </Modal>
  )
}

function ManualDispatchModal({ booking, operador, onClose, onDone }) {
  // CPF, Pix e repasse de quem executa são da agência: o vendedor só escala.
  const { user } = useAuth(), vendedor = ehVendedor(user), coop = naFila(user)
  const [form, setForm]     = useState(FORM_VAZIO)
  const [errMsg, setErrMsg] = useState('')
  // Confirmação ao tentar fechar (X, backdrop ou Esc): abrir o despacho já
  // manda a solicitação para a tela de Despacho, então sair sem querer faz
  // perder o preenchimento. Pergunta antes de descartar.
  const [confirmandoSaida, setConfirmandoSaida] = useState(false)

  const { data: executoresData } = useQuery({
    queryKey: ['executores'], queryFn: () => api.getExecutores(),
    staleTime: 5 * 60_000, retry: false,
  })
  const executores = Array.isArray(executoresData) ? executoresData : []

  // Cooperativa: o despacho já abre com os dados de quem aceitou na fila. Num pedido
  // com mais de um veículo, os outros entram no texto do veículo e na observação.
  const equipe = executores.filter((ex) => ex.motorista)
  const { data: fila, isLoading: lendoFila } = useQuery({ queryKey: ['fila'], queryFn: () => api.fila(), enabled: coop, retry: false, staleTime: 5_000 })
  const vao = (fila?.marcados || []).filter((m) => m.reserva_id === booking?.id).sort((a, b) => a.unidade - b.unidade)
  const quemVai = equipe.find((ex) => ex.id === vao[0]?.motorista.id) || (vendedor ? equipe.find((ex) => ex.eu) : equipe.find((ex) => ex.id === booking?.vendedor?.id))
  const [aMao, setAMao] = useState(false) // a cooperativa mandou alguém de fora
  const preenchido = useRef(false)
  const daEquipe = !aMao && equipe.find((ex) => ex.name === form.driver_name)
  function escolherDaEquipe(ex) {
    const placas = ex.veiculos || {}, ids = (booking?.booking_vehicles || []).map((v) => v.vehicle_id), minha = vao.find((m) => m.motorista.id === ex.id)
    const placa = minha?.placa || ids.map((id) => placas[id]).find(Boolean) || (Object.keys(placas).length === 1 ? Object.values(placas)[0] : '') || ''
    const outros = vao.filter((m) => m.motorista.id !== ex.id && m.motorista.nome)
    setAMao(false)
    usarExecutor(ex, {
      executor_role: ex.papel,
      real_vehicle_text: [placa, ...outros.filter((m) => m.placa).map((m) => `${m.placa} (${m.motorista.nome})`)].filter(Boolean).join(' + '),
      dispatch_notes: outros.length ? `Também ${outros.length === 1 ? 'vai' : 'vão'} neste serviço: ${outros.map((m) => [m.motorista.nome, m.veiculo].filter(Boolean).join(', ')).join('; ')}` : '',
    })
  }
  useEffect(() => {
    if (!coop || preenchido.current || lendoFila || !quemVai || booking?.operational_assignments?.[0]?.driver_name) return
    preenchido.current = true
    escolherDaEquipe(quemVai)
  }, [coop, lendoFila, quemVai?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!booking) return
    const assign = booking.operational_assignments?.[0]
    setForm({
      ...FORM_VAZIO,
      // Redespacho mantém o papel gravado; despacho novo sugere pelo serviço.
      executor_role:        assign?.executor_role || papelSugerido(booking),
      real_vehicle_text:    assign?.real_vehicle_text    || '',
      driver_name:          assign?.driver_name          || '',
      dispatch_notes:       assign?.dispatch_notes       || '',
      driver_phone:         assign?.driver_phone         || '',
      driver_document:      assign?.driver_document      || '',
      driver_pix_key:       assign?.driver_pix_key       || '',
      driver_pix_key_type:  assign?.driver_pix_key_type  || '',
      driver_payout_amount: assign?.driver_payout_amount != null ? String(assign.driver_payout_amount) : '',
    })
    setErrMsg('')
  }, [booking?.id])

  const assignMut = useMutation({
    mutationFn: ({ id, ...body }) => api.assignBooking(id, body),
    onSuccess:  (_data, vars) => {
      onDone?.()
      // OS em PDF sai em segundo plano — falha aqui não desfaz o despacho.
      const snapshot = booking
      const formSnap = { ...vars }
      if (!booking.fechamento_whatsapp && !vendedor) (async () => {
        try {
          const pdf = await orderPDFBase64(snapshot, formSnap, operador)
          if (pdf) await api.sendOsPdf(vars.id, pdf)
        } catch (err) {
          console.warn('[despacho] envio do PDF da OS falhou:', err?.message)
        }
      })()
      onClose?.()
    },
    onError: (err) => setErrMsg(err?.message || 'Não foi possível despachar. Tente novamente.'),
  })

  function usarExecutor(ex, mais) {
    if (!ex) return
    setForm((f) => ({
      ...f, ...mais,
      driver_name:         ex.name         || '',
      driver_phone:        ex.phone        || f.driver_phone,
      driver_document:     ex.document     || '',
      driver_pix_key:      ex.pix_key      || '',
      driver_pix_key_type: ex.pix_key_type || '',
    }))
  }

  function handleSubmit(e) {
    e.preventDefault()
    if (!podeDespachar(form, direto)) return
    // Combina veículo escolhido + placa digitada para a OS/PDF mostrarem os dois.
    const veic  = veiculoDaReserva(booking)
    const placa = papel.campoVeiculo ? form.real_vehicle_text.trim() : ''
    const real_vehicle_text = (veic && !placa.toLowerCase().includes(veic.toLowerCase()))
      ? [veic, placa].filter(Boolean).join(' · ') : placa
    const dados = direto ? {
      executor_role: form.executor_role,
      driver_name: form.driver_name.trim(),
      driver_phone: form.driver_phone.trim(),
      dispatch_notes: form.dispatch_notes,
    } : form
    assignMut.mutate({ id: booking.id, ...dados, real_vehicle_text })
  }

  const direto = vendedor || saldoDireto(booking, form.executor_role)
  const canDispatch = podeDespachar(form, direto)
  const papel = papelExecutor(form.executor_role, daEquipe?.titulo)
  const quem = papel.nome.toLowerCase()
  // Agência comum, ou alguém de fora da equipe da cooperativa: os campos de sempre.
  const semEquipe = !coop || aMao || (!equipe.length && !!executoresData) || (!daEquipe && !!form.driver_name)

  // Reset do reidratar entre reservas: se trocar de booking, some com o aviso.
  useEffect(() => { setConfirmandoSaida(false) }, [booking?.id])

  return (
    <Modal open={!!booking} onClose={() => setConfirmandoSaida(true)}
      title={`Despachar — ${booking?.booking_code || ''}`} size="sm">
      <form onSubmit={handleSubmit} className="space-y-4">
        {booking && (
          <div className="rounded-xl border border-gray-200 overflow-hidden">
            <div className="bg-gray-50 px-4 py-2 flex items-center justify-between border-b border-gray-200">
              <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">Resumo do serviço</span>
              <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                booking.service_type === 'tour' ? 'bg-orange-100 text-orange-700' : 'bg-blue-100 text-blue-700'
              }`}>
                {booking.service_type === 'tour' ? 'Passeio' : 'Transfer'}
              </span>
            </div>
            <div className="px-4 py-3 space-y-2 text-sm">
              {booking.service_name && (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-gray-500 shrink-0">{booking.service_type === 'tour' ? 'Passeio' : 'Rota'}</span>
                  <span className="font-semibold text-gray-900 text-right">{nomeServico(booking)}</span>
                </div>
              )}
              <div className="flex items-center justify-between gap-4">
                <span className="text-gray-500 shrink-0">Cliente</span>
                <span className="font-semibold text-gray-900 text-right">{booking.users?.full_name || '—'}</span>
              </div>
              {booking.users?.phone && (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-gray-500 shrink-0">Tel. cliente</span>
                  <a href={`https://wa.me/${(() => { const d = booking.users.phone.replace(/\D/g,''); return d.length <= 11 ? '55' + d : d })()}`}
                     target="_blank" rel="noreferrer"
                     className="font-medium text-green-600 hover:underline flex items-center gap-1">
                    <MessageCircle size={12} />{booking.users.phone}
                  </a>
                </div>
              )}
              {booking.service_date && (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-gray-500 shrink-0">Data</span>
                  <span className="font-medium text-gray-800 text-right">
                    {format(new Date(booking.service_date + 'T12:00:00'), "dd 'de' MMMM", { locale: ptBR })}
                    {booking.service_time ? ` às ${booking.service_time.slice(0, 5)}` : ''}
                  </span>
                </div>
              )}
              {booking.people_count && (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-gray-500 shrink-0">Pessoas</span>
                  <span className="font-medium text-gray-800">{pessoas(booking.people_count)}</span>
                </div>
              )}
              {veiculoDaReserva(booking) && (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-gray-500 shrink-0">Veículo</span>
                  <span className="font-medium text-gray-800 text-right">{veiculoDaReserva(booking)}</span>
                </div>
              )}
              {(booking.pickup_place_name || booking.origin_text) && (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-gray-500 shrink-0">Embarque</span>
                  <span className="font-medium text-gray-800 text-right">
                    {booking.pickup_place_name || booking.origin_text}
                  </span>
                </div>
              )}
              {(booking.destination_place_name || booking.destination_text) && (
                <div className="flex items-center justify-between gap-4">
                  <span className="text-gray-500 shrink-0">Destino</span>
                  <span className="font-medium text-gray-800 text-right line-clamp-1">
                    {booking.destination_place_name || booking.destination_text}
                  </span>
                </div>
              )}
              {booking.special_notes && (
                <div className="rounded-lg bg-amber-50 px-3 py-2">
                  <p className="text-[12px] font-semibold text-amber-900">Pedido do cliente</p>
                  <p className="whitespace-pre-line break-words text-[13px] leading-snug text-amber-900">{booking.special_notes}</p>
                </div>
              )}
              <div className="flex items-center justify-between pt-1 border-t border-gray-100 mt-1">
                <span className="text-gray-500">Valor</span>
                <span className="font-extrabold text-brand text-base">{fmt(booking.total_amount)}</span>
              </div>
            </div>
          </div>
        )}

        {coop && (daEquipe
          ? <div className="rounded-xl border border-gray-200 p-3">
              <div className="flex items-center gap-3">
                <Avatar pessoa={{ id: daEquipe.id, nome: daEquipe.name }} />
                <div className="min-w-0 flex-1"><p className="truncate font-bold text-gray-900">{daEquipe.eu ? `${daEquipe.name} (você)` : daEquipe.name}</p>
                  <p className="text-[13px] text-gray-600">{[daEquipe.categoria, daEquipe.phone && foneCurto(daEquipe.phone)].filter(Boolean).join(' · ')}</p></div>
                {!vendedor && <button type="button" onClick={() => setForm({ ...form, driver_name: '', driver_phone: '', driver_document: '', driver_pix_key: '', driver_pix_key_type: '' })} className="h-10 shrink-0 rounded-lg px-3 text-sm font-bold text-brand-600">Trocar</button>}
              </div>
              {vao.length > 1 && <p className="mt-2.5 flex items-start gap-2 border-t border-gray-100 pt-2.5 text-[13px] text-gray-600"><UsersRound size={15} className="mt-0.5 shrink-0" aria-hidden="true" />Também {vao.length === 2 ? 'vai' : 'vão'}: {vao.filter((m) => m.motorista.id !== daEquipe.id).map((m) => m.motorista.nome).join(', ')}</p>}
            </div>
          : equipe.length > 0 && !aMao && <div>
              <p className="mb-1.5 text-sm font-medium text-gray-700">Quem vai executar</p>
              <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200">{equipe.map((ex) => <li key={ex.id}><button type="button" onClick={() => escolherDaEquipe(ex)} className="flex min-h-14 w-full items-center gap-3 px-3 text-left">
                <Avatar pessoa={{ id: ex.id, nome: ex.name }} tam="h-9 w-9 text-xs" /><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-gray-900">{ex.name}</span><span className="block text-[12px] text-gray-500">{ex.categoria}</span></span></button></li>)}</ul>
              {!vendedor && <button type="button" onClick={() => setAMao(true)} className="mt-2 h-10 rounded-lg text-sm font-bold text-gray-700 underline underline-offset-2">Outra pessoa, de fora da equipe</button>}
            </div>)}

        {semEquipe && <div>
          <p className="text-sm font-medium text-gray-700 mb-1.5">Quem vai executar</p>
          <div className="grid grid-cols-3 gap-1 bg-gray-100 p-1 rounded-xl" role="group" aria-label="Quem vai executar">
            {Object.values(PAPEIS).map((p) => (
              <button key={p.id} type="button" aria-pressed={form.executor_role === p.id}
                onClick={() => setForm({ ...form, executor_role: p.id })}
                className={`px-2 py-1.5 rounded-lg text-[13px] font-semibold transition-colors ${
                  form.executor_role === p.id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
                {p.nome}
              </button>
            ))}
          </div>
        </div>}

        {(semEquipe || daEquipe) && papel.campoVeiculo && (
          <Input label={papel.campoVeiculo} placeholder={papel.exemploVeiculo}
            value={form.real_vehicle_text} required
            onChange={(e) => setForm({ ...form, real_vehicle_text: e.target.value })} />
        )}

        {semEquipe && executores.some((ex) => !ex.motorista) && (
          <div>
            <p className="text-[11px] font-medium text-gray-500 mb-1.5">Quem já rodou com vocês</p>
            <div className="flex flex-wrap gap-1.5">
              {executores.filter((ex) => !ex.motorista).map((ex) => (
                <button key={ex.name} type="button" onClick={() => usarExecutor(ex)}
                  className={`px-2.5 py-1 rounded-full text-[12px] border transition-colors ${
                    form.driver_name === ex.name
                      ? 'bg-brand text-white border-brand'
                      : 'bg-white text-gray-700 border-gray-300 hover:border-brand hover:text-brand'
                  }`}>
                  {ex.name}{direto || ex.pix_key ? '' : ' · sem PIX'}
                </button>
              ))}
            </div>
          </div>
        )}

        {semEquipe && <><p className="text-xs text-gray-600">Informe os dados de quem fará o serviço. O operador registra o embarque e a conclusão. O {quem} não precisa de conta ou acesso ao app.</p>
        <Input label={`Nome do ${quem} *`} placeholder={papel.exemploNome}
          value={form.driver_name} required
          onChange={(e) => setForm({ ...form, driver_name: e.target.value })} />
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">WhatsApp do {quem} *</label>
          <div className="flex items-center gap-2 border border-gray-300 rounded-lg px-3 py-2 focus-within:ring-2 focus-within:ring-brand/30 focus-within:border-brand bg-white">
            <MessageCircle size={14} className="text-green-500 shrink-0" />
            <input type="tel" placeholder="(88) 99999-9999" value={form.driver_phone} required
              onChange={(e) => setForm({ ...form, driver_phone: e.target.value })}
              className="flex-1 text-sm text-gray-900 bg-transparent outline-none placeholder-gray-400" />
          </div>
        </div></>}

        {vendedor ? (
          <p className="rounded-xl bg-gray-50 p-3 text-[13px] text-gray-600">CPF, chave Pix e repasse de quem executa ficam com a {casa(user)}.</p>
        ) : direto ? (
          <p className="text-sm text-gray-600">{booking.saldo?.saldo_centavos === 0 ? 'O cliente já pagou o valor completo pela sua loja: não há nada a cobrar no embarque. Acerte o pagamento do motorista direto com ele.' : 'O cliente paga o saldo diretamente ao motorista. Após o embarque, registre o recebimento em Saldos presenciais.'}</p>
        ) : (
        <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 space-y-2.5">
          <div>
            <p className="text-[12px] font-bold text-gray-800">Dados para o repasse</p>
            <p className="text-[11px] text-gray-500">Obrigatório: é para onde vai o valor combinado com quem executa.</p>
          </div>
          <Input label="CPF / CNPJ de quem executa *" placeholder="000.000.000-00"
            value={form.driver_document}
            onChange={(e) => setForm({ ...form, driver_document: e.target.value })} />
          <div className="grid grid-cols-[1fr_9rem] gap-2">
            <Input label="Chave PIX *" placeholder="chave para receber"
              value={form.driver_pix_key}
              onChange={(e) => setForm({ ...form, driver_pix_key: e.target.value })} />
            <Select label="Tipo *" value={form.driver_pix_key_type}
              onChange={(e) => setForm({ ...form, driver_pix_key_type: e.target.value })}>
              {TIPOS_PIX.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </Select>
          </div>
          <InputDinheiro label={`Valor do repasse ao ${quem} (opcional, pode definir depois)`}
            value={form.driver_payout_amount}
            onChange={(v) => setForm({ ...form, driver_payout_amount: v })} />
        </div>

        )}
        <Textarea label={papel.obs} rows={2} value={form.dispatch_notes}
          onChange={(e) => setForm({ ...form, dispatch_notes: e.target.value })} />

        {!canDispatch && direto && <p className="text-xs text-amber-700">Informe o nome, WhatsApp e veículo, quando aplicável.</p>}
        {!canDispatch && !direto && (
          <p className="text-[11px] text-amber-600">Preencha {papel.campoVeiculo ? `${papel.id === 'pilot' ? 'aeronave' : 'placa'}, ` : ''}{quem}, WhatsApp e os dados de repasse (CPF/CNPJ, chave PIX e tipo). Só as observações são opcionais.</p>
        )}
        {errMsg && (
          <p className="text-[12px] text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{errMsg}</p>
        )}
        <Button type="submit" className="w-full" disabled={assignMut.isPending || !canDispatch}>
          {assignMut.isPending ? 'Salvando…' : 'Confirmar Despacho'}
        </Button>
      </form>

      {/* Confirmação de saída — sobre o próprio modal de despacho. */}
      {confirmandoSaida && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setConfirmandoSaida(false)} />
          <div className="relative bg-white rounded-2xl shadow-xl w-full max-w-xs p-5 text-center">
            <h3 className="text-[16px] font-bold text-gray-900">Sair do despacho?</h3>
            <p className="text-[13px] text-gray-500 mt-1.5 leading-snug">
              Se sair agora, o que você preencheu aqui não será salvo. A reserva
              continua em Operações, sem despacho.
            </p>
            <div className="mt-4 space-y-2">
              <button
                type="button"
                onClick={() => setConfirmandoSaida(false)}
                className="w-full bg-brand text-white font-bold rounded-xl py-3 text-[14px] active:scale-[0.98] transition-transform"
              >
                Continuar preenchendo
              </button>
              <button
                type="button"
                onClick={() => { setConfirmandoSaida(false); onClose?.() }}
                className="w-full text-gray-500 font-semibold rounded-xl py-2.5 text-[14px] active:scale-95 transition-transform"
              >
                Sair mesmo assim
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}
