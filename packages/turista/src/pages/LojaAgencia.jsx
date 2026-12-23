import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Star, BadgeCheck, MessageCircle, Instagram, Share2, MapPin, Store, Flame, MessagesSquare, CalendarCheck } from 'lucide-react'
import { api } from '../lib/api'
import { setPartner } from '../lib/partner'

// /loja/<slug> — a "lojinha" da agência: um mini-site para quem não tem site
// próprio. Funciona como a Turiva hoje: o cliente escolhe o passeio e pede a
// cotação pelo WhatsApp, falando DIRETO com a agência (o número é o que a
// própria agência cadastrou no painel ao ligar a loja). Capa, cor, descrição e
// Instagram são opcionais; sem eles a página usa a cor da Turiva.
const brl = v => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
const COR = /^#[0-9a-f]{6}$/i
export const linkCotacao = (whatsapp, agencia, passeio) => {
  const texto = passeio
    ? `Olá, ${agencia}! Vi na sua loja da Turiva e quero uma cotação de: ${passeio}.\nData:\nNúmero de pessoas:`
    : `Olá, ${agencia}! Vi sua loja na Turiva e quero uma cotação.\nPasseio:\nData:\nNúmero de pessoas:`
  return `https://wa.me/${whatsapp}?text=${encodeURIComponent(texto)}`
}

