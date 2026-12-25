// Grade de publicações no estilo do perfil do Instagram (19/12/2026):
// abas Imagens · Vídeos · Guia, 3 colunas encostadas nas bordas do cartão,
// separação fina e igual. Imagens em retrato (4:5), vídeos em formato
// de reels (9:16) e o Guia com os destinos de Jeri e região.
// Usada no perfil público da Turiva e no perfil do admin no app.
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Grid3x3, Clapperboard, BookOpen, Heart, Play } from 'lucide-react'
import { placeIcon, toneFor } from '../pages/JeriGuide'
import { IconeCarrossel } from './CarrosselMidias'
import { anotarFormato, deitado } from '../lib/formatoVideo'
import { ehCarrossel, numeroCurto, soVideo, temVideo } from '../../../shared/midias.mjs'

// Embaixo da miniatura: vídeo mostra as visualizações; foto, as curtidas.
export function NumeroDaGrade({ p }) {
  const video = temVideo(p)
  const n = Number(video ? p.view_count : p.like_count) || 0
  if (!n) return null
  const Icone = video ? Play : Heart
  return (
    <span aria-label={`${n} ${video ? 'visualizações' : 'curtidas'}`} className="absolute left-1.5 bottom-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,.7)]">
      <Icone size={12} className="fill-white" /> {numeroCurto(n)}
    </span>
  )
}

const quadro = 'group relative block w-full bg-black/5 overflow-hidden active:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand'

export default function GradePublicacoes({ posts, onOpen, onOpenVideo, guia, plano = false, vazio = 'Nenhuma publicação ainda.', dicaVazio = '' }) {
  const [aba, setAba] = useState('imagens')
  const carregando = posts === null
  const lista = (posts || []).filter((p) => p.image_url || p.video_url)
  // Carrossel com foto fica em Imagens; só com vídeos, em Vídeos.
  const imagens = lista.filter((p) => !soVideo(p))
  const videos = lista.filter(soVideo)
  const destinos = Array.isArray(guia) ? guia : []

  const abas = [
    { id: 'imagens', rotulo: 'Imagens', Icone: Grid3x3, total: imagens.length },
    { id: 'videos', rotulo: 'Vídeos', Icone: Clapperboard, total: videos.length },
    ...(guia !== undefined ? [{ id: 'guia', rotulo: 'Guia', Icone: BookOpen, total: destinos.length }] : []),
  ]

  const textoVazio = {
    imagens: { t: vazio, d: dicaVazio },
    videos: { t: 'Nenhum vídeo ainda.', d: '' },
    guia: { t: 'O guia ainda não tem destinos.', d: '' },
  }[aba]

  const itens = aba === 'imagens' ? imagens : aba === 'videos' ? videos : destinos

  return (
    // plano: sem cartão (sem cantos redondos nem fundo branco), de ponta a ponta na tela.
    <section className={plano ? '' : 'bg-white rounded-2xl shadow-sm overflow-hidden'}>
      <div role="tablist" aria-label="Conteúdo do perfil" className={`flex border-b ${plano ? 'border-gray-200' : 'border-gray-100'}`}>
        {abas.map(({ id, rotulo, Icone, total }) => {
          const ativa = aba === id
          return (
            <button key={id} type="button" role="tab" aria-selected={ativa} onClick={() => setAba(id)}
              className={`relative flex-1 h-12 inline-flex items-center justify-center gap-1.5 text-[13px] font-semibold transition-colors ${ativa ? 'text-gray-900' : 'text-gray-400'}`}>
              <Icone size={17} strokeWidth={ativa ? 2.4 : 2} />
              {rotulo}
              {!carregando && total > 0 && <span className="text-[11px] font-medium text-gray-400">{total}</span>}
              {ativa && <span className="absolute bottom-0 left-4 right-4 h-[2px] rounded-full bg-gray-900" />}
            </button>
          )
        })}
      </div>

      {carregando ? (
        <div className="grid grid-cols-3 gap-[2px] lg:gap-1">
          {Array.from({ length: 6 }).map((_, i) => <div key={i} className="aspect-[4/5] bg-gray-100 animate-pulse" />)}
        </div>
      ) : itens.length === 0 ? (
        <div className="text-center py-10 px-6">
          <p className="text-[13px] text-gray-500">{textoVazio.t}</p>
          {textoVazio.d && <p className="text-[11px] text-gray-400 mt-1">{textoVazio.d}</p>}
        </div>
      ) : aba === 'guia' ? (
        <div className="grid grid-cols-3 gap-[2px] lg:gap-1">
          {destinos.map((p) => {
            const Icone = placeIcon(p.type)
            return (
              <Link key={p.slug} to={p.link} reloadDocument aria-label={`Guia: ${p.name}`}
                className={`${quadro} aspect-[4/5] bg-gradient-to-br ${toneFor(p)}`}>
                {p.image && <img src={p.image} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover" onError={(e) => { e.currentTarget.hidden = true }} />}
                {!p.image && <Icone aria-hidden="true" size={44} strokeWidth={1.4} className="absolute right-1 top-2 text-white/30" />}
                <span className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/10 to-transparent" />
                <span className="absolute top-1.5 right-1.5 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,.6)]"><BookOpen size={15} /></span>
                <span className="absolute left-2 right-2 bottom-2 text-left">
                  <span className="block text-[12px] font-bold leading-tight text-white line-clamp-2">{p.name}</span>
                  {p.type && <span className="block mt-0.5 text-[10px] font-medium text-white/80 truncate">{p.type}</span>}
                </span>
              </Link>
            )
          })}
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-[2px] lg:gap-1">
          {itens.map((p) => (
            <button key={p.id} type="button" onClick={() => (aba === 'videos' && onOpenVideo && !ehCarrossel(p) && !deitado(p.video_url) ? onOpenVideo(p.id) : onOpen?.(p.id))} aria-label={p.title || 'Abrir publicação'}
              className={`${quadro} ${aba === 'videos' ? 'aspect-[9/16]' : 'aspect-[4/5]'}`}>
              {p.image_url ? (
                <img src={p.image_url} alt={p.title || ''} loading="lazy" className="absolute inset-0 w-full h-full object-cover" />
              ) : (
                // Vídeo sem capa: o 1º quadro (#t=0.1) no lugar da miniatura.
                <video src={`${p.video_url}#t=0.1`} onLoadedMetadata={(e) => anotarFormato(p.video_url, e.currentTarget)} muted playsInline preload="metadata" className="absolute inset-0 w-full h-full object-cover" />
              )}
              {ehCarrossel(p) ? <IconeCarrossel /> : p.video_url && (
                <span className="absolute top-1.5 right-1.5 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,.6)]">
                  {aba === 'videos' ? <Play size={15} className="fill-white" /> : <Clapperboard size={16} />}
                </span>
              )}
              <NumeroDaGrade p={p} />
              <span className="absolute inset-0 bg-black/0 group-hover:bg-black/15 transition-colors" />
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
