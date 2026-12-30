import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CalendarCheck, Check, ChevronDown, Copy, KeyRound } from 'lucide-react'
import { api } from '../lib/api'
import Button from './ui/Button'

const brl = (centavos) => (Number(centavos || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dia = (iso, opcoes = { day: '2-digit', month: '2-digit' }) => (iso ? new Date(`${String(iso).slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR', opcoes) : '—')
const PIX = { cpf: 'CPF', phone: 'Celular', email: 'E-mail', random: 'Aleatória' }
const quantas = (n) => (n === 1 ? '1 comissão' : `${n} comissões`)

/** Quanto sai no próximo dia 5 ou 20, e o que ainda não entra. */
export function ResumoPagamento({ p }) {
  const n = p.pessoas.length
  return (
    <section className="rounded-2xl border border-gray-800 bg-[#121214] p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-orange-500/15 text-orange-400"><CalendarCheck size={18} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-gray-400">{p.hoje ? 'Pagamento de hoje' : 'Próximo pagamento'}, {dia(p.dia, { day: 'numeric', month: 'long' })}</p>
          <p className="mt-0.5 text-3xl font-extrabold tracking-tight text-white">{brl(p.total)}</p>
          <p className="mt-0.5 text-sm text-gray-400">{n === 0 ? 'Ninguém para receber' : n === 1 ? '1 pessoa para receber' : `${n} pessoas para receber`}</p>
        </div>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-2">
        {[['Esperando o serviço', p.aguardando], ['No pagamento seguinte', p.depois]].map(([nome, x]) => (
          <div key={nome} className="rounded-xl bg-white/5 px-3 py-2.5"><dt className="text-xs text-gray-400">{nome}</dt><dd className="mt-0.5 font-bold text-gray-100">{brl(x.total)}</dd></div>
        ))}
      </dl>
      <p className="mt-3 text-xs leading-relaxed text-gray-500">Pagamento nos dias 5 e 20. Entra o serviço concluído até a véspera.</p>
    </section>
  )
}

function Pessoa({ p, dataDoPagamento, hoje, avisar }) {
  const [aberta, setAberta] = useState(false), [copiado, setCopiado] = useState(false)
  const qc = useQueryClient(), a = p.affiliate || {}, chave = a.affiliate_pix_key, nome = a.full_name || 'Sem nome', n = p.comissoes.length
  const pagar = useMutation({
    mutationFn: () => api.pagarComissoes({ affiliate_id: p.affiliate_id, ids: p.comissoes.map((c) => c.id), total_centavos: p.total }),
    onSuccess: () => avisar(`${brl(p.total)} registrado como pago para ${nome}.`),
    onError: (e) => avisar(e?.message || 'Não foi possível registrar o pagamento. Tente de novo.', true),
    onSettled: () => { qc.invalidateQueries({ queryKey: ['admin-commissions'] }); qc.invalidateQueries({ queryKey: ['admin-afiliados-pagamento'] }) },
  })
  const copiar = () => navigator.clipboard?.writeText(chave).then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 1500) }).catch(() => {})
  const antes = !hoje && !p.atrasado
  const confirmar = () => {
    if (window.confirm(`${antes ? `O pagamento está marcado para ${dia(dataDoPagamento)}.\n\n` : ''}Você já fez o Pix de ${brl(p.total)} para ${nome}${chave ? ` (chave: ${chave})` : ''}?`)) pagar.mutate()
  }
  return (
    <li className="rounded-2xl border border-gray-800 bg-gray-900/60 p-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-44">
          <p className="truncate font-semibold text-gray-100">{nome}</p>
          {chave
            ? <button type="button" onClick={copiar} aria-label={`Copiar a chave Pix de ${nome}`} className="mt-1 flex min-h-[32px] max-w-full items-center gap-1.5 text-sm text-emerald-400 hover:text-emerald-300">
                {copiado ? <Check size={14} className="shrink-0" /> : <Copy size={14} className="shrink-0" />}<span className="truncate">{chave}</span><span className="shrink-0 text-xs text-gray-500">{PIX[a.affiliate_pix_key_type] || 'Pix'}</span>
              </button>
            : <p className="mt-1 flex items-center gap-1.5 text-sm text-amber-400"><KeyRound size={14} className="shrink-0" /><span className="min-w-0 break-words">Sem chave Pix. {a.phone || a.email || 'Sem contato'}</span></p>}
        </div>
        <div className="text-right">
          <p className="text-lg font-extrabold text-white">{brl(p.total)}</p>
          {p.atrasado && <p className="text-xs font-semibold text-amber-400">Desde {dia(p.comissoes.reduce((m, c) => (c.desde < m ? c.desde : m), p.comissoes[0].desde))}</p>}
        </div>
        <Button className="h-11 w-full sm:h-10 sm:w-auto" variant={antes ? 'secondary' : 'primary'} disabled={pagar.isPending} onClick={confirmar}>{pagar.isPending ? 'Registrando…' : 'Já fiz o Pix'}</Button>
      </div>
      <button type="button" onClick={() => setAberta((v) => !v)} aria-expanded={aberta} className="mt-2 flex min-h-[36px] items-center gap-1 text-sm text-gray-400 hover:text-gray-200">
        {quantas(n)} <ChevronDown size={15} className={`transition-transform ${aberta ? 'rotate-180' : ''}`} />
      </button>
      {aberta && (
        <ul className="mt-1 divide-y divide-gray-800 border-t border-gray-800">
          {p.comissoes.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="min-w-0 text-gray-300">{c.codigo || 'Reserva'} <span className="block text-xs text-gray-500">{c.tipo === 'transfer' ? 'Translado' : 'Passeio'} em {dia(c.servico)}</span></span>
              <span className="shrink-0 text-gray-200">{brl(c.valor)} <span className="text-xs text-gray-500">({c.pct.toLocaleString('pt-BR')}%)</span></span>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

export function PessoasParaPagar({ p }) {
  const [aviso, setAviso] = useState(null)
  return (
    <div className="space-y-3">
      {aviso && <p role={aviso.erro ? 'alert' : 'status'} className={`rounded-xl border px-3 py-2.5 text-sm ${aviso.erro ? 'border-red-800 bg-red-900/30 text-red-300' : 'border-emerald-800 bg-emerald-900/30 text-emerald-300'}`}>{aviso.texto}</p>}
      {p.pessoas.length === 0
        ? <p className="rounded-2xl border border-gray-800 bg-gray-900/60 px-4 py-10 text-center text-sm text-gray-400">Nenhuma comissão liberada para {dia(p.dia)}. Ela entra aqui quando o serviço é concluído.</p>
        : <ul className="space-y-3">{p.pessoas.map((x) => <Pessoa key={x.affiliate_id} p={x} dataDoPagamento={p.dia} hoje={p.hoje} avisar={(texto, erro = false) => setAviso({ texto, erro })} />)}</ul>}
    </div>
  )
}
