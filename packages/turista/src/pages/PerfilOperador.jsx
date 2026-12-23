import { useEffect, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, Play, Star, Loader2, Store, Grid3x3, Plus, Check, ChevronDown, Flame } from 'lucide-react'
import { api } from '../lib/api'
import LiveAvatarStories from '../components/LiveAvatarStories'
import { setPreferredOp } from '../lib/preferredOp'
import { useCart } from '../contexts/CartContext'
import { useRegion } from '../contexts/RegionContext'
import { draftFromTour } from '../lib/cartDraft'
import { useLoja } from '../loja/LojaContext'
import { linkCotacao } from '../loja/cotacao'

// Perfil público do operador (aberto pelo nome/foto nas publicações do feed).
// Mostra as fotos/vídeos dos serviços que ele publicou. A lojinha com
// "adicionar ao carrinho" entra numa próxima fase.
export default function PerfilOperador() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [tab, setTab] = useState('posts') // 'posts' | 'shop'
  const [lojaAberta, setLojaAberta] = useState(false) // lojinha recolhida por padrão

  const { data: op, isLoading, isError } = useQuery({
    queryKey: ['operatorPublic', id],
    queryFn:  () => api.getOperatorPublic(id),
    enabled:  !!id,
    retry: false,
  })
  const { data: feed } = useQuery({ queryKey: ['feed'], queryFn: () => api.getFeed(), staleTime: 60_000 })

  const posts = (Array.isArray(feed) ? feed : (feed?.data || []))
    .filter((p) => p.created_by_user_id === id && (p.image_url || p.video_url))

  useEffect(() => { window.scrollTo(0, 0) }, [])

  const services  = op?.services || []
  const destaques = services.filter((s) => s.featured)  // "mais buscados" (≤5)
  const demais    = services.filter((s) => !s.featured)

  const { items: cartItems, upsertItem, removeItem } = useCart()
  const { region } = useRegion()
  const cartIds = new Set((cartItems || []).map((i) => i.id))

  // Joga o serviço no CARRINHO como rascunho leve (estilo Mercado Livre: os
  // dados do passeio — data, pessoas, veículos — são pedidos depois, no
  // carrinho) e marca este operador como PREFERIDO (prioridade na janela de
  // aceite; o carrinho envia preferred_operator_id ao solicitar). Tocar de
  // novo remove.
  // Dentro da loja de uma agência não há carrinho do Turiva: o pedido vai para o
  // WhatsApp de quem publicou (só se a loja dele estiver ligada).
  const lojaVisitada = useLoja()
  const zapDoAutor = op?.store?.active ? op.store.whatsapp : null

  function toggleCarrinho(service) {
    if (cartIds.has(service.id)) { removeItem(service.id); return }
    setPreferredOp({ id: op.id, name: op.full_name, photo: op.profile_photo_url })
    upsertItem(draftFromTour(service, { region_id: region?.id || service.region_id || null }))
  }

  // Item da lojinha. `destaque` mostra a tag "mais buscados".
  function ServicoItem({ s, destaque }) {
    return (
      <div className={`flex items-center gap-3 rounded-xl p-2.5 ${destaque ? 'bg-amber-50 ring-1 ring-amber-200' : 'bg-gray-50'}`}>
        <div className="w-16 h-16 rounded-lg overflow-hidden bg-gray-200 shrink-0">
          {s.cover_image_url
            ? <img src={s.cover_image_url} alt={s.name} className="w-full h-full object-cover" />
            : <div className="w-full h-full flex items-center justify-center text-gray-300"><Store size={20} /></div>}
        </div>
        <div className="flex-1 min-w-0">
          {destaque && (
            <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-amber-700 bg-amber-100 rounded-full px-2 py-0.5 mb-1">
              <Flame size={11} className="fill-amber-500 text-amber-500" /> mais buscados
            </span>
          )}
          <p className="text-[13.5px] font-semibold text-gray-800 leading-tight line-clamp-2">{s.name}</p>
          {s.price_from && (
            <p className="text-[12px] text-gray-500 mt-0.5">a partir de R$ {Number(s.price_from).toLocaleString('pt-BR')}</p>
          )}
        </div>
        {lojaVisitada ? zapDoAutor && <a href={linkCotacao(zapDoAutor, op.full_name, s.name)} target="_blank" rel="noopener noreferrer"
          className="shrink-0 rounded-lg bg-[#1fa855] px-3 py-2 text-[12px] font-bold text-white">Pedir cotação</a> : <button
          onClick={() => toggleCarrinho(s)}
          className={`shrink-0 flex items-center gap-1 text-[12px] font-bold rounded-lg px-3 py-2 active:scale-95 transition-transform ${
            cartIds.has(s.id) ? 'bg-emerald-500 text-white' : 'bg-brand text-white'
          }`}
        >
          {cartIds.has(s.id)
            ? <><Check size={13} /> Adicionado</>
            : <><Plus size={13} /> Adicionar</>}
        </button>}
      </div>
    )
  }

  if (lojaVisitada && lojaVisitada.id === id) return <Navigate to="/" replace />

  return (
    <div className="min-h-full pb-6 bg-[#f3efe9]">
      <header className="bg-white px-4 pt-5 pb-3 sticky top-0 z-40 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
        <div className="relative flex items-center justify-center min-h-[32px] max-w-lg mx-auto">
          <button onClick={() => navigate(-1)} className="absolute left-0 w-8 h-8 rounded-full bg-gray-50 flex items-center justify-center active:scale-95" aria-label="Voltar">
            <ChevronLeft size={20} className="text-gray-700" />
          </button>
          <h1 className="font-giro font-semibold text-[20px] text-gray-900 tracking-wide truncate max-w-[70%]">
            {op?.full_name || 'Operador'}
          </h1>
        </div>
      </header>

      <main className="px-4 pt-4 space-y-3 max-w-lg mx-auto">
        {isLoading ? (
          <div className="flex justify-center py-16"><Loader2 size={26} className="animate-spin text-brand" /></div>
        ) : isError || !op ? (
          <div className="bg-white rounded-2xl shadow-sm p-8 text-center">
            <p className="text-[14px] text-gray-600">Operador não encontrado.</p>
          </div>
        ) : (
          <>
            {/* Cabeçalho */}
            <div className="bg-white rounded-2xl shadow-sm px-5 py-5">
              <div className="flex items-center gap-5">
                {/* Avatar com anel de story (24h): gradiente = story não visto,
                    cinza = já visto. Toca para abrir. Usa o id DO OPERADOR. */}
                <LiveAvatarStories
                  ownerId={op.id}
                  avatarUrl={op.profile_photo_url}
                  initials={(op.full_name || '?')[0]}
                />
                <div className="flex-1 flex justify-around text-center">
                  <div>
                    <p className="text-[20px] font-extrabold text-gray-900 leading-none">{posts.length}</p>
                    <p className="text-[12px] text-gray-500 mt-0.5">publicações</p>
                  </div>
                  <div>
                    <p className="text-[20px] font-extrabold text-gray-900 leading-none">{op.rating_count || 0}</p>
                    <p className="text-[12px] text-gray-500 mt-0.5">{op.rating_count === 1 ? 'avaliação' : 'avaliações'}</p>
                  </div>
                </div>
              </div>
              <p className="font-bold text-gray-900 text-[15px] mt-3">{op.full_name}</p>
              {op.username && <p className="text-[12.5px] text-brand font-semibold">@{op.username}</p>}
              <p className="text-[12.5px] text-gray-500">Operador parceiro · Jericoacoara</p>

              {/* Nota do operador (avaliações recebidas dos clientes) — visível
                  logo abaixo do nome. Estrelas preenchidas até a média. */}
              {op.rating_count > 0 ? (
                <div className="flex items-center gap-1.5 mt-2">
                  <div className="flex items-center">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star key={n} size={17}
                        className={n <= Math.round(op.rating_average)
                          ? 'fill-amber-400 text-amber-400'
                          : 'fill-gray-200 text-gray-200'} />
                    ))}
                  </div>
                  <span className="text-[15px] font-bold text-gray-900">
                    {Number(op.rating_average).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 mt-2">
                  <div className="flex items-center">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star key={n} size={17} className="fill-gray-200 text-gray-200" />
                    ))}
                  </div>
                  <span className="text-[12.5px] text-gray-400">Ainda sem avaliações</span>
                </div>
              )}

              {services.length > 0 && (
                <button
                  onClick={() => setTab('shop')}
                  className="mt-3 w-full flex items-center justify-center gap-2 bg-brand text-white font-semibold rounded-xl py-2.5 text-[13px] active:scale-[0.98] transition-transform"
                >
                  <Store size={15} /> Ver a lojinha ({services.length})
                </button>
              )}
            </div>

            {/* Abas (estilo TikTok): grade de publicações | lojinha */}
            <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
              <div className="flex border-b border-gray-100">
                <button
                  onClick={() => setTab('posts')}
                  className={`flex-1 flex items-center justify-center py-3 ${tab === 'posts' ? 'text-gray-900 border-b-2 border-gray-900' : 'text-gray-400'}`}
                  aria-label="Publicações"
                >
                  <Grid3x3 size={20} />
                </button>
                <button
                  onClick={() => setTab('shop')}
                  className={`flex-1 flex items-center justify-center py-3 ${tab === 'shop' ? 'text-gray-900 border-b-2 border-gray-900' : 'text-gray-400'}`}
                  aria-label="Lojinha"
                >
                  <Store size={20} />
                </button>
              </div>

              {tab === 'posts' ? (
                posts.length === 0 ? (
                  <p className="text-center text-[13px] text-gray-500 py-10">Nenhuma publicação ainda.</p>
                ) : (
                  <div className="grid grid-cols-3 gap-0.5 p-0.5">
                    {posts.map((p) => (
                      <button key={p.id} onClick={() => navigate('/eventos')} className="relative aspect-square bg-gray-100 overflow-hidden active:opacity-80">
                        {p.image_url ? (
                          <img src={p.image_url} alt={p.title || ''} loading="lazy" className="absolute inset-0 w-full h-full object-cover" />
                        ) : (
                          <video src={`${p.video_url}#t=0.1`} muted playsInline preload="metadata" className="absolute inset-0 w-full h-full object-cover" />
                        )}
                        {p.video_url && <span className="absolute top-1 right-1 text-white drop-shadow"><Play size={13} className="fill-white" /></span>}
                      </button>
                    ))}
                  </div>
                )
              ) : (
                services.length === 0 ? (
                  <p className="text-center text-[13px] text-gray-500 py-10">Nenhum serviço na lojinha ainda.</p>
                ) : (
                  <div className="p-3 space-y-2.5">
                    <p className={'text-[11.5px] text-gray-400 px-1' + (lojaVisitada ? ' hidden' : '')}>
                      Reservando pela lojinha, o atendimento tem prioridade com {op.full_name?.split(' ')[0]}.
                    </p>

                    {/* Mais buscados: sempre visíveis, no topo. */}
                    {destaques.map((s) => <ServicoItem key={s.id} s={s} destaque />)}

                    {/* Demais serviços: recolhidos por padrão, expandem ao clicar. */}
                    {demais.length > 0 && (
                      lojaAberta ? (
                        <>
                          {demais.map((s) => <ServicoItem key={s.id} s={s} />)}
                          <button
                            onClick={() => setLojaAberta(false)}
                            className="w-full text-center text-[12.5px] font-semibold text-gray-500 py-2 active:scale-[0.98]"
                          >
                            Mostrar menos
                          </button>
                        </>
                      ) : (
                        <button
                          onClick={() => setLojaAberta(true)}
                          className="w-full flex items-center justify-center gap-1.5 text-[13px] font-semibold text-brand bg-brand/5 rounded-xl py-3 active:scale-[0.98]"
                        >
                          Ver todos os serviços ({demais.length})
                          <ChevronDown size={16} />
                        </button>
                      )
                    )}
                  </div>
                )
              )}
            </div>
          </>
        )}
      </main>
    </div>
  )
}
