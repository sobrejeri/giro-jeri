import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BellRing, CalendarDays, Check, ChevronRight, Clock, History, Loader2, SlidersHorizontal, Users } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import { campo, hojeISO, Modal } from '../components/pdv/comum'
import { Avatar, Cartao, Dado } from '../components/vendedores/pecas'
import { Contagem } from '../components/fila/NaFila'
import { diaCurto, MOTIVO, nomesDaEquipe, regrasDaFila, SITUACAO } from '../lib/cooperativa'
import { pessoas } from '../lib/textos'

// Fila da cooperativa: a ordem de cada veículo ou serviço, quem está sendo chamado e
// os serviços marcados. Todos veem tudo; cada pessoa só mexe no que é dela.
const RESPOSTA = { recusou: 'não pode', sem_resposta: 'não respondeu', esperando: 'chamado agora', aceitou: 'aceitou' }
const SERVICO = { andamento: ['Em andamento', 'bg-sky-50 text-sky-800'], agendado: ['Agendado', 'bg-emerald-50 text-emerald-800'], pagamento: ['Esperando o cliente pagar', 'bg-amber-50 text-amber-900'], completando: ['Completando a equipe', 'bg-gray-100 text-gray-700'] }
const Selo = ({ cor, children }) => <span className={`inline-block rounded-full px-2 py-0.5 text-[11.5px] font-bold ${cor}`}>{children}</span>
const erroDe = (m) => m.isError && <p role="alert" className="mt-2 text-sm font-semibold text-red-600">{m.error.message}</p>
const quando = (s, hoje) => [diaCurto(s.data, hoje), s.hora].filter(Boolean).join(' às ')

