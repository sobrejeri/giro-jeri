import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { lerSinal, paraCampo, soNumero, textoPct } from '../../lib/sinalLoja'

// O sinal de um serviço só. `sinal` vem com os preços ({ escolhe, padrao, servicos }): em
// branco, vale o da agência. Quem não escolhe (plano Essencial) não vê este campo.
const chave = (s) => `${s.tipo}:${s.id}`
export const sinalDoServico = (sinal, s) => (sinal?.escolhe && s ? sinal.servicos[chave(s)] ?? null : null)

/** O de sempre, quando o serviço não tem o seu: no site da Turiva e na loja da agência. */
export const sinalDeSempre = (sinal, s) => { const site = sinal?.tipos?.[s?.modal] ?? sinal?.padrao; return { site, loja: sinal?.loja ?? site } }

/** O campo e como salvar: `mudou`, `erro` e `gravar()`, que devolve o aviso para a tela. */
export function useSinalDoServico(s, sinal) {
  const qc = useQueryClient(), atual = sinalDoServico(sinal, s)
  const [texto, setTexto] = useState(paraCampo(atual))
  const { pct, erro } = lerSinal(texto)
  const salvar = useMutation({
    mutationFn: () => api.salvarSinalDoServico({ tipo: s.tipo, servico_id: s.id, pct }),
    onSuccess: (r) => { qc.setQueryData(['precos-agencia'], (d) => d && { ...d, sinal: { ...d.sinal, ...r.sinal } }); qc.invalidateQueries({ queryKey: ['minha-loja'] }) },
  })
  const gravar = async () => { const r = await salvar.mutateAsync(); return r.vale ? `Salvo. No site da Turiva, o sinal deste serviço é de ${textoPct(r.vale)}, a parte dela.` : null }
  return { pode: !!sinal?.escolhe, texto, setTexto, erro, mudou: !erro && pct !== atual, salvar, gravar }
}

export default function CampoSinal({ campo: c, sinal, s }) {
  if (!c.pode) return null
  const { pct } = lerSinal(c.texto), { site, loja } = sinalDeSempre(sinal, s), vale = pct ?? loja
  return <div className="mt-3 rounded-xl border border-gray-200 px-3 py-3">
    <label className="flex items-center justify-between gap-3"><span className="min-w-0"><span className="block text-[14px] font-bold text-gray-900">Sinal deste serviço</span>
      <span className="mt-0.5 block text-[12px] leading-tight text-gray-500">{pct == null ? (site === loja ? 'Em branco, vale o da sua agência.' : `Em branco, ${textoPct(loja)} na sua loja e ${textoPct(site)} no site da Turiva.`) : 'Só neste serviço, na sua loja e no site da Turiva.'}</span></span>
      <span className="relative w-[132px] shrink-0"><input inputMode="decimal" maxLength={5} value={c.texto} placeholder={paraCampo(loja)} onChange={(e) => c.setTexto(soNumero(e.target.value))} aria-invalid={!!c.erro}
        className={'h-12 w-full rounded-xl border pl-3 pr-8 text-right text-[16px] font-bold tabular-nums text-gray-900 placeholder:font-semibold placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-brand/40 ' + (c.erro ? 'border-red-400 bg-white' : pct != null ? 'border-brand/60 bg-orange-50/60' : 'border-gray-200 bg-white')}/><span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-bold text-gray-500">%</span></span></label>
    {c.erro ? <p role="alert" className="mt-2 text-[13px] font-semibold text-red-700">{c.erro}</p>
      : <p className="mt-2 border-t border-gray-100 pt-2 text-[12.5px] text-gray-600">{vale === 100 ? 'O cliente paga tudo pelo Pix. Nada fica para o embarque.' : `A cada R$ 100, o cliente paga ${brl(vale)} no Pix e ${brl(100 - vale)} no embarque${pct == null && site !== loja ? ', na sua loja' : ''}.`}</p>}
    {c.salvar.isError && <p role="alert" className="mt-2 text-[13px] font-semibold text-red-700">{c.salvar.error.message}</p>}
  </div>
}
const brl = (v) => (Math.round(v * 100) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: v % 1 ? 2 : 0 })
