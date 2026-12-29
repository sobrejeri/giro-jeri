import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import Modal from './ui/Modal'
import { faixaTuriva, useTaxas } from './Taxas'
import { taxaDe } from '../../../api/src/lib/taxas.js'
import { ANO, PACOTES, descontoAnual, diasGratis, emMeses, precoAnual, vencimentoAoPagar } from '../../../api/src/lib/mensalidade.js'

export const brl = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dataBR = iso => String(iso || '').slice(0, 10).split('-').reverse().join('/')
const dias = n => `${n} dia${n === 1 ? '' : 's'}`
const FORMAS = [['pix', 'Pix'], ['cartao', 'Cartão'], ['dinheiro', 'Dinheiro'], ['outro', 'Outro']]
const PERIODOS = [[30, '1 mês'], [90, '3 meses'], [180, '6 meses'], [ANO, '1 ano']]
const campo = 'mt-1 h-11 w-full rounded-lg border border-gray-700 bg-gray-900 px-3 text-gray-100'
const paraValor = t => { const s = String(t || '').replace(/[^\d,.]/g, ''); return Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s) || null }
const paraTexto = v => v == null || v === '' ? '' : Number(v).toFixed(2).replace('.', ',')

export const nomeDoPlano = m => PACOTES[m?.pacote] || null
// Preço da tabela ("Pix e valor") para o plano; sem plano, o valor padrão.
const precoDaTabela = (ajustes, pacote) => Number(ajustes?.[pacote ? 'valor_' + pacote : 'valor_padrao']) || null
const precoDe = (m, ajustes, pacote) => ((m?.pacote || null) === pacote && m?.valor) || precoDaTabela(ajustes, pacote)
// Quanto dá o período escolhido: 1 ano sai com o desconto do anual.
const precoDoPeriodo = (mensal, dias, ajustes) => (!mensal ? null : dias === ANO ? precoAnual(mensal, descontoAnual(ajustes) ?? 0) : Math.round(mensal * 100) * Math.round(dias / 30) / 100)
const TEXTO_PLANO = { essencial: c => `Só valores fixos. Não recebe pedidos de cotação. Comissão da Turiva${c} em todas as vendas.`, completo: c => `Recebe cotação e não paga comissão no que vende na própria loja, onde a taxa do Mercado Pago sai da parte dela. No site oficial, comissão da Turiva${c}.` }

export function textoMensalidade(m) {
  if (!m?.controlada) return { texto: 'Sem cobrança', cor: 'text-gray-500' }
  if (m.dias === null) return { texto: 'Cortesia, sem vencimento', cor: 'text-gray-300' }
  const teste = m.plano === 'teste' ? 'Teste: ' : ''
  if (m.dias < 0) return { texto: `${teste}bloqueada, venceu há ${dias(-m.dias)}`.replace(/^b/, 'B'), cor: 'text-red-400' }
  if (m.dias === 0) return { texto: teste ? 'Teste: vence hoje' : 'Vence hoje', cor: 'text-red-400' }
  return { texto: `${teste}${teste ? 'faltam' : 'Faltam'} ${dias(m.dias)} (${dataBR(m.vence_em)})`.replace(/(f|F)altam 1 /, '$1alta 1 '), cor: m.dias <= 7 ? 'text-amber-300' : 'text-emerald-400' }
}

export const Escolha = ({ rotulo, itens, valor, onChange }) => <fieldset><legend className="text-sm text-gray-400">{rotulo}</legend>
  <div className={'mt-1 grid gap-2 ' + (itens.length === 3 ? 'grid-cols-3' : 'grid-cols-2 sm:grid-cols-4')}>{itens.map(([k, r]) => <button key={k} type="button" aria-pressed={valor === k} onClick={() => onChange(k)}
    className={'h-10 rounded-lg text-sm font-semibold ' + (valor === k ? 'bg-gray-100 text-gray-900' : 'bg-gray-900 text-gray-300')}>{r}</button>)}</div></fieldset>
const Erro = ({ m }) => m.isError ? <p role="alert" className="text-sm font-semibold text-red-400">{m.error.message}</p> : null
const Principal = p => <button type="submit" {...p} className="h-12 w-full rounded-xl bg-emerald-600 font-bold text-white disabled:opacity-50"/>

function useAcao(fn, aoTerminar) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: fn, onSuccess: async () => { await Promise.all([qc.invalidateQueries({ queryKey: ['mensalidades'] }), qc.invalidateQueries({ queryKey: ['agency-stores'] })]); qc.invalidateQueries({ queryKey: ['mensalidade-pagamentos'] }); aoTerminar?.() } })
}

