import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Car, Info, Loader2, Plus, RotateCcw, Search, Trash2, UserPlus, Users, X } from 'lucide-react'
import { api } from '../lib/api'
import { chaveCelula, combina, estadoDaCelula, itemParaSalvar, LINHA_PESSOA, mapaDeCelulas, PESSOA, resumoDaGrade, textoDoSite, valorDaCelula } from '../lib/gradePrecos'
import { PageSpinner } from '../components/ui/Spinner'
import { Segmento } from '../components/catalogo/pecas'
import CampoSinal, { sinalDeSempre, sinalDoServico, useSinalDoServico } from '../components/catalogo/SinalDoServico'
import { textoPct } from '../lib/sinalLoja'
import { useAuth } from '../contexts/AuthContext'
import { semTipo, soAluga } from '../lib/tiposLiberados'
import { brl, campo, dinheiroDe, mascaraDinheiro, Modal, paraNumero } from '../components/pdv/comum'

// Preços da agência: veículos e serviços opcionais nas linhas, serviços nas colunas,
// como no Admin. O que ela não define segue com o preço da Turiva. Vale na loja dela, no
// balcão e no turivabrasil.com, onde o cliente vê o menor valor entre as agências.
const curto = (v) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: Number(v) % 1 ? 2 : 0, maximumFractionDigits: 2 })
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`

export default function Precos() {
  const qc = useQueryClient()
  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ['precos-agencia'], queryFn: () => api.getPrecos(), retry: 1 })
  const { user } = useAuth(), tipos = [['tour', 'Passeios'], ['transfer', 'Translados']].filter(([k]) => !semTipo(user, k))
  const [escolhida, setAba] = useState('tour'), aba = tipos.length === 1 ? tipos[0][0] : escolhida, [cat, setCat] = useState(''), [busca, setBusca] = useState('')
  const [celula, setCelula] = useState(null), [aviso, setAviso] = useState(null), [sinalDe, setSinalDe] = useState(null)
  useEffect(() => { if (!aviso) return undefined; const t = setTimeout(() => setAviso(null), 3500); return () => clearTimeout(t) }, [aviso])

  const mapa = useMemo(() => mapaDeCelulas(data?.celulas), [data])
  const daAba = useMemo(() => (data?.servicos || []).filter((s) => s.tipo === aba), [data, aba])
  const categorias = useMemo(() => [...new Map(daAba.filter((s) => s.categoria).map((s) => [s.categoria_id, s.categoria]))], [daAba])
  const termo = busca.trim().toLowerCase()
  const servicos = daAba.filter((s) => (!cat || (cat === '__meus' ? s.proprio : s.categoria_id === cat)) && (!termo || s.nome.toLowerCase().includes(termo)))
  // Só as linhas que servem a algum serviço à vista: helicóptero não aparece nos buggies.
  const linhas = [LINHA_PESSOA, ...(data?.veiculos || [])].filter((v) => servicos.some((s) => combina(v, s)))
  const resumo = resumoDaGrade(linhas, servicos, mapa), cotacao = (data?.servicos || []).some((s) => s.cotacao)

  const salvar = useMutation({
    mutationFn: (itens) => api.salvarPrecos(itens),
    onSuccess: (novo) => { qc.setQueryData(['precos-agencia'], novo); for (const k of ['pdv', 'meu-catalogo', 'minha-loja']) qc.invalidateQueries({ queryKey: [k] }); setCelula(null); setAviso('Salvo. Já está valendo.') },
  })

  // Quem só aluga não tem valor para definir: no aluguel o preço é o do catálogo da Turiva.
  if (soAluga(user)) return <Navigate to="/aluguel" replace />
  if (isLoading) return <PageSpinner />
  if (isError && error?.status !== 404) return <div className="p-8 text-center"><p className="font-semibold text-gray-900">Não foi possível carregar os seus preços.</p><button type="button" onClick={() => refetch()} className="mt-3 rounded-xl bg-brand px-5 py-2.5 text-sm font-bold text-white">Tentar de novo</button></div>
  if (!data?.available) return <p className="mx-auto max-w-md p-8 text-center text-gray-600">Os preços da agência ainda não foram liberados. Avise a administração da Turiva.</p>
  if (!data.servicos.length) return <div className="mx-auto max-w-md rounded-2xl border border-dashed border-gray-300 bg-white p-8 text-center">
    <Car size={30} className="mx-auto text-gray-300" aria-hidden="true"/><p className="mt-3 font-bold text-gray-900">Nenhum serviço ligado</p>
    <p className="mt-1 text-sm text-gray-600">Escolha a frota e ligue os serviços que você faz. Depois defina os valores aqui.</p>
    <Link to="/servicos" className="mt-4 inline-flex h-11 items-center rounded-xl bg-brand px-5 text-sm font-bold text-white">Abrir Serviços</Link></div>

  const trocarAba = (k) => { setAba(k); setCat(''); setBusca('') }
  const filtro = (k, r) => <button key={k || 'todas'} type="button" aria-pressed={cat === k} onClick={() => setCat(k)} className={'h-9 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-[13px] font-bold ' + (cat === k ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 bg-white text-gray-700')}>{r}</button>
  const travada = (s) => !s.proprio && !data.proprios_liberado

  return <div className="space-y-4">
    <section className="rounded-2xl bg-[#121214] p-4 text-white sm:p-5 lg:flex lg:items-center lg:gap-8">
      <div className="min-w-0 flex-1"><h2 className="text-[17px] font-bold">Seu preço em cada serviço</h2>
        <p className="mt-1 text-[13px] leading-relaxed text-white/70">Toque em um valor para mudar. {data.mercado ? 'Ele vale na sua loja, no balcão e no turivabrasil.com, que mostra o menor preço entre as agências: quem tem o menor recebe o pedido primeiro.' : 'Ele vale na sua loja e no balcão.'} Onde você não definir, vale o preço da Turiva.{data.servicos.some((s) => s.sob_cotacao) && ' O que está sob cotação passa a ter o preço que você definir.'}{cotacao && ' Sem nenhum valor, o cliente pede a cotação e você responde.'}</p></div>
      <dl className="mt-3 grid grid-cols-3 gap-2 lg:mt-0 lg:w-[420px]">{[[resumo.minha, 'seus'], [resumo.turiva, 'da Turiva'], cotacao ? [resumo.cotacao, 'sob cotação'] : [resumo.vazia, 'vazios']].map(([n, r]) =>
        <div key={r} className="flex flex-col-reverse rounded-xl bg-white/[0.08] px-3 py-2 sm:flex-row-reverse sm:items-baseline sm:justify-end sm:gap-1.5"><dt className="truncate text-[12px] text-white/70">{r}</dt><dd className="text-[17px] font-bold tabular-nums">{n}</dd></div>)}</dl>
    </section>

    {!data.proprios_liberado && <p role="status" className="flex gap-2 rounded-2xl bg-amber-50 p-4 text-[13px] text-amber-950 ring-1 ring-amber-200"><Info size={17} className="mt-0.5 shrink-0" aria-hidden="true"/>Por enquanto, só dá para mudar o valor do que você criou. Os serviços da Turiva serão liberados em breve.</p>}

    <div className="space-y-3 lg:flex lg:flex-wrap lg:items-center lg:gap-3 lg:space-y-0">
      {tipos.length > 1 && <div className="lg:w-[300px]"><Segmento rotulo="Tipo de serviço" valor={aba} onChange={trocarAba} opcoes={tipos}/></div>}
      <label className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 lg:w-[300px]"><Search size={17} className="text-gray-400" aria-hidden="true"/>
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder={aba === 'tour' ? 'Buscar passeio' : 'Buscar trecho'} aria-label={aba === 'tour' ? 'Buscar passeio' : 'Buscar trecho'} className="h-11 min-w-0 flex-1 bg-transparent text-[15px] outline-none"/>
        {busca && <button type="button" onClick={() => setBusca('')} aria-label="Limpar busca" className="text-gray-400"><X size={16}/></button>}</label>
      {(categorias.length > 1 || daAba.some((s) => s.proprio)) && <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0 lg:w-full lg:flex-wrap">
        {filtro('', 'Todos')}{daAba.some((s) => s.proprio) && filtro('__meus', 'Criados por mim')}{categorias.map(([id, nome]) => filtro(id, nome))}</div>}
    </div>

    {!servicos.length ? <p className="rounded-2xl border border-dashed border-gray-300 bg-white px-6 py-10 text-center text-sm text-gray-600">{termo || cat ? 'Nada encontrado com este filtro.' : aba === 'tour' ? 'Nenhum passeio ligado na sua agência.' : 'Nenhum translado ligado na sua agência.'}</p>
    : !linhas.length ? <p className="rounded-2xl border border-dashed border-gray-300 bg-white px-6 py-10 text-center text-sm text-gray-600">Nenhum veículo da sua frota faz estes serviços. <Link to="/servicos" className="font-bold text-brand">Abrir Serviços</Link></p>
    : <div className="-mx-4 max-h-[calc(100vh-150px)] max-h-[calc(100dvh-150px)] overflow-auto border-y border-gray-200 bg-white [scrollbar-width:thin] sm:mx-0 sm:rounded-2xl sm:border" tabIndex={0} role="region" aria-label="Grade de preços">
      <table className="w-max min-w-full border-separate border-spacing-0 text-left">
        <thead><tr>
          <th scope="col" className="sticky left-0 top-0 z-20 w-[124px] min-w-[124px] max-w-[124px] border-b border-r border-gray-200 bg-gray-50 px-3 py-2.5 align-bottom text-[11px] font-bold uppercase tracking-wide text-gray-500 sm:w-[220px] sm:min-w-[220px] sm:max-w-[220px]">Veículo</th>
          {servicos.map((s) => <th key={s.id} scope="col" className="sticky top-0 z-10 w-[124px] min-w-[124px] max-w-[160px] border-b border-gray-200 bg-gray-50 px-2 py-2.5 align-bottom">
            <span className="line-clamp-3 text-[12px] font-bold leading-tight text-gray-900" title={s.nome}>{s.nome}</span>
            {s.proprio && <span className="mt-1 inline-block rounded-full bg-orange-50 px-1.5 py-0.5 text-[10px] font-bold text-[#B84A00]">{s.em_analise ? 'Seu, em análise' : 'Seu'}</span>}
            {data.sinal?.escolhe && <button type="button" onClick={() => setSinalDe(s)} aria-label={`Mudar o sinal de ${s.nome}`} className={'mt-1.5 block h-8 rounded-lg border px-2 text-[11.5px] font-bold tabular-nums ' + (sinalDoServico(data.sinal, s) != null ? 'border-brand/50 bg-orange-50 text-gray-900' : 'border-gray-200 bg-white text-gray-600')}>{rotuloDoSinal(data.sinal, s)}</button>}</th>)}
        </tr></thead>
        <tbody>{linhas.map((v) => <tr key={v.id}>
          <th scope="row" className="sticky left-0 z-10 w-[124px] min-w-[124px] max-w-[124px] border-b border-r border-gray-200 bg-white px-3 py-2 sm:w-[220px] sm:min-w-[220px] sm:max-w-[220px]">
            <span className="flex items-center gap-2.5"><span className="hidden h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-gray-100 text-gray-400 sm:grid">{v.imagem ? <img src={v.imagem} alt="" loading="lazy" className="h-full w-full object-cover"/> : v.id === PESSOA ? <Users size={16} aria-hidden="true"/> : v.opcional ? <UserPlus size={16} aria-hidden="true"/> : <Car size={16} aria-hidden="true"/>}</span>
              <span className="min-w-0"><span className="line-clamp-2 break-words text-[13px] font-bold leading-tight text-gray-900" title={v.nome}>{v.nome}</span>
                <span className="block text-[11px] font-normal leading-tight text-gray-500">{v.em_analise ? 'Em análise' : v.dica || (v.opcional ? 'Opcional' : v.lugares ? plural(v.lugares, 'lugar', 'lugares') : '')}</span></span></span></th>
          {servicos.map((s) => <Celula key={s.id} s={s} v={v} c={mapa.get(chaveCelula(s.id, v.id))} travada={travada(s)} onAbrir={() => setCelula({ s, v })}/>)}
        </tr>)}</tbody>
      </table>
    </div>}

    <ul className="flex flex-wrap gap-x-5 gap-y-2 text-[12px] text-gray-600">
      {[['h-2 w-2 rounded-full bg-brand', 'Valor definido por você'], ['h-2 w-2 rounded-full bg-gray-300', 'Preço da Turiva'], ...(cotacao ? [['h-2.5 w-3.5 rounded-[3px] border border-dashed border-gray-500', 'Sob cotação: o cliente pede e você envia o valor']] : []), ['h-0.5 w-3 bg-gray-400', 'Desligado: não aparece para o cliente']].map(([c, r]) => <li key={r} className="flex items-center gap-1.5"><span aria-hidden="true" className={c}/>{r}</li>)}</ul>

    {celula && <EditarValor {...celula} mercado={data.mercado === true} c={mapa.get(chaveCelula(celula.s.id, celula.v.id))} salvar={salvar} onClose={() => { salvar.reset(); setCelula(null) }}
      vazios={servicos.filter((s) => s.id !== celula.s.id && s.proprio === celula.s.proprio && ['vazia', 'cotacao'].includes(estadoDaCelula(mapa.get(chaveCelula(s.id, celula.v.id)), celula.v, s)))}/>}
    {sinalDe && <EditarSinal key={sinalDe.id} s={sinalDe} sinal={data.sinal} onClose={(texto) => { setSinalDe(null); if (texto) setAviso(texto) }}/>}
    {aviso && <p role="status" className="fixed inset-x-4 bottom-6 z-40 mx-auto w-fit rounded-full bg-gray-900 px-5 py-3 text-sm font-bold text-white shadow-lg">{aviso}</p>}
  </div>
}

const rotuloDoSinal = (sinal, s) => { const dele = sinalDoServico(sinal, s), { site, loja } = sinalDeSempre(sinal, s)
  return dele != null ? `Sinal ${textoPct(dele)}` : site === loja ? `Sinal ${textoPct(site)}` : 'Sinal padrão' }

function EditarSinal({ s, sinal, onClose }) {
  const campo = useSinalDoServico(s, sinal), salvando = campo.salvar.isPending
  const enviar = async (e) => { e.preventDefault(); if (campo.erro || salvando) return; if (!campo.mudou) return onClose()
    try { onClose(await campo.gravar() || 'Sinal salvo. Vale para os próximos pedidos.') } catch { /* o campo mostra o erro */ } }
  return <Modal titulo="Sinal do serviço" onClose={() => onClose()}><form onSubmit={enviar}>
    <p className="-mt-3 text-[14px] text-gray-600">{s.nome}</p><CampoSinal campo={campo} sinal={sinal} s={s}/>
    <button type="submit" disabled={salvando || !!campo.erro || !campo.mudou} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand font-bold text-white disabled:opacity-50">{salvando && <Loader2 size={16} className="animate-spin" aria-hidden="true"/>}Salvar</button></form></Modal>
}

function Celula({ s, v, c, travada, onAbrir }) {
  const e = estadoDaCelula(c, v, s), valor = valorDaCelula(c), td = 'border-b border-gray-100 p-1.5 '
  if (e === 'nao') return <td className={td + 'bg-gray-50/70 text-center text-gray-300'}><span aria-label="Não se aplica">–</span></td>
  const rotulo = `${v.nome} em ${s.nome}: ` + (e === 'vazia' ? 'sem valor' : e === 'cotacao' ? 'sem valor, sai sob cotação' : e === 'desligada' ? 'desligado' : brl(valor) + (e === 'minha' ? ', definido por você' : ', preço da Turiva'))
  const cls = { minha: 'border-brand/50 bg-orange-50 font-bold text-gray-900', turiva: 'border-gray-200 bg-white font-semibold text-gray-600', desligada: 'border-gray-200 bg-gray-50 font-semibold text-gray-400', vazia: 'border-dashed border-gray-300 bg-white font-semibold text-gray-500', cotacao: 'border-dashed border-gray-400 bg-white font-semibold text-gray-600' }[e]
  return <td className={td}><button type="button" disabled={travada} onClick={onAbrir} aria-label={rotulo} className={'flex h-11 w-full min-w-[108px] items-center justify-center gap-1.5 rounded-lg border px-2 text-[13px] tabular-nums hover:border-gray-900 disabled:pointer-events-none disabled:opacity-60 ' + cls}>
    {e === 'vazia' ? <><Plus size={13} aria-hidden="true"/>Valor</> : e === 'cotacao' ? 'Sob cotação' : <>{e !== 'desligada' && <span aria-hidden="true" className={'h-1.5 w-1.5 shrink-0 rounded-full ' + (e === 'minha' ? 'bg-brand' : 'bg-gray-300')}/>}
      {valor == null ? 'Desligado' : <span className={e === 'desligada' ? 'line-through' : ''}>R$ {curto(valor)}</span>}</>}</button></td>
}

function EditarValor({ s, v, c, vazios, salvar, mercado, onClose }) {
  const estado = estadoDaCelula(c, v, s), pessoa = v.id === PESSOA, turiva = c?.turiva ?? null
  const [texto, setTexto] = useState(dinheiroDe(valorDaCelula(c))), [ativo, setAtivo] = useState(estado !== 'desligada'), [todos, setTodos] = useState(false)
  const valor = paraNumero(texto) || 0, item = itemParaSalvar(s, v, c, { valor: valor || null, ativo })
  // Sem valor também se salva: desligar ("não faço") ou religar, e aí sai sob cotação.
  const pronto = valor > 0 || (!ativo ? turiva != null || (s.cotacao && !!item) : s.cotacao && !!item && c?.meu == null)
  const enviar = (itens) => salvar.mutate(itens)
  const guardar = (e) => { e.preventDefault(); if (!pronto || salvar.isPending) return; if (!item && !todos) return onClose()
    enviar([...(item ? [item] : []), ...(todos ? vazios.map((x) => ({ tipo: x.tipo, servico_id: x.id, veiculo_id: pessoa ? null : v.id, preco: valor, ativo: true })) : [])]) }
  const tirar = () => enviar([{ tipo: s.tipo, servico_id: s.id, veiculo_id: pessoa ? null : v.id, preco: null, ativo: true }])
  const oque = s.tipo === 'tour' ? 'passeio' : 'translado', oques = s.tipo === 'tour' ? 'passeios' : 'translados'
  const vale = s.proprio ? `Este ${oque} é seu: o valor vale na loja, no balcão e no site da Turiva.` : mercado ? 'Vale na sua loja, no balcão e no turivabrasil.com, que mostra o menor preço entre as agências.' : `Vale na sua loja e no balcão. No site da Turiva ${turiva != null ? `continua ${brl(turiva)}` : s.sob_cotacao ? 'continua sob cotação' : 'o seu valor não aparece'}.`
  return <Modal titulo={pessoa ? 'Valor por pessoa' : v.nome} onClose={onClose}>
    <form onSubmit={guardar} className="space-y-4">
      <p className="-mt-3 text-[14px] text-gray-600">{s.nome}</p>
      <label className="block text-[13px] font-semibold text-gray-700">{pessoa ? 'Quanto você cobra por pessoa' : v.opcional ? 'Quanto você cobra por este serviço' : 'Quanto você cobra pelo veículo'}
        <input autoFocus value={texto} onChange={(e) => setTexto(mascaraDinheiro(e.target.value))} inputMode="numeric" placeholder="R$ 0,00" className={campo + ' !py-3 text-[22px] font-bold tabular-nums'}/></label>
      {turiva != null && <div className="flex items-center justify-between gap-3 rounded-xl bg-gray-50 px-3 py-2.5 text-[13px]"><span className="text-gray-600">Preço da Turiva <strong className="text-gray-900">{brl(turiva)}</strong></span>
        {c?.meu != null && <button type="button" disabled={salvar.isPending} onClick={tirar} className="inline-flex shrink-0 items-center gap-1.5 font-bold text-brand"><RotateCcw size={14} aria-hidden="true"/>Usar o da Turiva</button>}</div>}
      {textoDoSite(c, brl) && <p className={'!mt-2 rounded-xl px-3 py-2.5 text-[13px] ' + (c.primeira ? 'bg-emerald-50 font-semibold text-emerald-800' : c.empate ? 'bg-amber-50 font-semibold text-amber-900' : 'bg-gray-50 text-gray-700')}>{textoDoSite(c, brl)}{c.primeira ? '. Você recebe o pedido primeiro.' : c.empate ? '. As agências empatadas recebem o pedido ao mesmo tempo: quem aceitar primeiro atende.' : c.meu != null && c.meu > c.site ? '. Quem tem o menor recebe o pedido primeiro.' : ''}</p>}
      {!pessoa && <button type="button" role="switch" aria-checked={ativo} onClick={() => setAtivo(!ativo)} className="flex w-full items-center gap-3 text-left">
        <span className="min-w-0 flex-1"><span className="block text-[14px] font-bold text-gray-900">{ativo ? 'Disponível para o cliente' : 'Desligado'}</span><span className="block text-[12px] text-gray-600">{ativo ? (valor > 0 || !s.cotacao ? `O cliente pode escolher neste ${oque}.` : 'Sem valor, o cliente pede a cotação e você responde.') : `Você não faz este ${oque} com ${v.opcional ? 'este serviço' : 'este veículo'}.`}</span></span>
        <span aria-hidden="true" className={'relative h-7 w-12 shrink-0 rounded-full ' + (ativo ? 'bg-emerald-600' : 'bg-gray-300')}><span className={'absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-[left] ' + (ativo ? 'left-[22px]' : 'left-0.5')}/></span></button>}
      {ativo && vazios.length > 0 && <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-gray-200 p-3"><input type="checkbox" checked={todos} onChange={(e) => setTodos(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-gray-900"/>
        <span className="text-[13px] text-gray-700"><strong className="block text-gray-900">Usar também em {vazios.length === 1 ? `1 ${oque} sem valor` : `${vazios.length} ${oques} sem valor`}</strong>Só preenche o que está vazio na lista. O que já tem valor não muda.</span></label>}
      <p className="text-[12px] leading-relaxed text-gray-600">{vale}</p>
      {salvar.isError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-[13px] font-semibold text-red-700">{salvar.error.message}</p>}
      <div className="flex gap-2">
        {turiva == null && c?.meu != null && !pessoa && <button type="button" disabled={salvar.isPending} onClick={tirar} aria-label={s.cotacao ? 'Remover valor e deixar sob cotação' : 'Remover valor'} className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-gray-200 text-gray-600"><Trash2 size={18}/></button>}
        <button type="submit" disabled={!pronto || salvar.isPending} className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-brand font-bold text-white disabled:opacity-50">{salvar.isPending && <Loader2 size={16} className="animate-spin" aria-hidden="true"/>}{valor > 0 ? 'Salvar valor' : 'Salvar'}</button></div>
    </form>
  </Modal>
}