export default function LojaAgencia() {
  const { slug } = useParams()
  const [aba, setAba] = useState('servicos')
  const [copiado, setCopiado] = useState(false)
  const parceiro = useQuery({ queryKey: ['partner', slug], queryFn: () => api.getPartner(slug), retry: false })
  const id = parceiro.data?.id
  const op = useQuery({ queryKey: ['operatorPublic', id], queryFn: () => api.getOperatorPublic(id), enabled: !!id, retry: false })
  const feed = useQuery({ queryKey: ['feed'], queryFn: () => api.getFeed(), staleTime: 60_000, enabled: !!id })

  // Se o cliente seguir para o app, o que ele reservar fica com esta agência.
  useEffect(() => { if (parceiro.data?.slug) setPartner(parceiro.data) }, [parceiro.data])
  useEffect(() => { window.scrollTo(0, 0) }, [])

  const dados = op.data
  const loja = dados?.store || {}
  const cor = COR.test(loja.color || '') ? loja.color : '#e35400'
  // Só os passeios que a agência ativou na vitrine (Minha loja).
  const servicos = dados?.store_services || []
  const destaques = servicos.filter(s => s.featured)
  const posts = useMemo(() => (Array.isArray(feed.data) ? feed.data : feed.data?.data || [])
    .filter(p => p.created_by_user_id === id && (p.image_url || p.video_url)), [feed.data, id])

  async function compartilhar() {
    const url = window.location.origin + '/loja/' + slug
    try {
      if (navigator.share) await navigator.share({ title: dados?.full_name, url })
      else { await navigator.clipboard.writeText(url); setCopiado(true); setTimeout(() => setCopiado(false), 2000) }
    } catch { /* cancelado */ }
  }

  if (parceiro.isError || op.isError) return <main className="min-h-screen grid place-items-center bg-white px-8 text-center">
    <div><Store size={40} className="mx-auto text-gray-300"/><h1 className="mt-3 text-lg font-bold text-gray-900">Loja não encontrada</h1>
      <p className="mt-1 text-sm text-gray-500">Confira o link com a agência.</p><Link to="/passeios" className="mt-4 inline-block font-semibold text-brand">Ver passeios da Turiva</Link></div>
  </main>
  if (!dados) return <main className="min-h-screen grid place-items-center bg-white" role="status"><div className="h-9 w-9 animate-spin rounded-full border-2 border-brand border-t-transparent"/><span className="sr-only">Carregando a loja…</span></main>
  // Loja desligada (ou sem WhatsApp): não há por onde pedir cotação.
  if (!loja.active || !loja.whatsapp) return <main className="min-h-screen grid place-items-center bg-white px-8 text-center">
    <div><Store size={40} className="mx-auto text-gray-300"/><h1 className="mt-3 text-lg font-bold text-gray-900">{dados.full_name}</h1>
      <p className="mt-1 text-sm text-gray-500">Esta loja ainda está sendo preparada.</p><Link to="/passeios" className="mt-4 inline-block font-semibold text-brand">Ver passeios da Turiva</Link></div>
  </main>

  const zap = passeio => linkCotacao(loja.whatsapp, dados.full_name, passeio)
  const BotaoCotacao = ({ passeio, grande }) => <a href={zap(passeio)} target="_blank" rel="noopener noreferrer"
    aria-label={passeio ? 'Pedir cotação de ' + passeio + ' no WhatsApp' : undefined}
    className={'inline-flex items-center justify-center gap-1.5 rounded-full bg-[#1fa855] font-bold text-white hover:bg-[#178a45] ' + (grande ? 'h-12 w-full rounded-xl text-[15px]' : 'h-9 px-4 text-[13px]')}>
    <MessageCircle size={grande ? 18 : 15} aria-hidden="true"/>{grande ? 'Pedir cotação no WhatsApp' : 'Pedir cotação'}
  </a>

  return <div className="min-h-screen bg-white lg:bg-[#f4f5f7]">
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
          <h1 className="mt-3 flex items-center gap-1.5 text-[22px] font-extrabold leading-tight text-gray-900 lg:text-[28px]">{dados.full_name}<BadgeCheck size={20} className="shrink-0 text-sky-500" aria-label="Parceiro verificado Turiva"/></h1>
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

        <nav className="flex border-b border-gray-100 lg:px-8" aria-label="Seções da loja">
          {[['servicos', 'Passeios'], ['fotos', 'Fotos e vídeos']].map(([k, rot]) =>
            <button key={k} type="button" aria-pressed={aba === k} onClick={() => setAba(k)} className={'h-12 flex-1 border-b-2 -mb-px text-[14px] font-semibold lg:flex-none lg:px-6 ' + (aba === k ? 'border-gray-900 text-gray-900' : 'border-transparent text-gray-400')}>{rot}</button>)}
        </nav>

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
              {servicos.length ? <div className="mt-1 divide-y divide-gray-100 lg:mt-3 lg:grid lg:grid-cols-2 lg:gap-3 lg:divide-y-0">{servicos.map(s =>
                <article key={s.id} className="flex gap-3 py-3 lg:rounded-2xl lg:border lg:border-gray-100 lg:p-3">
                  <div className="h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-gray-100">
                    {s.cover_image_url ? <img src={s.cover_image_url} alt="" loading="lazy" className="h-full w-full object-cover"/> : <div className="grid h-full place-items-center text-gray-300"><Store size={22}/></div>}
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col">
                    {s.featured && <span className="mb-0.5 inline-flex w-fit items-center gap-1 text-[11px] font-bold" style={{ color: cor }}><Flame size={12} aria-hidden="true"/>Mais procurado</span>}
                    <h3 className="line-clamp-2 text-[15px] font-bold leading-snug text-gray-900">{s.name}</h3>
                    {s.price_from ? <p className="mt-0.5 text-[13px] text-gray-500">a partir de <strong className="text-gray-900">{brl(s.price_from)}</strong>{s.own ? '' : ' por pessoa'}</p> : <p className="mt-0.5 text-[13px] text-gray-500">Valor sob cotação</p>}
                    <div className="mt-auto flex justify-end pt-2"><BotaoCotacao passeio={s.name}/></div>
                  </div>
                </article>)}</div>
                : <p className="mt-2 text-sm text-gray-500">Peça pelo WhatsApp os passeios disponíveis.</p>}
            </section>
          </> : <section className="pt-1">
            {posts.length ? <div className="-mx-4 grid grid-cols-3 gap-0.5 lg:mx-0 lg:gap-1">{posts.map(p => <Link key={p.id} to={'/eventos/#publicacao-' + p.id} className="relative aspect-square overflow-hidden bg-gray-100">
              {p.image_url ? <img src={p.image_url} alt={p.title || ''} loading="lazy" className="h-full w-full object-cover"/> : <video src={p.video_url + '#t=0.1'} muted playsInline preload="metadata" className="h-full w-full object-cover"/>}
            </Link>)}</div> : <p className="py-8 text-center text-sm text-gray-500">Ainda não há fotos ou vídeos.</p>}
          </section>}
        </div>

        {/* Como funciona: o mesmo atendimento de hoje, direto com a agência. */}
        <section className="mx-4 mb-6 grid gap-3 rounded-2xl bg-gray-50 p-4 sm:grid-cols-3 lg:mx-8" aria-label="Como funciona">
          {[[Store, 'Escolha o passeio', 'Veja os passeios e toque em Pedir cotação.'], [MessagesSquare, 'Fale com a agência', 'A conversa abre no WhatsApp de ' + dados.full_name + '.'], [CalendarCheck, 'Combine os detalhes', 'Data, pessoas e valor direto com a agência.']].map(([Ic, t, d]) =>
            <div key={t} className="flex gap-3"><Ic size={20} className="mt-0.5 shrink-0" style={{ color: cor }} aria-hidden="true"/><div><p className="text-[14px] font-bold text-gray-900">{t}</p><p className="text-[12.5px] text-gray-500">{d}</p></div></div>)}
        </section>
      </div>
      <p className="py-6 text-center text-[12px] text-gray-400">Loja criada com <Link to="/" className="font-semibold text-gray-500">Turiva</Link></p>
    </main>

    {/* Celular: o pedido de cotação sempre à mão. */}
    <div className="fixed inset-x-0 bottom-0 z-20 border-t border-gray-100 bg-white p-3 lg:hidden"><BotaoCotacao grande/></div>
  </div>
}