export function GerirMensalidade({ agencia, m, ajustes, planos, onClose }) {
  const [aba, setAba] = useState(m?.controlada ? 'pagar' : 'plano')
  return <Modal open onClose={onClose} title={agencia.name}>
    <p className={'-mt-2 text-sm font-semibold ' + textoMensalidade(m).cor}>{nomeDoPlano(m) && <span className="text-gray-100">Plano {nomeDoPlano(m)} · </span>}{textoMensalidade(m).texto}</p>
    {m?.controlada && <div className="mt-4 grid grid-cols-3 gap-1 rounded-xl bg-gray-900 p-1" role="group" aria-label="O que fazer">{[['pagar', 'Pagamento'], ['prazo', 'Mais prazo'], ['plano', 'Plano']].map(([k, r]) =>
      <button key={k} type="button" aria-pressed={aba === k} onClick={() => setAba(k)} className={'h-10 rounded-lg text-sm font-semibold ' + (aba === k ? 'bg-gray-700 text-white' : 'text-gray-400')}>{r}</button>)}</div>}
    <div className="mt-4">{aba === 'pagar' ? <Pagar agencia={agencia} m={m} ajustes={ajustes} planos={planos} onClose={onClose}/> : aba === 'prazo' ? <Prazo agencia={agencia} m={m} onClose={onClose}/>
      : <>{planos && m?.controlada && <TrocarPlano agencia={agencia} m={m} ajustes={ajustes} onClose={onClose}/>}<Cobranca agencia={agencia} m={m} ajustes={ajustes} planos={planos} onClose={onClose}/></>}</div>
  </Modal>
}

// Essencial, Completo ou (quem ainda não escolheu) sem plano.
export function EscolhaPlano({ valor, onChange, comNenhum, ajustes, agenciaId }) {
  // A porcentagem de verdade no lugar de "comissão normal"; sem ela, a frase fica sem número.
  const taxa = faixaTuriva(taxaDe(useTaxas().data, agenciaId)), c = taxa ? ` de ${taxa}` : ''
  return <div><Escolha rotulo="Plano" itens={[...Object.entries(PACOTES), ...(comNenhum ? [[null, 'Sem plano']] : [])]} valor={valor} onChange={onChange}/>
    <p className="mt-2 text-sm text-gray-400">{TEXTO_PLANO[valor]?.(c) || `Tudo como é hoje: recebe cotação e paga comissão da Turiva${c}.`}{valor && !precoDaTabela(ajustes, valor) ? ' Falta colocar o preço deste plano em “Pix e valor”.' : ''}</p></div>
}

// Muda só o plano: não mexe no vencimento nem registra dinheiro.
function TrocarPlano({ agencia, m, ajustes, onClose }) {
  const [pacote, setPacote] = useState(m.pacote)
  const acao = useAcao(() => api.trocarPacote(agencia.id, pacote), onClose)
  return <form className="mb-6 space-y-4 border-b border-gray-700 pb-6" onSubmit={e => { e.preventDefault(); acao.mutate() }}>
    <EscolhaPlano valor={pacote} onChange={setPacote} comNenhum ajustes={ajustes} agenciaId={agencia.id}/>
    {pacote !== m.pacote && <p className="text-sm text-gray-300">O vencimento continua {m.vence_em ? 'em ' + dataBR(m.vence_em) : 'como está'}{pacote ? ' e a agência recebe um aviso' : ''}. Para cobrar a troca, use Pagamento.</p>}
    <Erro m={acao}/><Principal disabled={acao.isPending || pacote === m.pacote}>{acao.isPending ? 'Salvando…' : pacote === m.pacote ? (pacote ? `Está no ${PACOTES[pacote]}` : 'Está sem plano') : pacote ? `Mudar para o ${PACOTES[pacote]}` : 'Tirar do plano'}</Principal></form>
}

