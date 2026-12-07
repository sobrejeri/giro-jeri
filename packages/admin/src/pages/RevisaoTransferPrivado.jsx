import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { adminRequest } from '../lib/api'

const ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const noEffects = 'A decisão registra apenas uma recomendação. Não aceita a reserva, não cobra e não despacha o transfer.'

export default function RevisaoTransferPrivado() {
  const { bookingId } = useParams()
  return <PrivateReview key={bookingId} bookingId={bookingId} />
}

function PrivateReview({ bookingId }) {
  const [snapshot, setSnapshot] = useState(null)
  const [chosen, setChosen] = useState(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const inFlight = useRef(false)
  const endpoint = '/api/private-transfer-review/v1/transfers/' + bookingId + '/review'

  useEffect(() => {
    if (!ID.test(bookingId)) return
    const controller = new AbortController()
    setBusy(true)
    adminRequest(endpoint, { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return
      if (data?.state === 'ready' && data.effect === 'none') setSnapshot(data)
      else setMessage('Revisão indisponível.')
    }).catch(() => {
      if (!controller.signal.aborted) setMessage('Janela fechada ou conta sem autorização para esta revisão.')
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false)
    })
    return () => controller.abort()
  }, [bookingId, endpoint])

  async function confirm() {
    if (inFlight.current || busy || !chosen || !snapshot || snapshot.decision) return
    inFlight.current = true
    setBusy(true)
    setMessage('')
    const verdict = chosen
    setChosen(null)
    const version = snapshot.revision
    setSnapshot(null)
    try {
      const result = await adminRequest(endpoint, { method: 'POST', body: { decision: verdict, revision: version } })
      if (result?.state === 'recorded' && result.effect === 'none') {
        setMessage(verdict === 'approve' ? 'Recomendação de aprovação registrada. A reserva não mudou.' : 'Rejeição registrada. A reserva não mudou.')
      } else {
        setMessage('Não foi possível confirmar o registro. Atualize a tela para consultar antes de tentar de novo.')
      }
    } catch {
      setMessage('O registro não foi confirmado ou a revisão mudou. Atualize a tela para consultar o resultado antes de qualquer nova tentativa.')
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }

  return (
    <main className="mx-auto max-w-xl space-y-5 px-4 py-6">
      <header>
        <p className="text-xs font-semibold uppercase">Piloto privado</p>
        <h1 className="text-2xl font-semibold">Revisão de transfer</h1>
        <p className="mt-2 text-sm">{noEffects}</p>
      </header>
      {!ID.test(bookingId) && <p role="alert">Link de revisão inválido.</p>}
      {busy && <p role="status">Consultando a revisão…</p>}
      {message && <p role="status" className="rounded border p-3">{message}</p>}
      {snapshot && (
        <section aria-labelledby="review-data" className="space-y-4 rounded border p-4">
          <h2 id="review-data" className="text-lg font-semibold">Reserva fictícia</h2>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt>Data</dt><dd>{snapshot.serviceDate.split('-').reverse().join('/')}</dd>
            <dt>Horário de Fortaleza</dt><dd>{snapshot.serviceTime.slice(0,5)}</dd>
            <dt>Passageiros</dt><dd>{snapshot.peopleCount}</dd>
            <dt>Situação</dt><dd>Aguardando aceite</dd>
          </dl>
          {snapshot.decision
            ? <p role="status">{snapshot.decision === 'approve' ? 'Recomendação de aprovação registrada.' : 'Rejeição registrada.'}</p>
            : chosen
            ? <div className="space-y-2">
                <p>Confirma registrar {chosen === 'approve' ? 'a recomendação de aprovação' : 'a rejeição'}?</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="rounded bg-slate-900 px-4 py-2 text-white" onClick={confirm}>Confirmar registro</button>
                  <button type="button" className="rounded border px-4 py-2" onClick={() => setChosen(null)}>Voltar</button>
                </div>
              </div>
            : <div className="flex flex-wrap gap-2">
                <button type="button" className="rounded bg-slate-900 px-4 py-2 text-white" onClick={() => setChosen('approve')}>Recomendar aprovação</button>
                <button type="button" className="rounded border px-4 py-2" onClick={() => setChosen('reject')}>Rejeitar no piloto</button>
              </div>}
        </section>
      )}
    </main>
  )
}
