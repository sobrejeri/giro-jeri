import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarOff, Car, ChevronLeft, ChevronRight, Compass, Plus, Route as RouteIcon, Sun, Ticket } from 'lucide-react'
import { api } from '../lib/api'
import { PageSpinner } from '../components/ui/Spinner'
import { hojeISO } from '../components/pdv/comum'
import { Item, Situacao, Vazio, dataBR, reais } from '../components/catalogo/pecas'
import { FormCupom, FormPasseio, FormRota, FormTemporada, FormVeiculo, TIPO_VEICULO } from '../components/catalogo/formularios'

// Meu catálogo: o que a própria agência cria e vende na loja dela. Passeio,
// translado e veículo passam pela aprovação da Turiva; temporada, cupom e
// agenda valem na hora.
const ABAS = [
  ['passeios', 'Passeios', Compass, 'Novo passeio', FormPasseio, 'Crie passeios com o seu preço, por veículo ou por pessoa.'],
  ['rotas', 'Translados', RouteIcon, 'Novo translado', FormRota, 'Crie os trechos que você faz, com o preço de cada veículo.'],
  ['veiculos', 'Veículos', Car, 'Novo veículo', FormVeiculo, 'Cadastre a sua frota e serviços opcionais, como guia ou fotógrafo.'],
  ['temporadas', 'Temporadas', Sun, 'Nova temporada', FormTemporada, 'Cobre um acréscimo na alta temporada, no Réveillon ou em feriados.'],
  ['cupons', 'Cupons', Ticket, 'Novo cupom', FormCupom, 'Dê desconto na sua loja ou nos serviços que você criou.'],
  ['agenda', 'Agenda', CalendarOff],
]
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`
const acrescimo = (t, v) => (t === 'fixed' ? reais(v) : `${String(v).replace('.', ',')}%`)
const diaMes = (d) => dataBR(d).slice(0, 5)
const aPartir = (x) => (x.preco_a_partir ? 'a partir de ' + reais(x.preco_a_partir) : 'Sob cotação')

const DESCREVER = {
  passeios: (p) => ({ nome: p.name, foto: p.cover_image_url, detalhe: [p.sob_cotacao ? 'Sob cotação' : aPartir(p), !p.sob_cotacao && [p.privativo && 'privativo', p.compartilhado && 'compartilhado'].filter(Boolean).join(' e ')].filter(Boolean).join(' · ') }),
  rotas: (r) => ({ nome: `${r.origin_name} → ${r.destination_name}`, foto: r.cover_image_url, detalhe: r.sob_cotacao ? 'Sob cotação' : `${aPartir(r)} · ${plural(r.veiculos.length, 'veículo', 'veículos')}` }),
  veiculos: (v) => ({ nome: v.name, foto: v.image_url, detalhe: v.opcional ? 'Serviço opcional' : `${TIPO_VEICULO[v.vehicle_type] || 'Veículo'} · ${plural(v.seat_capacity, 'passageiro', 'passageiros')}` }),
  temporadas: (t) => ({ nome: t.name, detalhe: `+${acrescimo(t.additional_type, t.additional_value)} · ${t.tipo === 'data' ? `${dataBR(t.start_date)} a ${dataBR(t.end_date)}` : `todo ano, ${diaMes(t.start_date)} a ${diaMes(t.end_date)}`}` }),
  cupons: (c) => ({ nome: c.code, detalhe: [`${acrescimo(c.discount_type, c.discount_value)} de desconto`, c.so_na_loja && 'só na sua loja', c.valid_until && `até ${dataBR(c.valid_until)}`, plural(c.usos, 'uso', 'usos') + (c.usage_limit_total ? ` de ${c.usage_limit_total}` : '')].filter(Boolean).join(' · ') }),
}
const APROVA = ['passeios', 'rotas', 'veiculos']

export default function MeuCatalogo() {
  const qc = useQueryClient()
  const [aba, setAba] = useState(() => { const h = window.location.hash.slice(1); return ABAS.some(([k]) => k === h) ? h : 'passeios' })
  const [form, setForm] = useState(null)
  const [aviso, setAviso] = useState(null)
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['meu-catalogo'], queryFn: () => api.getCatalogo() })
  // No celular as abas rolam para o lado: a escolhida fica sempre inteira à vista.
  useEffect(() => { document.getElementById('aba-' + aba)?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }) }, [aba, isLoading])
  const falhou = (e) => setAviso({ erro: true, texto: e.message || 'Não foi possível salvar.' })
  const atualizar = () => { for (const k of ['meu-catalogo', 'meus-servicos', 'minha-loja', 'pdv']) qc.invalidateQueries({ queryKey: [k] }) }
  const ligar = useMutation({
    mutationFn: ({ x, ativo }) => {
      if (APROVA.includes(aba)) return api.ativarCatalogo(aba, x.id, ativo)
      const { id, usos: _u, operator_id: _o, created_at: _c, updated_at: _a, ...resto } = x
      return api.salvarCatalogo(aba, id, { ...resto, is_active: ativo })
    }, onSuccess: () => { setAviso(null); atualizar() }, onError: falhou,
  })
  const apagar = useMutation({ mutationFn: (id) => api.apagarCatalogo(aba, id), onSuccess: () => { setAviso(null); atualizar() }, onError: falhou })
  if (isLoading) return <PageSpinner />
  if (isError) return <div className="p-8 text-center"><p className="font-semibold text-gray-900">Não foi possível carregar o seu catálogo.</p><button type="button" onClick={() => refetch()} className="mt-3 rounded-xl bg-gray-900 px-5 py-2.5 text-sm font-bold text-white">Tentar de novo</button></div>
  if (!data?.available) return <p className="mx-auto max-w-md p-8 text-center text-gray-600">O catálogo da agência ainda não foi liberado. Avise a administração da Turiva.</p>
  if (!data.conta_agencia) return <p className="mx-auto max-w-md p-8 text-center text-gray-600">Você está numa conta de administração. Entre com a conta da agência para criar serviços.</p>

  const [, , Ic, botao, Form, convite] = ABAS.find(([k]) => k === aba)
  const lista = data[aba] || []
  // No plano Essencial, o que é "sob cotação" fica guardado, mas fora do ar.
  const foraPeloPlano = (x) => data.so_fixos && x.sob_cotacao
  // Só compartilhado vende sem veículo; o resto some para o cliente.
  const semVeiculo = (x) => x.status === 'approved' && x.is_active && x.sem_veiculo
  const noAr = data.passeios.concat(data.rotas).filter((x) => x.is_active && !foraPeloPlano(x) && !(semVeiculo(x) && !x.compartilhado)).length
  const espera = APROVA.reduce((n, k) => n + data[k].filter((x) => x.status === 'pending').length, 0)
  const ir = (k) => { setAba(k); setAviso(null); try { history.replaceState(null, '', '#' + k) } catch { /* sem histórico */ } }
  const salvo = (r) => {
    const x = Array.isArray(r) ? r[0] : r, espera = APROVA.includes(aba) && x?.status === 'pending'
    setAviso({ texto: !espera ? (x?.is_active === false ? 'Salvo. Continua desligado.' : 'Salvo. Já está valendo.')
      : form?.status === 'approved' ? 'Salvo. Fica fora do ar até a Turiva aprovar a mudança. Você recebe um aviso.' : 'Enviado. Assim que a Turiva aprovar, você recebe um aviso.' })
    setForm(null); atualizar()
  }
  const avisoDe = (x) => (x.status === 'rejected' && x.approval_note ? 'Motivo: ' + x.approval_note + (/[.!?]$/.test(x.approval_note) ? '' : '.') + ' Edite e envie de novo.'
    : foraPeloPlano(x) ? 'Fora do ar: cotação é do plano Completo. Edite e coloque um valor fixo, ou mude de plano.'
    : semVeiculo(x) ? (x.compartilhado ? 'O privativo não aparece: nenhum veículo com preço está no ar.' : 'O cliente não vê: nenhum veículo com preço está no ar.') + ' Escolha outro veículo ou aguarde a aprovação do seu.' : null)
  // Veículo apagado sai dos serviços em que tem preço: avisa antes.
  const usos = (x) => (aba === 'veiculos' ? data.passeios.concat(data.rotas).filter((s) => s.veiculos.some((v) => v.id === x.id)).length : 0)

  return <div className="mx-auto max-w-4xl lg:max-w-none">
    <section className="rounded-3xl bg-[#121214] p-5 text-white">
      <p className="text-[13px] text-white/60">O que a sua agência criou</p>
      <div className="mt-1 flex items-end gap-6"><p className="text-[28px] font-bold leading-none">{noAr}<span className="ml-1.5 text-[14px] font-semibold text-white/60">{noAr === 1 ? 'serviço no ar' : 'serviços no ar'}</span></p>
        {espera > 0 && <p className="text-[14px] font-semibold text-amber-300">{espera} aguardando aprovação</p>}</div>
      <p className="mt-3 text-[13px] leading-relaxed text-white/60">Vendido na sua loja e no site oficial da Turiva, sempre com os seus preços, temporadas e agenda.</p>
    </section>
    {!data.personalizada && <p className="mt-3 rounded-2xl bg-amber-50 p-4 text-[13px] text-amber-900">Na loja simples, o cliente vê os seus passeios e pede pelo WhatsApp. Translados, temporadas, cupons e agenda funcionam na loja personalizada. <Link to="/loja" className="font-bold underline">Ver minha loja</Link></p>}

    <nav className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 [scrollbar-width:none]" aria-label="Partes do catálogo">
      {ABAS.map(([k, rot, I]) => <button key={k} id={'aba-' + k} type="button" aria-pressed={aba === k} onClick={() => ir(k)} className={'inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full px-4 text-[13px] font-bold ' + (aba === k ? 'bg-[#121214] text-white' : 'border border-gray-200 bg-white text-gray-600')}><I size={15} aria-hidden="true"/>{rot}{data[k]?.length > 0 && <span className={aba === k ? 'text-white/60' : 'text-gray-400'}>{data[k].length}</span>}</button>)}
    </nav>
    {aviso && <p role={aviso.erro ? 'alert' : 'status'} className={'mt-3 rounded-xl px-4 py-3 text-[13px] font-semibold ' + (aviso.erro ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-800')}>{aviso.texto}</p>}

    <div className="mt-4">
      {aba === 'agenda' ? <Agenda dias={data.dias_fechados} onErro={falhou}/>
      : !lista.length ? <Vazio Icone={Ic} texto={convite} botao={botao} onClick={() => setForm({})}/>
      : <>
        <button type="button" onClick={() => setForm({})} className="mb-3 inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-brand px-5 text-sm font-bold text-white sm:w-auto"><Plus size={17} aria-hidden="true"/>{botao}</button>
        <ul className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">{lista.map((x) => { const d = DESCREVER[aba](x), aprova = APROVA.includes(aba)
          return <Item key={x.id} {...d} Icone={Ic} etiqueta={aprova && !foraPeloPlano(x) && <Situacao item={x}/>} aviso={avisoDe(x)}
            ativo={x.is_active} onAtivo={foraPeloPlano(x) ? null : !aprova || x.status === 'approved' ? (ativo) => ligar.mutate({ x, ativo }) : null} ocupado={ligar.isPending || apagar.isPending}
            onEditar={() => { setAviso(null); setForm(x) }} onApagar={() => { if (window.confirm(`Apagar "${d.nome}"?${usos(x) ? ` Ele sai de ${plural(usos(x), 'serviço', 'serviços')} em que tem preço.` : ''}`)) apagar.mutate(x.id) }}/> })}</ul>
      </>}
    </div>
    {form && Form && <Form key={form.id || 'novo'} item={form} dados={data} onClose={() => setForm(null)} onSalvo={salvo}/>}
  </div>
}

// Um toque fecha ou reabre o dia. Salva na hora.
function Agenda({ dias, onErro }) {
  const qc = useQueryClient(), hoje = hojeISO()
  const [mes, setMes] = useState(hoje.slice(0, 7))
  const m = useMutation({
    mutationFn: (novos) => api.salvarDiasFechados(novos),
    onMutate: (novos) => { const antes = qc.getQueryData(['meu-catalogo']); qc.setQueryData(['meu-catalogo'], (d) => ({ ...d, dias_fechados: novos })); return antes },
    onError: (e, _n, antes) => { qc.setQueryData(['meu-catalogo'], antes); onErro(e) },
  })
  const [a, mm] = mes.split('-').map(Number), total = new Date(a, mm, 0).getDate(), inicio = new Date(a, mm - 1, 1).getDay()
  const mudar = (n) => { const d = new Date(a, mm - 1 + n, 1); setMes(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`) }
  const alternar = (d) => m.mutate(dias.includes(d) ? dias.filter((x) => x !== d) : [...dias, d].sort())
  const seta = 'grid h-11 w-11 place-items-center rounded-full bg-gray-100 text-gray-700 disabled:opacity-30'
  return <section className="mx-auto max-w-md rounded-2xl border border-gray-200 bg-white p-4">
    <h2 className="font-bold text-gray-900">Dias em que você não atende</h2>
    <p className="text-[13px] text-gray-500">Toque no dia para fechar. A sua loja não recebe pedidos para ele, nem dos serviços da Turiva. O que já foi reservado continua valendo.</p>
    <div className="mt-4 flex items-center justify-between"><button type="button" aria-label="Mês anterior" disabled={mes <= hoje.slice(0, 7)} onClick={() => mudar(-1)} className={seta}><ChevronLeft size={18}/></button>
      <p className="font-bold text-gray-900 first-letter:uppercase">{new Date(a, mm - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</p>
      <button type="button" aria-label="Próximo mês" onClick={() => mudar(1)} className={seta}><ChevronRight size={18}/></button></div>
    <div className="mt-3 grid grid-cols-7 gap-1 text-center">{['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => <span key={i} className="py-1 text-[11px] font-bold text-gray-400">{d}</span>)}
      {Array.from({ length: inicio }, (_, i) => <span key={'v' + i}/>)}
      {Array.from({ length: total }, (_, i) => { const d = `${mes}-${String(i + 1).padStart(2, '0')}`, fechado = dias.includes(d), passou = d < hoje
        return <button key={d} type="button" disabled={passou || m.isPending} aria-pressed={fechado} aria-label={`${i + 1}${fechado ? ', fechado' : ''}`} onClick={() => alternar(d)}
          className={'grid aspect-square min-h-[40px] place-items-center rounded-xl text-[14px] font-semibold ' + (passou ? 'text-gray-300' : fechado ? 'bg-red-600 text-white line-through' : 'text-gray-800 active:bg-gray-100')}>{i + 1}</button> })}</div>
    <p className="mt-3 text-[13px] font-semibold text-gray-600">{dias.length ? plural(dias.length, 'dia fechado', 'dias fechados') : 'Nenhum dia fechado'}</p>
  </section>
}
