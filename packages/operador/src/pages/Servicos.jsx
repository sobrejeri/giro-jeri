import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarOff, Car, ChevronLeft, ChevronRight, Compass, MapPin, Plus, Route as RouteIcon, Sun, Ticket } from 'lucide-react'
import { api } from '../lib/api'
import { PageSpinner } from '../components/ui/Spinner'
import RegioesAtendimento from '../components/RegioesAtendimento'
import ServicosTuriva, { Fileira } from '../components/catalogo/ServicosTuriva'
import { regioesDoCatalogo } from '../lib/configuracaoCatalogo'
import { useServicosLigados } from '../lib/servicosLigados'
import { hojeISO } from '../components/pdv/comum'
import { useAuth } from '../contexts/AuthContext'
import { liberados, semTipo, soAluga } from '../lib/tiposLiberados'
import { Item, Situacao, Vazio, dataBR, reais } from '../components/catalogo/pecas'
import { FormCupom, FormPasseio, FormRota, FormTemporada, FormVeiculo, TIPO_VEICULO } from '../components/catalogo/formularios'

// Serviços: tudo o que a agência vende numa tela só. Em cada aba, o que ela criou e o
// catálogo da Turiva, com as chaves de ligar e desligar. Passeio, translado e veículo
// criados por ela passam pela aprovação da Turiva; temporada, cupom e agenda valem na hora.
const ABAS = [
  ['passeios', 'Passeios', Compass, 'Novo passeio', FormPasseio, 'Tem um passeio só seu? Crie com o seu preço.'],
  ['rotas', 'Translados', RouteIcon, 'Novo translado', FormRota, 'Faz outro trecho? Crie com o seu preço.'],
  ['veiculos', 'Veículos', Car, 'Novo veículo', FormVeiculo, 'Tem veículo, guia ou fotógrafo próprio? Cadastre.'],
  ['temporadas', 'Temporadas', Sun, 'Nova temporada', FormTemporada, 'Cobre um acréscimo na alta temporada, no Réveillon ou em feriados.'],
  ['cupons', 'Cupons', Ticket, 'Novo cupom', FormCupom, 'Dê desconto na sua loja ou nos serviços que você criou.'],
  ['agenda', 'Agenda', CalendarOff],
]
// Serviço que a Turiva não liberou para a agência não tem aba. Quem só aluga veículos
// fica com as cidades e os dias fechados, que também valem para o aluguel.
const abasDe = (user) => ABAS.filter(([k]) => (soAluga(user) ? k === 'agenda' : !(k === 'passeios' && semTipo(user, 'tour')) && !(k === 'rotas' && semTipo(user, 'transfer'))))
const botaoClaro = 'h-10 shrink-0 rounded-xl border border-gray-300 bg-white px-3.5 text-[13px] font-bold text-gray-900'
const nomes = (l) => (l.length < 3 ? l.join(' e ') : `${l[0]}, ${l[1]} e mais ${l.length - 2}`)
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

