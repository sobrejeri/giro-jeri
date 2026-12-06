import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import { FormularioCartaoPagarme } from './checkout/CheckoutPayment'

export default function EstacionamentoPilotoCartao() {
  const { user } = useAuth()
  const [submitted,setSubmitted] = useState(false)
  const q = useQuery({
    queryKey:['private-parking-card',user?.id],
    queryFn:api.privateParkingCardPreview,
    enabled:!!user?.id,
    retry:false,
    gcTime:0,
  })
  const preview=q.data
  const verified=preview?.proof?.state==='verified'
  const captured=preview?.proof?.state==='awaiting_receivable'
  const locked=submitted || preview?.state==='claimed'
  const ready=preview?.state==='ready' && preview?.amount_cents===100
    && preview?.currency==='BRL' && preview?.installments===1 && preview?.recipient_verified===true
    && Boolean(preview?.public_key)
  async function pay(fields) {
    // Hide the form immediately. A network failure never invites a second charge.
    setSubmitted(true)
    try {
      await api.privateParkingCardPay({card_token:fields.card_token,billing_address:fields.billing_address})
    } finally {
      await q.refetch()
    }
  }

  return <main className="mx-auto max-w-md px-4 py-8 space-y-4">
    <h1 className="text-lg font-bold">Teste privado de cartão Turiva</h1>
    {q.isLoading && <p>Conferindo acesso…</p>}
    {verified ? <p>Cartão confirmado. O Pagar.me identificou o recebível da plataforma.</p>
      : captured ? <p>Pagamento confirmado pelo Pagar.me. O recebível ainda está sendo conferido. Não pague novamente.</p>
      : locked ? <p>A tentativa já foi registrada. Não pague novamente. Consulte o status abaixo.</p>
      : ready ? <>
        <p><strong>R$ 1,00 no crédito à vista.</strong> Pagamento real de teste. Não gera reserva, vaga nem repasse ao operador.</p>
        <FormularioCartaoPagarme amount={1} maxParcelas={1} publicKey={preview.public_key}
          onPagar={pay} useProfileDocument skipCepLookup />
      </> : !q.isLoading ? <p>Este teste não está disponível para esta sessão.</p> : null}
    {locked && <button type="button" disabled={q.isFetching} className="rounded-lg border px-4 py-2"
      onClick={()=>q.refetch()}>Consultar confirmação</button>}
  </main>
}