function Pagar({ agencia, m, ajustes, planos, onClose }) {
  const [pacote, setPacote] = useState((planos && m.pacote_pedido) || m.pacote || null)
  const [periodo, setPeriodo] = useState(m.avisou_pagamento_em && m.periodo_pedido === 'anual' ? ANO : 30)
  const [valor, setValor] = useState(paraTexto(precoDoPeriodo(precoDe(m, ajustes, pacote), periodo, ajustes)))
  const escolher = (p, d = periodo) => { setPacote(p); setPeriodo(d); setValor(paraTexto(precoDoPeriodo(precoDe(m, ajustes, p), d, ajustes))) }
  const [forma, setForma] = useState('pix')
  const [obs, setObs] = useState('')
  const [chave] = useState(() => crypto.randomUUID())
  const acao = useAcao(() => api.pagarMensalidade(agencia.id, { valor: paraValor(valor), dias: periodo, forma, chave, ...(planos && pacote ? { pacote } : {}), ...(obs.trim() ? { observacao: obs.trim() } : {}) }), onClose)
  const historico = useQuery({ queryKey: ['mensalidade-pagamentos', agencia.id], queryFn: () => api.pagamentosMensalidade(agencia.id) })
  const ultimoPago = historico.data?.find(p => !p.cancelado_em), ultimo = ultimoPago?.id
  const [certeza, setCerteza] = useState(false)
  const desfazer = useAcao(pagamento => api.desfazerMensalidade(agencia.id, pagamento), onClose)
  // A mesma conta do banco: na troca de plano, os dias que restam são convertidos pelo preço.
  const novo = vencimentoAoPagar(m, pacote, paraValor(valor) || 0, ultimoPago, undefined, periodo)
  return <form className="space-y-4" onSubmit={e => { e.preventDefault(); acao.mutate() }}>
    {planos && <EscolhaPlano valor={pacote} onChange={p => escolher(p)} comNenhum={!m.pacote} ajustes={ajustes} agenciaId={agencia.id}/>}
    {m.pacote_pedido && m.avisou_pagamento_em && <p className="text-sm text-sky-300">A agência avisou que pagou o plano {PACOTES[m.pacote_pedido]}{m.periodo_pedido === 'anual' ? ' por 1 ano' : ''}. Confira o valor que caiu.</p>}
    <Escolha rotulo="Período pago" itens={PERIODOS} valor={periodo} onChange={d => escolher(pacote, d)}/>
    <label className="block text-sm text-gray-400">Valor recebido (R$)<input inputMode="decimal" value={valor} onChange={e => setValor(e.target.value)} placeholder="0,00" className={campo}/></label>
    <Escolha rotulo="Forma" itens={FORMAS} valor={forma} onChange={setForma}/>
    <label className="block text-sm text-gray-400">Observação (opcional)<input value={obs} maxLength={300} onChange={e => setObs(e.target.value)} className={campo}/></label>
    <p className="text-sm text-gray-300">Novo vencimento: <strong className="text-white">{dataBR(novo.vence_em)}</strong>{novo.dias_antes !== novo.dias_depois && <span className="block text-gray-400">Troca de plano: {novo.dias_antes === 1 ? 'o dia que restava vira' : `os ${dias(novo.dias_antes)} que restavam viram`} {dias(novo.dias_depois)}, pelo preço novo.</span>}</p>
    <Erro m={acao}/><Principal disabled={acao.isPending || !paraValor(valor)}>{acao.isPending ? 'Registrando…' : m.bloqueada ? 'Registrar e liberar acesso' : 'Registrar pagamento'}</Principal>
    {historico.data?.length > 0 && <div><h3 className="text-sm font-bold text-gray-200">Pagamentos anteriores</h3><ul className="mt-1 divide-y divide-gray-700 text-sm text-gray-400">{historico.data.map(p =>
      <li key={p.id} className="py-2"><div className="flex justify-between gap-3"><span className={p.cancelado_em ? 'line-through' : ''}>{new Date(p.created_at).toLocaleDateString('pt-BR')} · {FORMAS.find(f => f[0] === p.forma)?.[1]} · {PERIODOS.find(x => x[0] === p.dias)?.[1] || dias(p.dias)}{p.pacote ? ` · ${PACOTES[p.pacote]}` : ''}{p.observacao ? ` · ${p.observacao}` : ''}</span><strong className={'shrink-0 text-gray-200 ' + (p.cancelado_em ? 'line-through' : '')}>{brl(p.valor)}</strong></div>
        {p.cancelado_em ? <span className="text-xs">Desfeito</span> : p.id === ultimo && <button type="button" disabled={desfazer.isPending} onClick={() => certeza ? desfazer.mutate(p.id) : setCerteza(true)} className="mt-1 h-8 text-xs font-bold text-amber-300">{certeza ? 'Confirmar: desfazer e voltar o vencimento' : 'Registrei errado, desfazer'}</button>}</li>)}</ul><Erro m={desfazer}/></div>}
  </form>
}

