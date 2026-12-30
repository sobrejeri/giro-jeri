import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Car, Loader2, RotateCcw, UserPlus, Users } from 'lucide-react'
import { api } from '../../lib/api'
import { chaveCelula, estadoDaCelula, itemParaSalvar, linhasDoServico, PESSOA, textoDoSite } from '../../lib/gradePrecos'
import CampoSinal, { useSinalDoServico } from './SinalDoServico'
import { brl, dinheiroDe, mascaraDinheiro, Modal, paraNumero } from '../pdv/comum'

// O preço da agência em UM serviço, com um campo por veículo da frota dela. É a mesma
// tabela da tela Preços, aberta direto do cartão de Serviços. Campo vazio segue como
// está: com o preço da Turiva ou, sem ele, sob cotação.
export default function PrecosDoServico({ servico: s, precos, linkGeral, onClose, onSalvo }) {
  const qc = useQueryClient()
  const { mapa, veiculos } = precos
  const [linhas] = useState(() => linhasDoServico(s, veiculos).map((v) => ({ v, c: mapa.get(chaveCelula(s.id, v.id)) })))
  const [campos, setCampos] = useState(() => Object.fromEntries(linhas.map(({ v, c }) => [v.id, { texto: dinheiroDe(c?.meu ?? null), ativo: estadoDaCelula(c, v, s) !== 'desligada' }])))
  const mudar = (id, x) => setCampos((t) => ({ ...t, [id]: { ...t[id], ...x } }))
  const itens = linhas.map(({ v, c }) => itemParaSalvar(s, v, c, { valor: paraNumero(campos[v.id].texto) || null, ativo: campos[v.id].ativo })).filter(Boolean)
  const sinal = useSinalDoServico(s, precos.sinal)
  // O sinal vai primeiro: se ele falhar, a janela continua aberta e nada se perde.
  const salvar = useMutation({
    mutationFn: async () => { const aviso = sinal.mudou ? await sinal.gravar() : null; return { aviso, novo: itens.length ? await api.salvarPrecos(itens) : null } },
    onSuccess: ({ aviso, novo }) => { if (novo) qc.setQueryData(['precos-agencia'], novo); for (const k of ['pdv', 'meu-catalogo', 'minha-loja']) qc.invalidateQueries({ queryKey: [k] }); onSalvo?.(aviso || (novo ? null : 'Sinal salvo. Vale para os próximos pedidos.')); onClose() },
  })
  const mudou = itens.length > 0 || sinal.mudou
  const passeio = s.tipo === 'tour', carros = linhas.filter(({ v }) => !v.opcional), opcionais = linhas.filter(({ v }) => v.opcional)
  const vazio = s.cotacao ? 'Sem valor, o cliente pede a cotação e você responde.' : 'Sem valor, o veículo não aparece neste serviço.'
  const onde = s.proprio ? `Este ${passeio ? 'passeio' : 'translado'} é seu: o valor vale na sua loja, no balcão e no site da Turiva.`
    : precos.mercado ? 'O seu preço vale na sua loja, no balcão e no turivabrasil.com, que mostra sempre o menor entre as agências. Quem tem o menor recebe o pedido primeiro.'
    : `O seu preço vale na sua loja e no balcão. No site da Turiva este ${passeio ? 'passeio' : 'translado'} ${s.sob_cotacao ? 'continua sob cotação' : 'segue com o preço da Turiva'}.`

  const linha = ({ v, c }) => { const f = campos[v.id], turiva = c?.turiva ?? null, Ic = v.id === PESSOA ? Users : v.opcional ? UserPlus : Car
    return <li key={v.id} className="flex items-center gap-3 py-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-gray-100 text-gray-400">{v.imagem ? <img src={v.imagem} alt="" className="h-full w-full object-cover"/> : <Ic size={18} aria-hidden="true"/>}</span>
      <span className="min-w-0 flex-1"><span className="line-clamp-2 break-words text-[14px] font-bold leading-tight text-gray-900">{v.nome}</span>
        <span className="mt-0.5 block text-[12px] leading-tight text-gray-500">{!f.ativo ? 'Você marcou que não faz' : turiva != null ? `Preço da Turiva: ${brl(turiva)}` : v.id === PESSOA ? 'Passeio compartilhado' : v.opcional ? 'Serviço opcional' : v.lugares ? `${v.lugares} ${v.lugares === 1 ? 'lugar' : 'lugares'}` : ''}</span>
        {f.ativo && textoDoSite(c, brl) && <span className={'mt-0.5 block text-[12px] leading-tight ' + (c.primeira ? 'font-semibold text-emerald-700' : c.empate ? 'font-semibold text-amber-800' : 'text-gray-500')}>{textoDoSite(c, brl)}</span>}</span>
      {f.ativo ? <input value={f.texto} onChange={(e) => mudar(v.id, { texto: mascaraDinheiro(e.target.value) })} inputMode="numeric" aria-label={`Seu preço: ${v.nome}`} placeholder={turiva != null ? brl(turiva) : s.cotacao && v.id !== PESSOA ? 'Sob cotação' : 'R$ 0,00'}
        className={'h-12 w-[132px] shrink-0 rounded-xl border px-3 text-right text-[16px] font-bold tabular-nums text-gray-900 placeholder:text-[14px] placeholder:font-semibold placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-brand/40 ' + (f.texto ? 'border-brand/60 bg-orange-50/60' : 'border-gray-200 bg-white')}/>
        : <button type="button" onClick={() => mudar(v.id, { ativo: true })} className="inline-flex h-12 w-[132px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-gray-200 text-[13px] font-bold text-gray-700"><RotateCcw size={14} aria-hidden="true"/>Voltar a fazer</button>}
    </li> }

  return <Modal titulo={sinal.pode ? 'Seu preço e sinal' : 'Seu preço'} onClose={onClose}>
    <form onSubmit={(e) => { e.preventDefault(); if (!salvar.isPending && !sinal.erro) { if (mudou) salvar.mutate(); else onClose() } }}>
      <p className="-mt-3 text-[14px] text-gray-600">{s.nome}</p>
      {linhas.length ? <>
        <ul className="mt-2 divide-y divide-gray-100">{carros.map(linha)}</ul>
        {opcionais.length > 0 && <><h3 className="mt-2 text-[12px] font-bold uppercase tracking-wide text-gray-500">Serviços opcionais</h3><ul className="divide-y divide-gray-100">{opcionais.map(linha)}</ul></>}
        <p className="mt-2 rounded-xl bg-gray-50 p-3 text-[12.5px] leading-relaxed text-gray-600">{onde}{s.sob_cotacao || linhas.every(({ c }) => c?.turiva == null) ? ' ' + vazio : ' Campo vazio segue o preço da Turiva.'}</p>
      </> : <p className="mt-4 rounded-xl bg-gray-50 p-4 text-sm text-gray-600">Nenhum veículo da sua frota faz este serviço. Marque os seus veículos em Serviços, na aba Veículos.</p>}
      <CampoSinal campo={sinal} sinal={precos.sinal} s={s}/>
      {salvar.isError && !sinal.salvar.isError && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-[13px] font-semibold text-red-700">{salvar.error.message}</p>}
      <div className="sticky -bottom-4 -mx-4 mt-3 bg-white px-4 pb-4 pt-2 sm:-bottom-5 sm:-mx-5 sm:px-5 sm:pb-5">
        <button type="submit" disabled={salvar.isPending || !!sinal.erro || (!mudou && linhas.length > 0)} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand font-bold text-white disabled:opacity-50">{salvar.isPending && <Loader2 size={16} className="animate-spin" aria-hidden="true"/>}{linhas.length || mudou ? (sinal.pode ? 'Salvar' : 'Salvar preço') : 'Entendi'}</button>
        {linkGeral && linhas.length > 0 && <Link to="/precos" className="mt-1 flex h-10 items-center justify-center text-[13px] font-bold text-gray-700">Ver todos os meus preços</Link>}
      </div>
    </form>
  </Modal>
}
