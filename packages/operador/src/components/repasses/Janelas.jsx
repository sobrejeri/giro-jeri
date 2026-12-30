import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { Check, Copy } from 'lucide-react'
import { api } from '../../lib/api'
import { brl, campo, Modal, paraNumero } from '../pdv/comum'
import InputDinheiro from '../ui/InputDinheiro'
import { Linha } from '../vendedores/pecas'
import { primeiroNome, servicos } from '../../lib/vendedores'
import { contaDoServico, somar, textoPct, tresPartes } from '../../lib/repasses'

const Erro = ({ m }) => (m.isError ? <p role="alert" className="mt-3 text-sm font-semibold text-red-600">{m.error.message}{m.error.dados?.code === 'caixa_fechado' && <> <Link to="/caixa" className="underline">Abrir caixa</Link></>}</p> : null)
const Botao = ({ children, ...p }) => <button {...p} className="mt-4 h-12 w-full rounded-xl bg-gray-900 font-bold text-white disabled:opacity-50">{children}</button>

function ChavePix({ chave }) {
  const [ok, setOk] = useState(false)
  const copiar = async () => { try { await navigator.clipboard.writeText(chave); setOk(true); setTimeout(() => setOk(false), 2500) } catch { /* a chave está na tela */ } }
  return <div className="mt-3 flex items-center gap-3 rounded-xl bg-gray-50 py-2 pl-3 pr-2"><span className="min-w-0 flex-1"><span className="block text-[13px] text-gray-500">Chave Pix</span><span className="block break-all text-sm font-semibold text-gray-900">{chave}</span></span>
    <button type="button" onClick={copiar} className="flex h-10 shrink-0 items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 text-sm font-bold text-gray-900">{ok ? <Check size={16} aria-hidden="true"/> : <Copy size={16} aria-hidden="true"/>}{ok ? 'Copiada' : 'Copiar'}</button></div>
}

/** Registra o pagamento dos serviços escolhidos. Total negativo: a pessoa devolve à cooperativa. */
export function Pagar({ pessoa, itens, onClose, onFeito }) {
  const [forma, setForma] = useState('pix'), [nota, setNota] = useState('')
  const total = somar(itens), devolve = total < 0, nome = primeiroNome(pessoa.nome), doSite = itens.some((s) => s.origem === 'site'), doCaixa = itens.filter((s) => s.origem === 'balcao')
  const m = useMutation({ mutationFn: () => api.repassePagar({ pessoa: pessoa.id, itens: itens.map((s) => s.chave), forma, total, ...(nota.trim() ? { nota: nota.trim() } : {}) }), onSuccess: () => { onFeito(); onClose() } })
  return <Modal titulo={devolve ? `Receber de ${nome}` : total === 0 ? `Acertar com ${nome}` : `Pagar ${nome}`} onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); if (!m.isPending) m.mutate() }}>
    <p className="text-[32px] font-bold leading-tight tabular-nums text-gray-900">{brl(Math.abs(total))}</p>
    <p className="mt-1 text-sm leading-snug text-gray-600">{servicos(itens.length)}. {devolve ? `${nome} recebeu do cliente mais do que a parte que tem direito.` : total === 0 ? 'O que cada lado deve se anula.' : 'Faça o pagamento e registre aqui, para os dois verem o mesmo saldo.'}</p>
    {!devolve && total > 0 && forma === 'pix' && (pessoa.pix_key ? <ChavePix chave={pessoa.pix_key}/> : !pessoa.fora && <p className="mt-3 text-[13px] text-gray-500">{nome} não tem chave Pix no cadastro.</p>)}
    <div className="mt-3 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Forma de pagamento">{[['pix', 'Pix'], ['dinheiro', 'Dinheiro'], ['outro', 'Outro']].map(([k, rot]) => <button key={k} type="button" role="radio" aria-checked={forma === k} onClick={() => setForma(k)} className={'h-11 rounded-xl border text-sm font-semibold ' + (forma === k ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 text-gray-700')}>{rot}</button>)}</div>
    {forma === 'dinheiro' && doSite && total > 0 && <p className="mt-2 text-[13px] leading-snug text-gray-600">{doCaixa.length ? `Da gaveta sai só o repasse das vendas do Caixa (${brl(somar(doCaixa))}). ` : 'Este pagamento não mexe no caixa. '}Se tirar da gaveta o dinheiro das reservas, lance também como despesa no Caixa.</p>}
    {forma === 'dinheiro' && !doSite && <p className="mt-2 text-[13px] leading-snug text-gray-600">Sai da gaveta do caixa aberto.</p>}
    {forma !== 'dinheiro' && doCaixa.length > 0 && <p className="mt-2 text-[13px] leading-snug text-gray-600">Inclui {brl(somar(doCaixa))} de vendas do Caixa: a saída entra no extrato de hoje.</p>}
    <label className="mt-3 block text-[13px] font-semibold text-gray-600">Observação<input value={nota} onChange={(e) => setNota(e.target.value)} maxLength={300} placeholder="Opcional" className={campo}/></label>
    <Erro m={m}/>
    <Botao type="submit" disabled={m.isPending}>{devolve ? 'Registrar recebimento' : total === 0 ? 'Registrar acerto' : 'Registrar pagamento'}</Botao>
  </form></Modal>
}

/** Quanto a cooperativa passa num serviço. */
export function InformarValor({ s, pessoa, onClose, onFeito }) {
  const nome = primeiroNome(pessoa.nome), deve = s.valor < 0, [valor, setValor] = useState(s.valor > 0 ? String(s.valor) : ''), n = paraNumero(valor) || 0
  const m = useMutation({ mutationFn: (v) => api.repasseValor({ chave: s.chave, valor: v }), onSuccess: () => { onFeito(); onClose() } })
  return <Modal titulo="Mudar repasse" onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); if (!m.isPending && n > 0) m.mutate(n) }}>
    <p className="mb-1 text-sm font-semibold text-gray-900">{s.servico}</p>
    {contaDoServico(s).map(([rot, val]) => <Linha key={rot} rot={rot} val={val}/>)}
    {deve && <p className="mt-2 rounded-xl bg-sky-50 p-3 text-[13px] leading-snug text-sky-950">{nome} recebeu do cliente {brl(-s.valor)} a mais do que a parte que tem direito.</p>}
    <label className="mt-3 block text-[13px] font-semibold text-gray-600">Passar a {nome}<InputDinheiro cru value={valor} onChange={setValor} className={campo} autoFocus/></label>
    {s.embarque > 0 && <p className="mt-2 text-[13px] leading-snug text-gray-600">Informe só o que falta passar, além do que foi pago no embarque.</p>}
    {n > s.bruto && <p className="mt-2 text-[13px] font-semibold text-red-600">O repasse não pode passar de {brl(s.bruto)}.</p>}
    <Erro m={m}/>
    <Botao type="submit" disabled={!(n > 0) || n > s.bruto || m.isPending}>Salvar valor</Botao>
    {s.valor !== 0 && s.situacao !== 'embarque' && <button type="button" disabled={m.isPending} onClick={() => m.mutate(0)} className="mt-2 h-12 w-full rounded-xl border border-gray-200 font-bold text-gray-900 disabled:opacity-60">Nada a passar neste serviço</button>}
    {!s.pela_regra && <button type="button" disabled={m.isPending} onClick={() => m.mutate(null)} className="mt-1 h-11 w-full text-sm font-semibold text-gray-600 underline underline-offset-2">Voltar à conta automática</button>}
  </form></Modal>
}

