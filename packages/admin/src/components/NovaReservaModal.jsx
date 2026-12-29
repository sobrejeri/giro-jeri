import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useMutation } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { api } from '../lib/api'
import { mascaraDinheiro, valorDaMascara } from '../lib/dinheiro'
import { EscolherForma } from './PagamentoManual'
import Modal from './ui/Modal'
import Button from './ui/Button'
import { embarquesDe } from '../../../api/src/lib/embarque.js'

// Reserva vendida fora do site (balcão, telefone, WhatsApp).
const VAZIO = {
  customer_name: '', customer_phone: '', customer_email: '',
  service_type: 'tour', service_id: '', origin_text: '', destination_text: '', varios_locais: false, outro_local: false,
  booking_mode: 'private', service_date: '', service_time: '', people_count: '2', operator_id: '',
  total: '', payment_method: '', payment_status: '', notes: '',
}
const OUTRO = 'outro'
const PASSOS = ['Cliente', 'Serviço', 'Pagamento']
const campo = 'block h-11 w-full min-w-0 rounded-xl border bg-gray-900 px-3 text-[15px] text-gray-100 placeholder-gray-600 focus:outline-none focus:ring-2 focus:ring-brand/30 [color-scheme:dark]'
const lista = (r) => (Array.isArray(r) ? r : r?.data || [])
const hoje = () => new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10)

// O que falta em cada passo, na ordem da tela.
function faltas(f, passo) {
  const e = {}
  if (passo === 1) {
    if (f.customer_name.trim().length < 2) e.customer_name = 'Informe o nome do cliente.'
    if (f.customer_phone.replace(/\D/g, '').length < 10) e.customer_phone = 'Informe o WhatsApp com DDD.'
    if (f.customer_email && !/^\S+@\S+\.\S+$/.test(f.customer_email.trim())) e.customer_email = 'Confira o e-mail.'
  }
  if (passo === 2) {
    if (!f.service_id) e.service_id = f.service_type === 'tour' ? 'Escolha o passeio.' : 'Escolha a rota.'
    if (f.service_type === 'transfer' && f.service_id === OUTRO) {
      if (!f.origin_text.trim()) e.origin_text = 'Informe a saída.'
      if (!f.destination_text.trim()) e.destination_text = 'Informe o destino.'
    }
    if (f.varios_locais && !f.origin_text.trim()) e.origin_text = f.outro_local ? 'Informe o local de embarque.' : 'Escolha o local de embarque.'
    if (!f.service_date) e.service_date = 'Informe a data.'
    if (!f.service_time) e.service_time = 'Informe o horário.'
    if (!(Number(f.people_count) >= 1)) e.people_count = 'Informe quantas pessoas.'
  }
  if (passo === 3) {
    if (!(valorDaMascara(f.total) > 0)) e.total = 'Informe o valor.'
    if (!f.payment_status) e.payment_status = 'Diga se já foi pago.'
    if (f.payment_status === 'paid' && !f.payment_method) e.payment_method = 'Escolha a forma de pagamento.'
    if (f.payment_status === 'pending' && f.service_date && f.service_date < hoje()) e.payment_status = 'A data já passou: marque como pago.'
  }
  return e
}

function Campo({ rotulo, erro, children }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-[13px] font-medium text-gray-300">{rotulo}</span>
      {children}
      {erro && <span role="alert" className="mt-1 block text-[12px] text-red-400">{erro}</span>}
    </label>
  )
}

export default function NovaReservaModal({ open, onClose, onSuccess }) {
  if (!open) return null
  return <Formulario onClose={onClose} onSuccess={onSuccess} />
}

