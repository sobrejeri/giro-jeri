import { useState, useEffect, useRef, useCallback } from 'react'
import { useLocation, useNavigate, Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Copy, Check, Clock, QrCode, RefreshCw, ArrowRight, Landmark, FlaskConical, Zap } from 'lucide-react'
import QRCode from 'qrcode'
import { api } from '../../lib/api'
import Desafio3DS from '../../components/Desafio3DS'

function fmt(v) { return Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) }

function getRemainingSeconds(expiresAt) {
  if (!expiresAt) return null

  const expiresMs = new Date(expiresAt).getTime()
  if (Number.isNaN(expiresMs)) return null

  return Math.max(0, Math.floor((expiresMs - Date.now()) / 1000))
}

function useCountdown(expiresAt) {
  const [secs, setSecs] = useState(() => getRemainingSeconds(expiresAt))

  useEffect(() => {
    if (!expiresAt) {
      setSecs(null)
      return
    }

    const calc = () => getRemainingSeconds(expiresAt)

    setSecs(calc())

    const t = setInterval(() => {
      setSecs(calc())
    }, 1000)

    return () => clearInterval(t)
  }, [expiresAt])

  if (secs === null) {
    return { secs: null, display: '--:--' }
  }

  const m = Math.floor(secs / 60).toString().padStart(2, '0')
  const s = (secs % 60).toString().padStart(2, '0')

  return { secs, display: `${m}:${s}` }
}

