// Reserva fechada pelo WhatsApp: mostra no Despacho quanto já foi pago fora da
// plataforma, o saldo que o motorista recebe no embarque e os passageiros.
// Sem registrar o saldo, a corrida não conclui (trava no banco).
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MessageCircle, Wallet, CheckCircle2, Users, ChevronDown } from 'lucide-react'
import { api } from '../lib/api'

const brl = (centavos) => (Number(centavos || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const cpfMostrado = (cpf) => {
  const d = String(cpf || '').replace(/\D/g, '')
  return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : d
}

export default function SaldoWhatsapp({ booking }) {
  const qc = useQueryClient()
  const [abrir, setAbrir] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')
  const ativo = booking?.source_channel === 'whatsapp'
  const { data } = useQuery({
    queryKey: ['fechamento-whatsapp', booking?.id],
    queryFn:  () => api.getFechamentoWhatsapp(booking.id),
    enabled:  ativo,
    staleTime: 30_000,
    retry: false,
  })
  const f = data?.fechamento
  if (!ativo || !f) return null

  const temSaldo = f.saldo_centavos > 0
  const recebido = !!f.saldo_recebido_em
  const passageiros = Array.isArray(f.passageiros) ? f.passageiros : []

  async function registrar() {
    if (enviando) return
    if (!window.confirm(`Confirmar que o motorista recebeu ${brl(f.saldo_centavos)} do cliente no embarque?`)) return
    setEnviando(true); setErro('')
    try {
      await api.registrarSaldoWhatsapp(booking.id)
      qc.invalidateQueries({ queryKey: ['fechamento-whatsapp', booking.id] })
      qc.invalidateQueries({ queryKey: ['operational'] })
      qc.invalidateQueries({ queryKey: ['dispatch'] })
    } catch (err) {
      setErro(err.message || 'Não foi possível registrar.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="rounded-xl border border-[#25D366]/30 bg-[#25D366]/5 px-3 py-2.5 space-y-2">
      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[#128C7E]">
        <MessageCircle size={12} /> Fechada pelo WhatsApp
      </div>
      <div className="grid grid-cols-[auto_1fr] gap-x-8 gap-y-1 text-[12px] whitespace-nowrap">
        <div>
          <p className="text-gray-400">Já pago</p>
          <p className="font-bold text-gray-900">{brl(f.pago_centavos)}</p>
        </div>
        <div>
          <p className="text-gray-400">{temSaldo ? 'Saldo no embarque' : 'Saldo'}</p>
          <p className={`font-bold ${temSaldo && !recebido ? 'text-amber-700' : 'text-emerald-700'}`}>
            {temSaldo ? brl(f.saldo_centavos) : 'Quitado'}
          </p>
        </div>
      </div>
      {f.referencia && <p className="text-[11px] text-gray-500 break-words">Obs.: {f.referencia}</p>}

      {temSaldo && (recebido ? (
        <p className="flex items-center gap-1.5 text-[12px] font-semibold text-emerald-700"><CheckCircle2 size={13} /> Saldo recebido no embarque</p>
      ) : booking.status_operational === 'in_progress' ? (
        <button type="button" onClick={registrar} disabled={enviando}
          className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-[12px] font-bold py-2 transition-colors disabled:opacity-60">
          <Wallet size={13} /> {enviando ? 'Registrando…' : `Saldo recebido · ${brl(f.saldo_centavos)}`}
        </button>
      ) : <p className="text-[12px] text-gray-600">Registre o saldo após confirmar o embarque.</p>)}
      {erro && <p className="text-[11px] text-red-600">{erro}</p>}

      {passageiros.length > 0 && (
        <div>
          <button type="button" onClick={() => setAbrir((v) => !v)} className="flex items-center gap-1 text-[12px] font-semibold text-gray-600">
            <Users size={12} /> {passageiros.length} passageiro{passageiros.length > 1 ? 's' : ''}
            <ChevronDown size={12} className={`transition-transform ${abrir ? 'rotate-180' : ''}`} />
          </button>
          {abrir && (
            <ol className="mt-1.5 space-y-1 text-[12px] text-gray-700">
              {passageiros.map((p, i) => (
                <li key={i} className="flex justify-between gap-2 rounded-lg bg-white px-2 py-1">
                  <span className="truncate">{i + 1}. {p.nome}</span>
                  <span className="text-[11px] tabular-nums text-gray-500 shrink-0">{cpfMostrado(p.cpf)}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  )
}
