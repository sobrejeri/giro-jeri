import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useParams } from 'react-router-dom'
import {
  AlertTriangle, ArrowLeft, ArrowRight, Calculator, Check, CheckCheck, ChevronDown, ChevronRight, ClipboardCheck, Compass, FileText, Inbox, KeyRound, LayoutGrid,
  Lightbulb, ListOrdered, MapPin, MessageCircle, Play, RotateCcw, Route as RouteIcon, Search, Send, Store, Tag, Users, Wallet, X,
} from 'lucide-react'
import { buscarNoManual, CHECKLIST, manualDe } from '../../../api/src/lib/manualAgencia.js'
import { linkZap, temPlanos } from '../lib/mensalidade'
import { useAuth } from '../contexts/AuthContext'
import { ehVendedor } from '../lib/vendedores'
import { naFila } from '../lib/cooperativa'
import { useMensalidade } from '../components/Mensalidade'
import { diaTurnoISO } from '../components/pdv/comum'
import Texto from '../components/manual/Texto'
import { useAjuda } from '../components/manual/BolinhaAjuda'
import { FotoTuriva, NomeTuriva, SUGESTOES } from '../components/manual/ChatAjuda'

// Aba Manual: ensina a agência a usar o painel. O texto mora em
// packages/api/src/lib/manualAgencia.js, a mesma fonte que o chat consulta.
const ICONES = { fila: ListOrdered, equipe: Users, chave: KeyRound, painel: LayoutGrid, servicos: Compass, passeio: Tag, translado: RouteIcon, loja: Store, solicitacao: Inbox, cotacao: Send, pagamento: Wallet, despacho: FileText, execucao: Play, financeiro: CheckCheck, caixa: Calculator, imprevistos: AlertTriangle, exemplo: Lightbulb }
const foto = (nome) => `${import.meta.env.BASE_URL}manual/${nome}.webp`
const brl = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

// O que já foi lido e a checklist ficam só neste aparelho, separados por conta.
const ler = (chave, padrao) => { try { return JSON.parse(localStorage.getItem(chave)) ?? padrao } catch { return padrao } }
const gravar = (chave, valor) => { try { localStorage.setItem(chave, JSON.stringify(valor)) } catch { /* sem espaço ou modo privado */ } }
function useGuardado(chave, padrao) {
  const [v, setV] = useState(() => ler(chave, padrao))
  return [v, (novo) => { setV(novo); gravar(chave, novo) }]
}

