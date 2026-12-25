import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, ChevronLeft, Clock, Copy, ShieldCheck } from 'lucide-react'

// Peças comuns do resumo, do pedido enviado e do pagamento: as três telas são o
// mesmo caminho e precisam parecer uma coisa só.

/** Sempre com centavos: a mesma quantia não pode mudar de cara de uma tela para outra. */
export const moeda = (v) => `R$\u00a0${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export const CARTAO = 'overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm'
// No computador: até 1080px, o que se faz à esquerda e o resumo à direita, parado
// enquanto a página rola. No celular as colunas somem (`contents`) e tudo volta a
// ser uma fila só, na ordem dada por order-*.
export const COLUNAS_PC = 'flex flex-col gap-3 px-4 pt-4 lg:mx-auto lg:grid lg:w-full lg:max-w-[1080px] lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-5 lg:px-6 lg:pt-6'
export const LATERAL_PC = 'contents lg:sticky lg:order-2 lg:flex lg:flex-col lg:gap-4'
/** Tela de um assunto só: no computador, uma coluna centralizada. */
export const COLUNA_UNICA_PC = 'lg:mx-auto lg:w-full lg:max-w-[728px] lg:px-6'

export const BOTAO = 'flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-[15px] font-bold leading-tight transition-transform active:scale-[0.98] disabled:active:scale-100'
export const BOTAO_CHEIO = `${BOTAO} bg-brand text-white disabled:bg-gray-200 disabled:text-gray-500`
export const BOTAO_CLARO = `${BOTAO} border border-gray-200 bg-white text-gray-800 disabled:opacity-60`

/** Topo com o título e em que passo o cliente está (1 pedido, 2 aceite, 3 pagamento; 4 = tudo feito). */
export function TopoCheckout({ titulo, onVoltar, passo, largura = 'lg:max-w-[1080px]' }) {
  const { t } = useTranslation()
  const passos = [t('checkoutPg.passos.pedido'), t('checkoutPg.passos.aceite'), t('checkoutPg.passos.pagamento')]
  return (
    <header className="sticky top-0 z-40 border-b border-gray-200 bg-white px-4 pb-3 lg:static lg:px-0" style={{ paddingTop: 'max(12px, env(safe-area-inset-top))' }}>
      <div className={`mx-auto max-w-[528px] lg:flex lg:items-center lg:justify-between lg:gap-10 lg:px-6 ${largura}`}>
      <div className="flex min-h-[44px] min-w-0 items-center gap-3">
        {onVoltar && (
          <button type="button" onClick={onVoltar} aria-label={t('checkoutPg.common.back')}
            className="-ml-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gray-100 transition-transform active:scale-95">
            <ChevronLeft size={20} className="text-gray-800" />
          </button>
        )}
        <h1 className="min-w-0 text-[19px] font-bold leading-tight text-gray-900 lg:text-[22px]">{titulo}</h1>
      </div>
      {passo > 0 && (
        <ol className="mt-2.5 grid grid-cols-3 gap-2 lg:mt-0 lg:w-[400px] lg:shrink-0">
          {passos.map((nome, i) => {
            const feito = i + 1 < passo, atual = i + 1 === passo
            return (
              <li key={nome} aria-current={atual ? 'step' : undefined}>
                <span className={`block h-1 rounded-full ${feito || atual ? 'bg-brand' : 'bg-gray-200'}`} />
                <span className={`mt-1.5 flex items-center gap-1 text-[12px] leading-tight ${atual ? 'font-bold text-gray-900' : feito ? 'font-medium text-gray-700' : 'text-gray-500'}`}>
                  {feito && <Check size={13} strokeWidth={3} className="shrink-0 text-brand" aria-hidden="true" />}{nome}
                </span>
              </li>
            )
          })}
        </ol>
      )}
      </div>
    </header>
  )
}

/** Valores em linhas: rótulo à esquerda, número à direita. */
export function Valores({ linhas, className = '' }) {
  return (
    <dl className={`space-y-2 ${className}`}>
      {linhas.filter(Boolean).map(({ rotulo, valor, forte }) => (
        <div key={rotulo} className="flex items-baseline justify-between gap-3">
          <dt className={`min-w-0 text-[14px] leading-snug ${forte ? 'font-bold text-gray-900' : 'text-gray-600'}`}>{rotulo}</dt>
          <dd className={`shrink-0 whitespace-nowrap font-bold text-gray-900 ${forte ? 'text-[18px]' : 'text-[14px]'}`}>{valor}</dd>
        </div>
      ))}
    </dl>
  )
}

export function SeloPix({ tamanho = 'h-10 w-10' }) {
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-full bg-[#32BCAD] ${tamanho}`}>
      <img src={import.meta.env.BASE_URL + 'logos/pix.svg'} alt="" aria-hidden="true" className="h-1/2 w-1/2" onError={(e) => { e.currentTarget.style.display = 'none' }} />
    </span>
  )
}

export function NotaSegura({ children }) {
  return (
    <p className="flex items-start gap-2 px-1 text-[12px] leading-snug text-gray-600">
      <ShieldCheck size={15} className="mt-px shrink-0 text-emerald-600" aria-hidden="true" /><span>{children}</span>
    </p>
  )
}

