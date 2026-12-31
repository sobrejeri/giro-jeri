import { gruposDeRotas,tituloModal,aerea } from '../lib/modalTranslado'
import { useEffect, useMemo, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, Grid3x3, KeyRound, Loader2, MapPin, Play, Star, Store, Zap } from 'lucide-react'
import { api } from '../lib/api'
import LiveAvatarStories from '../components/LiveAvatarStories'
import Stories from '../components/Stories'
import ProfilePostsFeed from '../components/ProfilePostsFeed'
import ReelsViewer from '../components/ReelsViewer'
import { NumeroDaGrade } from '../components/GradePublicacoes'
import { IconeCarrossel } from '../components/CarrosselMidias'
import { anotarFormato, deitado } from '../lib/formatoVideo'
import { ehCarrossel } from '../../../shared/midias.mjs'
import VerifiedBadge from '../components/VerifiedBadge'
import TourCard from '../components/tours/TourCard'
import { setPreferredOp } from '../lib/preferredOp'
import { useAuth } from '../contexts/AuthContext'
import { useCart } from '../contexts/CartContext'
import { useFavorites } from '../contexts/FavoritesContext'
import { useRegion } from '../contexts/RegionContext'
import { draftFromTour } from '../lib/cartDraft'
import { vendePasseio } from '../lib/lojaAberta'
import { cidadeDaRota, comCadastro, rotasDoPerfil, secoesDoPerfil } from '../lib/perfilOperador'
import { ehSobCotacao, linkCotacaoDoPasseio } from '../lib/sobCotacao'
import { useLoja } from '../loja/LojaContext'
import { ExclusiveCard, PresetCard } from './Transfers'

