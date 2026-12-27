import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, Check, ChevronDown, Copy, Lock, LogOut, MessageCircle, QrCode, RefreshCw } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import { contador, dataBR, linkZap, opcoesDePagamento, resumoPlano, temAnual, textoDaTroca } from '../lib/mensalidade'

const brl = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const TOM = {
  ok:      { barra: 'bg-emerald-400', numero: 'text-white' },
  atencao: { barra: 'bg-amber-400',   numero: 'text-amber-300' },
  urgente: { barra: 'bg-red-500',     numero: 'text-red-400' },
}

// Situação da mensalidade. Bloqueada, confere a cada 20 s: assim que o admin
// registra o pagamento, o painel abre sozinho.
export function useMensalidade() {
  const { user } = useAuth()
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['mensalidade', user?.id], queryFn: () => api.getMensalidade(), enabled: ['operator', 'seller'].includes(user?.user_type),
    refetchInterval: (x) => (x.state.data?.bloqueada ? 20_000 : 10 * 60_000), refetchOnWindowFocus: 'always', retry: 1,
  })
  useEffect(() => {
    const conferir = () => qc.invalidateQueries({ queryKey: ['mensalidade'] })
    window.addEventListener('mensalidade-vencida', conferir)
    return () => window.removeEventListener('mensalidade-vencida', conferir)
  }, [qc])
  return q
}

