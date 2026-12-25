import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Download, FileText, AlertCircle, Loader2 } from 'lucide-react'
import { downloadOrderPDF } from '../lib/orderPDF'
import FolhaOs from '../../../shared/FolhaOs.jsx'

// Página PÚBLICA da Ordem de Serviço, aberta pelo link enviado no WhatsApp do
// cliente e do motorista. Não exige login — eles não têm conta. O acesso é
// controlado pelo token assinado na URL (API: GET /api/os/:token).
//
// Substitui o envio do PDF como anexo pelo Z-API, que esbarrava no limite de
// tamanho do corpo. O arquivo vem do servidor como download, sem trazer
// os CPFs integrais para o JSON da tela.
const BASE = import.meta.env.VITE_API_URL || ''

export default function OsPublica() {
  const { token } = useParams()
  const [data, setData]   = useState(null)
  const [erro, setErro]   = useState('')
  const [baixando, setBaixando] = useState(false)
  const [erroPdf, setErroPdf] = useState('')

  useEffect(() => {
    let vivo = true
    ;(async () => {
      try {
        const res  = await fetch(`${BASE}/api/os/${token}`)
        const json = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(json?.error || 'Não foi possível abrir esta Ordem de Serviço.')
        if (vivo) setData(json)
      } catch (e) {
        if (vivo) setErro(e?.message || 'Não foi possível abrir esta Ordem de Serviço.')
      }
    })()
    return () => { vivo = false }
  }, [token])

  async function baixar() {
    if (!data || baixando) return
    setBaixando(true)
    setErroPdf('')
    try {
      if (!data.pdf_no_servidor) {
        const { booking, assignment, operador, vehicles, dados_ordem } = data
        await downloadOrderPDF({ ...booking, dados_ordem, booking_vehicles: vehicles || [] }, {
          real_vehicle_text: assignment?.real_vehicle_text || '',
          driver_name: assignment?.driver_name || '',
          driver_phone: assignment?.driver_phone || '',
          dispatch_notes: assignment?.dispatch_notes || '',
          executor_role: assignment?.executor_role || 'driver',
        }, operador)
        return
      }
      const res = await fetch(`${BASE}/api/os/${encodeURIComponent(token)}/pdf`, { cache: 'no-store' })
      if (!res.ok || !res.headers.get('content-type')?.startsWith('application/pdf')) {
        throw new Error('PDF indisponível')
      }
      const url = URL.createObjectURL(await res.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = `OS-${data.booking.booking_code}.pdf`
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      setErroPdf('Não foi possível baixar o PDF. Tente novamente.')
    } finally { setBaixando(false) }
  }

  if (erro) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl shadow-sm p-6 max-w-sm w-full text-center">
          <AlertCircle size={28} className="text-red-500 mx-auto mb-3" />
          <p className="text-[14px] font-semibold text-gray-900">{erro}</p>
          <p className="text-[12px] text-gray-500 mt-2">
            Peça um novo link ao operador.
          </p>
        </div>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <Loader2 size={26} className="animate-spin text-brand" />
      </div>
    )
  }

  const { booking, operador } = data

  return (
    <div className="min-h-screen bg-gray-50 pb-24">
      {/* Cabeçalho */}
      <div className="bg-brand text-white px-5 pt-8 pb-6">
        <div className="flex items-center gap-2 mb-1">
          <FileText size={16} />
          <span className="text-[12px] font-bold uppercase tracking-wider opacity-90">Ordem de Serviço</span>
        </div>
        <p className="text-[24px] font-extrabold leading-tight">{booking.booking_code}</p>
        {operador?.name && (
          <p className="text-[13px] opacity-90 mt-1">{operador.name}</p>
        )}
      </div>

      <div className="px-4 -mt-4 space-y-3">
        <FolhaOs dados={data} />

        <p className="text-center text-[11px] text-gray-400 px-4 pt-1">
          Turiva — Plataforma de Passeios &amp; Transfers · Jericoacoara, CE
        </p>
      </div>

      {/* Baixar: gerado no servidor, sem expor o CPF no HTML */}
      <div className="fixed bottom-0 inset-x-0 p-4 bg-gradient-to-t from-gray-50 via-gray-50 to-transparent">
        {erroPdf && <p role="alert" className="text-sm text-red-700">{erroPdf}</p>}
        <button
          onClick={baixar}
          disabled={baixando}
          className="w-full h-12 bg-brand text-white rounded-xl font-bold text-[15px] flex items-center justify-center gap-2 shadow-lg shadow-brand/30 active:scale-[0.98] transition-transform disabled:opacity-60"
        >
          {baixando ? <Loader2 size={17} className="animate-spin" /> : <Download size={17} />}
          {baixando ? 'Gerando PDF…' : 'Baixar PDF'}
        </button>
      </div>
    </div>
  )
}
