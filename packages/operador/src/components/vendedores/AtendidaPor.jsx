import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronRight, Store, UserRound } from 'lucide-react'
import { api } from '../../lib/api'
import { useAuth } from '../../contexts/AuthContext'
import { atende, ehVendedor, primeiroNome } from '../../lib/vendedores'
import { Modal } from '../pdv/comum'
import { Avatar } from './pecas'
import { LinhaCidades } from './Cidades'
import { nomesDaEquipe } from '../../lib/cooperativa'

/** Vendedores ativos da agência ([] para quem não tem, e para outras contas). */
export function useEquipe() {
  const { user } = useAuth()
  const { data } = useQuery({ queryKey: ['vendedores', 'lista', user?.id], queryFn: () => api.vendedores(), enabled: user?.user_type === 'operator' && user.operator_segment !== 'parking', retry: false, staleTime: 60_000 })
  return data?.vendedores || []
}

// Na reserva: quem está atendendo e, para a agência, passar para outra pessoa.
export default function AtendidaPor({ b, className = '' }) {
  const { user } = useAuth(), equipe = useEquipe().filter((v) => v.acesso === 'ativo'), [aberto, setAberto] = useState(false)
  if (ehVendedor(user) || (!b.vendedor && !equipe.length)) return null
  const encerrada = ['completed', 'cancelled'].includes(b.status_operational) || ['cancelled', 'refunded', 'expired'].includes(b.status_commercial)
  if (encerrada) return b.vendedor ? <p className={'flex items-center gap-1 text-[12px] text-gray-600 ' + className}><UserRound size={12} aria-hidden="true"/>Atendida por {b.vendedor.nome}</p> : null
  if (!b.operator_id && !b.vendedor) return null
  return <><button type="button" onClick={(e) => { e.stopPropagation(); setAberto(true) }} className={'inline-flex min-h-8 max-w-full items-center gap-1 rounded-lg bg-gray-100 px-2 text-[12px] font-semibold text-gray-700 hover:bg-gray-200 ' + className}>
    <UserRound size={13} className="shrink-0" aria-hidden="true"/><span className="truncate">{b.vendedor ? `${b.vendedor.nome} está atendendo` : user.cooperativa ? `Escolher ${nomesDaEquipe(user.cooperativa).um}` : 'Passar para vendedor'}</span><ChevronRight size={13} className="shrink-0" aria-hidden="true"/></button>
    {aberto && createPortal(<PassarReserva coop={user.cooperativa} b={b} equipe={equipe} onClose={() => setAberto(false)}/>, document.body)}</>
}

function PassarReserva({ coop, b, equipe, onClose }) {
  const qc = useQueryClient(), [quem, setQuem] = useState(b.vendedor?.id || 'agencia')
  const m = useMutation({ mutationFn: () => api.passarReserva(b.id, quem === 'agencia' ? null : quem), onSuccess: () => { for (const k of ['operational', 'operator-bookings', 'vendedores', 'fila']) qc.invalidateQueries({ queryKey: [k] }); onClose() } })
  // Quem trabalha na cidade da reserva vem primeiro; a agência ainda pode escolher outra pessoa.
  const daqui = (v) => !b.region_id || atende(v, b.region_id), ordenada = [...equipe].sort((x, y) => daqui(y) - daqui(x))
  const opcao = (id, nome, icone, nota) => <label key={id} className={'flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border px-3 ' + (quem === id ? 'border-gray-900 bg-gray-50' : 'border-gray-200')}>
    <input type="radio" name="quem" value={id} checked={quem === id} onChange={() => setQuem(id)} className="peer sr-only"/>{icone}<span className="min-w-0 flex-1 text-sm font-semibold text-gray-900 peer-focus-visible:underline"><span className="block truncate">{nome}</span>{nota}</span>{quem === id && <Check size={18} aria-hidden="true"/>}</label>
  return <Modal titulo="Quem atende esta reserva?" onClose={onClose}>
    <p className="mb-3 text-sm text-gray-600">{[b.booking_code, b.service_name].filter(Boolean).join(' · ')}</p>
    <div className="space-y-2" role="radiogroup" aria-label="Quem atende">{opcao('agencia', coop ? 'Quem estiver na vez da fila' : 'A agência', <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand/10 text-brand"><Store size={17} aria-hidden="true"/></span>)}
      {ordenada.map((v) => opcao(v.id, v.nome, <Avatar pessoa={v} tam="h-9 w-9 text-xs"/>, !daqui(v) && <LinhaCidades alerta texto="Não atende esta cidade"/>))}</div>
    <p className="mt-3 text-[13px] text-gray-500">{coop ? 'Quem assume vai para o final da fila quando o cliente paga. Quem sai volta ao lugar que tinha.' : b.status_commercial === 'paid' && b.vendedor ? `A venda já foi paga: a comissão continua com ${primeiroNome(b.vendedor.nome)}.` : 'A comissão fica com quem atender.'}</p>
    {m.isError && <p role="alert" className="mt-3 text-sm font-semibold text-red-600">{m.error.message}</p>}
    <button type="button" disabled={m.isPending || quem === (b.vendedor?.id || 'agencia')} onClick={() => m.mutate()} className="mt-4 h-12 w-full rounded-xl bg-gray-900 font-bold text-white disabled:opacity-50">Confirmar</button>
  </Modal>
}
