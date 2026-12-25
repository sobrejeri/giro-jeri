import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Download, FileText, Loader2, X } from 'lucide-react'
import { api } from '../lib/api'
import FolhaOs from '../../../shared/FolhaOs.jsx'

// No app instalado no iPhone não há pasta de downloads à mão: abre o
// compartilhar (Salvar em Arquivos, WhatsApp, imprimir). No resto, baixa.
const noIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

async function entregarPdf(blob, nome) {
  const file = new File([blob], nome, { type: 'application/pdf' })
  if (noIphone() && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return } catch (e) { if (e?.name === 'AbortError') return }
  }
  const url = URL.createObjectURL(blob)
  const link = Object.assign(document.createElement('a'), { href: url, download: nome })
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function FolhaAberta({ booking, onClose }) {
  const { t } = useTranslation()
  const [baixando, setBaixando] = useState(false)
  const [erro, setErro] = useState(false)
  const os = useQuery({ queryKey: ['os', booking.id], queryFn: () => api.getOs(booking.id), gcTime: 0, retry: 1 })

  useEffect(() => {
    const antes = document.body.style.overflow
    const tecla = (e) => { if (e.key === 'Escape') onClose() }
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', tecla)
    return () => { document.body.style.overflow = antes; window.removeEventListener('keydown', tecla) }
  }, [onClose])

  async function baixar() {
    setBaixando(true)
    setErro(false)
    try { await entregarPdf(await api.baixarOs(booking.id), `OS-${booking.booking_code}.pdf`) }
    catch { setErro(true) }
    finally { setBaixando(false) }
  }

  return createPortal(
    <div className="fixed inset-0 z-[95] flex sm:items-center justify-center sm:p-6">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={t('bookingDetailPg.os.title')}
        className="relative flex h-full w-full flex-col overflow-hidden bg-gray-50 sm:h-auto sm:max-h-[90vh] sm:max-w-lg sm:rounded-3xl sm:shadow-2xl">
        <header className="flex items-center gap-3 border-b border-gray-100 bg-white px-4 pb-3 pt-[calc(env(safe-area-inset-top)+12px)] sm:pt-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-[16px] font-bold text-gray-900">{t('bookingDetailPg.os.title')}</h2>
            <p className="truncate text-[12px] text-gray-500">{[booking.booking_code, os.data?.operador?.name].filter(Boolean).join(' · ')}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={t('bookingDetailPg.os.close')}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gray-100 active:scale-95 transition-transform"><X size={18} className="text-gray-600" /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
          {os.data ? <FolhaOs dados={os.data} />
            : os.isError ? (
              <div className="py-16 text-center">
                <p role="alert" className="text-sm text-gray-600">{t('bookingDetailPg.os.error')}</p>
                <button type="button" onClick={() => os.refetch()} className="mt-3 h-11 px-4 text-sm font-bold text-brand">{t('bookingDetailPg.os.retry')}</button>
              </div>
            ) : <div className="flex justify-center py-16"><Loader2 size={26} className="animate-spin text-brand" /></div>}
        </div>
        {os.data && (
          <footer className="border-t border-gray-100 bg-white px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+12px)]">
            {erro && <p role="alert" className="mb-2 text-sm text-red-700">{t('bookingDetailPg.os.downloadError')}</p>}
            <button type="button" onClick={baixar} disabled={baixando}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand text-[15px] font-bold text-white active:scale-[0.98] transition-transform disabled:opacity-60">
              {baixando ? <Loader2 size={17} className="animate-spin" /> : <Download size={17} />}
              {t(baixando ? 'bookingDetailPg.os.preparing' : 'bookingDetailPg.os.download')}
            </button>
          </footer>
        )}
      </div>
    </div>, document.body)
}

/** Ordem de Serviço no detalhe da reserva finalizada: ver na tela e baixar. */
export default function OsDaReserva({ booking }) {
  const { t } = useTranslation()
  const [aberta, setAberta] = useState(false)
  return <>
    <button type="button" onClick={() => setAberta(true)}
      className="flex w-full items-center gap-3 rounded-2xl bg-white p-4 text-left shadow-sm active:scale-[0.99] transition-transform">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand"><FileText size={19} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold text-gray-900">{t('bookingDetailPg.os.title')}</span>
        <span className="block text-xs text-gray-500">{t('bookingDetailPg.os.subtitle')}</span>
      </span>
      <span className="flex shrink-0 items-center gap-0.5 text-[13px] font-bold text-brand">{t('bookingDetailPg.os.open')}<ChevronRight size={16} /></span>
    </button>
    {aberta && <FolhaAberta booking={booking} onClose={() => setAberta(false)} />}
  </>
}