// ── Manual payment (no gateway) ───────────────────────────
function ManualPayment({ state }) {
  const navigate = useNavigate()
  const { t }    = useTranslation()
  const [copied,        setCopied]        = useState(false)
  const [simLoading,    setSimLoading]    = useState(false)
  const [simError,      setSimError]      = useState('')
  const { booking_code, amount, total_price, pix_key, pix_key_type, bank_name, bank_agency, bank_account, bank_account_type, payment_id, booking_id } = state
  const value = amount || total_price

  function handleCopy() {
    if (!pix_key) return
    navigator.clipboard.writeText(pix_key).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    })
  }

  async function handleSimulate() {
    if (!payment_id) return
    setSimLoading(true)
    setSimError('')
    try {
      await api.simulatePaymentApprove(payment_id)
      navigate('/checkout/sucesso', { state: { ...state, booking_id } })
    } catch (err) {
      setSimError(err.message || 'Erro ao simular pagamento')
    } finally {
      setSimLoading(false)
    }
  }

  return (
    <div className="min-h-screen">
      <header className="bg-white px-4 pt-12 pb-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
        <h1 className="text-lg font-bold text-gray-900">{t('payment.manual.title')}</h1>
        <p className="text-[12px] text-gray-400 mt-1">
          {t('payment.manual.booking', { defaultValue: 'Reserva' })} <span className="font-mono font-bold text-gray-600">{booking_code}</span>
          {value ? ` · R$ ${fmt(value)}` : ''}
        </p>
      </header>

      <main className="px-4 pt-4 pb-24 space-y-4">

        {/* Instrução principal */}
        <div className="bg-brand/5 border border-brand/20 rounded-2xl p-4">
          <p className="text-[14px] font-bold text-gray-900 mb-1">{t('payment.manual.instruction')}</p>
          <p className="text-[12px] text-gray-500 leading-relaxed">{t('payment.manual.instructionSub')}</p>
        </div>

        {/* Valor */}
        {value > 0 && (
          <div className="bg-white rounded-2xl shadow-[0_1px_4px_rgba(0,0,0,0.05)] p-4 flex items-center justify-between">
            <p className="text-[13px] text-gray-500">{t('payment.manual.transferAmount')}</p>
            <p className="text-[22px] font-bold text-brand">R$ {fmt(value)}</p>
          </div>
        )}

        {/* Chave PIX */}
        {pix_key ? (
          <div className="bg-white rounded-2xl shadow-[0_1px_4px_rgba(0,0,0,0.05)] p-4 space-y-3">
            <div className="flex items-center gap-2 mb-1">
              <QrCode size={16} className="text-brand" />
              <p className="text-[13px] font-bold text-gray-900">{t('payment.manual.pixKey')}</p>
            </div>
            <div>
              <p className="text-[11px] text-gray-400 mb-1">{t(`payment.pixKeyTypes.${pix_key_type}`, { defaultValue: 'Chave' })}</p>
              <div className="bg-gray-50 rounded-xl px-3 py-2.5 flex items-center gap-2 border border-gray-100">
                <p className="text-[13px] font-mono font-semibold text-gray-800 flex-1 break-all">{pix_key}</p>
              </div>
            </div>
            <button
              onClick={handleCopy}
              className={`w-full flex items-center justify-center gap-2 rounded-xl py-3 font-bold text-[14px] transition-all active:scale-[0.98] ${
                copied ? 'bg-green-500 text-white' : 'bg-brand text-white'
              }`}
            >
              {copied ? <><Check size={15} /> {t('payment.manual.copiedBtn')}</> : <><Copy size={15} /> {t('payment.manual.copyBtn')}</>}
            </button>
          </div>
        ) : (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3">
            <p className="text-[12px] text-amber-700 font-medium">{t('payment.manual.noPix')}</p>
          </div>
        )}

        {/* Dados bancários (se disponíveis) */}
        {bank_name && (
          <div className="bg-white rounded-2xl shadow-[0_1px_4px_rgba(0,0,0,0.05)] p-4 space-y-2">
            <div className="flex items-center gap-2 mb-2">
              <Landmark size={15} className="text-gray-400" />
              <p className="text-[13px] font-bold text-gray-900">{t('payment.manual.bankDetails')}</p>
            </div>
            {[
              { label: t('payment.manual.bankName'),   value: bank_name },
              { label: t('payment.manual.bankAgency'), value: bank_agency },
              { label: t('payment.manual.bankAccount'), value: bank_account ? `${bank_account} (${bank_account_type === 'poupanca' ? t('payment.manual.bankPoupanca') : t('payment.manual.bankCorrente')})` : null },
            ].filter((r) => r.value).map((row) => (
              <div key={row.label} className="flex items-center justify-between text-[13px]">
                <span className="text-gray-400">{row.label}</span>
                <span className="font-semibold text-gray-800">{row.value}</span>
              </div>
            ))}
          </div>
        )}

        {/* Botão de teste — só aparece quando não há chave PIX real */}
        {!pix_key && payment_id && (
          <div className="bg-yellow-50 border border-yellow-200 rounded-2xl p-4 space-y-3">
            <div className="flex items-start gap-2">
              <FlaskConical size={14} className="text-yellow-600 shrink-0 mt-0.5" />
              <p className="text-[12px] text-yellow-700 font-medium">{t('payment.manual.testMode')}</p>
            </div>
            {simError && <p className="text-[11px] text-red-500">{simError}</p>}
            <button
              onClick={handleSimulate}
              disabled={simLoading}
              className="w-full flex items-center justify-center gap-2 bg-yellow-500 text-white font-bold rounded-xl py-3 text-[14px] active:scale-[0.98] transition-transform disabled:opacity-60"
            >
              <Zap size={15} />
              {simLoading ? t('payment.manual.simulating') : t('payment.manual.simulateBtn')}
            </button>
          </div>
        )}

        {/* Passos */}
        <div className="bg-white rounded-2xl shadow-[0_1px_4px_rgba(0,0,0,0.05)] p-4 space-y-3">
          <p className="text-[13px] font-bold text-gray-900">{t('payment.manual.howToFinish')}</p>
          {[
            t('payment.manual.step1'),
            t('payment.manual.step2', { amount: value ? fmt(value) : '—' }),
            t('payment.manual.step3'),
            t('payment.manual.step4'),
            t('payment.manual.step5'),
          ].map((step, i) => (
            <div key={i} className="flex items-start gap-3">
              <div className="w-5 h-5 rounded-full bg-brand/10 flex items-center justify-center shrink-0 mt-0.5">
                <span className="text-[10px] font-bold text-brand">{i + 1}</span>
              </div>
              <p className="text-[12px] text-gray-600 leading-relaxed">{step}</p>
            </div>
          ))}
        </div>

        {/* Status da reserva */}
        <div className="bg-blue-50 rounded-2xl p-3.5 border border-blue-100">
          <div className="flex items-start gap-2.5">
            <Clock size={15} className="text-blue-500 shrink-0 mt-0.5" />
            <p className="text-[12px] text-blue-700 leading-relaxed">{t('payment.manual.statusNote')}</p>
          </div>
        </div>
      </main>

      <div className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] bg-white border-t border-gray-100 z-30 px-4 pt-3 pb-6 shadow-[0_-4px_12px_rgba(0,0,0,0.06)]">
        <Link
          to="/minhas-reservas"
          className="w-full flex items-center justify-center gap-2 bg-brand text-white font-bold rounded-2xl py-4 text-[15px] active:scale-[0.98] transition-transform"
        >
          {t('payment.manual.viewBookings')} <ArrowRight size={16} />
        </Link>
      </div>
    </div>
  )
}