function Formulario({ onClose, onSuccess }) {
  const navigate = useNavigate()
  const [f, setF] = useState(VAZIO)
  const [passo, setPasso] = useState(1)
  const [tentou, setTentou] = useState(0)
  const [criada, setCriada] = useState(null)
  const muda = (campos) => setF((x) => ({ ...x, ...campos }))

  const { data: passeiosRaw } = useQuery({ queryKey: ['catalog-tours'], queryFn: () => api.getTours() })
  const { data: rotasRaw } = useQuery({ queryKey: ['catalog-transfer-routes'], queryFn: () => api.getTransferRoutes() })
  // O que as agências criaram vem de outra lista: as do catálogo são só da Turiva.
  const { data: criadosRaw } = useQuery({ queryKey: ['agency-services', 'approved'], queryFn: () => api.getAgencyServices('approved') })
  const { data: agenciasRaw } = useQuery({ queryKey: ['admin-operators'], queryFn: () => api.getUsers({ user_type: 'operator', limit: 200 }) })
  const porNome = (a, b) => a.nome.localeCompare(b.nome, 'pt-BR')
  const juntar = (base, tipo, dela) => {
    const criados = lista(criadosRaw?.services).filter((x) => x.tipo === tipo && x.is_active && x.agency)
    const ids = new Set(criados.map((x) => x.id))
    return [...base.filter((x) => !ids.has(x.id)), ...criados.map((x) => ({ id: x.id, nome: x.name, dono: x.agency.id, ...dela?.(x) }))].sort(porNome)
  }
  const passeios = useMemo(() => juntar(lista(passeiosRaw).filter((t) => t.is_active !== false).map((t) => ({ id: t.id, nome: t.name, dono: t.owner_operator_id || '', locais: embarquesDe(t).map((e) => e.nome) })), 'passeio', (x) => ({ locais: [x.embarque, ...(x.outros_embarques || [])].filter(Boolean).map((e) => e.nome) })), [passeiosRaw, criadosRaw])
  const rotas = useMemo(() => juntar(lista(rotasRaw).filter((r) => r.is_active !== false)
    .map((r) => ({ id: r.id, nome: `${r.origin_name} → ${r.destination_name}`, de: r.origin_name, para: r.destination_name, dono: r.owner_operator_id || '' })), 'rota', (x) => ({ de: x.origin_name, para: x.destination_name })), [rotasRaw, criadosRaw])
  const agencias = useMemo(() => lista(agenciasRaw).filter((u) => u.user_type === 'operator' && u.is_active !== false)
    .map((u) => ({ id: u.id, nome: u.full_name })).sort(porNome), [agenciasRaw])

  const deQuem = (dono) => (dono ? ` · ${agencias.find((a) => a.id === dono)?.nome || 'agência'}` : '')
  const passeioAtual = f.service_type === 'tour' ? passeios.find((t) => t.id === f.service_id) : null
  // Um local no cadastro já vem preenchido; com vários, a pessoa escolhe qual.
  const locaisDele = passeioAtual?.locais || []
  const donoAtual = (f.service_type === 'tour' ? passeios : rotas).find((t) => t.id === f.service_id)?.dono || ''

  const mut = useMutation({
    mutationFn: (body) => api.createManualBooking(body),
    onSuccess: (r) => { setCriada(r); onSuccess?.() },
  })

  const e = tentou >= passo ? faltas(f, passo) : {}
  const borda = (k) => `${campo} ${e[k] ? 'border-red-500' : 'border-gray-700 focus:border-brand'}`
  const ir = (n) => {
    // Voltar é livre; avançar confere o que ficou para trás.
    for (let p = 1; p < n; p++) if (Object.keys(faltas(f, p)).length) { setTentou((t) => Math.max(t, p)); setPasso(p); return }
    setPasso(n)
  }

  function enviar(ev) {
    ev.preventDefault()
    if (passo < 3) { ir(passo + 1); return }
    for (const p of [1, 2, 3]) if (Object.keys(faltas(f, p)).length) { setTentou(3); setPasso(p); return }
    if (mut.isPending) return
    mut.mutate({
      customer_name: f.customer_name.trim(), customer_phone: f.customer_phone.trim(), customer_email: f.customer_email.trim(),
      service_type: f.service_type, service_id: f.service_id === OUTRO ? '' : f.service_id,
      origin_text: f.origin_text.trim() || null, destination_text: f.service_type === 'transfer' ? f.destination_text.trim() || null : null,
      operator_id: f.operator_id, booking_mode: f.service_type === 'tour' ? f.booking_mode : 'private',
      service_date: f.service_date, service_time: f.service_time, people_count: Number(f.people_count),
      total_amount: valorDaMascara(f.total), payment_status: f.payment_status,
      payment_method: f.payment_status === 'paid' ? f.payment_method : 'dinheiro', notes: f.notes.trim() || null,
    })
  }

  if (criada) return (
    <Modal open onClose={onClose} title="Nova reserva" size="md">
      <div className="space-y-4 py-2 text-center">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-900/40"><Check size={26} className="text-emerald-400" /></div>
        <div>
          <p className="text-lg font-bold text-gray-100">Reserva criada</p>
          <p className="mt-1 text-sm text-gray-400">Código <span className="font-mono text-brand">{criada.booking_code}</span></p>
          {criada.cliente && !criada.cliente.novo && <p className="mt-1 text-[13px] text-gray-400">Este WhatsApp ou e-mail já tinha cadastro: a reserva ficou na conta de {criada.cliente.nome}.</p>}
        </div>
        <p className="rounded-xl bg-gray-900 p-3 text-[13px] text-gray-300">
          {criada.paga ? 'Paga. Já está no despacho de quem vai atender e no Financeiro.' : 'A receber. Quando o dinheiro entrar, use "Dar baixa" em Reservas: só depois ela vai para o despacho. Sem baixa até a data do serviço, ela é cancelada.'}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" size="lg" onClick={onClose}>Fechar</Button>
          <Button size="lg" onClick={() => { onClose(); navigate(`/reservas?status=${criada.paga ? 'paid' : 'awaiting_payment'}`) }}>Ver reservas</Button>
        </div>
      </div>
    </Modal>
  )

  return (
    <Modal open onClose={onClose} title="Nova reserva" size="md">
      <form onSubmit={enviar} noValidate className="space-y-5">
        <div className="flex gap-1 rounded-xl bg-gray-900 p-1">
          {PASSOS.map((rotulo, i) => (
            <button key={rotulo} type="button" onClick={() => ir(i + 1)} aria-current={passo === i + 1 ? 'step' : undefined}
              className={`flex-1 rounded-lg py-2 text-[13px] font-semibold transition-colors ${passo === i + 1 ? 'bg-gray-700 text-gray-100' : 'text-gray-500 hover:text-gray-300'}`}>
              {i + 1}. {rotulo}
            </button>
          ))}
        </div>

        {passo === 1 && (
          <div className="space-y-3">
            <Campo rotulo="Nome do cliente" erro={e.customer_name}>
              <input className={borda('customer_name')} value={f.customer_name} maxLength={120} autoComplete="off" onChange={(ev) => muda({ customer_name: ev.target.value })} placeholder="Nome e sobrenome" />
            </Campo>
            <Campo rotulo="WhatsApp" erro={e.customer_phone}>
              <input className={borda('customer_phone')} value={f.customer_phone} type="tel" inputMode="tel" autoComplete="off" onChange={(ev) => muda({ customer_phone: ev.target.value })} placeholder="(88) 99999-9999" />
            </Campo>
            <Campo rotulo="E-mail (opcional)" erro={e.customer_email}>
              <input className={borda('customer_email')} value={f.customer_email} type="email" autoComplete="off" onChange={(ev) => muda({ customer_email: ev.target.value })} placeholder="nome@email.com" />
            </Campo>
          </div>
        )}

        {passo === 2 && (
          <div className="space-y-3">
            <div role="group" aria-label="Tipo de serviço" className="grid grid-cols-2 gap-2">
              {[['tour', 'Passeio'], ['transfer', 'Translado']].map(([id, rotulo]) => (
                <button key={id} type="button" aria-pressed={f.service_type === id}
                  onClick={() => f.service_type !== id && muda({ service_type: id, service_id: '', origin_text: '', destination_text: '', varios_locais: false, outro_local: false, ...(donoAtual ? { operator_id: '' } : {}) })}
                  className={`min-h-11 rounded-xl text-sm font-semibold transition-colors ${f.service_type === id ? 'bg-brand text-white' : 'bg-gray-700 text-gray-300 hover:text-gray-100'}`}>{rotulo}</button>
              ))}
            </div>
            {f.service_type === 'tour' ? <>
              <Campo rotulo="Passeio" erro={e.service_id}>
                <select className={borda('service_id')} value={f.service_id} onChange={(ev) => {
                  // Passeio criado por uma agência: só ela atende.
                  const novo = passeios.find((t) => t.id === ev.target.value), dono = novo?.dono || ''
                  muda({ service_id: ev.target.value, origin_text: novo?.locais.length === 1 ? novo.locais[0] : novo?.locais.length || locaisDele.includes(f.origin_text) ? '' : f.origin_text, varios_locais: novo?.locais.length > 1, outro_local: false, ...(dono || donoAtual ? { operator_id: dono } : {}) })
                }}>
                  <option value="">Selecione…</option>
                  {passeios.map((t) => <option key={t.id} value={t.id}>{t.nome}{deQuem(t.dono)}</option>)}
                </select>
              </Campo>
              {f.varios_locais && <Campo rotulo="Local de embarque" erro={f.outro_local ? null : e.origin_text}>
                <select className={borda('origin_text')} value={f.outro_local ? '__outro' : f.origin_text} onChange={(ev) => { const outro = ev.target.value === '__outro'; muda({ outro_local: outro, origin_text: outro ? '' : ev.target.value }) }}>
                  <option value="">Selecione…</option>
                  {locaisDele.map((n) => <option key={n} value={n}>{n}</option>)}
                  <option value="__outro">Outro local (digitar)</option>
                </select>
              </Campo>}
              {(!f.varios_locais || f.outro_local) && <Campo erro={f.outro_local ? e.origin_text : null} rotulo={f.varios_locais ? 'Qual local?' : locaisDele.length ? 'Local de embarque (do cadastro do passeio)' : 'Local de embarque (opcional)'}>
                <input className={borda('origin_text')} value={f.origin_text} maxLength={300} onChange={(ev) => muda({ origin_text: ev.target.value })} placeholder="Pousada ou ponto de encontro" />
              </Campo>}
            </> : <>
              <Campo rotulo="Rota" erro={e.service_id}>
                <select className={borda('service_id')} value={f.service_id} onChange={(ev) => {
                  const r = rotas.find((x) => x.id === ev.target.value)
                  muda({ service_id: ev.target.value, origin_text: r?.de || '', destination_text: r?.para || '', ...(r?.dono || donoAtual ? { operator_id: r?.dono || '' } : {}) })
                }}>
                  <option value="">Selecione…</option>
                  {rotas.map((r) => <option key={r.id} value={r.id}>{r.nome}{deQuem(r.dono)}</option>)}
                  <option value={OUTRO}>Outro trajeto</option>
                </select>
              </Campo>
              {f.service_id && <div className="grid gap-3 sm:grid-cols-2">
                <Campo rotulo="Saída" erro={e.origin_text}><input className={borda('origin_text')} value={f.origin_text} maxLength={300} onChange={(ev) => muda({ origin_text: ev.target.value })} placeholder="De onde sai" /></Campo>
                <Campo rotulo="Destino" erro={e.destination_text}><input className={borda('destination_text')} value={f.destination_text} maxLength={300} onChange={(ev) => muda({ destination_text: ev.target.value })} placeholder="Para onde vai" /></Campo>
              </div>}
            </>}
            <div className="grid grid-cols-2 gap-3">
              <Campo rotulo="Data" erro={e.service_date}><input type="date" className={borda('service_date')} value={f.service_date} onChange={(ev) => muda({ service_date: ev.target.value })} /></Campo>
              <Campo rotulo="Horário" erro={e.service_time}><input type="time" className={borda('service_time')} value={f.service_time} onChange={(ev) => muda({ service_time: ev.target.value })} /></Campo>
              <Campo rotulo="Pessoas" erro={e.people_count}><input type="number" inputMode="numeric" min="1" max="100" className={borda('people_count')} value={f.people_count} onChange={(ev) => muda({ people_count: ev.target.value })} /></Campo>
              {f.service_type === 'tour' && <Campo rotulo="Modalidade">
                <select className={borda('booking_mode')} value={f.booking_mode} onChange={(ev) => muda({ booking_mode: ev.target.value })}>
                  <option value="private">Privativo</option><option value="shared">Compartilhado</option>
                </select>
              </Campo>}
            </div>
            <Campo rotulo="Quem vai atender">
              <select className={`${borda('operator_id')} disabled:opacity-60`} disabled={!!donoAtual} value={f.operator_id} onChange={(ev) => muda({ operator_id: ev.target.value })}>
                <option value="">Turiva (minha conta)</option>
                {agencias.map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
              </select>
              {donoAtual && <span className="mt-1 block text-[12px] text-gray-500">Serviço desta agência: só ela atende.</span>}
            </Campo>
          </div>
        )}

        {passo === 3 && (
          <div className="space-y-4">
            <Campo rotulo="Valor total" erro={e.total}>
              <input className={`${borda('total')} !h-12 !text-lg font-semibold tabular-nums`} inputMode="numeric" value={f.total} onChange={(ev) => muda({ total: mascaraDinheiro(ev.target.value) })} placeholder="R$ 0,00" />
            </Campo>
            <div>
              <p className="mb-1.5 text-[13px] font-medium text-gray-300">O cliente já pagou?</p>
              <div className="grid grid-cols-2 gap-2">
                {[['paid', 'Já pagou', 'bg-emerald-600'], ['pending', 'A receber', 'bg-amber-600']].map(([id, rotulo, cor]) => (
                  <button key={id} type="button" aria-pressed={f.payment_status === id} onClick={() => muda({ payment_status: id })}
                    className={`min-h-11 rounded-xl text-sm font-semibold transition-colors ${f.payment_status === id ? `${cor} text-white` : 'bg-gray-700 text-gray-300 hover:text-gray-100'}`}>{rotulo}</button>
                ))}
              </div>
              {e.payment_status && <p role="alert" className="mt-1 text-[12px] text-red-400">{e.payment_status}</p>}
              {f.payment_status === 'pending' && !e.payment_status && <p className="mt-2 text-[12px] text-gray-500">A reserva só vai para o despacho depois da baixa do pagamento, em Reservas.</p>}
            </div>
            {f.payment_status === 'paid' && <div>
              <p className="mb-1.5 text-[13px] font-medium text-gray-300">Forma de pagamento</p>
              <EscolherForma valor={f.payment_method} onChange={(v) => muda({ payment_method: v })} />
              {e.payment_method && <p role="alert" className="mt-1 text-[12px] text-red-400">{e.payment_method}</p>}
            </div>}
            <Campo rotulo="Observações (opcional)">
              <textarea className={`${campo} !h-auto border-gray-700 py-2.5 focus:border-brand`} rows={2} maxLength={1000} value={f.notes} onChange={(ev) => muda({ notes: ev.target.value })} placeholder="Veículo combinado, pedido do cliente…" />
            </Campo>
            {mut.isError && <p role="alert" className="text-sm text-red-400">{mut.error?.message || 'Não foi possível criar a reserva.'}</p>}
          </div>
        )}

        <div className="flex gap-2">
          {passo > 1 && <Button type="button" variant="secondary" size="lg" className="flex-1" onClick={() => setPasso(passo - 1)}>Voltar</Button>}
          <Button type="submit" size="lg" className="flex-1" disabled={mut.isPending}>{passo < 3 ? 'Continuar' : mut.isPending ? 'Criando…' : 'Criar reserva'}</Button>
        </div>
      </form>
    </Modal>
  )
}