export default function Servicos() {
  const qc = useQueryClient(), navigate = useNavigate(), { hash } = useLocation()
  // A aba mora no endereço (#passeios, #cupons…): os links do manual abrem direto nela.
  const { user } = useAuth(), abas = abasDe(user), soDias = soAluga(user), so = liberados(user)
  const aba = abas.some(([k]) => '#' + k === hash) ? hash.slice(1) : abas[0][0]
  const [editarRegioes, setEditarRegioes] = useState(false), [regioesSujas, setRegioesSujas] = useState(false)
  const [form, setForm] = useState(null), [aviso, setAviso] = useState(null)
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['meu-catalogo'], queryFn: () => api.getCatalogo() })
  // Conta de administração (ou banco sem o catálogo) só liga e desliga o que é da Turiva.
  const cria = data?.available === true && data.conta_agencia === true
  const regioes = useQuery({ queryKey: ['minhas-regioes'], queryFn: () => api.getMyRegions(), enabled: cria })
  const { contagem, precos, carregando } = useServicosLigados({ porEstado: true })
  useEffect(() => { setAviso(null) }, [aba])
  const falhou = (e) => setAviso({ erro: true, texto: e.message || 'Não foi possível salvar.' })
  const atualizar = () => { for (const k of ['meu-catalogo', 'meus-servicos', 'minha-loja', 'pdv', 'precos-agencia']) qc.invalidateQueries({ queryKey: [k] }) }
  const ligar = useMutation({
    mutationFn: ({ x, ativo }) => {
      if (APROVA.includes(aba)) return api.ativarCatalogo(aba, x.id, ativo)
      const { id, usos: _u, operator_id: _o, created_at: _c, updated_at: _a, ...resto } = x
      return api.salvarCatalogo(aba, id, { ...resto, is_active: ativo })
    }, onSuccess: () => { setAviso(null); atualizar() }, onError: falhou,
  })
  const apagar = useMutation({ mutationFn: (id) => api.apagarCatalogo(aba, id), onSuccess: () => { setAviso(null); atualizar() }, onError: falhou })
  if (isLoading) return <PageSpinner />

  const locais = regioesDoCatalogo(regioes.data)
  const semCidade = cria && regioes.isSuccess && locais.cidades.length === 0
  const mostrarEditor = semCidade || editarRegioes
  const podeCriar = !APROVA.includes(aba) || (regioes.isSuccess && !regioes.isFetching && !semCidade)
  const fecharRegioes = () => { if (!regioesSujas || window.confirm('Sair sem salvar a seleção de regiões?')) { setRegioesSujas(false); setEditarRegioes(false) } }
  const [, , Ic, botao, Form, convite] = ABAS.find(([k]) => k === aba)
  const lista = (cria && data[aba]) || [], daTuriva = APROVA.includes(aba)
  // No plano Essencial, o que é "sob cotação" fica guardado, mas fora do ar.
  const foraPeloPlano = (x) => data.so_fixos && x.sob_cotacao
  // Só compartilhado vende sem veículo; o resto some para o cliente.
  const semVeiculo = (x) => x.status === 'approved' && x.is_active && x.sem_veiculo
  const noAr = (x) => x.status === 'approved' && x.is_active && !x.meio_desligado && !foraPeloPlano(x) && !(semVeiculo(x) && !x.compartilhado)
  const meus = (k) => (cria && data[k]) || [], espera = lista.filter((x) => x.status === 'pending').length
  const conta = (k) => (carregando ? '' : `${contagem[k][0] + meus(k).filter(noAr).length} de ${contagem[k][1] + meus(k).length}`)
  const ir = (k) => navigate({ hash: k }, { replace: true })
  const novo = () => { setAviso(null); setForm({}) }
  const salvo = (r) => {
    const x = Array.isArray(r) ? r[0] : r, analise = daTuriva && x?.status === 'pending'
    setAviso({ texto: !analise ? (x?.is_active === false ? 'Salvo. Continua desligado.' : 'Salvo. Já está valendo.')
      : form?.status === 'approved' ? 'Salvo. Fica fora do ar até a Turiva aprovar a mudança. Você recebe um aviso.' : 'Enviado. Assim que a Turiva aprovar, você recebe um aviso.' })
    setForm(null); atualizar()
  }
  const avisoDe = (x) => (x.status === 'rejected' && x.approval_note ? 'Motivo: ' + x.approval_note + (/[.!?]$/.test(x.approval_note) ? '' : '.') + ' Edite e envie de novo.'
    : foraPeloPlano(x) ? 'Fora do ar: cotação é do plano Completo. Edite e coloque um valor fixo, ou mude de plano.'
    : x.meio_desligado && x.is_active ? `Fora do ar: sua agência está como “Não opera” em ${x.meio_desligado}. Para voltar, ligue a modalidade em Veículos.`
    : semVeiculo(x) ? (x.compartilhado ? 'O privativo não aparece: nenhum veículo com preço está no ar.' : 'O cliente não vê: nenhum veículo com preço está no ar.') + ' Escolha outro veículo ou aguarde a aprovação do seu.' : null)
  // Veículo apagado sai dos serviços em que tem preço: avisa antes.
  const usos = (x) => (aba === 'veiculos' ? data.passeios.concat(data.rotas).filter((s) => s.veiculos.some((v) => v.id === x.id)).length : 0)
  const item = (x, resto) => { const d = DESCREVER[aba](x)
    return <Item key={x.id} {...d} {...resto} Icone={Ic} etiqueta={daTuriva && !foraPeloPlano(x) && <Situacao item={x}/>} aviso={avisoDe(x)}
      ativo={x.is_active} onAtivo={foraPeloPlano(x) ? null : !daTuriva || x.status === 'approved' ? (ativo) => ligar.mutate({ x, ativo }) : null} ocupado={ligar.isPending || apagar.isPending}
      onEditar={() => { setAviso(null); setForm(x) }} onApagar={() => { if (window.confirm(`Apagar "${d.nome}"?${usos(x) ? ` Ele sai de ${plural(usos(x), 'serviço', 'serviços')} em que tem preço.` : ''}`)) apagar.mutate(x.id) }}/> }
  const criar = <button type="button" onClick={novo} disabled={!podeCriar} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-brand px-4 text-[13px] font-bold text-white disabled:opacity-40"><Plus size={16} aria-hidden="true"/>{botao}</button>

  return <div className="space-y-4">
    {/* No computador, onde atende e as abas ficam lado a lado. */}
    <div className={cria && !mostrarEditor ? 'space-y-4 lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-4 lg:space-y-0' : 'space-y-4'}>
      {cria && <section className="rounded-2xl border border-gray-200 bg-white p-3.5 sm:p-4" aria-label="Onde a agência atende">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-orange-50 text-brand"><MapPin size={19} aria-hidden="true"/></span>
          <div className="min-w-0 flex-1"><h2 className="text-[15px] font-bold leading-snug text-gray-900">{semCidade ? 'Onde a sua agência atende?' : regioes.isSuccess ? `Atende em ${nomes(locais.cidades.map((r) => r.name))}` : 'Onde a agência atende'}</h2>
            <p className="text-[12.5px] leading-snug text-gray-600">{semCidade ? (soDias ? 'Marque e salve as cidades em que você aluga.' : 'Marque e salve as cidades para carregar os seus serviços.') : regioes.isLoading ? 'Carregando…' : regioes.isError ? 'Não foi possível carregar as cidades.' : 'Os pedidos chegam só dessas cidades.'}</p></div>
          {regioes.isError ? <button type="button" onClick={() => regioes.refetch()} className={botaoClaro}>Tentar de novo</button>
            : regioes.isSuccess && !semCidade && <button type="button" onClick={mostrarEditor ? fecharRegioes : () => setEditarRegioes(true)} aria-expanded={mostrarEditor} className={botaoClaro}>{mostrarEditor ? 'Fechar' : 'Alterar'}</button>}
        </div>
        {mostrarEditor && <div className="mt-4 border-t border-gray-100 pt-4"><RegioesAtendimento onSujo={setRegioesSujas} onSalvo={() => { setRegioesSujas(false); setEditarRegioes(false) }}/></div>}
      </section>}
      {isError && <div className="flex items-center justify-between gap-3 rounded-2xl bg-red-50 p-4 text-[13px] text-red-800"><p role="alert" className="font-semibold">Não foi possível carregar o que a sua agência criou.</p><button type="button" onClick={() => refetch()} className={botaoClaro}>Tentar de novo</button></div>}
      {!soDias && <nav aria-label="Partes dos serviços" className="space-y-2">
        <div className={'grid gap-2 ' + (abas.length > 5 ? 'grid-cols-3' : 'grid-cols-2')}>{abas.slice(0, -3).map(([k, rot, I]) => <button key={k} type="button" aria-pressed={aba === k} onClick={() => ir(k)}
          className={'flex flex-col items-start gap-1 rounded-2xl p-3 text-left lg:flex-row lg:items-center lg:gap-3 lg:px-4 ' + (aba === k ? 'bg-[#121214] text-white' : 'bg-white text-gray-700 ring-1 ring-gray-200')}>
          <I size={18} aria-hidden="true" className={aba === k ? 'text-brand' : 'text-gray-500'}/><span className="text-[13px] font-semibold lg:text-[14px]">{rot}</span>
          <span className={'min-h-[18px] text-[12px] tabular-nums lg:ml-auto ' + (aba === k ? 'text-white/60' : 'text-gray-500')}>{conta(k)}</span></button>)}</div>
        {cria && <div className="grid grid-cols-3 gap-2">{abas.slice(-3).map(([k, rot, I]) => <button key={k} type="button" aria-pressed={aba === k} onClick={() => ir(k)}
          className={'inline-flex h-10 items-center justify-center gap-1.5 rounded-xl text-[12.5px] font-semibold ' + (aba === k ? 'bg-[#121214] text-white' : 'bg-white text-gray-700 ring-1 ring-gray-200')}>
          <I size={15} aria-hidden="true" className={aba === k ? 'text-brand' : 'text-gray-500'}/>{rot}{data[k]?.length > 0 && <span className={aba === k ? 'text-white/60' : 'text-gray-500'}>{data[k].length}</span>}</button>)}</div>}
      </nav>}
    </div>
    {so && <p className="text-[13px] text-gray-600">Liberado pela Turiva para a sua agência: <strong className="font-semibold text-gray-900">{so}</strong>. Para mudar, fale com a administração.</p>}
    {aviso && <p role={aviso.erro ? 'alert' : 'status'} className={'rounded-xl px-4 py-3 text-[13px] font-semibold ' + (aviso.erro ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-800')}>{aviso.texto}</p>}
    {cria && !data.personalizada && !soDias && !['passeios', 'veiculos'].includes(aba) && <p className="rounded-2xl bg-amber-50 p-4 text-[13px] text-amber-900">Na loja simples, o cliente vê os seus passeios e pede pelo WhatsApp. Translados, temporadas, cupons e agenda funcionam na loja personalizada. <Link to="/loja" className="font-bold underline">Ver minha loja</Link></p>}

    {daTuriva ? <>
      {cria && <section aria-label={'Criados por você: ' + aba}>
        {lista.length ? <><div className="flex items-center justify-between gap-3"><h2 className="text-[17px] font-bold text-gray-900">Criados por você</h2>{criar}</div>
          {espera > 0 && <p className="mt-0.5 text-[12.5px] font-semibold text-amber-800">{espera} aguardando aprovação da Turiva</p>}
          <div className="-mx-4 sm:mx-0"><Fileira larga titulo={aba === 'rotas' ? 'Seus translados' : aba === 'veiculos' ? 'Seus veículos e opcionais' : 'Seus passeios'} total={`${lista.filter(noAr).length}/${lista.length}`}>{lista.map((x) => item(x, { como: 'article', className: 'flex w-[286px] shrink-0 snap-start flex-col gap-3' }))}</Fileira></div></>
          : <div className="flex items-center gap-3 rounded-2xl border border-dashed border-gray-300 bg-white p-3.5"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gray-100 text-gray-500"><Ic size={19} aria-hidden="true"/></span>
            <p className="min-w-0 flex-1 text-[13px] leading-snug text-gray-600">{podeCriar || !semCidade ? convite : 'Salve as cidades antes de criar o seu.'}</p>{criar}</div>}
      </section>}
      <section aria-label={'Da Turiva: ' + aba}>
        {cria && <><h2 className="text-[17px] font-bold text-gray-900">Catálogo da Turiva</h2>
          <p className="mt-0.5 text-[13px] leading-relaxed text-gray-600">{aba === 'veiculos' ? 'Marque a sua frota: só aparecem os serviços que ela faz.' : <><strong className="text-gray-900">Ligado: aparece na sua loja e você recebe os pedidos do site da Turiva.</strong> {precos?.mercado ? 'O turivabrasil.com mostra o menor preço entre as agências, e ela recebe o pedido primeiro.' : 'Desligado, os pedidos param de chegar.'}</>}</p></>}
        {semCidade ? (aba === 'veiculos' ? <div className="mt-3"><ServicosTuriva somenteFrota/></div> : <p role="status" className="mt-3 rounded-2xl border border-dashed border-gray-300 bg-white p-5 text-center text-sm text-gray-600">Salve as cidades acima para carregar os {aba === 'rotas' ? 'translados' : 'passeios'}.</p>)
          : <ServicosTuriva secao={aba} cidadesFiltro={cria && regioes.isSuccess ? locais.cidades : undefined}/>}
      </section>
    </> : cria && <section aria-label={aba}>
      {aba === 'agenda' ? <Agenda dias={data.dias_fechados} onErro={falhou} soDias={soDias}/>
        : !lista.length ? <Vazio Icone={Ic} texto={convite} botao={botao} onClick={novo}/>
        : <><div className="mb-3 flex justify-end lg:justify-start">{criar}</div><ul className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3 min-[1800px]:grid-cols-4">{lista.map((x) => item(x))}</ul></>}
    </section>}
    {form && Form && <Form key={form.id || 'novo'} item={form} dados={data} onClose={() => setForm(null)} onSalvo={salvo}/>}
  </div>
}

// Um toque fecha ou reabre o dia. Salva na hora.
function Agenda({ dias, onErro, soDias }) {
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
  return <section className={'mx-auto max-w-md rounded-2xl border border-gray-200 bg-white p-4 ' + (soDias ? 'lg:mx-0 lg:max-w-[474px]' : '')}>
    <h2 className="font-bold text-gray-900">Dias em que você não atende</h2>
    <p className="text-[13px] text-gray-500">Toque no dia para fechar. {soDias ? 'Ninguém consegue marcar a retirada de um veículo nele.' : 'A sua loja não recebe pedidos para ele, nem dos serviços da Turiva.'} O que já foi reservado continua valendo.</p>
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