// ── Débito com autenticação do emissor (3-D Secure) ──────
// Tela própria, não a do PIX: aqui não há QR nem código para copiar, e sim a
// página do banco do cliente. Só o que é verdade nesta situação aparece.
//
// O desfecho vem da consulta de status, não do iframe: o banco responde ao
// Mercado Pago, e o iframe é de outro domínio — não temos como ler nada dele.
function PagamentoComDesafio({ state }) {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [status, setStatus] = useState('pending')
  const pollRef = useRef(null)

  const consultar = useCallback(async () => {
    if (!state.payment_id) return
    try {
      const r = await api.getPaymentStatus(state.payment_id)
      if (r?.status === 'approved') {
        setStatus('approved')
        clearInterval(pollRef.current)
        setTimeout(() => navigate('/checkout/sucesso', { state: { ...state, booking_id: state.booking_id } }), 800)
      } else if (['failed', 'rejected', 'cancelled', 'expired'].includes(r?.status)) {
        setStatus(r.status)
        clearInterval(pollRef.current)
      }
    } catch { /* rede instável no polling não muda a tela */ }
  }, [state, navigate])

  useEffect(() => {
    pollRef.current = setInterval(consultar, 4000)
    return () => clearInterval(pollRef.current)
  }, [consultar])

  if (status === 'approved') {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="text-center">
          <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4 animate-bounce">
            <Check size={36} className="text-green-500" strokeWidth={2.5} />
          </div>
          <p className="text-[20px] font-bold text-gray-900">{t('payment.gateway.approved')}</p>
          <p className="text-[14px] text-gray-500 mt-1">{t('payment.gateway.approvedSub')}</p>
        </div>
      </div>
    )
  }

  if (status !== 'pending') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6">
        <div className="w-20 h-20 bg-red-100 rounded-full flex items-center justify-center mb-4">
          <Clock size={32} className="text-red-400" />
        </div>
        <p className="text-[20px] font-bold text-gray-900 mb-1">{t('payment.gateway.failed')}</p>
        <p className="text-[13px] text-gray-500 mb-6 text-center max-w-xs">
          A autenticação não foi concluída. Sua reserva está guardada — dá para
          tentar de novo, com este cartão ou outro.
        </p>
        <button
          onClick={() => navigate(-2)}
          className="bg-brand text-white font-bold rounded-2xl px-8 py-3.5 text-[14px] active:scale-[0.98] transition-transform"
        >
          {t('payment.gateway.retryBtn')}
        </button>
      </div>
    )
  }

  return (
    <div className="min-h-screen">
      <header className="bg-white px-4 pt-12 pb-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
        <h1 className="text-lg font-bold text-gray-900">{t('payment.gateway.title')}</h1>
      </header>
      <main className="px-4 py-4 space-y-3">
        <Desafio3DS url={state.challenge_url} creq={state.challenge_creq} />
        <p className="text-[12px] text-gray-400 text-center leading-relaxed">
          Não feche esta tela. Assim que o banco confirmar, seguimos sozinhos.
        </p>
      </main>
    </div>
  )
}