// Perfil público da agência (aberto pelo nome/foto nas publicações do feed):
// quem é, os serviços que atende e o que publicou. A compra acontece aqui no
// app, com prioridade para ela no aceite.
export default function PerfilOperador() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const [aba, setAba] = useState(null) // 'servicos' | 'posts' (null = o que a agência tiver)
  const [postoAberto, setPostoAberto] = useState(null)
  const [videoAberto, setVideoAberto] = useState(null)

  const { data: op, isLoading, isError } = useQuery({
    queryKey: ['operatorPublic', id, 'perfil'],
    queryFn:  () => api.getOperatorPublic(id, true),
    enabled:  !!id,
    retry: false,
  })
  const { data: feed } = useQuery({ queryKey: ['feed'], queryFn: () => api.getFeed(), staleTime: 60_000 })
  const { data: catalogo, isPending: lendoCatalogo } = useQuery({
    queryKey: ['tours', 'perfil-operador'], queryFn: () => api.getTours(), staleTime: 60_000, retry: 1,
  })

  const { data: catalogoRotas, isPending: rotasPendentes } = useQuery({
    queryKey: ['transfer-routes', 'perfil-operador'], queryFn: () => api.getTransferRoutes(),
    enabled: !!op?.translados?.length, staleTime: 60_000, retry: 1,
  })

  const posts = (Array.isArray(feed) ? feed : (feed?.data || []))
    .filter((p) => p.created_by_user_id === id && (p.image_url || p.video_url))

  useEffect(() => { window.scrollTo(0, 0) }, [id])

  // Visto de dentro da loja de uma agência (Descubra), o perfil de outra só
  // oferece o que a loja aberta também vende, e a compra é da loja aberta.
  const lojaVisitada = useLoja()
  const services = useMemo(
    () => comCadastro((op?.services || []).filter((s) => !lojaVisitada || vendePasseio(s.id)), catalogo),
    [op, catalogo, lojaVisitada],
  )
  const rotas = useMemo(() => rotasDoPerfil(op?.translados, catalogoRotas), [op, catalogoRotas])
  // O aluguel é do site oficial: na loja de outra agência só entra o que ela mesma tem.
  const alugueis = lojaVisitada ? [] : op?.store_alugueis || []
  const totalServicos = services.length + rotas.length + alugueis.length
  const lendoRotas = !!op?.translados?.length && rotasPendentes
  const secoes = useMemo(() => secoesDoPerfil(services, op?.full_name || ''), [services, op])

  const { items: cartItems, upsertItem, removeItem } = useCart()
  const { favs, toggleFav } = useFavorites()
  const { region, regions, selectRegion } = useRegion()
  const cartIds = new Set((cartItems || []).map((i) => i.id))

  // Quem escolhe por aqui quer ser atendido por esta agência: ela tem
  // prioridade na janela de aceite (preferred_operator_id ao solicitar).
  const preferir = () => { if (!lojaVisitada) setPreferredOp({ id: op.id, name: op.full_name, photo: op.profile_photo_url }) }

  function abrirServico(s) {
    if (ehSobCotacao(s)) { navigate(linkCotacaoDoPasseio(s)); return }
    preferir()
    navigate('/passeios/' + s.id)
  }

  // A tela de translados mostra uma cidade por vez: vai na cidade da rota.
  function abrirRota(r) {
    if (!ehSobCotacao(r)) preferir()
    const cidade = cidadeDaRota(r, region, regions)
    if (cidade) selectRegion(cidade)
    navigate('/transfers?rota=' + r.id)
  }

  // O veículo fica na cidade da agência: a página dele abre nela.
  function abrirAluguel(v) {
    const cidade = v.region_id !== region?.id && regions.find((r) => r.id === v.region_id)
    if (cidade) selectRegion(cidade)
    navigate('/aluguel/' + v.id)
  }

  // Joga no carrinho como rascunho: data, pessoas e veículos são pedidos lá.
  // Tocar de novo remove. Só com o cadastro completo: sem ele, o rascunho sairia
  // com o modo errado (voo que só existe compartilhado virava privativo).
  function alternarCarrinho(s) {
    if (cartIds.has(s.id)) { removeItem(s.id); return }
    preferir()
    upsertItem(draftFromTour(s, { region_id: region?.id || s.region_id || null }))
  }

  if (lojaVisitada && lojaVisitada.id === id) return <Navigate to="/" replace />

  // Dentro da loja de outra agência, sem nada em comum com ela, o perfil é só de
  // publicações: dizer "nenhum serviço" seria falso, porque esta agência tem os dela.
  const semServicos = !totalServicos && !lendoRotas && !!lojaVisitada
  const atual = semServicos ? 'posts' : aba || (totalServicos || lendoRotas || !posts.length ? 'servicos' : 'posts')
  const capa  = op?.store?.cover_url
  const cidade = op?.cidade || op?.store?.city
  const abas = [
    !semServicos && { id: 'servicos', rotulo: 'Serviços', Icone: Store, total: totalServicos },
    { id: 'posts', rotulo: 'Publicações', Icone: Grid3x3, total: posts.length },
  ].filter(Boolean)

  return (
    <div className="fundo-cheio min-h-[calc(100dvh-68px)] bg-[#f3efe9] pb-8 [--fundo:#f3efe9] lg:min-h-[calc(100dvh-64px)]">
      <main className="mx-auto max-w-lg lg:max-w-6xl lg:px-6 lg:pt-6">
        {isLoading ? (
          <div className="flex justify-center py-24"><Loader2 size={26} className="animate-spin text-brand" /></div>
        ) : isError || !op ? (
          <div className="p-4">
            <BotaoVoltar onClick={() => navigate(-1)} claro />
            <div className="mt-4 bg-white rounded-2xl shadow-sm p-8 text-center">
              <p className="text-[14px] text-gray-600">Agência não encontrada.</p>
            </div>
          </div>
        ) : (
          <>
            {/* Capa da agência, com nome, cidade e nota */}
            <header className="relative overflow-hidden rounded-b-[28px] bg-[#121214] text-white lg:rounded-[28px]">
              {capa && <img src={capa} alt="" onError={(e) => { e.currentTarget.hidden = true }} className="absolute inset-0 h-full w-full object-cover" />}
              <div className={'absolute inset-0 ' + (capa ? 'bg-gradient-to-t from-[#121214] via-[#121214]/75 to-[#121214]/30' : 'bg-[radial-gradient(120%_90%_at_100%_0%,rgba(255,101,0,.38),transparent_60%)]')} />
              <div className={'relative px-4 pb-5 pt-4 lg:px-8 lg:pb-8 ' + (capa ? 'lg:pt-24' : 'lg:pt-6')}>
                <BotaoVoltar onClick={() => navigate(-1)} />
                <div className={'flex items-center gap-4 ' + (capa ? 'mt-14 lg:mt-0' : 'mt-4')}>
                  {/* Avatar com anel de story (24h). Usa o id DA AGÊNCIA. */}
                  <LiveAvatarStories
                    ownerId={op.id}
                    avatarUrl={op.profile_photo_url}
                    initials={(op.full_name || '?')[0]}
                  />
                  <div className="min-w-0 flex-1">
                    <h1 className="text-[21px] font-extrabold leading-tight line-clamp-3 lg:text-[28px]">{op.full_name}{!op.username && <VerifiedBadge tipo="agencia" size={18} className="ml-1.5 -mt-1" />}</h1>
                    {op.username && <p className="mt-1 flex items-center gap-1 text-[13.5px] font-semibold text-white/90"><span className="truncate">@{op.username}</span><VerifiedBadge tipo="agencia" size={17} /></p>}
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px] text-white/75">
                      {cidade && <span className="inline-flex items-center gap-1"><MapPin size={12} aria-hidden="true" />{cidade}</span>}
                      {op.rating_count > 0 ? (
                        <span className="inline-flex items-center gap-1">
                          <Star size={13} aria-hidden="true" className="fill-amber-400 text-amber-400" />
                          <strong className="font-bold text-white">{Number(op.rating_average).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</strong>
                          {op.rating_count} {op.rating_count === 1 ? 'avaliação' : 'avaliações'}
                        </span>
                      ) : <span>Ainda sem avaliações</span>}
                    </p>
                  </div>
                </div>
                {op.store?.bio && <p className="mt-3 text-[13px] leading-relaxed text-white/80 line-clamp-3 lg:max-w-2xl lg:text-[14px]">{op.store.bio}</p>}
              </div>
            </header>

            {/* Destaques da agência: publicar é no painel dela, aqui é só ver. */}
            <Stories owner={op.id} canManage={false} className="mt-3 !border-0 !bg-transparent lg:-mx-4" />

            {abas.length === 1 ? (
              <h2 className="mx-4 mt-5 flex items-baseline gap-2 text-[17px] font-extrabold leading-tight text-gray-900 lg:mx-0">
                {abas[0].rotulo}{abas[0].total > 0 && <span className="text-[12.5px] font-semibold text-gray-400">{abas[0].total}</span>}
              </h2>
            ) : <div role="tablist" aria-label="Conteúdo do perfil" className="mx-4 mt-4 flex gap-1 rounded-full bg-white p-1 shadow-sm lg:mx-0 lg:max-w-md">
              {abas.map(({ id: chave, rotulo, Icone, total }) => (
                <button key={chave} type="button" role="tab" aria-selected={atual === chave} onClick={() => setAba(chave)}
                  className={'inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full text-[13.5px] font-bold transition-colors ' + (atual === chave ? 'bg-gray-900 text-white' : 'text-gray-500')}>
                  <Icone size={16} aria-hidden="true" />{rotulo}
                  {total > 0 && <span className={'text-[12px] font-semibold ' + (atual === chave ? 'text-white/60' : 'text-gray-400')}>{total}</span>}
                </button>
              ))}
            </div>}

            {atual === 'servicos' ? (
              totalServicos === 0 && !lendoRotas ? <Vazio>Nenhum serviço disponível agora.</Vazio> : (
                <>
                  {/* No aluguel não há prioridade: atende quem tem o veículo e aceita primeiro. */}
                  {!lojaVisitada && services.length + rotas.length > 0 && (
                    <p className="mx-4 mt-3 flex items-start gap-2 text-[12.5px] leading-snug text-gray-600 lg:mx-0">
                      <Zap size={14} aria-hidden="true" className="mt-[1px] shrink-0 fill-brand text-brand" />
                      <span>Reservando por aqui, <strong className="font-semibold text-gray-800">{op.full_name}</strong> tem prioridade no atendimento.</span>
                    </p>
                  )}
                  {lendoCatalogo || (lendoRotas && !services.length) ? (
                    <div className="mt-5 flex gap-3 overflow-hidden px-4 lg:px-0" role="status" aria-label="Carregando serviços">
                      {[0, 1, 2, 3].map((n) => <div key={n} className="h-64 w-[44%] min-w-[166px] max-w-[230px] shrink-0 animate-pulse rounded-[22px] bg-white" />)}
                    </div>
                  ) : secoes.map((sec) => (
                    <Secao key={sec.id} titulo={sec.titulo} total={sec.itens.length}>
                      {sec.itens.map((s) => (
                        <TourCard key={s.id} tour={s} onSelect={() => abrirServico(s)}
                          isFav={favs.has(s.id)} onFav={() => toggleFav(s.id)}
                          inCart={cartIds.has(s.id)}
                          onToggleCart={s.completo && !ehSobCotacao(s) ? () => alternarCarrinho(s) : undefined} />
                      ))}
                    </Secao>
                  ))}
                  {gruposDeRotas(rotas).map(grupo=>(
                    <Secao key={grupo.id} titulo={tituloModal(grupo.modal)} total={grupo.rotas.length}>
                      {grupo.rotas.map((r) => (aerea(r)
                        ? <ExclusiveCard key={r.id} route={r} onSelect={() => abrirRota(r)} />
                        : <PresetCard key={r.id} route={r} bg="from-gray-300 to-gray-200" onSelect={() => abrirRota(r)} />))}
                    </Secao>
                  ))}
                  {alugueis.length > 0 && (
                    <Secao titulo="Aluguel de veículos" total={alugueis.length}>
                      {alugueis.map((v) => <VeiculoDoPerfil key={v.id} v={v} onAbrir={() => abrirAluguel(v)} />)}
                    </Secao>
                  )}
                </>
              )
            ) : posts.length === 0 ? <Vazio>Nenhuma publicação ainda.</Vazio> : (
              <div className="mx-4 mt-4 grid grid-cols-3 gap-1 overflow-hidden rounded-2xl lg:mx-0 lg:grid-cols-5">
                {posts.map((p) => (
                  <button key={p.id} type="button" aria-label={'Abrir ' + (p.video_url ? 'vídeo' : 'publicação') + (p.title ? ': ' + p.title : '')}
                    onClick={() => (p.video_url && !ehCarrossel(p) && !deitado(p.video_url) ? setVideoAberto(p.id) : setPostoAberto(p.id))}
                    className="relative aspect-[4/5] overflow-hidden bg-black/5 active:opacity-80">
                    {p.image_url
                      ? <img src={p.image_url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                      : <video src={`${p.video_url}#t=0.1`} onLoadedMetadata={(e) => anotarFormato(p.video_url, e.currentTarget)} muted playsInline preload="metadata" className="absolute inset-0 h-full w-full object-cover" />}
                    {ehCarrossel(p) ? <IconeCarrossel /> : p.video_url && <span className="absolute right-1.5 top-1.5 text-white drop-shadow"><Play size={14} className="fill-white" /></span>}
                    <NumeroDaGrade p={p} />
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </main>

      {videoAberto && <ReelsViewer posts={posts} startId={videoAberto} onClose={() => setVideoAberto(null)} user={user} onDeitado={setPostoAberto} />}
      {postoAberto && <ProfilePostsFeed posts={posts} startId={postoAberto} onClose={() => setPostoAberto(null)} user={user} title={op?.full_name} />}
    </div>
  )
}

// Carrossel no celular, grade no computador.
function Secao({ titulo, total, children }) {
  return (
    <section className="mt-6" aria-label={titulo}>
      <h2 className="flex items-baseline gap-2 px-4 text-[17px] font-extrabold leading-tight text-gray-900 lg:px-0">
        {titulo}<span className="text-[12.5px] font-semibold text-gray-400">{total}</span>
      </h2>
      <div className="mt-3 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 scrollbar-hide lg:grid lg:grid-cols-4 lg:overflow-visible lg:px-0 xl:grid-cols-5 lg:[&>*]:w-full lg:[&>*]:max-w-none">
        {children}
      </div>
    </section>
  )
}

// Veículo para alugar, no tamanho dos outros cartões do perfil.
function VeiculoDoPerfil({ v, onAbrir }) {
  const [semFoto, setSemFoto] = useState(!v.foto), brl = (n) => 'R$ ' + Number(n).toLocaleString('pt-BR', { minimumFractionDigits: Number(n) % 1 ? 2 : 0 })
  const [valor, por] = v.preco_dia > 0 ? [v.preco_dia, 'por diária'] : v.preco_hora > 0 ? [v.preco_hora, 'por hora'] : []
  return (
    <button type="button" onClick={onAbrir} className="flex w-[44%] min-w-[166px] max-w-[230px] shrink-0 snap-start flex-col overflow-hidden rounded-[22px] bg-white text-left shadow-sm transition-transform active:scale-[0.98]">
      {semFoto ? <span className="flex aspect-[4/3] w-full items-center justify-center bg-brand/10 text-brand"><KeyRound size={30} aria-hidden="true" /></span>
        : <img src={v.foto} alt="" loading="lazy" onError={() => setSemFoto(true)} className="aspect-[4/3] w-full bg-gray-100 object-cover" />}
      <span className="flex flex-1 flex-col p-3">
        <span className="line-clamp-2 text-[14px] font-bold leading-snug text-gray-900">{v.nome}</span>
        <span className="mt-0.5 text-[12px] text-gray-500">Você dirige</span>
        <span className="mt-auto border-t border-gray-100 pt-2">{valor ? <><span className="block text-[11px] text-gray-500">{por}</span><strong className="text-[17px] font-bold leading-tight text-brand">{brl(valor)}</strong></> : <strong className="text-[14px] text-brand">Ver veículo</strong>}</span>
      </span>
    </button>
  )
}

function BotaoVoltar({ onClick, claro = false }) {
  return (
    <button type="button" onClick={onClick} aria-label="Voltar"
      className={'grid h-10 w-10 place-items-center rounded-full active:scale-95 lg:hidden ' + (claro ? 'bg-white text-gray-700 shadow-sm' : 'bg-white/15 text-white backdrop-blur-sm')}>
      <ChevronLeft size={21} aria-hidden="true" />
    </button>
  )
}

const Vazio = ({ children }) => <p className="mx-4 mt-4 rounded-2xl bg-white px-6 py-12 text-center text-[13px] text-gray-500 lg:mx-0">{children}</p>
