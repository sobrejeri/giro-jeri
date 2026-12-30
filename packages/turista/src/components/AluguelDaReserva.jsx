import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, CheckCircle, FileText, BadgeCheck, KeyRound, Loader2 } from 'lucide-react'
import { diaBR, diaLocal, horaLocal, reais as emReais } from '../../../api/src/lib/aluguel.js'
import { api } from '../lib/api'

const reais = (v) => emReais(v).replace(' ', '\u00a0')
const CARTAO = 'rounded-2xl bg-white p-4 shadow-sm'
// No aluguel o saldo é pago na entrega do veículo, não no embarque.
export const VALORES_ALUGUEL = { saldoNoEmbarque: 'aluguelPg.reserva.saldoNaEntrega', saldoPago: 'aluguelPg.reserva.saldoPago', nadaAPagar: 'aluguelPg.reserva.nadaAPagar' }
export const quandoBR = (iso) => `${diaBR(diaLocal(iso))} · ${horaLocal(iso)}`
export const periodoTexto = (t, a) => (a.unidade === 'hora' ? (a.quantidade === 1 ? t('aluguelPg.reserva.hora1') : t('aluguelPg.reserva.horas', { n: a.quantidade })) : a.quantidade === 1 ? t('aluguelPg.reserva.dia1') : t('aluguelPg.reserva.dias', { n: a.quantidade }))

function Vistoria({ titulo, quando, x }) {
  const { t } = useTranslation(), R = 'aluguelPg.reserva.'
  const itens = [x?.km != null && t(R + 'km', { n: Number(x.km).toLocaleString('pt-BR') }), x?.combustivel && t(R + 'combustivel', { v: t(`${R}tanque.${x.combustivel}`, x.combustivel) }), x?.caucao > 0 && t(R + 'caucao', { v: reais(x.caucao) }), x?.extras > 0 && t(R + 'extras', { v: reais(x.extras) }), x?.caucao_devolvida && t(R + 'caucaoDevolvida')].filter(Boolean)
  return <li className="py-3 first:pt-0 last:pb-0"><p className="flex justify-between gap-3 text-[14px] font-bold text-gray-900"><span>{titulo}</span><span className="shrink-0 font-semibold text-gray-600">{quandoBR(quando)}</span></p>
    {itens.length > 0 && <p className="mt-0.5 text-[14px] text-gray-700">{itens.join(' · ')}</p>}{x?.obs && <p className="mt-0.5 whitespace-pre-line break-words text-[14px] text-gray-700">{x.obs}</p>}</li>
}