// ── Gateway payment (QR code polling) ────────────────────
// ── Volta do Checkout Pro ────────────────────────────────────────────────────
// O cliente volta do Mercado Pago por um LINK, não pelo navigate() do app —
// então não existe `location.state`. O que existe é `?p=<id do pagamento>`, que
// nós mesmos colocamos no back_url. Esta tela consulta esse id até o desfecho.
//
// O retorno do navegador NÃO confirma nada: o cliente pode fechar a aba antes,
// ou voltar com o pagamento ainda em análise. Quem confirma é o webhook e este
// polling — o mesmo caminho do PIX, que já funciona.
function VoltandoDoCheckout({ paymentId, statusDaUrl }) {
  const navigate = useNavigate()
  // O Mercado Pago acrescenta o desfecho ao link de retorno
  // (?status=rejected&collection_status=...). Isso serve para FALAR com o
  // cliente na hora — quem foi recusado não pode ficar dois minutos olhando
  // "confirmando seu pagamento" para só então saber que não passou.
  //
  // Mas NÃO decide nada: é um parâmetro de URL, que qualquer um edita. Quem
  // confirma continua sendo o servidor, e o polling segue rodando por baixo —
  // inclusive porque o MP pode dizer 'rejected' de uma tentativa e o cliente
  // ter pago em outra.
  const recusaNaUrl = ['rejected', 'failure', 'cancelled', 'null'].includes(String(statusDaUrl || ''))
  const [status, setStatus] = useState(recusaNaUrl ? 'rejected' : 'pending')

  useEffect(() => {
    let vivo = true
    let tentativas = 0
    const consultar = async () => {
      try {
        const r = await api.getPaymentStatus(paymentId)
        if (!vivo) return false
        if (r?.status === 'approved') {
          setStatus('approved')
          setTimeout(() => navigate('/checkout/sucesso', { state: { booking_id: r.booking_id, booking_code: r.booking_code } }), 800)
          return true
        }
        if (r?.status === 'rejected' || r?.status === 'expired') { setStatus(r.status); return true }
        // O servidor ainda diz 'pending' e a URL dizia recusado: mantém a
        // mensagem de recusa, mas segue consultando. Se o cliente tiver pago em
        // outra tentativa, a aprovação chega e corrige a tela sozinha.
      } catch { /* rede instável: a próxima volta tenta de novo */ }
      // Girar para sempre é pior que dizer "não sei ainda": depois de ~2min o
      // desfecho não vem mais por aqui, e o cliente precisa de uma saída em vez
      // de uma tela que nunca termina. A reserva ainda é confirmada pelo
      // webhook — o que acaba é a espera, não o pagamento.
      if (++tentativas >= 30) { setStatus('demorando'); return true }
      return false
    }
    consultar()
    const t = setInterval(async () => { if (await consultar()) clearInterval(t) }, 4000)
    return () => { vivo = false; clearInterval(t) }
  }, [paymentId, navigate])

  if (status === 'demorando') {
    return (
      <div className="min-h-screen flex items-center justify-center px-6">
        <div className="text-center max-w-sm">
          <p className="text-[17px] font-bold text-gray-900 mb-2">Ainda confirmando</p>
          <p className="text-[13px] text-gray-600 leading-relaxed mb-5">
            O pagamento ainda não foi confirmado. Se o valor foi debitado, a reserva
            aparece em Minhas Reservas em alguns minutos — não pague de novo sem conferir lá.
          </p>
          <Link to="/minhas-reservas" className="text-[14px] font-semibold text-brand">Ver minhas reservas</Link>
        </div>
      </div>
    )
  }

  const recusado = status === 'rejected' || status === 'expired'
  return (
    <div className="min-h-screen flex items-center justify-center px-6">
      <div className="text-center max-w-sm">
        {recusado ? (
          <>
            <p className="text-[17px] font-bold text-gray-900 mb-2">Pagamento não concluído</p>
            <p className="text-[13px] text-gray-600 leading-relaxed mb-5">
              {status === 'expired'
                ? 'O prazo para pagar expirou. Você pode tentar de novo pela sua reserva.'
                : 'O pagamento não foi aprovado e nenhum valor foi cobrado. Você pode tentar com outro cartão, ou pagar por PIX — que costuma passar quando o cartão é recusado por segurança.'}
            </p>
            <Link to="/minhas-reservas" className="text-[14px] font-semibold text-brand">Ver minhas reservas</Link>
          </>
        ) : (
          <>
            <div className="w-8 h-8 border-2 border-gray-200 border-t-brand rounded-full animate-spin mx-auto mb-4" />
            <p className="text-[15px] font-semibold text-gray-900 mb-1">
              {status === 'approved' ? 'Pagamento confirmado' : 'Confirmando seu pagamento…'}
            </p>
            <p className="text-[13px] text-gray-500 leading-relaxed">
              Pode levar alguns instantes. Não feche esta tela.
            </p>
          </>
        )}
      </div>
    </div>
  )
}