function Prazo({ agencia, m, onClose }) {
  const [n, setN] = useState(3)
  const acao = useAcao(() => api.prazoMensalidade(agencia.id, n), onClose)
  if (m.dias === null) return <p className="text-sm text-gray-400">Esta agência é cortesia e não tem vencimento.</p>
  return <form className="space-y-4" onSubmit={e => { e.preventDefault(); acao.mutate() }}>
    <p className="text-sm text-gray-400">Libera o acesso por mais alguns dias sem registrar pagamento.</p>
    <Escolha rotulo="Quantos dias" itens={[[1, '1 dia'], [3, '3 dias'], [5, '5 dias'], [7, '7 dias']]} valor={n} onChange={setN}/>
    <Erro m={acao}/><Principal disabled={acao.isPending}>{acao.isPending ? 'Salvando…' : `Dar mais ${dias(n)}`}</Principal></form>
}

function Cobranca({ agencia, m, ajustes, planos, onClose }) {
  const [plano, setPlano] = useState(m?.plano || 'teste')
  const [n, setN] = useState(m?.plano === 'mensal' ? '30' : '15')
  const [pacote, setPacote] = useState(m?.pacote || (planos && !m?.controlada ? 'completo' : null))
  const [valor, setValor] = useState(paraTexto(m?.valor))
  const tabela = precoDaTabela(ajustes, pacote)
  const [certeza, setCerteza] = useState(false)
  const qtd = Number(n), valido = plano === 'cortesia' || (Number.isInteger(qtd) && qtd >= 1 && qtd <= 366)
  const acao = useAcao(() => api.definirMensalidade(agencia.id, { plano, valor: paraValor(valor), ...(planos && !m?.controlada ? { pacote } : {}), ...(plano === 'cortesia' ? {} : { dias: qtd }) }), onClose)
  const encerrar = useAcao(() => api.encerrarMensalidade(agencia.id), onClose)
  return <form className="space-y-4" onSubmit={e => { e.preventDefault(); acao.mutate() }}>
    {planos && !m?.controlada && <EscolhaPlano valor={pacote} onChange={setPacote} comNenhum ajustes={ajustes} agenciaId={agencia.id}/>}
    <Escolha rotulo="Cobrança" itens={[['teste', 'Teste grátis'], ['mensal', 'Mensal'], ['cortesia', 'Cortesia']]} valor={plano} onChange={p => { setPlano(p); setN(p === 'mensal' ? '30' : '15') }}/>
    {plano === 'cortesia' ? <p className="text-sm text-gray-400">Acesso liberado sem vencimento e sem contador.</p>
      : <label className="block text-sm text-gray-400">Vence em quantos dias, a partir de hoje<input inputMode="numeric" value={n} onChange={e => setN(e.target.value.replace(/\D/g, '').slice(0, 3))} className={campo}/></label>}
    {plano !== 'cortesia' && <label className="block text-sm text-gray-400">Valor combinado com esta agência (opcional)<input inputMode="decimal" value={valor} onChange={e => setValor(e.target.value)} placeholder={paraTexto(tabela) || '0,00'} className={campo}/>
      <span className="mt-1 block text-gray-500">{tabela ? `Em branco, vale o preço da tabela: ${brl(tabela)}.` : 'Em branco, vale o preço de “Pix e valor”, que ainda falta preencher.'}</span></label>}
    {m?.controlada && plano !== 'cortesia' && <p className="text-sm text-amber-300">Isto troca o vencimento atual. Para registrar dinheiro recebido, use Pagamento.</p>}
    {!m?.controlada && <p className="text-sm text-gray-400">A loja personalizada é ligada junto.</p>}
    <Erro m={acao}/><Erro m={encerrar}/><Principal disabled={acao.isPending || !valido}>{acao.isPending ? 'Salvando…' : m?.controlada ? 'Salvar cobrança' : 'Iniciar mensalidade'}</Principal>
    {m?.controlada && <button type="button" disabled={encerrar.isPending} onClick={() => certeza ? encerrar.mutate() : setCerteza(true)} className="h-10 w-full text-sm font-semibold text-gray-400">{certeza ? 'Confirmar: parar de cobrar e voltar para a loja básica' : 'Parar de cobrar'}</button>}
  </form>
}

