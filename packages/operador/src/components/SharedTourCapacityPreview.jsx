import { useState } from 'react'
import { api } from '../lib/api'

const notices = {
  blocked: 'Saída bloqueada na agenda.',
  insufficient_capacity: 'Lotação restante insuficiente para este grupo.',
  unregistered_departure: 'Sem lotação registrada para esta saída. Encaminhe para revisão manual.',
  invalid_capacity: 'Há uma divergência na lotação. Encaminhe para revisão manual.',
}

export default function SharedTourCapacityPreview({ bookingId }) {
  const [loading, setLoading] = useState(false)
  const [text, setText] = useState('')
  async function consultar() {
    setLoading(true)
    setText('')
    try {
      const result = await api.getSharedTourCapacity(bookingId)
      setText(result?.state === 'registered_capacity'
        ? 'O cadastro indica lugares para o grupo. Nenhuma vaga foi bloqueada.'
        : (notices[result?.reason] || 'Não foi possível conferir a lotação. Encaminhe para revisão manual.'))
    } catch {
      setText('Não foi possível conferir a lotação. Encaminhe para revisão manual.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-1 rounded-xl border border-blue-100 bg-blue-50 p-3 text-xs">
      <button type="button" onClick={consultar} disabled={loading}
        className="font-semibold text-blue-800 underline underline-offset-2 disabled:opacity-60">
        {loading ? 'Consultando…' : 'Consultar lotação'}
      </button>
      {text && <p role="status" className="text-slate-800">{text}</p>}
      <p className="text-gray-600">Consulta informativa. Não aceita o pedido nem reserva vaga.</p>
    </div>
  )
}
