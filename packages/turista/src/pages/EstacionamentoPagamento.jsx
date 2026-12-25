import { useMemo, useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CreditCard, ParkingSquare } from 'lucide-react'
import { format } from 'date-fns'
import { api } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import { FormularioCartaoPagarme } from './checkout/CheckoutPayment'
import { tabelaDeParcelas } from '../lib/parcelamento'
import Miniatura from '../components/Miniatura'
import { BOTAO_CHEIO, CARTAO, COLUNAS_PC, LATERAL_PC, CodigoPix, Contagem, Esperando, NotaSegura, SeloPix, TopoCheckout } from './checkout/pecas'

const fmt = (v) => `R$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
const quando = (iso) => { try { return format(new Date(iso), 'dd/MM, HH:mm') } catch { return null } }

/** Marca de escolhido, igual no Pix e no cartão. */
const Marca = ({ on }) => (
  <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${on ? 'border-brand' : 'border-gray-400'}`}>
    {on && <span className="h-2.5 w-2.5 rounded-full bg-brand" />}
  </span>
)

export default function EstacionamentoPagamento() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth() || {}
  const idemKey = useMemo(() => `park-pay-${id}-${(crypto?.randomUUID?.() || Date.now())}`, [id])
  const qc = useQueryClient()
  const [escolhido, setMetodo] = useState(undefined) // 'cartao' | 'pix' | null (fechou)

  const { data: r, isLoading } = useQuery({ queryKey: ['parking-res', id], queryFn: () => api.parkingReservation(id) })
  const { data: settings } = useQuery({ queryKey: ['public-settings'], queryFn: () => api.getPublicSettings() })
  const publicKey = settings?.payment_pagarme_public_key
  const maxParcelas = Number(settings?.payment_max_installments) || 12
  // Formas ligadas no admin (mesma config dos passeios). Pix exige MP configurado.
  const pixAtivo = String(settings?.payment_method_pix ?? 'true') !== 'false'
  const cartaoAtivo = !!publicKey
  // Só o Pix ligado: já abre nele, sem um toque à toa.
  const metodo = escolhido === undefined ? (settings && pixAtivo && !cartaoAtivo ? 'pix' : null) : escolhido

  if (isLoading) return <p className="p-6 text-center text-gray-400 text-sm">Carregando…</p>
  if (!r) return <p className="p-6 text-center text-gray-400 text-sm">Reserva não encontrada.</p>
  const podePagar = r.status === 'accepted_awaiting_payment' && r.payment_status !== 'paid'

  // Pago: descarta a cópia guardada das reservas. Sem isto "Minhas Reservas"
  // abria com o botão de pagar numa vaga já paga.
  function pago() {
    for (const chave of [['parking-my'], ['parking-res', id]]) qc.removeQueries({ queryKey: chave })
    navigate('/minhas-reservas', { replace: true })
  }

  async function onPagarCartao(fields) {
    const resp = await api.parkingPay(id, { card_token: fields.card_token, parcelas: Number(fields.installments) || 1, idempotency_key: idemKey })
    if (resp?.ok || resp?.already) { pago(); return { status: 'approved' } }
    if (resp?.refund_pending) return { status: 'rejected', message_key: 'payment.rejected.generic' }
    return { status: 'rejected' }
  }

  const periodo = [['Entrada', quando(r.start_at)], ['Saída', quando(r.end_at)], ['Diárias', r.units]].filter(([, v]) => v)
  return (
    <div className="min-h-screen bg-[#f1f2f4] pb-10 max-lg:-mb-[68px] max-lg:pb-28">
      <TopoCheckout titulo="Pagamento" onVoltar={() => navigate(-1)} passo={podePagar ? 3 : 0} />

      <main className={COLUNAS_PC}>
        <aside className={`${LATERAL_PC} lg:top-20`}>
        <section className={`${CARTAO} p-4`}>
          <div className="flex items-center gap-3">
            <Miniatura Icone={ParkingSquare} />
            <div className="min-w-0 flex-1">
              <p className="text-[12px] text-gray-600">Vaga reservada</p>
              <h2 className="text-[17px] font-bold leading-snug text-gray-900">Estacionamento</h2>
              <p className="text-[12px] text-gray-600">{r.code}</p>
            </div>
          </div>
          <dl className="mt-4 flex gap-3 rounded-xl bg-gray-50 px-3.5 py-3">
            {periodo.map(([rotulo, v]) => <div key={rotulo} className="min-w-0 flex-1 last:flex-none">
              <dt className="text-[12px] text-gray-600">{rotulo}</dt><dd className="text-[14px] font-bold text-gray-900">{v}</dd>
            </div>)}
          </dl>
        </section>
        <div className="order-1"><NotaSegura>Pagamento seguro. Você recebe a confirmação após o pagamento.</NotaSegura></div>
        </aside>

        {!podePagar ? (
          <p className="rounded-2xl bg-amber-50 p-4 text-[14px] leading-snug text-amber-900">Esta reserva não está liberada para pagamento.</p>
        ) : (
          <section className={CARTAO}>
            <div className="flex items-baseline justify-between gap-3 border-b border-gray-200 p-4">
              <h2 className="text-[14px] text-gray-600">Total a pagar</h2>
              <p className="whitespace-nowrap text-[24px] font-bold leading-tight text-gray-900">{fmt(r.total_amount)}</p>
            </div>
            <div className="space-y-3 p-4">
            {pixAtivo && cartaoAtivo && <p className="text-[15px] font-bold text-gray-900">Escolha como pagar</p>}

            {/* Pix */}
            {pixAtivo && (
              <BlocoPix
                id={id}
                total={r.total_amount}
                emailPadrao={user?.email || ''}
                precisaEmail={!user?.email}
                unico={!cartaoAtivo}
                aberto={metodo === 'pix'}
                onAbrir={() => setMetodo(metodo === 'pix' ? null : 'pix')}
                onPago={pago}
              />
            )}

            {/* Cartão */}
            {cartaoAtivo && (
              <div>
                <button type="button" aria-expanded={metodo === 'cartao'} onClick={() => setMetodo(metodo === 'cartao' ? null : 'cartao')}
                  className={`flex min-h-[60px] w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left ${metodo === 'cartao' ? 'border-brand bg-brand/5' : 'border-gray-300'}`}>
                  <Marca on={metodo === 'cartao'} />
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-100"><CreditCard size={18} className="text-gray-800" /></span>
                  <span className="flex-1"><span className="block text-[15px] font-semibold leading-tight text-gray-900">Cartão de crédito</span><span className="block text-[12px] text-gray-600">Parcele em até {maxParcelas}x</span></span>
                </button>
                {metodo === 'cartao' && (
                  <div className="mt-3">
                    <FormularioCartaoPagarme amount={Number(r.total_amount)} publicKey={publicKey} maxParcelas={maxParcelas} onPagar={onPagarCartao} installmentFees={tabelaDeParcelas(settings?.payment_installment_fees)} />
                  </div>
                )}
              </div>
            )}

            {!pixAtivo && !cartaoAtivo && (
              <p className="text-[14px] text-amber-800">Nenhuma forma de pagamento disponível no momento.</p>
            )}
            </div>
          </section>
        )}
      </main>
    </div>
  )
}