export default function Fila() {
  const { user } = useAuth(), qc = useQueryClient()
  const { data: r, isError, error, refetch } = useQuery({ queryKey: ['fila'], queryFn: () => api.fila(), refetchInterval: 8000 })
  const [aberta, setAberta] = useState(null), [modal, setModal] = useState(null), [soMeus, setSoMeus] = useState(false)
  if (!r) return isError
    ? <div className="py-16 text-center"><p className="text-gray-700">{error.message}</p><button type="button" onClick={() => refetch()} className="mt-4 h-11 rounded-xl bg-gray-900 px-5 font-bold text-white">Tentar de novo</button></div>
    : <div className="grid place-items-center py-24"><Loader2 className="animate-spin text-gray-400" aria-label="Carregando"/></div>
  const coop = !user?.vendedor, nomes = nomesDaEquipe(r.papel), hoje = hojeISO()
  const minhas = r.filas.filter((f) => f.motoristas.some((m) => m.eu)), fila = r.filas.find((f) => f.id === aberta) || minhas[0] || r.filas[0]
  const vez = r.chamando.filter((c) => c.posso_aceitar), outros = r.chamando.filter((c) => !c.posso_aceitar)
  const marcados = soMeus ? r.marcados.filter((m) => m.eu) : r.marcados, temMeus = r.marcados.some((m) => m.eu)
  const mudou = () => { for (const k of ['fila', 'operational', 'vendedores', 'operator-bookings']) qc.invalidateQueries({ queryKey: [k] }) }
  return <div className="space-y-3">
    <h1 className="sr-only">Fila</h1>
    {coop ? <TopoCooperativa r={r} nomes={nomes} onAbrir={(x) => setModal({ [x]: true })}/> : <MinhaVez r={r} minhas={minhas} onMudou={mudou}/>}
    {vez.map((c) => <Chamado key={c.id} c={c} hoje={hoje}/>)}
    <div className="grid gap-3 lg:grid-cols-2 lg:items-start">
      <div className="space-y-3">
        {fila ? <Cartao className="!p-0">
          {r.filas.length > 1 && <div className="flex gap-2 overflow-x-auto px-4 pt-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="Filas">
            {r.filas.map((f) => <button key={f.id} type="button" role="tab" aria-selected={f.id === fila.id} onClick={() => setAberta(f.id)}
              className={'h-10 shrink-0 rounded-full px-4 text-[13.5px] font-bold ' + (f.id === fila.id ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-700')}>{f.nome}</button>)}</div>}
          <div className="flex items-baseline justify-between gap-3 px-4 pb-1 pt-4"><h2 className="min-w-0 truncate text-[15px] font-bold text-gray-900">{r.filas.length > 1 ? 'Ordem da fila' : fila.nome}</h2><span className="shrink-0 text-[13px] text-gray-500">{pessoas(fila.motoristas.length)}</span></div>
          <ol className="divide-y divide-gray-100 px-4 pb-2">{fila.motoristas.map((m) => <li key={m.id}><Lugar m={m} papel={r.papel} onAbrir={coop ? () => setModal({ pessoa: m, fila }) : null}/></li>)}</ol>
        </Cartao> : <Cartao><p className="py-2 text-sm text-gray-700">{coop ? `Nenhuma fila ainda. No cadastro de cada ${nomes.um}, marque os veículos ou serviços que essa pessoa faz.` : 'A cooperativa ainda não marcou os veículos ou serviços que você faz.'}</p>
          {coop && <Link to="/vendedores" className="mt-1 inline-flex h-11 items-center rounded-xl bg-brand px-5 font-bold text-white">Abrir a equipe</Link>}</Cartao>}
        <details className="group rounded-2xl bg-white shadow-sm ring-1 ring-gray-100">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 text-[15px] font-bold text-gray-900 [&::-webkit-details-marker]:hidden">Como a fila funciona<ChevronRight size={18} className="shrink-0 text-gray-400 transition-transform group-open:rotate-90" aria-hidden="true"/></summary>
          <ul className="space-y-3 px-4 pb-4">{regrasDaFila(r.regras, r.papel).map(([t, x]) => <li key={t} className="text-[14px] leading-snug text-gray-600"><strong className="block text-gray-900">{t}</strong>{x}</li>)}</ul>
        </details>
      </div>
      <div className="space-y-3">
        {outros.length > 0 && <Cartao titulo="Chamando agora"><ul className="divide-y divide-gray-100">{outros.map((c) => <li key={c.id} className="py-3">
          <Servico s={c} hoje={hoje}/>
          <p className="mt-2 flex items-center gap-2 text-[13px] font-semibold text-gray-900"><BellRing size={15} className="shrink-0 text-brand" aria-hidden="true"/>{c.chamando ? <>{c.chamando.nome} <Contagem ate={c.chamando.vence_em} className="ml-auto text-[15px] font-extrabold"/></> : 'Ninguém livre para chamar agora'}</p>
          {c.chamados.length > 1 && <p className="mt-1 text-[13px] leading-snug text-gray-500">{c.chamados.filter((x) => x.resposta !== 'esperando').map((x) => `${x.nome} ${RESPOSTA[x.resposta]}`).join(' · ')}</p>}
          {coop && (c.aceito_pela_cooperativa ? <button type="button" onClick={() => setModal({ escalar: c })} className="mt-2.5 h-10 rounded-xl border border-gray-200 px-4 text-sm font-bold text-gray-900">Escolher {nomes.um}</button>
            : <Link to={'/reservas?pedido=' + c.ref_id} className="mt-1 inline-flex min-h-10 items-center text-sm font-bold text-brand-600">Ver pedido</Link>)}
        </li>)}</ul></Cartao>}
        <Cartao titulo="Serviços marcados" lado={!coop && temMeus && <button type="button" aria-pressed={soMeus} onClick={() => setSoMeus(!soMeus)} className={'h-9 rounded-full px-3.5 text-[13px] font-bold ' + (soMeus ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-700')}>Só os meus</button>}>
          {marcados.length ? <ul className="divide-y divide-gray-100">{marcados.map((m) => <li key={m.id} className="py-3">
            <Servico s={m} hoje={hoje}/>
            <div className="mt-2 flex items-center gap-2.5"><Avatar pessoa={m.motorista} tam="h-8 w-8 text-[11px]"/><p className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-900">{m.eu ? 'Você' : m.motorista.nome}</p><Selo cor={SERVICO[m.situacao][1]}>{SERVICO[m.situacao][0]}</Selo></div>
            {(coop || m.eu) && m.reserva_id && <div className="mt-1 flex items-center gap-5">
              <Link to={'/reservas?pedido=' + m.reserva_id} className="inline-flex min-h-10 items-center text-sm font-bold text-brand-600">Abrir reserva</Link>
              {coop && ['agendado', 'pagamento'].includes(m.situacao) && <button type="button" onClick={() => setModal({ escalar: m })} className="min-h-10 text-sm font-bold text-gray-700">Trocar {nomes.um}</button>}</div>}
          </li>)}</ul> : <p className="flex items-center gap-2.5 py-2 text-sm text-gray-600"><CalendarDays size={17} className="shrink-0 text-gray-400" aria-hidden="true"/>Nenhum serviço marcado.</p>}
        </Cartao>
      </div>
    </div>
    {modal?.pessoa && <PessoaModal {...modal} onClose={() => setModal(null)} onFeito={() => { mudou(); setModal(null) }}/>}
    {modal?.escalar && <EscalarModal vaga={modal.escalar} r={r} nomes={nomes} onClose={() => setModal(null)} onFeito={() => { mudou(); setModal(null) }}/>}
    {modal?.historico && <HistoricoModal onClose={() => setModal(null)}/>}
    {modal?.regras && <RegrasModal regras={r.regras} onClose={() => setModal(null)} onFeito={() => { mudou(); setModal(null) }}/>}
  </div>
}

/** O que é, quando e com qual veículo. */
const Servico = ({ s, hoje }) => <div>
  <div className="flex items-start justify-between gap-3"><p className="min-w-0 text-[15px] font-bold leading-snug text-gray-900">{s.servico}</p>{s.codigo && <span className="mt-0.5 shrink-0 text-[11.5px] tabular-nums text-gray-500">{s.codigo}</span>}</div>
  <p className="mt-0.5 text-[13px] leading-snug text-gray-600">{[quando(s, hoje), s.veiculo, s.pessoas && pessoas(s.pessoas).replace(' ', '\u00a0')].filter(Boolean).join(' · ')}</p>
  {s.volta && <p className="text-[13px] text-gray-600">Volta: {quando(s.volta, hoje)}</p>}
</div>

/** Uma pessoa na ordem da fila. Para a cooperativa, tocar abre as opções. */
function Lugar({ m, papel, onAbrir }) {
  const s = SITUACAO[m.situacao], motivo = m.motivo && (m.motivo === 'cooperativa' && papel ? 'pausado pela cooperativa' : MOTIVO[m.motivo])
  const dentro = <>
    <span className={'w-8 shrink-0 text-center text-[19px] font-extrabold tabular-nums ' + (m.posicao === 1 ? 'text-brand' : 'text-gray-400')} aria-label={`${m.posicao}º lugar`}>{m.posicao}</span>
    <Avatar pessoa={m}/>
    <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-bold text-gray-900">{m.eu ? `${m.nome} (você)` : m.nome}</span>
      <span className="block truncate text-[13px] text-gray-500">{[m.categoria, m.veiculo].filter(Boolean).join(' · ')}</span>
      <span className="mt-1 block"><Selo cor={s.cor}>{s.rotulo}</Selo>{m.situacao === 'indisponivel' && motivo && <span className="ml-1.5 text-[12px] text-gray-500">{motivo}</span>}</span></span>
    {onAbrir && <ChevronRight size={18} className="shrink-0 text-gray-400" aria-hidden="true"/>}</>
  const cls = 'flex w-full items-center gap-3 py-3 text-left ' + (m.eu ? '-mx-2 my-1 rounded-xl bg-brand/5 px-2 !w-[calc(100%+1rem)]' : '')
  return onAbrir ? <button type="button" onClick={onAbrir} className={cls}>{dentro}</button> : <div className={cls}>{dentro}</div>
}

/** Pedido que esta pessoa pode aceitar: na vez dela, ou depois, se ninguém aceitou. */
function Chamado({ c, hoje }) {
  const naVez = !!c.chamando?.eu
  return <Link to={'/reservas?pedido=' + c.ref_id} className={'block rounded-2xl p-4 shadow-sm ' + (naVez ? 'bg-brand text-white' : 'bg-white text-gray-900 ring-1 ring-gray-200')}>
    <div className="flex items-center justify-between gap-3"><p className="text-[17px] font-extrabold">{naVez ? 'É a sua vez' : 'Ainda dá para aceitar'}</p>{naVez && <Contagem ate={c.chamando.vence_em} className="text-[22px] font-extrabold"/>}</div>
    <p className="mt-1 text-[15px] font-bold leading-snug">{c.servico}</p>
    <p className={'text-[13.5px] ' + (naVez ? 'text-white/90' : 'text-gray-600')}>{[quando(c, hoje), c.veiculo, c.pessoas && pessoas(c.pessoas).replace(' ', '\u00a0')].filter(Boolean).join(' · ')}</p>
    <span className={'mt-3 flex h-11 items-center justify-center rounded-xl font-bold ' + (naVez ? 'bg-white text-brand' : 'bg-gray-900 text-white')}>{c.tipo === 'reserva' ? 'Ver e aceitar' : 'Ver e definir valor'}</span>
  </Link>
}

/** Cartão escuro de quem está na fila: o lugar em cada uma e a disponibilidade. */
function MinhaVez({ r, minhas, onMudou }) {
  const eu = r.eu, on = !!eu?.disponivel
  const m = useMutation({ mutationFn: () => api.filaDisponivel(!on), onSuccess: onMudou })
  return <section className="rounded-3xl bg-[#121214] p-5 text-white">
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0"><p className="text-[13px] text-white/60">Você está</p><p className="text-[22px] font-extrabold leading-tight">{on ? 'Disponível' : 'Indisponível'}</p></div>
      <button type="button" role="switch" aria-checked={on} aria-label="Disponível para receber pedidos" disabled={m.isPending || !eu} onClick={() => m.mutate()} className={'relative h-9 w-16 shrink-0 rounded-full transition-colors disabled:opacity-60 ' + (on ? 'bg-emerald-500' : 'bg-white/25')}><span className={'absolute left-1 top-1 h-7 w-7 rounded-full bg-white transition-transform ' + (on ? 'translate-x-7' : '')}/></button>
    </div>
    {!on && <p className="mt-2 text-[14px] leading-snug text-white/80">{eu?.motivo === 'sem_resposta' ? 'Você não respondeu vários pedidos seguidos, então paramos de chamar. ' : eu?.motivo === 'cooperativa' ? 'A cooperativa pausou os seus pedidos. ' : ''}Seu lugar está guardado. Ligue o botão quando puder atender.</p>}
    {erroDe(m)}
    {minhas.length > 0 && <ul className="mt-4 space-y-2">{minhas.map((f) => { const x = f.motoristas.find((y) => y.eu), antes = f.motoristas.filter((y) => y.posicao < x.posicao && y.situacao === 'livre').length
      return <li key={f.id} className="flex items-center gap-3 rounded-2xl bg-white/10 px-4 py-3"><span className="text-[26px] font-extrabold leading-none tabular-nums">{x.posicao}º</span>
        <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-bold">{f.nome}</span><span className="block text-[13px] text-white/60">{on && x.situacao === 'livre' && !antes ? (x.posicao > 1 ? 'Quem está na frente está ocupado: o próximo pedido é seu' : 'O próximo pedido é seu') : `de ${pessoas(f.motoristas.length)} na fila`}</span></span></li> })}</ul>}
  </section>
}

function TopoCooperativa({ r, nomes, onAbrir }) {
  const todos = [...new Map(r.filas.flatMap((f) => f.motoristas).map((m) => [m.id, m])).values()], quantos = (...s) => todos.filter((m) => s.includes(m.situacao)).length
  return <section className="rounded-3xl bg-[#121214] p-5 text-white">
    <p className="text-[13px] text-white/60">Livres agora</p>
    <p className="text-[32px] font-extrabold leading-tight tabular-nums">{quantos('livre')} <span className="text-[16px] font-semibold text-white/60">de {todos.length} na fila</span></p>
    <div className="mt-4 grid grid-cols-3 gap-3"><Dado rot="Com pedido" val={quantos('chamado', 'aguardando')}/><Dado rot="Em serviço hoje" val={quantos('ocupado')}/><Dado rot="Indisponíveis" val={quantos('indisponivel')}/></div>
    <div className="mt-5 grid grid-cols-3 gap-2 text-[13px] font-bold">
      <Link to="/vendedores" className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-white/10"><Users size={16} aria-hidden="true"/>{nomes.menu}</Link>
      <button type="button" onClick={() => onAbrir('historico')} className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-white/10"><History size={16} aria-hidden="true"/>Histórico</button>
      <button type="button" onClick={() => onAbrir('regras')} className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-white/10"><SlidersHorizontal size={16} aria-hidden="true"/>Regras</button></div>
  </section>
}

function PessoaModal({ pessoa: m, fila, onClose, onFeito }) {
  const [posicao, setPosicao] = useState(m.posicao), [motivo, setMotivo] = useState(''), parado = m.situacao === 'indisponivel'
  const ordem = useMutation({ mutationFn: () => api.coopOrdem({ veiculo_id: fila.id, motorista_id: m.id, posicao: Number(posicao), motivo: motivo.trim() }), onSuccess: onFeito })
  const pausa = useMutation({ mutationFn: () => api.coopDisponivel(m.id, parado), onSuccess: onFeito })
  const muda = Number(posicao) !== m.posicao
  return <Modal titulo={m.nome} onClose={onClose}>
    <p className="-mt-2 text-sm text-gray-600">{m.posicao}º lugar em {fila.nome}{m.veiculo ? ` · ${m.veiculo}` : ''}</p>
    <div className="mt-4 rounded-xl border border-gray-200 p-3">
      <label className="block text-[13px] font-semibold text-gray-600">Lugar na fila
        <select value={posicao} onChange={(e) => setPosicao(e.target.value)} className={campo}>{fila.motoristas.map((x) => <option key={x.posicao} value={x.posicao}>{x.posicao}º{x.posicao === m.posicao ? ' (atual)' : ''}</option>)}</select></label>
      {muda && <><label className="mt-3 block text-[13px] font-semibold text-gray-600">Motivo<input value={motivo} maxLength={200} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex: troca combinada entre os dois" className={campo}/></label>
        <p className="mt-1.5 text-[13px] text-gray-500">Fica registrado no histórico.</p>
        <button type="button" disabled={ordem.isPending || motivo.trim().length < 3} onClick={() => ordem.mutate()} className="mt-3 h-11 w-full rounded-xl bg-brand font-bold text-white disabled:opacity-50">{ordem.isPending ? 'Salvando…' : `Passar para o ${posicao}º lugar`}</button></>}
      {erroDe(ordem)}
    </div>
    <button type="button" disabled={pausa.isPending} onClick={() => pausa.mutate()} className="mt-3 h-12 w-full rounded-xl border border-gray-200 font-bold text-gray-900 disabled:opacity-60">{parado ? 'Voltar a chamar' : 'Parar de chamar por enquanto'}</button>
    {!parado && <p className="mt-1.5 text-[13px] text-gray-500">O lugar na fila fica guardado.</p>}
    {erroDe(pausa)}
    <Link to={'/vendedores/' + m.id} className="mt-2 flex h-12 items-center justify-center font-bold text-brand-600">Abrir cadastro</Link>
  </Modal>
}

function EscalarModal({ vaga, r, nomes, onClose, onFeito }) {
  const atual = vaga.motorista?.id, todos = [...new Map(r.filas.flatMap((f) => f.motoristas.map((m) => [m.id, { ...m, ordem: f.nome === vaga.veiculo ? m.posicao : 900 }])).sort((a, b) => b[1].ordem - a[1].ordem)).values()].filter((m) => m.id !== atual).sort((a, b) => a.ordem - b.ordem)
  const m = useMutation({ mutationFn: (id) => api.coopEscalar(vaga.id, id), onSuccess: onFeito })
  return <Modal titulo={atual ? `Trocar ${nomes.um}` : `Escolher ${nomes.um}`} onClose={onClose}>
    <Servico s={vaga} hoje={hojeISO()}/>
    {atual && <p className="mt-2 text-[13px] leading-snug text-gray-600">{vaga.motorista.nome} sai deste serviço, volta ao lugar que tinha na fila e recebe um aviso.</p>}
    {erroDe(m)}
    <ul className="mt-3 divide-y divide-gray-100 border-t border-gray-100">{todos.map((p) => <li key={p.id}><button type="button" disabled={m.isPending} onClick={() => m.mutate(p.id)} className="flex min-h-16 w-full items-center gap-3 py-2 text-left disabled:opacity-60">
      <Avatar pessoa={p} tam="h-10 w-10 text-xs"/><span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-bold text-gray-900">{p.nome}</span><span className="block text-[13px] text-gray-500">{p.ordem < 900 ? `${p.ordem}º em ${vaga.veiculo}` : `Fora da fila de ${vaga.veiculo || 'hoje'}`}</span></span><ChevronRight size={18} className="shrink-0 text-gray-400" aria-hidden="true"/></button></li>)}</ul>
    {!todos.length && <p className="py-3 text-sm text-gray-600">Não há outra pessoa ativa na equipe.</p>}
    {atual && <button type="button" disabled={m.isPending} onClick={() => m.mutate(null)} className="mt-3 h-12 w-full rounded-xl bg-gray-900 font-bold text-white disabled:opacity-60">Chamar o próximo da fila</button>}
  </Modal>
}

const ICONE = { aceitou: [Check, 'text-emerald-600'], sem_resposta: [Clock, 'text-amber-600'] }
function HistoricoModal({ onClose }) {
  const { data, isError, error } = useQuery({ queryKey: ['fila', 'historico'], queryFn: () => api.coopHistorico() })
  return <Modal titulo="Histórico da fila" onClose={onClose}>
    {!data ? isError ? <p className="text-sm text-red-600">{error.message}</p> : <Loader2 className="mx-auto my-8 animate-spin text-gray-400" aria-label="Carregando"/>
      : data.itens.length ? <ul className="divide-y divide-gray-100">{data.itens.map((i) => { const [Ic, cor] = ICONE[i.tipo] || [History, 'text-gray-400']
        return <li key={i.id} className="flex items-start gap-3 py-3"><Ic size={17} className={'mt-0.5 shrink-0 ' + cor} aria-hidden="true"/><span className="min-w-0"><span className="block text-sm leading-snug text-gray-900">{i.texto}</span>
          <span className="text-[13px] tabular-nums text-gray-500">{new Date(i.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Fortaleza' })}</span></span></li> })}</ul>
      : <p className="py-4 text-sm text-gray-600">Ainda não há nada no histórico.</p>}
  </Modal>
}

function RegrasModal({ regras, onClose, onFeito }) {
  const [f, setF] = useState(regras), m = useMutation({ mutationFn: () => api.coopRegras(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, Number(v)]))), onSuccess: onFeito })
  const linha = (k, rot, dica, opcoes) => <label className="block text-[14px] font-bold text-gray-900">{rot}<span className="block text-[13px] font-normal leading-snug text-gray-600">{dica}</span>
    <select value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className={campo}>{(opcoes.some(([v]) => v === Number(f[k])) ? opcoes : [...opcoes, [Number(f[k]), String(f[k])]]).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
  const vezes = (um, varios) => [[0, 'Sem limite'], [1, `1 ${um}`], ...[2, 3, 4, 5, 10].map((n) => [n, `${n} ${varios}`])]
  return <Modal titulo="Regras da fila" onClose={onClose}>
    <div className="space-y-4">
      {linha('minutos_aceite', 'Tempo para aceitar', 'Passou disso, o próximo também é chamado.', [1, 2, 3, 4, 5, 10, 15].map((n) => [n, n === 1 ? '1 minuto' : `${n} minutos`]))}
      {linha('minutos_pagamento', 'Tempo para o cliente pagar', 'Enquanto isso, quem aceitou guarda o lugar e não recebe outro pedido.', [[15, '15 minutos'], [30, '30 minutos'], [60, '1 hora'], [120, '2 horas'], [360, '6 horas'], [1440, '24 horas']])}
      {linha('faltas_max', 'Pedidos sem resposta', 'Depois disso a pessoa fica indisponível, sem perder o lugar.', vezes('pedido', 'pedidos seguidos'))}
      {linha('recusas_max', 'Recusas', 'Depois disso a pessoa vai para o final daquela fila.', vezes('recusa', 'recusas seguidas'))}
    </div>
    {erroDe(m)}
    <button type="button" disabled={m.isPending} onClick={() => m.mutate()} className="mt-5 h-12 w-full rounded-xl bg-brand font-bold text-white disabled:opacity-60">{m.isPending ? 'Salvando…' : 'Salvar regras'}</button>
  </Modal>
}