/** Como o valor de cada serviço é dividido: a cooperativa escolhe a parte dela, e quem fez fica com o resto. */
export function Divisao({ regra, nomes, onClose, onFeito }) {
  const [pct, setPct] = useState(String(regra.casa).replace('.', ',')), max = 100 - regra.turiva, exemplo = 300
  const n = pct.trim() === '' ? NaN : Number(pct.replace(',', '.')), certo = n >= 0 && n <= max, agora = certo ? { ...regra, casa: n, pessoa: Math.round((max - n) * 100) / 100 } : null
  const m = useMutation({ mutationFn: (pessoa_pct) => api.repasseRegra({ pessoa_pct }), onSuccess: () => { onFeito(); onClose() } })
  return <Modal titulo="Divisão do valor" onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); if (certo && !m.isPending) m.mutate(agora.pessoa) }}>
    <label className="block text-[13px] font-semibold text-gray-600">Parte da cooperativa<span className="relative block"><input value={pct} onChange={(e) => setPct(e.target.value.replace(/[^\d,.]/g, '').slice(0, 5))} inputMode="decimal" autoFocus className={campo + ' pr-10'}/><span className="pointer-events-none absolute bottom-0 right-4 top-1 grid place-items-center text-base font-normal text-gray-500" aria-hidden="true">%</span></span></label>
    {agora ? <div className="mt-4 rounded-xl bg-gray-50 px-3 py-1"><p className="border-b border-gray-200/70 py-2 text-[13px] text-gray-600">Em um serviço de {brl(exemplo)}</p>
      {tresPartes(agora).map(([nome, p]) => <p key={nome} className="flex items-baseline justify-between gap-3 border-b border-gray-200/70 py-2 text-sm text-gray-900 last:border-0"><span>{nome} <span className="text-gray-500">{textoPct(p)}</span></span><span className="font-bold tabular-nums">{brl(exemplo * p / 100)}</span></p>)}</div>
      : pct !== '' && <p className="mt-2 text-[13px] font-semibold text-red-600">Use um número de 0 a {String(max).replace('.', ',')}.</p>}
    <p className="mt-3 text-[13px] leading-snug text-gray-600">O que o {nomes.um} já recebeu do cliente no embarque é descontado. A mudança vale de hoje em diante, e o que já foi concluído não muda.</p>
    <Erro m={m}/><Botao type="submit" disabled={!certo || m.isPending}>Salvar</Botao>
    {regra.propria && <button type="button" disabled={m.isPending} onClick={() => m.mutate(null)} className="mt-1 h-11 w-full text-sm font-semibold text-gray-600 underline underline-offset-2">Voltar ao padrão</button>}
  </form></Modal>
}
