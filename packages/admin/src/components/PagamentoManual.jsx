import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { api } from '../lib/api'
import Modal from './ui/Modal'
import Button from './ui/Button'

// Formas de receber fora da plataforma (mesma lista do servidor).
export const FORMAS = [
  { id: 'dinheiro', label: 'Dinheiro' },
  { id: 'pix', label: 'Pix' },
  { id: 'credito', label: 'Cartão de crédito' },
  { id: 'debito', label: 'Cartão de débito' },
  { id: 'transferencia', label: 'Transferência' },
]
const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export function EscolherForma({ valor, onChange }) {
  return (
    <div role="group" aria-label="Forma de pagamento" className="grid grid-cols-2 gap-2">
      {FORMAS.map((f) => (
        <button key={f.id} type="button" aria-pressed={valor === f.id} onClick={() => onChange(f.id)}
          className={`min-h-11 rounded-xl px-3 text-left text-[13px] font-semibold transition-colors ${valor === f.id ? 'bg-brand text-white' : 'bg-gray-700 text-gray-300 hover:text-gray-100'}`}>
          {f.label}
        </button>
      ))}
    </div>
  )
}

export const podeDarBaixa = (b) => b?.source_channel === 'admin_manual' && b?.status_commercial === 'awaiting_payment'

export function BotaoBaixa({ onClick }) {
  return (
    <button type="button" onClick={onClick}
      className="inline-flex min-h-8 items-center gap-1 whitespace-nowrap rounded-lg bg-emerald-600 px-2.5 text-[12px] font-bold text-white hover:bg-emerald-500">
      <Check size={13} /> Dar baixa
    </button>
  )
}

// Baixa de uma reserva criada pelo Admin como "A receber".
export default function BaixaManual({ booking, onClose }) {
  if (!booking) return null
  return <Baixa key={booking.id} booking={booking} onClose={onClose} />
}

function Baixa({ booking: b, onClose }) {
  const qc = useQueryClient()
  const [forma, setForma] = useState('')
  const [cancelando, setCancelando] = useState(false)
  const pronto = () => {
    for (const k of ['admin-bookings', 'admin-stats']) qc.invalidateQueries({ queryKey: [k] })
    qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).includes('operational') || String(q.queryKey[0]).includes('agenda') })
  }
  const baixa = useMutation({ mutationFn: () => api.confirmPaymentManual({ booking_id: b.id, payment_method: forma }), onSuccess: pronto })
  const cancelar = useMutation({ mutationFn: () => api.cancelarReserva(b.id, 'Cancelada pelo Admin antes do pagamento'), onSuccess: () => { pronto(); onClose() } })
  const ocupado = baixa.isPending || cancelar.isPending
  const erro = baixa.error?.message || cancelar.error?.message
  return (
    <Modal open onClose={onClose} title={baixa.isSuccess ? 'Pagamento registrado' : 'Dar baixa no pagamento'} size="sm">
      {baixa.isSuccess ? (
        <div className="space-y-4 text-center">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-900/40"><Check size={26} className="text-emerald-400" /></div>
          <p className="text-sm text-gray-300">A reserva <span className="font-mono text-brand">{b.booking_code}</span> está paga e seguiu para o despacho. O cliente e quem vai atender foram avisados.</p>
          <Button onClick={onClose} size="lg" className="w-full">Fechar</Button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-xl bg-gray-900 p-4">
            <p className="text-[13px] text-gray-400">{b.users?.full_name || 'Cliente'} · <span className="font-mono">{b.booking_code}</span></p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-gray-50">{brl(b.total_amount)}</p>
          </div>
          <div>
            <p className="mb-2 text-[13px] font-medium text-gray-300">Como o cliente pagou?</p>
            <EscolherForma valor={forma} onChange={setForma} />
          </div>
          <p className="text-[12px] text-gray-500">Confira o dinheiro antes. Depois da baixa, a reserva vai para o despacho e entra no Financeiro.</p>
          {erro && <p role="alert" className="text-sm text-red-400">{erro}</p>}
          <Button size="lg" className="w-full" disabled={!forma || ocupado} onClick={() => baixa.mutate()}>
            {baixa.isPending ? 'Registrando…' : forma ? `Recebi ${brl(b.total_amount)}` : 'Escolha a forma'}
          </Button>
          {cancelando ? (
            <div className="rounded-xl border border-red-900/60 p-3 text-center">
              <p className="text-[13px] text-gray-300">Cancelar esta reserva? O aviso sai só no app: confirme com o cliente pelo WhatsApp.</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Button variant="secondary" disabled={ocupado} onClick={() => setCancelando(false)}>Voltar</Button>
                <Button variant="danger" disabled={ocupado} onClick={() => cancelar.mutate()}>{cancelar.isPending ? 'Cancelando…' : 'Sim, cancelar'}</Button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setCancelando(true)} className="w-full py-1 text-[13px] text-gray-500 hover:text-red-300">O cliente desistiu · cancelar reserva</button>
          )}
        </div>
      )}
    </Modal>
  )
}
