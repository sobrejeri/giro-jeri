import { CnpjDaLoja } from '../loja/pecas'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Star, MessageCircle, Instagram, Share2, MapPin, Store, Flame, MessagesSquare, CalendarCheck, Car, KeyRound } from 'lucide-react'
import VerifiedBadge from '../components/VerifiedBadge'
import { api } from '../lib/api'
import { NumeroDaGrade } from '../components/GradePublicacoes'
import { IconeCarrossel } from '../components/CarrosselMidias'
import { ehCarrossel } from '../../../shared/midias.mjs'
import { raizDoApp } from '../lib/lojaAtual'
import { useLoja } from '../loja/LojaContext'
import { linkCotacao, soAluguel } from '../loja/cotacao'

// /loja/<@> — loja BÁSICA (a completa é loja/LojaInicio.jsx): a "lojinha" da agência: um mini-site para quem não tem site
// próprio. Funciona como a Turiva hoje: o cliente escolhe o passeio e pede a
// cotação pelo WhatsApp, falando DIRETO com a agência (o número é o que a
// própria agência cadastrou no painel ao ligar a loja). Capa, cor, descrição e
// Instagram são opcionais; sem eles a página usa a cor da Turiva.
const brl = v => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })

/** Um serviço da loja: foto, nome, valor e o botão que abre o WhatsApp da agência. */
function Item({ foto, nome, valor, destaque, cor, Icone = Store, children }) {
  return <article className="flex gap-3 border-gray-100 py-3 [&:not(:first-child)]:border-t lg:rounded-2xl lg:border lg:p-3">
    <div className="h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-gray-100">
      {foto ? <img src={foto} alt="" loading="lazy" className="h-full w-full object-cover"/> : <div className="grid h-full place-items-center text-gray-300"><Icone size={22}/></div>}
    </div>
    <div className="flex min-w-0 flex-1 flex-col">
      {destaque && <span className="mb-0.5 inline-flex w-fit items-center gap-1 text-[11px] font-bold" style={{ color: cor }}><Flame size={12} aria-hidden="true"/>Mais procurado</span>}
      <h3 className="line-clamp-2 text-[15px] font-bold leading-snug text-gray-900">{nome}</h3>
      <p className="mt-0.5 text-[13px] text-gray-500">{valor}</p>
      <div className="mt-auto flex justify-end pt-2">{children}</div>
    </div>
  </article>
}
// A linha entre os itens é do próprio item: no computador cada um vira um cartão inteiro.
const LISTA = 'mt-1 lg:mt-3 lg:grid lg:grid-cols-2 lg:gap-3'
const valorDoAluguel = (v) => {
  const p = [v.preco_hora > 0 && [v.preco_hora, 'hora'], v.preco_dia > 0 && [v.preco_dia, 'diária']].filter(Boolean)
  return p.length ? <>{p.map(([n, por], i) => <span key={por} className="whitespace-nowrap">{i > 0 && ' · '}<strong className="text-gray-900">{brl(n)}</strong> por {por}</span>)}</> : 'Valor no WhatsApp'
}

