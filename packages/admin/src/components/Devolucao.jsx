import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Info, Undo2 } from 'lucide-react'
import { api } from '../lib/api'
import { mascaraDinheiro } from '../lib/dinheiro'
import Modal from './ui/Modal'
import Button from './ui/Button'

// Registro de uma devolução JÁ feita (no Mercado Pago ou no banco). Nada aqui
// movimenta dinheiro: o servidor confere quanto entrou e guarda o comprovante.
const MEIOS = [['pix', 'Pix'], ['gateway', 'Estorno no Mercado Pago'], ['cartao', 'Cartão'], ['transferencia', 'Transferência'], ['outro', 'Outro meio']]
const brl = (centavos) => (Number(centavos || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const hoje = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Fortaleza', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const campo = 'mt-1 h-11 w-full min-w-0 rounded-xl border border-gray-600 bg-gray-900 px-3 text-[14px] text-gray-100 placeholder-gray-600 focus:border-brand focus:outline-none'

const cancelada = (b) => b?.status_commercial === 'cancelled' || b?.status_operational === 'cancelled'

/** Só reserva cancelada em que algum valor entrou na Turiva. */
export const temDevolucao = (b) => cancelada(b) && ['approved', 'refunded', 'partially_refunded'].includes(b?.payment_status)

/** O que já foi devolvido em cada reserva da tela: { id: { valor, teto } }. */
export function useDevolucoes(reservas) {
  const ids = (reservas || []).filter(cancelada).slice(0, 100).map((b) => b.id)
  return useQuery({ queryKey: ['admin-devolucoes', ids], queryFn: () => api.getDevolucoes(ids), enabled: ids.length > 0, retry: false }).data
}

export function BotaoDevolucao({ resumo, onClick }) {
  const feito = resumo?.valor > 0, tudo = feito && resumo.valor >= resumo.teto
  return (
    <button type="button" onClick={onClick}
      className={`inline-flex min-h-8 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-[12px] font-bold ${feito ? 'bg-emerald-900/40 text-emerald-300 hover:bg-emerald-900/60' : 'bg-gray-700 text-gray-100 hover:bg-gray-600'}`}>
      {feito ? <Check size={13} aria-hidden="true" /> : <Undo2 size={13} aria-hidden="true" />}
      {tudo ? 'Devolvido' : feito ? 'Devolvido em parte' : 'Registrar devolução'}
    </button>
  )
}

/** Na lista e no calendário: toda cancelada diz se há o que devolver. Sem
    pagamento, o toque abre a conferência do servidor com o motivo. */
export function DevolucaoDaReserva({ b, resumo, onClick }) {
  if (!cancelada(b) || !b.payment_status) return null
  if (temDevolucao(b) || resumo?.valor > 0) return <BotaoDevolucao resumo={resumo} onClick={onClick} />
  return (
    <button type="button" onClick={onClick} title="Ver por que não há o que devolver"
      className="inline-flex min-h-8 items-center gap-1 whitespace-nowrap rounded-lg px-1.5 text-[12px] font-semibold text-gray-400 hover:bg-gray-700/40 hover:text-gray-200">
      <Info size={13} aria-hidden="true" />Sem pagamento
    </button>
  )
}

export default function Devolucao({ reserva, onClose }) {
  return reserva ? <Registro key={reserva.id} reserva={reserva} onClose={onClose} /> : null
}

// Sinal dividido na hora: o dinheiro está na conta da agência. O servidor devolve por lá,
// e o Mercado Pago tira de cada conta a parte dela.
function PeloMercadoPago({ reserva, info, onFeito, onOutro }) {
  const d = info.direto, revisao = info.estado === 'pix_em_revisao', falta = revisao ? Math.max(0, d.sinal - d.devolvido) : info.restante_centavos
  const [digitado, setDigitado] = useState(null), [ok, setOk] = useState(false)
  const valor = digitado ?? mascaraDinheiro(String(falta)), centavos = Number(valor.replace(/\D/g, '') || 0), passou = centavos > falta
  const devolver = useMutation({ mutationFn: () => api.devolverPeloMercadoPago(reserva.id, centavos), onSuccess: r => { setDigitado(null); setOk(false); return onFeito(r) } })
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ok && centavos > 0 && !passou && !devolver.isPending) devolver.mutate() }}>
      <label className="block text-[12px] font-semibold text-gray-300">Valor a devolver
        <input className={campo} inputMode="numeric" value={valor} onChange={(e) => setDigitado(mascaraDinheiro(e.target.value))} placeholder="R$ 0,00" /></label>
      {passou && <p className="text-[12px] text-red-300">O valor é maior que o que falta devolver.</p>}
      <label className="flex items-start gap-2.5 text-[13px] leading-snug text-gray-300">
        <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-orange-500" checked={ok} onChange={(e) => setOk(e.target.checked)} />
        O cliente tem direito à devolução. Ela sai agora das duas contas e não pode ser desfeita.</label>
      {devolver.isError && <p role="alert" className="rounded-xl bg-red-900/25 px-3.5 py-3 text-[13px] leading-snug text-red-300">{devolver.error?.message || 'Não foi possível devolver. Tente de novo.'}</p>}
      <Button type="submit" className="w-full" disabled={!ok || !centavos || passou || devolver.isPending}>{devolver.isPending ? 'Devolvendo…' : `Devolver ${centavos ? brl(centavos) : ''} pelo Mercado Pago`}</Button>
      {!revisao && <button type="button" onClick={onOutro} className="min-h-10 w-full text-[13px] font-semibold text-gray-400 underline">Já devolvi de outro jeito</button>}
    </form>
  )
}