/** Quanto falta para o Pix vencer. Sem prazo conhecido, não aparece. */
export function Contagem({ ate }) {
  const fim = ate ? new Date(ate).getTime() : NaN
  const [agora, setAgora] = useState(() => Date.now())
  useEffect(() => {
    if (Number.isNaN(fim)) return undefined
    const relogio = setInterval(() => setAgora(Date.now()), 1000)
    return () => clearInterval(relogio)
  }, [fim])
  if (Number.isNaN(fim)) return null
  const s = Math.max(0, Math.ceil((fim - agora) / 1000)), acabando = s < 180
  const texto = `${s >= 3600 ? Math.floor(s / 3600) + ':' : ''}${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
  return (
    <span role="timer" className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-bold tabular-nums ${acabando ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}>
      <Clock size={14} aria-hidden="true" />{s ? texto : 'Prazo encerrado'}
    </span>
  )
}

/**
 * O código do Pix pronto para pagar: copiar e colar no app do banco ou escanear o
 * QR Code. Os dois ficam à vista; o que muda entre celular e computador é a ordem.
 */
export function CodigoPix({ codigo, qrBase64, valor, onErro }) {
  const [copiado, setCopiado] = useState(false)
  const [semQr, setSemQr] = useState(false)
  const [qr, setQr] = useState(qrBase64 ? `data:image/png;base64,${qrBase64}` : null)
  useEffect(() => {
    if (qrBase64 || !codigo) return undefined
    let vale = true
    // Desenhado no próprio aparelho, com o mesmo código: não pede outro Pix nem o envia a ninguém.
    import('qrcode').then((m) => (m.default || m).toDataURL(codigo, { width: 512, margin: 4, errorCorrectionLevel: 'M' })).then((u) => { if (vale) setQr(u) }).catch(() => { if (vale) setSemQr(true) })
    return () => { vale = false }
  }, [codigo, qrBase64])
  async function copiar() {
    try { await navigator.clipboard.writeText(codigo); setCopiado(true) } catch { onErro?.('Toque no código acima, selecione tudo e copie.') }
  }
  const passos = [
    ['Copie o código Pix.', 'No app do seu banco, escolha Pix copia e cola.', `Cole o código, confira o valor de ${valor} e pague.`],
    ['Abra o app do seu banco no celular.', 'Escolha pagar com Pix e leia o QR Code.', `Confira o valor de ${valor} e pague.`],
  ]
  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[272px_minmax(0,1fr)] lg:content-start lg:gap-x-6">
      <div className="space-y-2.5 lg:col-start-2 lg:row-start-2">
        <input aria-label="Pix copia e cola" readOnly value={codigo} onFocus={(e) => e.target.select()}
          className="h-11 w-full min-w-0 truncate rounded-xl border border-gray-200 bg-gray-50 px-3 text-[13px] text-gray-700 outline-none focus:border-brand" />
        <button type="button" onClick={copiar} className={copiado ? `${BOTAO} bg-emerald-600 text-white` : BOTAO_CHEIO}>
          {copiado ? <><Check size={18} aria-hidden="true" /> Pix copiado</> : <><Copy size={18} aria-hidden="true" /> Copiar Pix</>}
        </button>
        {copiado && <p role="status" className="text-center text-[13px] font-semibold text-emerald-800">Agora abra o app do seu banco e cole o código.</p>}
      </div>
      {/* Sempre visível: no celular, depois do "Copiar"; no computador, antes, porque lá quem paga é o celular. */}
      <div className="rounded-xl bg-gray-50 px-3 py-4 text-center lg:col-start-1 lg:row-span-2 lg:row-start-1">
        <p className="text-[14px] font-semibold text-gray-900">Escaneie com o app do seu banco</p>
        {qr
          ? <img src={qr} alt="QR Code do Pix" width={224} height={224} className="mx-auto mt-3 block h-56 w-56 rounded-xl border border-gray-200 bg-white" />
          : <p role="status" className="mt-2 text-[13px] text-gray-600">{semQr ? 'Não foi possível exibir o QR Code. Use o código para copiar.' : 'Preparando o QR Code…'}</p>}
        <p className="mt-3 text-[13px] text-gray-600 lg:hidden">Está no mesmo celular? Use o botão Copiar Pix.</p>
      </div>
      {passos.map((lista, noPc) => <ol key={noPc} className={noPc ? 'hidden space-y-2.5 self-end lg:col-start-2 lg:row-start-1 lg:block' : 'space-y-2 border-t border-gray-100 pt-4 lg:hidden'}>
        {lista.map((p, i) => (
          <li key={i} className="flex items-start gap-2.5 text-[13px] leading-snug text-gray-700">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gray-100 text-[11px] font-bold text-gray-700">{i + 1}</span>{p}
          </li>
        ))}
      </ol>)}
    </div>
  )
}

/** Enquanto espera o banco: diz que a tela muda sozinha. */
export function Esperando({ children = 'Aguardando o pagamento. Esta tela muda sozinha quando ele cair.' }) {
  return (
    <p role="status" className="flex items-center gap-3 rounded-xl bg-gray-50 px-3.5 py-3 text-[13px] leading-snug text-gray-700">
      <span className="relative h-2.5 w-2.5 shrink-0"><span className="absolute inset-0 animate-ping rounded-full bg-amber-500 opacity-60" /><span className="relative block h-2.5 w-2.5 rounded-full bg-amber-500" /></span>
      <span>{children}</span>
    </p>
  )
}