/** Termo, código de entrega, documentos e a conferência do veículo, na ordem em que o cliente precisa. */
export default function AluguelDaReserva({ booking }) {
  const { t } = useTranslation(), qc = useQueryClient(), a = booking.aluguel, R = 'aluguelPg.reserva.'
  const [li, setLi] = useState(false), [ver, setVer] = useState(false)
  const aceitar = useMutation({ mutationFn: () => api.aceitarTermo(booking.id), onSuccess: () => qc.invalidateQueries({ queryKey: ['booking', booking.id] }) })
  const paga = booking.status_commercial === 'paid', espera = ['reservado', 'nao_retirado'].includes(a.situacao)
  const aviso = { com_cliente: ['bg-blue-50 text-blue-900', t(R + 'entregueTexto', { data: quandoBR(a.fim) })], atrasado: ['bg-red-50 text-red-800', t(R + 'atrasado')], nao_retirado: ['bg-amber-50 text-amber-900', t(R + 'naoRetirado')] }[a.situacao]
  return (
    <>
      {aviso && <p role="status" className={`flex items-start gap-2.5 rounded-2xl px-4 py-3.5 text-[14px] font-semibold leading-snug ${aviso[0]}`}>{a.situacao === 'com_cliente' ? <KeyRound size={18} className="mt-px shrink-0" /> : <AlertTriangle size={18} className="mt-px shrink-0" />}<span>{a.situacao === 'com_cliente' && <strong className="block text-[15px]">{t(R + 'entregue')}</strong>}{aviso[1]}</span></p>}

      {paga && espera && !a.termo_aceito_em && (
        <section className={CARTAO}>
          <h2 className="flex items-center gap-2 text-[17px] font-bold text-gray-900"><FileText size={19} className="shrink-0 text-brand" />{t(R + 'termoTitulo')}</h2>
          <p className="mt-1 text-[14px] leading-snug text-gray-700">{t(R + 'termoTexto')}</p>
          <div tabIndex={0} className="mt-3 max-h-60 overflow-y-auto whitespace-pre-line break-words rounded-xl border border-gray-200 bg-gray-50 p-3.5 text-[14px] leading-relaxed text-gray-800">{a.termo}</div>
          <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-3 text-[14px] font-semibold leading-snug text-gray-900"><input type="checkbox" checked={li} onChange={(e) => setLi(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#ff6a00]" />{t(R + 'aceito')}</label>
          {aceitar.isError && <p role="alert" className="mt-2 rounded-xl bg-red-50 px-3.5 py-2.5 text-[13px] font-semibold text-red-800">{aceitar.error.message}</p>}
          <button type="button" disabled={!li || aceitar.isPending} onClick={() => aceitar.mutate()} className="mt-3 flex h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-brand text-[15px] font-bold text-white transition-transform active:scale-[0.98] disabled:bg-gray-200 disabled:text-gray-600">{aceitar.isPending && <Loader2 size={17} className="animate-spin" />}{t(R + (aceitar.isPending ? 'aceitando' : 'aceitar'))}</button>
        </section>
      )}

      {a.codigo && (
        <section className="rounded-2xl bg-[#121214] p-4 text-white shadow-sm">
          <h2 className="flex items-center gap-2 text-[15px] font-bold"><KeyRound size={18} className="shrink-0 text-brand" />{t(R + 'codigoTitulo')}</h2>
          <p className="mt-2 text-center text-[40px] font-bold leading-none tracking-[0.3em] [text-indent:0.3em]" aria-label={a.codigo.split('').join(' ')}>{a.codigo}</p>
          <p className="mt-3 text-center text-[14px] leading-snug text-white/85">{t(R + 'codigoTexto')} {t(R + 'codigoAviso')}</p>
        </section>
      )}

      {paga && espera && (
        <section className={CARTAO}>
          <h2 className="flex items-center gap-2 text-[16px] font-bold text-gray-900"><BadgeCheck size={18} className="shrink-0 text-brand" />{t(R + 'levar')}</h2>
          <ul className="mt-2.5 space-y-2 text-[14px] leading-snug text-gray-800">
            {[a.cnh === 'nenhuma' ? t('aluguelPg.levarDoc') : t('aluguelPg.levarCnh', { c: a.cnh }), t('aluguelPg.idade', { n: a.idade_min }), a.caucao > 0 && t('aluguelPg.caucao', { valor: reais(a.caucao) }), a.km_dia ? t('aluguelPg.km', { n: a.km_dia }) : null, a.regras].filter(Boolean)
              .map((x) => <li key={x} className="flex gap-2.5"><CheckCircle size={17} className="mt-px shrink-0 text-emerald-700" /><span className="min-w-0 whitespace-pre-line break-words">{x}</span></li>)}
          </ul>
        </section>
      )}

      {a.entregue_em && (
        <section className={CARTAO}>
          <h2 className="mb-3 text-[16px] font-bold text-gray-900">{t(R + 'vistoria')}</h2>
          <ul className="divide-y divide-gray-200"><Vistoria titulo={t(R + 'saida')} quando={a.entregue_em} x={a.entrega} />{a.devolvido_em && <Vistoria titulo={t(R + 'volta')} quando={a.devolvido_em} x={a.devolucao} />}</ul>
        </section>
      )}

      {a.termo_aceito_em && (
        <section className={CARTAO}>
          <button type="button" aria-expanded={ver} onClick={() => setVer((x) => !x)} className="flex min-h-11 w-full items-center gap-2.5 text-left"><FileText size={18} className="shrink-0 text-brand" /><span className="min-w-0 flex-1"><span className="block text-[15px] font-bold text-gray-900">{t('aluguelPg.termo')}</span><span className="block text-[13px] text-gray-600">{t(R + 'termoAceito', { data: quandoBR(a.termo_aceito_em) })}</span></span></button>
          {ver && <p className="mt-2 whitespace-pre-line break-words border-t border-gray-200 pt-3 text-[14px] leading-relaxed text-gray-700">{a.termo}</p>}
        </section>
      )}
    </>
  )
}
