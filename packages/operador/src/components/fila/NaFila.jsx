import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { BellRing, Hourglass, ShieldCheck, Users } from 'lucide-react'
import { api } from '../../lib/api'
import { relogio } from '../../lib/cooperativa'

// Peças da fila da cooperativa que aparecem nos pedidos novos: contagem, aviso e recusa.

/** Segundos que faltam até `ate`, contando na tela. null = sem prazo. */
export function useFalta(ate) {
  const conta = () => (ate ? Math.max(0, Math.ceil((new Date(ate) - Date.now()) / 1000)) : null)
  const [seg, setSeg] = useState(conta)
  useEffect(() => {
    setSeg(conta())
    if (!ate) return undefined
    const t = setInterval(() => setSeg(conta()), 1000)
    return () => clearInterval(t)
  }, [ate]) // eslint-disable-line react-hooks/exhaustive-deps
  return seg
}
export const Contagem = ({ ate, className = '' }) => { const s = useFalta(ate); return s === null ? null : <span className={'tabular-nums ' + className}>{relogio(s)}</span> }

/** O que dizer sobre a fila neste pedido: { Icone, texto, seg, urgente }. */
export function useAvisoDaFila(fila) {
  const seg = useFalta(fila?.minha ? fila.vence_em : fila?.chamando?.vence_em)
  if (!fila) return null
  const falta = (n) => (n === 1 ? 'falta 1 pessoa' : `faltam ${n} pessoas`), quem = (fila.motoristas || []).map((m) => m.nome).filter(Boolean)
  if (fila.minha) return seg ? { Icone: BellRing, texto: 'É a sua vez', resto: 'para responder', seg, urgente: true }
    : { Icone: Hourglass, texto: 'O próximo da fila também foi chamado. Quem aceitar primeiro atende.' }
  if (fila.garantida) return { Icone: ShieldCheck, texto: fila.faltam ? `A sua parte está garantida, ${falta(fila.faltam)} para completar.` : 'A sua parte está garantida.' }
  const ja = quem.length && fila.faltam ? `${quem.join(' e ')} já ${quem.length === 1 ? 'aceitou' : 'aceitaram'}, ${falta(fila.faltam)}. ` : ''
  if (fila.chamando) return { Icone: Users, texto: `${ja}Chamando ${fila.chamando.nome || 'a fila'}`, seg: seg || null }
  if (!fila.faltam) return null
  return { Icone: Users, texto: ja + (fila.chamados ? 'A fila chegou ao fim. Quem foi chamado ainda pode aceitar.' : 'Ninguém da fila está livre nesta data.') }
}

/** Faixa do pedido. `escuro` = sobre o cartão laranja. */
export function FaixaDaFila({ fila, escuro = false, className = '' }) {
  const a = useAvisoDaFila(fila)
  if (!a) return null
  const cor = escuro ? 'bg-black/20 text-white' : a.urgente ? 'bg-brand/10 text-brand' : 'bg-gray-100 text-gray-700'
  return <p role="status" className={`flex items-center gap-2 rounded-xl px-3 py-2 text-[13px] font-semibold leading-snug ${cor} ${className}`}>
    <a.Icone size={15} className="shrink-0" aria-hidden="true"/>
    <span className="min-w-0 flex-1">{a.texto}</span>
    {a.seg ? <span className="shrink-0 text-[15px] font-extrabold tabular-nums">{relogio(a.seg)}</span> : null}
  </p>
}

/** Passar o pedido para o próximo da fila. */
export function useRecusar({ onFeito, onErro } = {}) {
  const qc = useQueryClient()
  return useMutation({
    // Pedido com vários serviços: a pessoa passa adiante todos os que eram dela.
    mutationFn: async (fila) => { let r; for (const v of fila.vagas_minhas || [fila.vaga_id]) { const x = await api.filaRecusar(v); if (!r?.final) r = x } return r },
    onSettled: () => { for (const k of ['operator-bookings', 'quotes-pending', 'tour-quotes-pending', 'fila']) qc.invalidateQueries({ queryKey: [k] }) },
    onSuccess: (r) => onFeito?.(r.final ? `Foram ${r.max} recusas seguidas: você foi para o final desta fila.` : 'Certo, o pedido passou para o próximo. Você continua no seu lugar.'),
    onError: (e) => onErro?.(e.message || 'Não foi possível passar o pedido.'),
  })
}
/** Com dois toques, para ninguém passar a vez sem querer. */
export function BotaoRecusar({ fila, recusar, ocupado, className = '' }) {
  const [certeza, setCerteza] = useState(false)
  if (!fila?.minha) return null
  return <button type="button" disabled={ocupado || recusar.isPending} onBlur={() => setCerteza(false)} onClick={(e) => { e.stopPropagation(); if (certeza) recusar.mutate(fila); else setCerteza(true) }}
    className={`min-h-11 font-semibold disabled:opacity-60 ${className}`}>{recusar.isPending ? 'Passando…' : certeza ? 'Confirmar: passar para o próximo' : 'Não posso atender'}</button>
}
/** A cooperativa pode aceitar na frente da fila, mas não sem querer. */
export const podeAceitar = (fila) => !fila?.chamando || window.confirm(`${fila.chamando.nome || 'A fila'} está com este pedido agora. Se a cooperativa aceitar, ele sai da fila e você escolhe quem vai. Aceitar mesmo assim?`)
/** Texto depois de aceitar: a equipe pode ainda não estar completa. */
export const textoAceite = (r, normal) => (r?.parcial ? r.message : r?.confirmado ? 'Serviço confirmado. Ele está em Operações, na aba Ativas.' : normal)