export default function CheckoutProcessando() {
  const { state } = useLocation()
  // O Pix de sinal fica na própria tela PixSinal e nunca usa estes dados legados.
  if (state && (state.pix_code || state.qr_base64 || state.manual_mode)) {
    return (
      <section role="alert" className="mx-auto max-w-md p-6 space-y-3">
        <h1 className="text-lg font-bold">Não pague este Pix</h1>
        <p>Este código foi emitido pelo fluxo antigo. Confira a reserva antes de pagar o sinal.</p>
        <p>Se já pagou, não faça outro pagamento. Confira a situação em Minhas Reservas.</p>
        <Link to="/minhas-reservas" className="block text-brand font-bold">Minhas reservas</Link>
      </section>
    )
  }
  return <CheckoutProcessandoLegado />
}

function CheckoutProcessandoLegado() {
  const navigate  = useNavigate()
  const { state } = useLocation()
  const { t }     = useTranslation()
  const [copied, setCopied]     = useState(false)
  const [status, setStatus]     = useState('pending')
  const [generatedQr, setGeneratedQr] = useState(null)
  const pollRef = useRef(null)

  // Precisa vir ANTES do `if (!state)`: quem volta do Mercado Pago chega sem
  // state nenhum, e seria mandado para a home no meio de um pagamento.
  const paramsDaUrl = new URLSearchParams(window.location.search)
  const pagamentoDaUrl = paramsDaUrl.get('p')
  if (!state && pagamentoDaUrl) {
    return (
      <VoltandoDoCheckout
        paymentId={pagamentoDaUrl}
        statusDaUrl={paramsDaUrl.get('status') || paramsDaUrl.get('collection_status')}
      />
    )
  }

  if (!state) { navigate('/'); return null }

  // Manual mode: delegate to static PIX display
  if (state.manual_mode) return <ManualPayment state={state} />

  // Débito parado no banco do cliente: tela própria, sem QR nem contagem.
  if (state.challenge_url) return <PagamentoComDesafio state={state} />

  const { pix_code, qr_base64, expires_at, payment_id, booking_code, total_price, amount, test_mode } = state
  const value = amount || total_price
  const { secs, display: countdown } = useCountdown(expires_at)

  // Quando o Mercado Pago não envia qr_base64, geramos o QR Code localmente
  // usando o código Pix copia e cola (pix_code).
  useEffect(() => {
    if (qr_base64 || !pix_code) {
      setGeneratedQr(null)
      return
    }

    let active = true

    QRCode.toDataURL(pix_code, {
      width: 320,
      margin: 2,
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setGeneratedQr(url)
      })
      .catch((err) => {
        console.error('[pix] erro ao gerar QR Code local:', err)
        if (active) setGeneratedQr(null)
      })

    return () => {
      active = false
    }
  }, [pix_code, qr_base64])

  // Test mode: count down to auto-approval (15s from payment creation)
  const [testSecsLeft, setTestSecsLeft] = useState(() => {
    if (!test_mode || !payment_id) return 0
    return 15
  })
  useEffect(() => {
  if (!expires_at) return

  const expiresMs = new Date(expires_at).getTime()
  if (Number.isNaN(expiresMs)) return

  if (Date.now() >= expiresMs) {
    clearInterval(pollRef.current)
    setStatus('expired')
  }
}, [secs, expires_at])

  const poll = useCallback(async () => {
    if (!payment_id) return
    try {
      const r = await api.getPaymentStatus(payment_id)
      if (!r) return
      if (r.status === 'approved') {
        setStatus('approved')
        clearInterval(pollRef.current)
        setTimeout(() => navigate('/checkout/sucesso', { state: { ...state, booking_id: state.booking_id } }), 800)
      } else if (['expired', 'failed', 'cancelled'].includes(r.status)) {
        setStatus(r.status)
        clearInterval(pollRef.current)
      }
    } catch { /* network error, try again */ }
  }, [payment_id, navigate, state])

  useEffect(() => {
    // Modo de teste: verifica a cada 1s para aprovação instantânea
    pollRef.current = setInterval(poll, test_mode ? 1000 : 4000)
    return () => clearInterval(pollRef.current)
  }, [poll, test_mode])

  useEffect(() => {
    if (secs === 0 && expires_at) {
      clearInterval(pollRef.current)
      setStatus('expired')
    }
  }, [secs, expires_at])

  function handleCopy() {
    if (!pix_code) return
    navigator.clipboard.writeText(pix_code).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    })
  }

  if (status === 'approved') {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="text-center">
          <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4 animate-bounce">
            <Check size={36} className="text-green-500" strokeWidth={2.5} />
          </div>
          <p className="text-[20px] font-bold text-gray-900">{t('payment.gateway.approved')}</p>
          <p className="text-[14px] text-gray-500 mt-1">{t('payment.gateway.approvedSub')}</p>
        </div>
      </div>
    )
  }

  if (status === 'expired' || status === 'failed') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6">
        <div className="w-20 h-20 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
          <Clock size={32} className="text-red-400" />
        </div>
        <p className="text-[20px] font-bold text-gray-900 mb-1">
          {status === 'expired' ? t('payment.gateway.expired') : t('payment.gateway.failed')}
        </p>
        <p className="text-[13px] text-gray-500 mb-6 text-center">
          {status === 'expired' ? t('payment.gateway.expiredSub') : t('payment.gateway.failedSub')}
        </p>
        <button
          onClick={() => navigate(-2)}
          className="bg-brand text-white font-bold rounded-2xl px-8 py-3.5 text-[14px] active:scale-[0.98] transition-transform"
        >
          {t('payment.gateway.retryBtn')}
        </button>
      </div>
    )
  }

  return (
    <div className="min-h-screen">
      <header className="bg-white px-4 pt-12 pb-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
        <div className="flex items-center justify-between">
          <h1 className="text-lg font-bold text-gray-900">{t('payment.gateway.title')}</h1>
          <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] font-bold ${secs < 120 ? 'bg-red-100 text-red-600' : 'bg-orange-100 text-brand'}`}>
            <Clock size={12} />
            {countdown}
          </div>
        </div>
        <p className="text-[12px] text-gray-400 mt-1">
          Reserva <span className="font-mono font-bold text-gray-600">{booking_code}</span>
          {value ? ` · R$ ${fmt(value)}` : ''}
        </p>
      </header>

      <main className="px-4 pt-4 pb-10 space-y-4">

        {/* Test mode banner */}
        {test_mode && (
          <div className="bg-yellow-50 border border-yellow-300 rounded-2xl px-4 py-3 flex items-start gap-3">
            <FlaskConical size={16} className="text-yellow-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-[13px] font-bold text-yellow-800">{t('payment.gateway.testMode')}</p>
              <p className="text-[12px] text-yellow-700 mt-0.5">{t('payment.gateway.testModeSub')}</p>
            </div>
          </div>
        )}

        {/* QR Code */}
        <div className="bg-white rounded-2xl shadow-[0_1px_4px_rgba(0,0,0,0.05)] p-5 flex flex-col items-center">
          <p className="text-[13px] font-semibold text-gray-700 mb-4">{t('payment.gateway.scanQR')}</p>
          {qr_base64 ? (
            <img
              src={`data:image/png;base64,${qr_base64}`}
              alt="QR PIX"
              className="w-52 h-52 rounded-xl"
            />
          ) : generatedQr ? (
            <img
              src={generatedQr}
              alt="QR PIX"
              className="w-52 h-52 rounded-xl"
            />
          ) : pix_code ? (
            <div className="w-52 h-52 bg-gray-50 border-2 border-dashed border-gray-200 rounded-xl flex flex-col items-center justify-center gap-2">
              <QrCode size={48} className="text-gray-300" />
              <p className="text-[11px] text-gray-400 text-center">
                Gerando QR Code...
              </p>
            </div>
          ) : (
            <div className="w-52 h-52 bg-gray-50 border-2 border-dashed border-gray-200 rounded-xl flex flex-col items-center justify-center gap-2">
              <QrCode size={48} className="text-gray-300" />
              <p className="text-[11px] text-gray-400 text-center">
                Não foi possível carregar o QR Code. Use o Pix copia e cola abaixo.
              </p>
            </div>
          )}
          <div className="flex items-center gap-2 mt-4 text-[11px] text-gray-400">
            <RefreshCw size={11} className="animate-spin" />
            {t('payment.gateway.checking')}
          </div>
        </div>

        {/* PIX Copia e Cola */}
        {pix_code && (
          <div className="bg-white rounded-2xl shadow-[0_1px_4px_rgba(0,0,0,0.05)] p-4">
            <p className="text-[13px] font-semibold text-gray-700 mb-2">{t('payment.gateway.copyPaste')}</p>
            <div className="bg-gray-50 rounded-xl px-3 py-2.5 flex items-center gap-2 border border-gray-100">
              <p className="text-[11px] text-gray-500 font-mono flex-1 break-all line-clamp-2">{pix_code}</p>
            </div>
            <button
              onClick={handleCopy}
              className={`mt-2.5 w-full flex items-center justify-center gap-2 rounded-xl py-3 font-bold text-[14px] transition-all active:scale-[0.98] ${
                copied ? 'bg-green-500 text-white' : 'bg-brand text-white'
              }`}
            >
              {copied ? <><Check size={16} /> {t('payment.gateway.copiedBtn')}</> : <><Copy size={16} /> {t('payment.gateway.copyBtn')}</>}
            </button>
          </div>
        )}

        {/* Instruções */}
        <div className="bg-white rounded-2xl shadow-[0_1px_4px_rgba(0,0,0,0.05)] p-4 space-y-3">
          <p className="text-[13px] font-bold text-gray-900">{t('payment.gateway.howToPay')}</p>
          {[
            t('payment.gateway.step1'),
            t('payment.gateway.step2'),
            t('payment.gateway.step3'),
            t('payment.gateway.step4'),
          ].map((step, i) => (
            <div key={i} className="flex items-start gap-3">
              <div className="w-5 h-5 rounded-full bg-brand/10 flex items-center justify-center shrink-0 mt-0.5">
                <span className="text-[10px] font-bold text-brand">{i + 1}</span>
              </div>
              <p className="text-[12px] text-gray-600">{step}</p>
            </div>
          ))}
        </div>
      </main>
    </div>
  )
}