export function AjustesMensalidade({ atual, pixDisponivel, planos, anual, onClose }) {
  const [chave, setChave] = useState(atual.pix_chave || '')
  const [nome, setNome] = useState(atual.pix_nome || '')
  const [valor, setValor] = useState(paraTexto(atual.valor_padrao))
  const [essencial, setEssencial] = useState(paraTexto(atual.valor_essencial)), [completo, setCompleto] = useState(paraTexto(atual.valor_completo))
  const [auto, setAuto] = useState(atual.pix_automatico === 'true')
  const [desconto, setDesconto] = useState(String(descontoAnual(atual) ?? '')), [gratis, setGratis] = useState(String(diasGratis(atual)))
  const inteiro = t => t === '' ? null : Number(t), porAno = t => precoAnual(paraValor(t), inteiro(desconto))
  const acao = useAcao(() => api.salvarAjustesMensalidade({ pix_automatico: auto, pix_chave: chave.trim(), pix_nome: nome.trim(), valor_padrao: paraValor(valor), ...(planos ? { valor_essencial: paraValor(essencial), valor_completo: paraValor(completo) } : {}), ...(planos && anual ? { desconto_anual: inteiro(desconto), dias_gratis: inteiro(gratis) || 0 } : {}) }), onClose)
  return <Modal open onClose={onClose} title="Pix e valor da mensalidade"><form className="space-y-4" onSubmit={e => { e.preventDefault(); acao.mutate() }}>
    <label className="block text-sm text-gray-400">Chave Pix que recebe<input value={chave} maxLength={140} onChange={e => setChave(e.target.value)} className={campo}/></label>
    <label className="block text-sm text-gray-400">Nome que aparece no Pix<input value={nome} maxLength={80} onChange={e => setNome(e.target.value)} className={campo}/></label>
    {planos && <div className="grid grid-cols-2 gap-3">
      <label className="block text-sm text-gray-400">Essencial, por mês (R$)<input inputMode="decimal" value={essencial} onChange={e => setEssencial(e.target.value)} placeholder="99,00" className={campo}/></label>
      <label className="block text-sm text-gray-400">Completo, por mês (R$)<input inputMode="decimal" value={completo} onChange={e => setCompleto(e.target.value)} placeholder="299,00" className={campo}/></label>
      <p className="col-span-2 -mt-1 text-sm text-gray-500">Com os preços preenchidos, a agência com mensalidade compara os planos e escolhe no painel dela. Em branco, o plano não aparece para escolher.</p></div>}
    {planos && anual && <div className="grid grid-cols-2 gap-3 border-t border-gray-700 pt-4">
      <label className="block text-sm text-gray-400">Desconto do anual (%)<input inputMode="numeric" value={desconto} onChange={e => setDesconto(e.target.value.replace(/\D/g, '').slice(0, 2))} placeholder="sem anual" className={campo}/></label>
      <label className="block text-sm text-gray-400">Dias grátis no cadastro<input inputMode="numeric" value={gratis} onChange={e => setGratis(e.target.value.replace(/\D/g, '').slice(0, 3))} placeholder="0" className={campo}/></label>
      <p className="col-span-2 -mt-1 text-sm text-gray-300">{desconto === '' ? 'Em branco, só existe a cobrança por mês.' : <>Por ano: Essencial <strong className="text-white">{porAno(essencial) ? brl(porAno(essencial)) : 'sem preço'}</strong> · Completo <strong className="text-white">{porAno(completo) ? brl(porAno(completo)) : 'sem preço'}</strong></>}</p>
      <p className="col-span-2 -mt-1 text-sm text-gray-500">{Number(gratis) > 0 ? `A página de cadastro anuncia ${emMeses(Number(gratis))} grátis no Completo, contando da aprovação.` : 'Com 0, a página de cadastro não anuncia período grátis.'}</p></div>}
    <label className="block text-sm text-gray-400">{planos ? 'Agência sem plano, por mês (R$)' : 'Valor padrão (R$)'}<input inputMode="decimal" value={valor} onChange={e => setValor(e.target.value)} placeholder="0,00" className={campo}/></label>
    <button type="button" role="switch" aria-checked={auto} disabled={!pixDisponivel && !auto} onClick={() => setAuto(a => !a)} className="flex w-full items-center gap-3 rounded-lg border border-gray-700 p-3 text-left disabled:opacity-60">
      <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-gray-100">Pix automático</span><span className="block text-sm text-gray-400">{pixDisponivel ? 'A agência gera o código no painel e o acesso libera sozinho. O valor cai na conta Mercado Pago da Turiva.' : 'O Mercado Pago não está configurado no servidor.'}</span></span>
      <span className={'relative h-6 w-11 shrink-0 rounded-full transition-colors ' + (auto ? 'bg-emerald-600' : 'bg-gray-700')}><span className={'absolute left-0 top-0.5 h-5 w-5 rounded-full bg-white transition-transform ' + (auto ? 'translate-x-[22px]' : 'translate-x-0.5')}/></span></button>
    <p className="text-sm text-gray-500">A agência vê estes dados ao pagar. O valor pode ser diferente em cada agência.</p>
    <Erro m={acao}/><Principal disabled={acao.isPending}>{acao.isPending ? 'Salvando…' : 'Salvar'}</Principal></form></Modal>
}