const Seta = () => <ChevronRight size={18} className="shrink-0 text-gray-400" aria-hidden="true"/>
const Quadro = ({ icone: I, lido }) => <span className={'grid h-10 w-10 shrink-0 place-items-center rounded-xl ' + (lido ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-700')}>{lido ? <Check size={18} aria-hidden="true"/> : <I size={18} aria-hidden="true"/>}</span>

function Assunto({ a, lido, detalhe }) {
  return <Link to={'/manual/' + a.id} className="flex min-h-[60px] items-center gap-3 px-4 py-2.5 hover:bg-gray-50">
    <Quadro icone={ICONES[a.icone]} lido={lido}/>
    <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold leading-snug text-gray-900">{a.titulo}{lido && <span className="sr-only"> (lido)</span>}</span>{detalhe && <span className="block text-[13px] leading-snug text-gray-500">{detalhe}</span>}</span><Seta/>
  </Link>
}
const Duvida = ({ d: [p, r, para, nome], aberta }) => <details open={aberta} className="group">
  <summary className="flex min-h-[56px] cursor-pointer list-none items-center gap-3 px-4 py-3 text-[15px] font-semibold leading-snug text-gray-900 hover:bg-gray-50 [&::-webkit-details-marker]:hidden"><span className="min-w-0 flex-1">{p}</span><ChevronDown size={18} className="shrink-0 text-gray-400 transition-transform group-open:rotate-180" aria-hidden="true"/></summary>
  <div className="px-4 pb-4 text-[15px] leading-relaxed text-gray-600"><p><Texto t={r}/></p>{para && <Link to={para} className="mt-1 inline-flex min-h-[44px] items-center gap-1 font-semibold text-brand-600">{nome}<ArrowRight size={16} aria-hidden="true"/></Link>}</div>
</details>
const lista = 'divide-y divide-gray-100 overflow-hidden rounded-2xl border border-gray-200 bg-white'

function Inicio({ manual, lidos, feitos, itens, chat, onPerguntar, rota }) {
  const [termo, setTermo] = useState('')
  const achados = useMemo(() => buscarNoManual(termo, manual), [termo, manual])
  // Quem está lendo já entrou no painel: "Entre com a conta" fica fora da trilha.
  const trilha = manual.assuntos.filter((a) => a.id !== 'acesso'), proximo = trilha.find((a) => !lidos.includes(a.id)), n = trilha.filter((a) => lidos.includes(a.id)).length
  const duvidas = rota ? manual.duvidas : manual.duvidas.filter((d) => d[2] !== '/plano')
  return <div className="space-y-4 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-5 lg:space-y-0">
    <div className="space-y-4 lg:col-start-2 lg:row-start-1">
      <section className="overflow-hidden rounded-3xl bg-[#121214] text-white">
        <div className="relative h-32 sm:h-40 lg:h-36"><img src={foto('capa')} alt="" width="900" height="552" className="h-full w-full object-cover object-[50%_62%]"/><div className="absolute inset-0 bg-gradient-to-t from-[#121214] via-[#121214]/20 to-transparent"/></div>
        <div className="px-5 pb-5">
          <h1 className="text-[26px] font-bold leading-tight">Aprenda a usar o painel</h1>
          <p className="mt-1.5 text-[14px] leading-snug text-white/70">Passo a passo da primeira configuração ao fechamento do dia.</p>
          {n > 0 && <div className="mt-4"><div className="h-1.5 overflow-hidden rounded-full bg-white/15"><div className="h-full rounded-full bg-brand" style={{ width: `${n / trilha.length * 100}%` }}/></div><p className="mt-1.5 text-[13px] text-white/60">{n} de {trilha.length} assuntos lidos</p></div>}
          {proximo && <Link to={'/manual/' + proximo.id} className="mt-4 flex min-h-[48px] items-center justify-between gap-3 rounded-2xl bg-white px-4 py-2.5 text-[15px] font-bold leading-snug text-gray-900"><span><span className="block text-[12px] font-medium text-gray-500">{n ? 'Continue por aqui' : 'Comece por aqui'}</span>{proximo.titulo}</span><ArrowRight size={18} className="shrink-0" aria-hidden="true"/></Link>}
        </div>
      </section>
      {chat && <section className="rounded-3xl border border-gray-200 bg-white p-4" aria-labelledby="titulo-chat">
        <div className="flex items-center gap-3"><FotoTuriva className="h-11 w-11"/><div><h2 id="titulo-chat" className="text-[17px] font-bold leading-tight text-gray-900"><NomeTuriva/></h2><p className="text-[13px] leading-snug text-gray-600">Escreva a dúvida e receba o passo a passo.</p></div></div>
        <button type="button" onClick={() => onPerguntar()} className="mt-3 flex h-12 w-full items-center rounded-2xl border border-gray-300 px-4 text-left text-[15px] text-gray-500 hover:border-gray-500">Ex.: {SUGESTOES[0].pergunta.toLowerCase()}</button>
      </section>}
    </div>

    <div className="space-y-5 lg:col-start-1 lg:row-start-1">
      <div className="relative"><Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden="true"/>
        <input type="search" value={termo} onChange={(e) => setTermo(e.target.value)} aria-label="Buscar no manual" placeholder="Buscar no manual" className="h-12 w-full rounded-2xl border border-gray-200 bg-white pl-11 pr-12 text-[16px] text-gray-900 outline-none placeholder:text-gray-500 focus:border-gray-900 [&::-webkit-search-cancel-button]:hidden"/>
        {termo && <button type="button" onClick={() => setTermo('')} aria-label="Limpar a busca" className="absolute right-1 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center text-gray-500"><X size={18}/></button>}</div>
      {achados ? <section aria-live="polite">
        {achados.assuntos.length + achados.duvidas.length === 0
          ? <div className="rounded-2xl border border-gray-200 bg-white px-5 py-8 text-center"><p className="font-semibold text-gray-900">Nada encontrado para “{termo.trim()}”</p><p className="mt-1 text-[14px] text-gray-600">Tente uma palavra só, como “cotação” ou “caixa”.</p>
            {chat && <button type="button" onClick={() => onPerguntar()} className="mt-4 h-11 rounded-xl bg-[#121214] px-5 text-[14px] font-bold text-white">Perguntar no chat</button>}</div>
          : <div className={lista}>{achados.assuntos.map((a) => <Assunto key={a.id} a={a} lido={lidos.includes(a.id)} detalhe={a.achou || a.grupo}/>)}{achados.duvidas.map((d) => <Duvida key={d[0]} d={d}/>)}</div>}
      </section> : <>
        <Link to="/manual/checklist" className="flex items-center gap-3 rounded-2xl border border-gray-200 bg-white p-4 hover:bg-gray-50"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gray-100 text-gray-700"><ClipboardCheck size={19} aria-hidden="true"/></span><span className="min-w-0 flex-1"><span className="block text-[15px] font-bold text-gray-900">Checklist do turno</span><span className="block text-[13px] text-gray-500">{feitos ? `${feitos} de ${itens} conferidos hoje` : `${itens} conferências para o seu dia`}</span></span><Seta/></Link>
        {manual.grupos.map((g) => <section key={g.titulo} aria-label={g.titulo}><h2 className="mb-2 px-1 text-[17px] font-bold text-gray-900">{g.titulo}</h2><div className={lista}>{g.assuntos.map((a) => <Assunto key={a.id} a={a} lido={lidos.includes(a.id)}/>)}</div></section>)}
        <section aria-label="Dúvidas frequentes"><h2 className="mb-2 px-1 text-[17px] font-bold text-gray-900">Dúvidas frequentes</h2><div className={lista}>{duvidas.map((d) => <Duvida key={d[0]} d={d}/>)}</div></section>
      </>}
    </div>
  </div>
}

function Destaque({ d }) {
  if (d.tipo === 'trecho') return <div className="flex items-center gap-3 rounded-2xl bg-gray-100 px-4 py-3.5 text-[15px] font-bold text-gray-900"><MapPin size={18} className="shrink-0 text-brand" aria-hidden="true"/><span>{d.de}</span><span className="h-px min-w-[16px] flex-1 bg-gray-300" aria-hidden="true"/><span className="sr-only">até</span><MapPin size={18} className="shrink-0 text-brand" aria-hidden="true"/><span>{d.para}</span></div>
  if (d.tipo === 'exemplo') return <figure className="rounded-2xl bg-gray-100 px-4 py-3.5"><figcaption className="text-[13px] font-semibold text-gray-600">{d.titulo}</figcaption><blockquote className="mt-1 text-[15px] leading-relaxed text-gray-900">{d.texto}</blockquote></figure>
  if (d.tipo === 'etapas') return <ol className="flex flex-wrap items-center gap-2 rounded-2xl bg-gray-100 px-4 py-3.5">{d.itens.map((x, i) => <li key={x} className="flex items-center gap-2 text-[14px] font-bold text-gray-900">{i > 0 && <ArrowRight size={15} className="text-gray-400" aria-hidden="true"/>}{x}</li>)}</ol>
  return <div className="rounded-2xl bg-[#121214] p-4 text-white"><p className="text-[13px] text-white/60">{d.titulo}</p><dl className="mt-2 space-y-1.5 text-[15px]">{[['Total da reserva', d.total], ['Sinal pago no Pix', '− ' + d.sinal], ['Saldo no embarque', d.saldo]].map(([t, v], i) => <div key={t} className={'flex justify-between gap-3 ' + (i === 2 ? 'border-t border-white/15 pt-1.5 text-[17px] font-bold' : 'text-white/80')}><dt>{t}</dt><dd className="tabular-nums">{v}</dd></div>)}</dl><p className="mt-2 text-[12px] text-white/50">Valores ilustrativos.</p></div>
}

function Capitulo({ assuntos, a, m, zap, lidos, onLido }) {
  const i = assuntos.indexOf(a), antes = assuntos[i - 1], depois = assuntos[i + 1], fim = useRef(null)
  // Chegou ao fim da página = lido.
  useEffect(() => {
    if (!fim.current || lidos.includes(a.id)) return undefined
    const o = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) onLido(a.id) })
    o.observe(fim.current); return () => o.disconnect()
  }, [a.id, lidos]) // eslint-disable-line react-hooks/exhaustive-deps
  const planos = a.precos && temPlanos(m) ? (m.pacotes || []).filter((p) => p.valor) : []
  return <article className="mx-auto max-w-2xl space-y-4 lg:mx-0 lg:max-w-3xl">
    {a.foto && <img src={foto(a.foto)} alt="" className="h-36 w-full rounded-3xl object-cover sm:h-48 lg:h-52"/>}
    <header><h1 className="text-[26px] font-bold leading-tight text-gray-900">{a.titulo}</h1><p className="mt-1 text-[14px] leading-snug text-gray-600">{a.caminho}</p></header>
    {a.intro && <p className="text-[15px] leading-relaxed text-gray-700">{a.intro}</p>}
    {a.destaque && <Destaque d={a.destaque}/>}
    {a.areas && <div className={lista}>{a.areas.filter(([to]) => to !== '/plano' || temPlanos(m)).map(([to, nome, t]) => <Link key={to} to={to} className="flex min-h-[60px] items-center gap-3 px-4 py-2.5 hover:bg-gray-50"><span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold text-gray-900">{nome}</span><span className="block text-[14px] leading-snug text-gray-600">{t}</span></span><Seta/></Link>)}</div>}
    {a.passos && <ol className="space-y-5 rounded-2xl border border-gray-200 bg-white p-4 sm:p-5">{a.passos.map(([t, x], n) => <li key={t} className="flex gap-3.5">
      <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#121214] text-[14px] font-bold text-white">{n + 1}</span>
      <div className="min-w-0 pt-1"><h2 className="text-[16px] font-bold leading-snug text-gray-900">{t}</h2><p className="mt-1 text-[15px] leading-relaxed text-gray-600"><Texto t={x}/></p></div></li>)}</ol>}
    {a.aviso && <aside className="rounded-2xl bg-amber-50 p-4"><h2 className="flex items-center gap-2 text-[15px] font-bold text-amber-950"><Lightbulb size={17} className="shrink-0" aria-hidden="true"/>{a.aviso[0]}</h2><p className="mt-1 text-[15px] leading-relaxed text-amber-950/80"><Texto t={a.aviso[1]} forte="font-semibold text-amber-950"/></p>
      {planos.length > 0 && <p className="mt-2 text-[14px] font-semibold text-amber-950">{planos.map((p) => `${p.nome}: ${brl(p.valor)} por mês`).join(' · ')}</p>}</aside>}
    <div className="flex flex-wrap gap-2">
      {a.abrir && <Link to={a.abrir[0]} className="flex min-h-[48px] flex-auto items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-brand px-5 text-[15px] font-bold text-white sm:flex-none">{a.abrir[1]}<ArrowRight size={17} aria-hidden="true"/></Link>}
      {a.suporte && zap && <a href={zap} target="_blank" rel="noreferrer" className="flex min-h-[48px] flex-auto items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-brand px-5 text-[15px] font-bold text-white sm:flex-none"><MessageCircle size={17} aria-hidden="true"/>Falar com a Turiva</a>}
    </div>
    <span ref={fim} aria-hidden="true"/>
    <nav aria-label="Outros assuntos" className="grid grid-cols-2 gap-2 border-t border-gray-200 pt-4">
      {antes ? <Link to={'/manual/' + antes.id} replace className="rounded-2xl p-3 text-left hover:bg-gray-100"><span className="flex items-center gap-1 text-[13px] text-gray-500"><ArrowLeft size={14} aria-hidden="true"/>Anterior</span><span className="mt-0.5 block text-[14px] font-semibold leading-snug text-gray-900">{antes.titulo}</span></Link> : <span/>}
      <Link to={depois ? '/manual/' + depois.id : '/manual/checklist'} replace className="rounded-2xl p-3 text-right hover:bg-gray-100"><span className="flex items-center justify-end gap-1 text-[13px] text-gray-500">Próximo<ArrowRight size={14} aria-hidden="true"/></span><span className="mt-0.5 block text-[14px] font-semibold leading-snug text-gray-900">{depois?.titulo || 'Checklist do turno'}</span></Link>
    </nav>
  </article>
}

function Checklist({ marcados, onMudar, feitos, itens }) {
  return <article className="mx-auto max-w-2xl space-y-4 lg:mx-0 lg:max-w-3xl">
    <section className="rounded-3xl bg-[#121214] p-5 text-white"><h1 className="text-[26px] font-bold leading-tight">Checklist do turno</h1><p className="mt-1 text-[14px] leading-snug text-white/70">Use na abertura, durante os atendimentos e no fechamento. Zera sozinha às 00:59.</p>
      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/15"><div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${feitos / itens * 100}%` }}/></div>
      <p className="mt-1.5 flex items-center justify-between text-[13px] text-white/60"><span role="status">{feitos === itens ? 'Tudo conferido' : `${feitos} de ${itens} conferidos`}</span>{feitos > 0 && <button type="button" onClick={() => onMudar([])} className="-my-2 flex min-h-[44px] items-center gap-1.5 font-semibold text-white"><RotateCcw size={14} aria-hidden="true"/>Recomeçar</button>}</p></section>
    {CHECKLIST.map(([t, l], g) => <section key={t} aria-label={t}><h2 className="mb-2 px-1 text-[17px] font-bold text-gray-900">{t}</h2><div className={lista}>{l.map((x, i) => { const k = `${g}.${i}`, on = marcados.includes(k)
      return <label key={k} className="flex min-h-[56px] cursor-pointer items-center gap-3.5 px-4 py-3 hover:bg-gray-50"><input type="checkbox" checked={on} onChange={() => onMudar(on ? marcados.filter((y) => y !== k) : [...marcados, k])} className="h-[22px] w-[22px] shrink-0 accent-[#CC5500]"/><span className={'text-[15px] leading-snug ' + (on ? 'text-gray-500' : 'text-gray-900')}>{x}</span></label> })}</div></section>)}
    <p className="px-1 text-[13px] text-gray-500">As marcas ficam só neste aparelho.</p>
  </article>
}

export default function Manual() {
  const { capitulo } = useParams(), { user } = useAuth(), topo = useRef(null)
  const m = useMensalidade().data, vendedor = ehVendedor(user), admin = user?.user_type === 'admin', fila = naFila(user), manual = useMemo(() => manualDe(vendedor, admin, fila), [vendedor, admin, fila])
  // Sem o chat ligado, a aba funciona igual, só sem o cartão de perguntas.
  const { ligado: chat, abrir } = useAjuda()
  const [lidos, setLidos] = useGuardado('manual_lidos_' + user?.id, [])
  const dia = diaTurnoISO(), [marcas, setMarcas] = useGuardado('manual_checklist_' + user?.id, {})
  const marcados = marcas.dia === dia ? marcas.itens : [], itens = CHECKLIST.reduce((s, [, l]) => s + l.length, 0)
  const zap = linkZap(m?.whatsapp || import.meta.env.VITE_ADMIN_WHATSAPP, 'Olá! Preciso de ajuda com o painel da agência.')
  const a = manual.assuntos.find((x) => x.id === capitulo), check = capitulo === 'checklist'
  useEffect(() => { topo.current?.closest('main')?.scrollTo(0, 0) }, [capitulo])

  if (capitulo && !a && !check) return <Navigate to="/manual" replace/>

  const pagina = check ? <Checklist marcados={marcados} feitos={marcados.length} itens={itens} onMudar={(l) => setMarcas({ dia, itens: l })}/>
    : a ? <Capitulo key={a.id} assuntos={manual.assuntos} a={a} m={m} zap={zap} lidos={lidos} onLido={(id) => setLidos([...new Set([...lidos, id])])}/>
      : <Inicio manual={manual} lidos={lidos} feitos={marcados.length} itens={itens} chat={chat} onPerguntar={abrir} rota={temPlanos(m)}/>
  return <div ref={topo} className={capitulo ? 'mx-auto max-w-6xl' : 'mx-auto max-w-2xl lg:max-w-6xl'}>
    {capitulo ? <div className="lg:grid lg:grid-cols-[270px_minmax(0,1fr)] lg:items-start lg:gap-8">
      <Link to="/manual" replace className="mb-2 inline-flex min-h-[44px] items-center gap-1.5 text-[14px] font-semibold text-gray-700 lg:hidden"><ArrowLeft size={17} aria-hidden="true"/>Todos os assuntos</Link>
      <nav aria-label="Assuntos do manual" className="sticky top-0 hidden max-h-[calc(100vh-112px)] space-y-4 overflow-y-auto pb-4 scrollbar-thin lg:block">
        <Link to="/manual" replace className="flex min-h-[40px] items-center gap-2 px-3 text-[14px] font-semibold text-gray-700 hover:text-gray-900"><ArrowLeft size={16} aria-hidden="true"/>Todos os assuntos</Link>
        {[...manual.grupos, { titulo: 'No dia a dia', assuntos: [{ id: 'checklist', titulo: 'Checklist do turno' }] }].map((g) => <div key={g.titulo}><p className="px-3 pb-1 text-[12px] font-semibold text-gray-500">{g.titulo}</p>{g.assuntos.map((x) => <Link key={x.id} to={'/manual/' + x.id} replace aria-current={x.id === capitulo ? 'page' : undefined} className={'flex min-h-[36px] items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-[14px] leading-snug ' + (x.id === capitulo ? 'bg-gray-900 font-semibold text-white' : 'text-gray-700 hover:bg-gray-100')}>{x.titulo}{lidos.includes(x.id) && <Check size={14} className={'shrink-0 ' + (x.id === capitulo ? 'text-white' : 'text-emerald-600')} aria-label="lido"/>}</Link>)}</div>)}
      </nav>
      <div>{pagina}</div>
    </div> : pagina}
  </div>
}
