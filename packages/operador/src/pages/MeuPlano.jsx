import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { MessageCircle } from 'lucide-react'
import { PageSpinner } from '../components/ui/Spinner'
import ComparaPlanos from '../components/ComparaPlanos'
import { ComoPagar, ConvitePersonalizada, SeusPagamentos, useMensalidade } from '../components/Mensalidade'
import { contador, dataBR, linkZap, temPlanos } from '../lib/mensalidade'
import { useAuth } from '../contexts/AuthContext'

// Meu plano: o que a agência tem hoje, a diferença entre os planos e o pagamento.

export default function MeuPlano() {
  const { user } = useAuth()
  const qc = useQueryClient()
  const { data: m, isLoading, isError } = useMensalidade()
  const [pacote, setPacote] = useState(undefined)
  const pagar = useRef(null)
  if (isLoading) return <PageSpinner/>
  if (isError) return <div className="p-8 text-center"><p className="font-semibold text-gray-900">Não foi possível carregar o seu plano.</p><button type="button" onClick={() => qc.invalidateQueries({ queryKey: ['mensalidade'] })} className="mt-3 h-11 rounded-xl bg-gray-900 px-5 text-sm font-bold text-white">Tentar de novo</button></div>
  if (!m?.controlada) return <div className="mx-auto max-w-2xl"><p className="mb-4 text-gray-600">Sua agência não tem mensalidade.</p><ConvitePersonalizada/></div>

  const c = contador(m), preco = (id) => m.pacotes?.find((p) => p.id === id)?.valor
  const zap = (nome) => linkZap(m.whatsapp, `Olá! Sou da ${user?.full_name || 'agência'} e quero falar sobre o plano ${nome}.`)
  const escolher = (id) => { setPacote(id); pagar.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  const botao = 'mt-2 flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-[13px] font-bold leading-tight '
  const Acao = ({ id, nome }) => m.pacote === id ? <p className={botao + 'bg-gray-100 text-gray-700'}>Seu plano</p>
    : preco(id) ? <button type="button" onClick={() => escolher(id)} className={botao + (id === 'completo' ? 'bg-brand text-white' : 'border border-gray-300 text-gray-900')}>Escolher</button>
    : zap(nome) ? <a href={zap(nome)} target="_blank" rel="noreferrer" aria-label={`Falar com a Turiva sobre o plano ${nome}`} className={botao + 'border border-gray-300 text-gray-900'}><MessageCircle size={15} aria-hidden="true"/>Falar</a> : null

  // PC: comparação à esquerda e pagamento à direita, sem precisar rolar.
  const lado = temPlanos(m) && m.plano !== 'cortesia'
  return <div className={'mx-auto max-w-3xl space-y-4 ' + (lado ? 'lg:grid lg:max-w-none lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-4 lg:space-y-0' : '')}>
    <section className="rounded-3xl bg-[#121214] p-5 text-white sm:p-6 lg:col-span-full">
      <p className="text-[13px] text-white/60">{m.plano === 'teste' ? 'Teste grátis' : 'Seu plano'}</p>
      <h1 className="mt-1 text-[28px] font-bold leading-tight">{m.pacote_nome ? `Plano ${m.pacote_nome}` : m.plano === 'cortesia' ? 'Acesso liberado' : temPlanos(m) ? 'Ainda sem plano' : 'Mensalidade'}</h1>
      <p className="mt-2 text-[14px] text-white/70">{c ? `${c.texto}, em ${dataBR(m.vence_em)}.` : 'Sua agência não tem vencimento.'}</p>
      {!m.pacote && temPlanos(m) && <p className="mt-1 text-[14px] text-white/70">Enquanto você não escolher, tudo funciona como hoje.</p>}
    </section>

    {temPlanos(m) && <section className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5" aria-labelledby="comparar">
      <h2 id="comparar" className="text-lg font-bold text-gray-900">Compare os planos</h2>
      <div className="mt-3"><ComparaPlanos desconto={m.desconto_anual} comissao={m.comissao} sinal={m.escolhe_sinal} sinalPadrao={m.sinal_padrao} planos={(m.pacotes || []).map((p) => ({ ...p, anual: p.anual?.valor }))} topo={(id, nome) => <Acao id={id} nome={nome}/>}/></div>
      <div className="mt-3 rounded-xl bg-gray-50 p-4 text-[13px] leading-relaxed text-gray-600"><p className="font-bold text-gray-900">Como funciona o zero comissão</p>
        <p className="mt-1">O cliente paga o sinal pela sua loja e o restante para você no embarque. A Turiva repassa o sinal para a sua conta, descontando só a taxa do Mercado Pago.{m.escolhe_sinal && (m.sinal_padrao == null ? ' Você escolhe o sinal em Minha loja: 15%, 30%, 50% ou o valor completo.' : ' Você escolhe o sinal em Minha loja, com a porcentagem que quiser.')}</p></div>
    </section>}

    {m.plano !== 'cortesia' && <section ref={pagar} className="scroll-mt-4 rounded-2xl bg-[#121214] p-5 text-white" aria-labelledby="pagar"><h2 id="pagar" className="mb-3 text-lg font-bold">Pagar</h2>
      <div className={'sm:max-w-md' + (lado ? ' lg:max-w-none' : '')}><ComoPagar m={m} pacote={pacote} onPacote={setPacote}/><SeusPagamentos m={m}/></div></section>}
  </div>
}