export default function LojaAgencia() {
  const { id, dados, cor } = useLoja()
  const [escolhida, setAba] = useState(null)
  const [copiado, setCopiado] = useState(false)
  const feed = useQuery({ queryKey: ['feed'], queryFn: () => api.getFeed(), staleTime: 60_000, enabled: !!id })

  useEffect(() => { window.scrollTo(0, 0) }, [])

  const loja = dados?.store || {}
  // Só os passeios que a agência ativou na vitrine (Minha loja).
  const servicos = dados?.store_services || []
  const destaques = servicos.filter(s => s.featured)
  const translados = dados?.store_translados || [], alugueis = dados?.store_alugueis || []
  const posts = useMemo(() => (Array.isArray(feed.data) ? feed.data : feed.data?.data || [])
    .filter(p => p.created_by_user_id === id && (p.image_url || p.video_url)), [feed.data, id])

  // Só as abas do que a agência presta; fotos, quando há publicações dela.
  const { telas } = loja, comPasseios = !telas || telas.passeios === true || telas.passeios?.length > 0 || servicos.length > 0
  const abas = [comPasseios && ['servicos', 'Passeios'], translados.length > 0 && ['translados', 'Translados'], alugueis.length > 0 && ['aluguel', 'Aluguel'],
    posts.length > 0 && ['fotos', 'Fotos e vídeos']].filter(Boolean)
  const aba = abas.some(([k]) => k === escolhida) ? escolhida : abas[0]?.[0] || 'servicos'
  const alugar = soAluguel(), variado = !alugar && (translados.length > 0 || alugueis.length > 0)

  async function compartilhar() {
    const url = window.location.origin + raizDoApp().replace(/\/$/, '')
    try {
      if (navigator.share) await navigator.share({ title: dados?.full_name, url })
      else { await navigator.clipboard.writeText(url); setCopiado(true); setTimeout(() => setCopiado(false), 2000) }
    } catch { /* cancelado */ }
  }

  const zap = pedido => linkCotacao(loja.whatsapp, dados.full_name, pedido)
  const BotaoCotacao = ({ passeio, veiculo, grande }) => <a href={zap(veiculo ? { veiculo } : passeio)} target="_blank" rel="noopener noreferrer"
    aria-label={veiculo ? 'Alugar ' + veiculo + ' pelo WhatsApp' : passeio ? 'Pedir cotação de ' + passeio + ' no WhatsApp' : undefined}
    className={'inline-flex items-center justify-center gap-1.5 rounded-full bg-[#1fa855] font-bold text-white hover:bg-[#178a45] ' + (grande ? 'h-12 w-full rounded-xl text-[15px]' : 'h-9 px-4 text-[13px]')}>
    <MessageCircle size={grande ? 18 : 15} aria-hidden="true"/>{grande ? (alugar ? 'Alugar pelo WhatsApp' : 'Pedir cotação no WhatsApp') : veiculo ? 'Quero alugar' : 'Pedir cotação'}
  </a>

  return <div className="loja-basica-fundo min-h-screen bg-white lg:bg-[#f4f5f7]">
    <header className="sticky top-0 z-20 border-b border-gray-100 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4">
        {dados.profile_photo_url ? <img src={dados.profile_photo_url} alt="" className="h-8 w-8 rounded-full object-cover"/> : <span className="grid h-8 w-8 place-items-center rounded-full text-sm font-extrabold text-white" style={{ background: cor }}>{dados.full_name?.[0]}</span>}
        <span className="min-w-0 flex-1 truncate text-[15px] font-extrabold text-gray-900">{dados.full_name}</span>
        <a href={zap()} target="_blank" rel="noopener noreferrer" aria-label="Falar com a agência no WhatsApp" className="grid h-10 w-10 place-items-center rounded-full text-[#1fa855] hover:bg-gray-100"><MessageCircle size={22}/></a>
      </div>
    </header>

    <main className="mx-auto max-w-5xl pb-20 lg:px-4 lg:py-6 lg:pb-6">
      <div className="bg-white lg:overflow-hidden lg:rounded-2xl lg:border lg:border-gray-200">
        <div className="relative h-36 lg:h-56" style={{ background: loja.cover_url ? undefined : `linear-gradient(135deg, ${cor}, ${cor}cc)` }}>
          {loja.cover_url && <img src={loja.cover_url} alt="" className="absolute inset-0 h-full w-full object-cover"/>}
        </div>
        <section className="px-4 pb-4 lg:px-8 lg:pb-6">
          <div className="relative z-10 -mt-10 h-20 w-20 overflow-hidden rounded-full border-4 border-white bg-white shadow-sm lg:-mt-14 lg:h-28 lg:w-28">
            {dados.profile_photo_url ? <img src={dados.profile_photo_url} alt={dados.full_name} className="h-full w-full object-cover"/> : <span className="grid h-full place-items-center text-3xl font-extrabold text-white" style={{ background: cor }}>{dados.full_name?.[0]}</span>}
          </div>
          <h1 className="mt-3 flex items-center gap-1.5 text-[22px] font-extrabold leading-tight text-gray-900 lg:text-[28px]">{dados.full_name}<VerifiedBadge tipo="agencia" size={21}/></h1>
          {loja.tag_marca && <p className="mt-1 font-semibold text-sm text-gray-600 break-words">{loja.tag_marca}</p>}
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-gray-500">
            {dados.rating_count > 0 && <span className="inline-flex items-center gap-1 font-semibold text-gray-800"><Star size={14} className="fill-amber-400 text-amber-400" aria-hidden="true"/>{Number(dados.rating_average).toLocaleString('pt-BR', { minimumFractionDigits: 1 })} <span className="font-normal text-gray-500">({dados.rating_count} {dados.rating_count === 1 ? 'avaliação' : 'avaliações'})</span></span>}
            {loja.city && <span className="inline-flex items-center gap-1"><MapPin size={14} aria-hidden="true"/>{loja.city}</span>}
            <span>Parceiro Turiva</span>
          </p>
          {loja.bio && <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-gray-700">{loja.bio}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <a href={zap()} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#1fa855] px-4 text-sm font-bold text-white"><MessageCircle size={17} aria-hidden="true"/>WhatsApp</a>
            {loja.instagram && <a href={'https://instagram.com/' + loja.instagram} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 items-center gap-2 rounded-xl border border-gray-200 px-4 text-sm font-bold text-gray-800"><Instagram size={17} aria-hidden="true"/>Instagram</a>}
            <button type="button" onClick={compartilhar} className="inline-flex h-10 items-center gap-2 rounded-xl border border-gray-200 px-4 text-sm font-bold text-gray-800"><Share2 size={17} aria-hidden="true"/>{copiado ? 'Link copiado' : 'Compartilhar'}</button>
          </div>
        </section>

        {abas.length > 1 && <nav className="flex overflow-x-auto border-b border-gray-100 lg:px-8" aria-label="Seções da loja">
          {abas.map(([k, rot]) =>
            <button key={k} type="button" aria-pressed={aba === k} onClick={() => setAba(k)} className={'h-12 flex-1 whitespace-nowrap border-b-2 px-2 -mb-px text-[14px] font-semibold lg:flex-none lg:px-6 ' + (aba === k ? 'border-gray-900 text-gray-900' : 'border-transparent text-gray-400')}>{rot}</button>)}
        </nav>}

        <div className="px-4 pb-6 lg:px-8">
          {aba === 'servicos' ? <>
            {destaques.length > 0 && <section className="pt-5" aria-labelledby="loja-destaques">
              <h2 id="loja-destaques" className="text-[17px] font-extrabold text-gray-900">Mais procurados</h2>
              <div className="-mx-4 mt-3 flex snap-x gap-3 overflow-x-auto px-4 pb-1 scrollbar-hide lg:mx-0 lg:grid lg:grid-cols-3 lg:overflow-visible lg:px-0">
                {destaques.map(s => <a key={s.id} href={zap(s.name)} target="_blank" rel="noopener noreferrer" className="relative h-44 w-40 shrink-0 snap-start overflow-hidden rounded-2xl bg-gray-200 lg:h-48 lg:w-auto">
                  {s.cover_image_url && <img src={s.cover_image_url} alt="" className="absolute inset-0 h-full w-full object-cover"/>}
                  <span aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent"/>
                  <span className="absolute inset-x-3 bottom-3 text-white"><span className="line-clamp-2 block text-[14px] font-bold leading-tight">{s.name}</span>
                    <span className="mt-1 inline-flex items-center gap-1 text-[12px] font-semibold text-white/90"><MessageCircle size={12} aria-hidden="true"/>Pedir cotação</span></span>
                </a>)}
              </div>
            </section>}
            <section className="pt-5" aria-labelledby="loja-todos">
              <h2 id="loja-todos" className="text-[17px] font-extrabold text-gray-900">Todos os passeios</h2>
              {servicos.length ? <div className={LISTA}>{servicos.map(s => <Item key={s.id} foto={s.cover_image_url} nome={s.name} destaque={s.featured} cor={cor}
                valor={s.price_from ? <>a partir de <strong className="text-gray-900">{brl(s.price_from)}</strong>{s.own ? '' : ' por pessoa'}</> : 'Valor sob cotação'}><BotaoCotacao passeio={s.name}/></Item>)}</div>
                : <p className="mt-2 text-sm text-gray-500">Peça pelo WhatsApp os passeios disponíveis.</p>}
            </section>
          </> : aba === 'translados' ? <section className="pt-5" aria-labelledby="loja-translados">
            <h2 id="loja-translados" className="text-[17px] font-extrabold text-gray-900">Translados</h2>
            <div className={LISTA}>{translados.map(r => <Item key={r.id} foto={r.cover_image_url} nome={r.name} Icone={Car} valor="Valor sob cotação"><BotaoCotacao passeio={r.name}/></Item>)}</div>
          </section> : aba === 'aluguel' ? <section className="pt-5" aria-labelledby="loja-aluguel">
            <h2 id="loja-aluguel" className="text-[17px] font-extrabold text-gray-900">Veículos para alugar</h2>
            <div className={LISTA}>{alugueis.map(v => <Item key={v.id} foto={v.foto} nome={v.nome} Icone={KeyRound} valor={valorDoAluguel(v)}><BotaoCotacao veiculo={v.nome}/></Item>)}</div>
          </section> : <section className="pt-1">
            {posts.length ? <div className="-mx-4 grid grid-cols-3 gap-0.5 lg:mx-0 lg:gap-1">{posts.map(p => <Link key={p.id} to={'/eventos/#publicacao-' + p.id} className="relative aspect-square overflow-hidden bg-gray-100">
              {p.image_url ? <img src={p.image_url} alt={p.title || ''} loading="lazy" className="h-full w-full object-cover"/> : <video src={p.video_url + '#t=0.1'} muted playsInline preload="metadata" className="h-full w-full object-cover"/>}
              {ehCarrossel(p) && <IconeCarrossel/>}<NumeroDaGrade p={p}/>
            </Link>)}</div> : <p className="py-8 text-center text-sm text-gray-500">Ainda não há fotos ou vídeos.</p>}
          </section>}
        </div>

        {/* Como funciona: o mesmo atendimento de hoje, direto com a agência. */}
        <section className="mx-4 mb-6 grid gap-3 rounded-2xl bg-gray-50 p-4 sm:grid-cols-3 lg:mx-8" aria-label="Como funciona">
          {[alugar ? [KeyRound, 'Escolha o veículo', 'Veja os veículos e toque em Quero alugar.'] : variado ? [Store, 'Escolha o serviço', 'Veja as opções e toque no botão verde.'] : [Store, 'Escolha o passeio', 'Veja os passeios e toque em Pedir cotação.'], [MessagesSquare, 'Fale com a agência', 'A conversa abre no WhatsApp de ' + dados.full_name + '.'], [CalendarCheck, 'Combine os detalhes', alugar ? 'Dia, horário e pagamento direto com a agência.' : 'Data, pessoas e valor direto com a agência.']].map(([Ic, t, d]) =>
            <div key={t} className="flex gap-3"><Ic size={20} className="mt-0.5 shrink-0" style={{ color: cor }} aria-hidden="true"/><div><p className="text-[14px] font-bold text-gray-900">{t}</p><p className="text-[12.5px] text-gray-500">{d}</p></div></div>)}
        </section>
      </div>
      <CnpjDaLoja className="pt-4 pb-1"/>
      <p className="py-6 text-center text-[12px] text-gray-400">Loja criada com Turiva</p>
    </main>

    {/* Celular: o pedido de cotação sempre à mão. */}
    <div className="fixed inset-x-0 bottom-0 z-20 border-t border-gray-100 bg-white p-3 lg:hidden"><BotaoCotacao grande/></div>
  </div>
}