function Registro({ reserva, onClose }) {
  const qc = useQueryClient()
  const consulta = useQuery({ queryKey: ['admin-devolucao', reserva.id], queryFn: () => api.getDevolucao(reserva.id), staleTime: 0, gcTime: 0, retry: false })
  const info = consulta.data
  const semValor = !consulta.isPending && info?.estado !== 'ok'
  const pode = !consulta.isError && info?.estado === 'ok' && info.restante_centavos > 0
  // Começa com o valor que falta devolver; muda se a devolução foi parcial.
  const [digitado, setDigitado] = useState(null)
  const valor = digitado ?? (pode ? mascaraDinheiro(String(info.restante_centavos)) : '')
  const centavos = Number(valor.replace(/\D/g, '') || 0)
  const [outro, setOutro] = useState(false), [feito, setFeito] = useState(null)
  const direto = info?.direto, emRevisao = !!direto && info.estado === 'pix_em_revisao'
  const peloMp = !consulta.isError && direto?.conectada && !outro && (emRevisao ? direto.devolvido < direto.sinal : pode)
  const [f, setF] = useState({ data: hoje(), meio: '', referencia: '', conferido: false })
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const passou = pode && centavos > info.restante_centavos
  const pronto = pode && centavos > 0 && !passou && f.data && f.data <= hoje() && f.meio && f.referencia.trim().length >= 6 && f.conferido
  const salvar = useMutation({
    mutationFn: () => api.registrarDevolucao(reserva.id, { valor_centavos: centavos, data: f.data, meio: f.meio, referencia: f.referencia.trim(), ja_devolvido: true }),
    onSuccess: async () => {
      setDigitado(null); setF({ data: hoje(), meio: '', referencia: '', conferido: false })
      await Promise.all([consulta.refetch(), qc.invalidateQueries({ queryKey: ['admin-devolucoes'] })])
    },
  })
  return (
    <Modal open onClose={() => { if (!salvar.isPending) onClose() }} title={semValor || peloMp ? 'Devolução' : 'Registrar devolução'} size="sm">
      <div className="space-y-4">
        <p className="text-[13px] leading-snug text-gray-400">
          Reserva <strong className="text-gray-100">{reserva.booking_code}</strong>.{!semValor && !peloMp && ' Faça a devolução no Mercado Pago ou no banco e depois registre aqui. Este registro não movimenta dinheiro.'}
        </p>
        {consulta.isPending && <p role="status" className="text-[13px] text-gray-400">Conferindo o pagamento…</p>}
        {consulta.isError && <p role="alert" className="rounded-xl bg-red-900/25 px-3.5 py-3 text-[13px] text-red-300">{consulta.error.message}</p>}
        {info?.aviso && <p role="status" className="rounded-xl bg-amber-900/25 px-3.5 py-3 text-[13px] leading-snug text-amber-200">{info.aviso}</p>}
        {direto && <p className="rounded-xl bg-gray-900 px-3.5 py-3 text-[13px] leading-snug text-gray-300">O Mercado Pago dividiu este sinal na hora: <strong className="text-gray-100">{brl(direto.parte_agencia)}</strong> para {direto.agencia} e <strong className="text-gray-100">{brl(direto.turiva)}</strong> para a Turiva. A devolução sai das duas contas na mesma proporção.
          {!direto.conectada && ' A agência desconectou a conta. Peça para ela devolver pelo aplicativo do Mercado Pago e depois registre aqui.'}
          {direto.devolvido > (info.registrado_centavos || 0) && ` O Mercado Pago já devolveu ${brl(direto.devolvido)} ao cliente.`}</p>}
        {info?.estado === 'ok' && (
          <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 rounded-xl bg-gray-900 px-3.5 py-3 text-[13px]">
            <dt className="text-gray-400">{direto ? 'Pago pelo cliente' : 'Entrou na Turiva'}</dt><dd className="font-semibold text-gray-100">{brl(info.teto_centavos)}</dd>
            <dt className="text-gray-400">Já devolvido</dt><dd className="font-semibold text-gray-100">{brl(info.registrado_centavos)}</dd>
            {pode && <><dt className="text-gray-400">Falta devolver</dt><dd className="font-semibold text-gray-100">{brl(info.restante_centavos)}</dd></>}
          </dl>
        )}
        {info?.registros?.length > 0 && (
          <ul aria-label="Devoluções registradas" className="max-h-40 space-y-1.5 overflow-auto">
            {info.registros.map((r) => (
              <li key={r.referencia} className="rounded-xl border border-gray-700 px-3 py-2 text-[12px] text-gray-300">
                <p className="font-semibold text-gray-100">{brl(r.valor_centavos)} · {r.data.split('-').reverse().join('/')} · {MEIOS.find(([k]) => k === r.meio)?.[1]}</p>
                <p className="break-all text-gray-500">Comprovante {r.referencia}</p>
              </li>
            ))}
          </ul>
        )}
        {salvar.isSuccess && !salvar.isPending && <p role="status" className="rounded-xl bg-emerald-900/25 px-3.5 py-3 text-[13px] text-emerald-200">Devolução registrada.</p>}
        {feito && <p role="status" className="rounded-xl bg-emerald-900/25 px-3.5 py-3 text-[13px] leading-snug text-emerald-200">{feito.processando ? 'O Mercado Pago recebeu a devolução e está processando.' : 'Devolvido ao cliente pelo Mercado Pago.'}{!feito.registrado && ` Registre abaixo com o comprovante ${feito.referencia}.`}</p>}
        {peloMp && <PeloMercadoPago reserva={reserva} info={info} onOutro={() => setOutro(true)}
          onFeito={(r) => { setFeito(r); if (!r.registrado) setOutro(true); return Promise.all([consulta.refetch(), qc.invalidateQueries({ queryKey: ['admin-devolucoes'] })]) }} />}
        {pode && !peloMp && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (pronto && !salvar.isPending) salvar.mutate() }}>
            <div className="grid grid-cols-2 gap-2">
              <label className="min-w-0 text-[12px] font-semibold text-gray-300">Valor devolvido
                <input className={campo} inputMode="numeric" value={valor} onChange={(e) => setDigitado(mascaraDinheiro(e.target.value))} placeholder="R$ 0,00" /></label>
              <label className="min-w-0 text-[12px] font-semibold text-gray-300">Data
                <input className={campo + ' appearance-none'} type="date" max={hoje()} value={f.data} onChange={(e) => set('data', e.target.value)} /></label>
            </div>
            {passou && <p className="text-[12px] text-red-300">O valor é maior que o que falta devolver.</p>}
            <label className="block text-[12px] font-semibold text-gray-300">Como foi devolvido
              <select className={campo} value={f.meio} onChange={(e) => set('meio', e.target.value)}>
                <option value="">Escolha</option>{MEIOS.map(([k, r]) => <option key={k} value={k}>{r}</option>)}
              </select></label>
            <label className="block text-[12px] font-semibold text-gray-300">Código do comprovante
              <input className={campo} maxLength={80} autoComplete="off" value={f.referencia} onChange={(e) => set('referencia', e.target.value)} placeholder="Número da operação ou ID do Pix" /></label>
            <label className="flex items-start gap-2.5 text-[13px] leading-snug text-gray-300">
              <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-orange-500" checked={f.conferido} onChange={(e) => set('conferido', e.target.checked)} />
              Conferi o comprovante e o valor já voltou para o cliente.</label>
            {salvar.isError && <p role="alert" className="rounded-xl bg-red-900/25 px-3.5 py-3 text-[13px] text-red-300">{salvar.error?.message || 'Não foi possível registrar. Tente de novo.'}</p>}
            <Button type="submit" className="w-full" disabled={!pronto || salvar.isPending}>{salvar.isPending ? 'Registrando…' : 'Salvar registro'}</Button>
          </form>
        )}
      </div>
    </Modal>
  )
}