// ── Bloco de Pix: escolhe, gera QR e fica consultando até confirmar ───────────
function BlocoPix({ id, total, emailPadrao, precisaEmail, unico, aberto, onAbrir, onPago }) {
  const [email, setEmail] = useState(emailPadrao)
  const [pix, setPix] = useState(null) // { pix_code, qr_base64, expires_at }
  const [gerando, setGerando] = useState(false)
  const [erro, setErro] = useState('')

  const emailOk = !precisaEmail || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || '')

  // Confere até confirmar enquanto o bloco estiver aberto. Fechar e abrir de novo
  // (para olhar o cartão) volta a conferir, e voltar do app do banco confere na hora.
  const vigia = aberto && !!pix
  useEffect(() => {
    if (!vigia) return undefined
    let ativo = true
    const conferir = () => api.parkingPixStatus(id).then((s) => { if (ativo && s?.paid) { ativo = false; onPago?.() } }).catch(() => { /* tenta de novo */ })
    const volta = () => { if (document.visibilityState === 'visible') conferir() }
    const relogio = setInterval(conferir, 4000)
    document.addEventListener('visibilitychange', volta)
    return () => { ativo = false; clearInterval(relogio); document.removeEventListener('visibilitychange', volta) }
  }, [vigia, id]) // eslint-disable-line react-hooks/exhaustive-deps

  async function gerar() {
    setErro(''); setGerando(true)
    try {
      const resp = await api.parkingPayPix(id, precisaEmail ? { email: email.trim() } : {})
      if (resp?.already) { onPago?.(); return }
      if (!resp?.pix_code && !resp?.qr_base64) throw new Error('Não foi possível gerar o Pix.')
      setPix(resp)
    } catch (e) { setErro(e?.message || 'Não foi possível gerar o Pix.') }
    finally { setGerando(false) }
  }

  return (
    <div>
      {unico ? (
        <div className="flex items-center gap-3">
          <SeloPix />
          <p className="min-w-0 flex-1 text-[15px] font-bold text-gray-900">Pague com Pix</p>
          {pix && <Contagem ate={pix.expires_at} />}
        </div>
      ) : (
        <button type="button" aria-expanded={aberto} onClick={onAbrir}
          className={`flex min-h-[60px] w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left ${aberto ? 'border-brand bg-brand/5' : 'border-gray-300'}`}>
          <Marca on={aberto} />
          <SeloPix tamanho="h-9 w-9" />
          <span className="flex-1"><span className="block text-[15px] font-semibold leading-tight text-gray-900">Pix</span><span className="block text-[12px] text-gray-600">Aprovação na hora</span></span>
          {aberto && pix && <Contagem ate={pix.expires_at} />}
        </button>
      )}

      {(aberto || unico) && (
        <div className="mt-4 space-y-4">
          {!pix ? (
            <>
              {precisaEmail && (
                <label className="block text-[14px] font-semibold text-gray-900">Seu e-mail
                  <input type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@exemplo.com"
                    className="mt-1.5 block h-[50px] w-full rounded-xl border border-gray-300 px-3.5 text-[16px] font-normal outline-none placeholder:text-gray-500 focus:border-brand focus:ring-2 focus:ring-brand/20" />
                  <span className="mt-1 block text-[12px] font-normal text-gray-600">Obrigatório para emitir o Pix.</span>
                </label>
              )}
              {erro && <p role="alert" className="rounded-xl bg-red-50 px-3.5 py-3 text-[14px] leading-snug text-red-800">{erro}</p>}
              <button type="button" onClick={gerar} disabled={gerando || !emailOk} className={BOTAO_CHEIO}>
                {gerando ? 'Gerando o Pix…' : `Gerar Pix de ${fmt(total)}`}
              </button>
            </>
          ) : (
            <>
              <CodigoPix codigo={pix.pix_code || ''} qrBase64={pix.qr_base64} valor={fmt(total)} onErro={setErro} />
              {erro && <p role="alert" className="rounded-xl bg-red-50 px-3.5 py-3 text-[14px] leading-snug text-red-800">{erro}</p>}
              <Esperando />
            </>
          )}
        </div>
      )}
    </div>
  )
}
