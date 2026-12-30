import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, Check, Compass, KeyRound, Route as RouteIcon } from 'lucide-react'
import { TIPOS_LIBERAVEIS } from '../../../api/src/lib/tiposLiberados.js'
import { api } from '../lib/api'

// O que cada agência pode fazer: passeios, translados e aluguel de veículos. O que é
// bloqueado some da loja, do painel e dos pedidos novos dela; o que já foi aceito segue.
const ICONES = { tour: Compass, transfer: RouteIcon, rental: KeyRound }, CURTO = { ...TIPOS_LIBERAVEIS, rental: 'Aluguel' }
export const nomesDe = (l) => l.map((k) => TIPOS_LIBERAVEIS[k]).join(' e ')

/** Os três botões. `valor` = o que está bloqueado. O último liberado não pode ser bloqueado. */
export function EscolhaDosTipos({ valor, onMudar, disabled, de }) {
  return <div className="grid gap-2 min-[360px]:grid-cols-3" role="group" aria-label={'Serviços liberados' + (de ? ' para ' + de : '')}>{Object.keys(TIPOS_LIBERAVEIS).map((k) => {
    const livre = !valor.includes(k), ultimo = livre && valor.length === 2, Ic = ICONES[k]
    return <button key={k} type="button" role="switch" aria-checked={livre} aria-label={TIPOS_LIBERAVEIS[k]} disabled={disabled || ultimo} title={ultimo ? 'Deixe pelo menos um serviço liberado' : undefined}
      onClick={() => onMudar(livre ? [...valor, k] : valor.filter((x) => x !== k), k, livre)}
      className={'relative flex min-w-0 items-center gap-2 rounded-xl border p-2.5 pr-8 text-left disabled:cursor-not-allowed min-[360px]:flex-col min-[360px]:items-start min-[360px]:gap-1.5 min-[360px]:pr-2.5 ' + (disabled ? 'opacity-60 ' : '') + (livre ? 'border-emerald-700 bg-emerald-950/40 text-gray-100' : 'border-gray-700 bg-gray-800/50 text-gray-400')}>
      <Ic size={16} aria-hidden="true" className={livre ? 'text-emerald-400' : 'text-gray-500'}/>
      <span className="min-w-0 flex-1 truncate text-[13px] font-semibold min-[360px]:w-full min-[360px]:flex-none">{CURTO[k]}</span>
      <span className={'text-[11px] ' + (livre ? 'text-emerald-400' : 'text-gray-500')}>{livre ? 'Liberado' : 'Bloqueado'}</span>
      <span aria-hidden="true" className={'absolute right-2 top-2.5 grid h-4 w-4 place-items-center rounded-full ' + (livre ? 'bg-emerald-600 text-white' : 'text-gray-500')}>{livre ? <Check size={11} strokeWidth={3}/> : <Ban size={14}/>}</span>
    </button> })}</div>
}

/** Na ficha de uma agência que já existe: cada toque salva na hora. */
export function ServicosDaAgencia({ agencia }) {
  const qc = useQueryClient()
  const m = useMutation({ mutationFn: (bloqueados) => api.setAgencyServices(agencia.id, bloqueados),
    onSuccess: (r) => qc.setQueryData(['agency-stores'], (d) => d && ({ ...d, stores: d.stores.map((s) => (s.id === r.id ? r : s)) })) })
  // Servidor anterior ainda não separa por serviço: sem a lista, não há o que mostrar.
  if (!Array.isArray(agencia.servicos_bloqueados)) return null
  const valor = m.isPending ? m.variables : agencia.servicos_bloqueados
  const mudar = (novo, k, bloquear) => { const nome = TIPOS_LIBERAVEIS[k]
    if (bloquear && !window.confirm(`Bloquear ${nome} para ${agencia.name}?\n\nSome da loja e do painel dela, e os pedidos novos param de chegar. O que ela já aceitou segue até o fim.`)) return
    m.mutate(novo) }
  return <div>
    <EscolhaDosTipos valor={valor} onMudar={mudar} disabled={m.isPending} de={agencia.name}/>
    {m.isError ? <p role="alert" className="mt-1.5 text-xs font-semibold text-red-400">{m.error.message}</p>
      : valor.length > 0 && <p className="mt-1.5 text-xs text-gray-400">{valor.length === 2 ? `Só trabalha com ${nomesDe(Object.keys(TIPOS_LIBERAVEIS).filter((k) => !valor.includes(k)))}: a loja abre direto nessa tela.` : `Sem ${nomesDe(valor)} na loja, no painel e nos pedidos novos.`}</p>}
  </div>
}

/** Em Usuários: busca a agência na mesma lista de Mensalidade, taxas e lojas. */
export default function ServicosLiberados({ id }) {
  const { data } = useQuery({ queryKey: ['agency-stores'], queryFn: () => api.getAgencyStores() })
  const agencia = data?.stores?.find((s) => s.id === id)
  if (!Array.isArray(agencia?.servicos_bloqueados)) return null
  return <div><p className="mb-1.5 text-sm font-medium text-gray-300">Serviços que a agência pode fazer</p><ServicosDaAgencia agencia={agencia}/></div>
}