// Pix gerado na hora: caiu, o acesso libera sozinho.
function PixAutomatico({ valor, pacote, periodo }) {
  const qc = useQueryClient()
  const [copiado, setCopiado] = useState(false)
  const gerar = useMutation({ mutationFn: () => api.gerarPixMensalidade(pacote, periodo) })
  const c = gerar.data
  const consulta = useQuery({ queryKey: ['mensalidade-pix', c?.id], queryFn: () => api.statusPixMensalidade(c.id), enabled: !!c, refetchInterval: (x) => (x.state.data?.status === 'pendente' || !x.state.data ? 5_000 : false) })
  const status = consulta.data?.status
  useEffect(() => { if (status === 'pago') qc.invalidateQueries() }, [status, qc]) // o plano muda o que as outras telas mostram
  const copiar = async () => { try { await navigator.clipboard.writeText(c.pix_code); setCopiado(true); setTimeout(() => setCopiado(false), 2500) } catch { /* o código fica selecionável */ } }
  if (status === 'pago') return <p role="status" className="flex items-center gap-2 rounded-xl bg-emerald-500/15 p-4 font-semibold text-emerald-300"><Check size={20} className="shrink-0"/>Pagamento confirmado. Acesso liberado.</p>
  if (status === 'revisar') return <p role="status" className="rounded-xl bg-amber-400/10 p-4 text-sm font-semibold text-amber-200">Recebemos seu Pix. A Turiva vai conferir e liberar.</p>
  if (!c || status === 'expirado') return <div>
    <button type="button" disabled={gerar.isPending} onClick={() => gerar.mutate()} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand font-bold text-white disabled:opacity-60"><QrCode size={19} aria-hidden="true"/>{gerar.isPending ? 'Gerando…' : status === 'expirado' ? 'Gerar outro Pix' : `Pagar ${brl(valor)} com Pix`}</button>
    <p className="mt-2 text-xs text-zinc-400">{status === 'expirado' ? 'O código anterior venceu.' : 'Libera sozinho assim que o Pix cair.'}</p>
    {gerar.isError && <p role="alert" className="mt-2 text-sm text-red-400">{gerar.error.message}</p>}</div>
  return <div className="rounded-xl bg-white/5 p-4 text-center">
    {c.qr_base64 && <img src={'data:image/png;base64,' + c.qr_base64} alt="QR code do Pix" className="mx-auto h-44 w-44 rounded-xl bg-white p-2"/>}
    <p className="mt-3 select-all truncate rounded-lg bg-black/40 px-3 py-2 text-left text-xs text-zinc-300">{c.pix_code}</p>
    <button type="button" onClick={copiar} className="mt-2 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-white font-bold text-gray-900">{copiado ? <Check size={18}/> : <Copy size={18}/>}{copiado ? 'Copiado' : 'Copiar código Pix'}</button>
    <p role="status" className="mt-3 flex items-center justify-center gap-2 text-sm text-zinc-300"><RefreshCw size={14} className="animate-spin" aria-hidden="true"/>Aguardando o pagamento</p>
    {c.expira_em && <p className="mt-1 text-xs text-zinc-400">Código válido até {new Date(c.expira_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</p>}
  </div>
}

/** Plano, valor e pagamento. `pacote` e `onPacote`: quando a tela já escolhe o plano. */
export function ComoPagar({ m, pacote: deFora, onPacote }) {
  const [manual, setManual] = useState(false)
  // Sem nada escolhido: o plano da agência; quem não tem plano, como está hoje.
  const [porAno, setPorAno] = useState(false), anual = temAnual(m), periodo = anual && porAno ? 'anual' : 'mensal'
  const opcoes = opcoesDePagamento(m, periodo)
  const [daqui, setDaqui] = useState(undefined)
  const pedido = deFora !== undefined ? deFora : daqui
  const escolhido = opcoes.find((p) => p.id === (pedido === undefined ? m.pacote || null : pedido)) || null
  const pacote = escolhido?.id || null, valor = escolhido ? escolhido.valor : opcoes.length ? null : m.valor
  const escolher = (id) => { setDaqui(id); onPacote?.(id) }
  const { user } = useAuth()
  const qc = useQueryClient()
  const [copiado, setCopiado] = useState(false)
  const [erroCopia, setErroCopia] = useState(false)
  const avisar = useMutation({ mutationFn: () => api.avisarMensalidadePaga(pacote, periodo), onSuccess: () => qc.invalidateQueries({ queryKey: ['mensalidade'] }) })
  const avisou = !!m.avisou_pagamento_em || avisar.isSuccess
  const faltaEscolher = opcoes.length > 0 && !escolhido
  const auto = m.pix_automatico && !!valor
  const zap = linkZap(m.whatsapp, `Olá! Sou da ${user?.full_name || 'agência'} e quero falar sobre a mensalidade do painel.`)
  const copiar = async () => {
    try { await navigator.clipboard.writeText(m.pix.chave); setErroCopia(false); setCopiado(true); setTimeout(() => setCopiado(false), 2500) } catch { setErroCopia(true) }
  }
  return <div className="space-y-3">
    {anual && <div role="group" aria-label="Forma de cobrança" className="grid grid-cols-2 gap-1 rounded-xl bg-white/5 p-1">{[[false, 'Por mês'], [true, 'Por ano']].map(([v, r]) => <button key={r} type="button" aria-pressed={porAno === v} onClick={() => setPorAno(v)}
      className={'flex h-11 items-center justify-center gap-1.5 rounded-lg text-[14px] font-bold ' + (porAno === v ? 'bg-white text-gray-900' : 'text-zinc-300')}>{r}{v && m.desconto_anual > 0 && <span className={'rounded-full px-1.5 py-0.5 text-[11px] ' + (porAno ? 'bg-emerald-600 text-white' : 'bg-emerald-500/20 text-emerald-300')}>-{m.desconto_anual}%</span>}</button>)}</div>}
    {opcoes.length > 0 && <fieldset className="space-y-2"><legend className="mb-2 text-sm text-zinc-400">{faltaEscolher ? 'Escolha o plano para pagar' : 'Plano'}</legend>{opcoes.map((p) => <button key={p.id || 'atual'} type="button" aria-pressed={escolhido === p} onClick={() => escolher(p.id)}
      className={'flex w-full items-start gap-3 rounded-xl border p-3 text-left ' + (escolhido === p ? 'border-brand bg-brand/10' : 'border-white/15')}>
      <span aria-hidden="true" className={'mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ' + (escolhido === p ? 'border-brand' : 'border-zinc-500')}>{escolhido === p && <span className="h-2.5 w-2.5 rounded-full bg-brand"/>}</span>
      <span className="min-w-0 flex-1"><span className="flex items-baseline justify-between gap-2"><strong className="text-white">{p.nome}</strong><strong className="shrink-0 text-white">{brl(p.valor)}{anual && <span className="text-[12px] font-medium text-zinc-400">{periodo === 'anual' ? '/ano' : '/mês'}</span>}</strong></span>
        {p.mensal && p.mensal * 12 - p.valor > 0.009 && <span className="mt-0.5 block text-[13px] font-semibold text-emerald-300">Você economiza {brl(p.mensal * 12 - p.valor)} no ano</span>}
        {p.id && <span className="mt-0.5 block text-[13px] leading-snug text-zinc-400">{resumoPlano(p.id, m.comissao)}</span>}</span></button>)}</fieldset>}
    {escolhido && textoDaTroca(m, escolhido) && <p className="text-sm text-zinc-300">{textoDaTroca(m, escolhido)}</p>}
    {!opcoes.length && m.valor ? <div className="flex items-baseline justify-between"><span className="text-sm text-zinc-400">Valor da mensalidade</span><strong className="text-xl text-white">{brl(m.valor)}</strong></div> : null}
    {auto && <PixAutomatico key={(pacote || 'atual') + periodo} valor={valor} pacote={pacote} periodo={periodo}/>}
    {auto && m.pix && !manual && <button type="button" onClick={() => setManual(true)} className="h-10 w-full text-sm font-semibold text-zinc-300 underline">Pagar pela chave Pix</button>}
    {faltaEscolher || (auto && !manual) ? null : m.pix ? <div className="rounded-xl bg-white/5 p-3">
      <p className="text-xs text-zinc-400">Chave Pix{m.pix.nome ? ` · ${m.pix.nome}` : ''}</p>
      <div className="mt-1 flex items-center gap-3"><p className="min-w-0 flex-1 select-all break-all text-[15px] font-semibold text-white">{m.pix.chave}</p>
        <button type="button" onClick={copiar} className="flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 text-sm font-bold text-gray-900">{copiado ? <Check size={16}/> : <Copy size={16}/>}{copiado ? 'Copiado' : 'Copiar'}</button></div>
      {erroCopia && <p className="mt-1 text-xs text-amber-300">Segure o dedo na chave para copiar.</p>}
    </div> : <p className="rounded-xl bg-white/5 p-3 text-sm text-zinc-300">Fale com a Turiva para receber os dados do pagamento.</p>}
    {faltaEscolher || (auto && !manual && !avisou) ? null : avisou ? <p role="status" className="flex items-center gap-2 rounded-xl bg-emerald-500/15 p-3 text-sm font-semibold text-emerald-300"><Check size={18} className="shrink-0"/>Pagamento avisado. A Turiva vai conferir e liberar.</p>
      : m.pix && <button type="button" disabled={avisar.isPending} onClick={() => avisar.mutate()} className="h-12 w-full rounded-xl bg-brand font-bold text-white disabled:opacity-60">{avisar.isPending ? 'Avisando…' : 'Já paguei'}</button>}
    {avisar.isError && <p role="alert" className="text-sm text-red-400">{avisar.error.message}</p>}
    {zap && <a href={zap} target="_blank" rel="noreferrer" className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/15 text-sm font-bold text-white"><MessageCircle size={17}/>Falar com a Turiva</a>}
  </div>
}

export const SeusPagamentos = ({ m }) => (m.pagamentos?.length > 0 ? <div className="mt-4"><h3 className="text-sm font-bold">Seus pagamentos</h3><ul className="mt-1 divide-y divide-white/10 text-sm text-zinc-400">{m.pagamentos.map((p) =>
  <li key={p.id} className="flex justify-between py-2"><span>{new Date(p.created_at).toLocaleDateString('pt-BR')} · {p.dias === 365 ? '1 ano' : `${p.dias} dias`}</span><strong className="text-white">{brl(p.valor)}</strong></li>)}</ul></div> : null)

// Cartão com o contador, no topo da tela inicial.
export function CartaoMensalidade({ m }) {
  const [aberto, setAberto] = useState(false)
  const c = contador(m)
  if (!c) return null
  const t = TOM[c.tom]
  return <section aria-label="Mensalidade" className="mb-4 rounded-2xl bg-[#121214] p-4 text-white shadow-sm">
    <button type="button" onClick={() => setAberto((a) => !a)} aria-expanded={aberto} className="flex w-full items-center gap-4 text-left">
      <span className="grid shrink-0 place-items-center rounded-xl bg-white/5 px-3 py-2 text-center"><strong className={'text-3xl font-extrabold leading-none tabular-nums ' + t.numero}>{c.dias}</strong><span className="mt-1 text-[11px] text-zinc-400">{c.dias === 1 ? 'dia' : 'dias'}</span></span>
      <span className="min-w-0 flex-1"><span className="block font-bold leading-snug">{c.texto}</span>
        <span className="mt-0.5 block text-sm text-zinc-400">{m.pacote_nome ? `Plano ${m.pacote_nome} · vence` : 'Vencimento'} em {dataBR(m.vence_em)}</span>
        <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden="true"><span className={'block h-full rounded-full ' + t.barra} style={{ width: Math.max(3, Math.min(100, (c.dias / 30) * 100)) + '%' }}/></span></span>
      <span className="flex shrink-0 items-center gap-1 text-sm font-bold text-zinc-300"><span className="hidden sm:inline">Pagar</span><ChevronDown size={18} className={'transition-transform ' + (aberto ? 'rotate-180' : '')} aria-hidden="true"/></span>
    </button>
    {aberto && <div className="mt-4 border-t border-white/10 pt-4 sm:max-w-md"><ComoPagar m={m}/>{m.pacotes?.length > 0 ? <Link to="/plano" className="mt-3 inline-flex h-10 items-center text-sm font-semibold text-zinc-300 underline">Comparar os planos</Link> : <p className="mt-3 text-xs text-zinc-400">Pagando antes do vencimento, os dias que restam são somados.</p>}
      <SeusPagamentos m={m}/></div>}
  </section>
}

// Nas outras telas, só uma faixa quando faltam poucos dias.
export function FaixaMensalidade({ m, onAbrir }) {
  const c = contador(m)
  if (!c || m.dias > 5) return null
  return <button type="button" onClick={onAbrir} className={'mb-4 flex w-full items-center gap-2 rounded-xl px-4 py-2.5 text-left text-sm font-semibold ' + (c.tom === 'urgente' ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900')}>
    <CalendarClock size={17} className="shrink-0" aria-hidden="true"/><span className="flex-1">{c.texto}</span><span className="underline">Ver</span></button>
}

// Quantos serviços ainda faltam concluir, em palavras.
export function textoAbertos(a) {
  const p = []
  if (a?.reservas) p.push(`${a.reservas} reserva${a.reservas > 1 ? 's' : ''}`)
  if (a?.vendas) p.push(`${a.vendas} venda${a.vendas > 1 ? 's' : ''} do Caixa`)
  return p.join(' e ')
}

// Mensalidade vencida: cobre a tela toda. Com serviço em aberto, dá para entrar
// no painel só para concluir; sem nenhum, só resta pagar.
export function BloqueioMensalidade({ m, conferindo, onConferir, onConcluir }) {
  const { logout } = useAuth()
  const abertos = textoAbertos(m.abertos)
  return <div role="dialog" aria-modal="true" aria-labelledby="mensalidade-titulo" className="fixed inset-0 z-[100] overflow-y-auto bg-black/85 p-4 backdrop-blur-sm">
    <div className="mx-auto flex min-h-full w-full max-w-md flex-col justify-center py-4">
      <div className="rounded-3xl bg-[#121214] p-6 text-white shadow-2xl">
        <span className="grid h-14 w-14 place-items-center rounded-2xl bg-red-500/15 text-red-400"><Lock size={26} aria-hidden="true"/></span>
        <h1 id="mensalidade-titulo" className="mt-4 text-2xl font-extrabold leading-tight">{m.plano === 'teste' ? 'Seu período de teste venceu' : 'Sua mensalidade venceu'}</h1>
        <p className="mt-2 text-[15px] text-zinc-300">Venceu em {dataBR(m.vence_em)}. Novos pedidos, vendas e a loja estão bloqueados até o pagamento ser confirmado. Nada do que você cadastrou foi apagado.</p>
        {abertos && <div className="mt-4 rounded-2xl bg-amber-400/10 p-4">
          <p className="font-bold text-amber-200">Você tem {abertos} em aberto</p>
          <p className="mt-1 text-sm text-zinc-300">Esses clientes precisam ser atendidos até o fim, mesmo com a mensalidade vencida.</p>
          <button type="button" onClick={onConcluir} className="mt-3 h-12 w-full rounded-xl bg-white font-bold text-gray-900">Concluir serviços em aberto</button></div>}
        <div className="mt-5"><ComoPagar m={m}/></div>
        <div className="mt-5 flex items-center justify-between border-t border-white/10 pt-4 text-sm font-semibold text-zinc-300">
          <button type="button" onClick={onConferir} disabled={conferindo} className="flex h-10 items-center gap-2"><RefreshCw size={16} className={conferindo ? 'animate-spin' : ''}/>Conferir liberação</button>
          <button type="button" onClick={logout} className="flex h-10 items-center gap-2"><LogOut size={16}/>Sair</button></div>
      </div>
    </div>
  </div>
}

// Faixa fixa do painel de conclusão.
export function FaixaConcluir({ m, onPagar }) {
  return <div role="status" className="flex items-center gap-3 bg-red-700 px-4 py-2.5 text-sm text-white">
    <Lock size={16} className="shrink-0" aria-hidden="true"/><p className="min-w-0 flex-1"><strong>Mensalidade vencida.</strong> Só para concluir: {textoAbertos(m.abertos)}.</p>
    <button type="button" onClick={onPagar} className="h-9 shrink-0 rounded-lg bg-white px-4 font-bold text-red-800">Pagar</button></div>
}

// Convite para quem está na loja básica.
export function ConvitePersonalizada() {
  const { user } = useAuth()
  const zap = linkZap(useMensalidade().data?.whatsapp, `Olá! Sou da ${user?.full_name || 'agência'} e quero a loja personalizada.`)
  if (!zap) return null
  return <section className="flex flex-col gap-3 rounded-2xl bg-[#121214] p-5 text-white sm:flex-row sm:items-center"><div className="flex-1"><h2 className="font-bold">Venda direto na sua loja</h2>
    <p className="mt-1 text-sm text-zinc-400">No plano mensal, o cliente reserva e paga na sua loja, sem precisar pedir cotação no WhatsApp.</p></div>
    <a href={zap} target="_blank" rel="noreferrer" className="flex h-11 items-center justify-center gap-2 rounded-xl bg-brand px-5 text-sm font-bold text-white"><MessageCircle size={17}/>Falar com a Turiva</a></section>
}
