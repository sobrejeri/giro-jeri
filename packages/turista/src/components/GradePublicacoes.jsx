// Grade de publicações no estilo do perfil do Instagram (19/12/2026):
// 3 colunas encostadas nas bordas do cartão, separação fina e igual,
// miniaturas em retrato (4:5), ícone de vídeo e curtidas.
// Usada no perfil público da Turiva e no perfil do admin no app.
import { Grid3x3, Clapperboard, Heart } from 'lucide-react'

export default function GradePublicacoes({ posts, onOpen, vazio = 'Nenhuma publicação ainda.', dicaVazio = '' }) {
  const carregando = posts === null
  const lista = (posts || []).filter((p) => p.image_url || p.video_url)
  return (
    <section className="bg-white rounded-2xl shadow-sm overflow-hidden">
      <div className="flex items-center justify-between px-4 h-12 border-b border-gray-100">
        <span className="inline-flex items-center gap-2 text-[14px] font-semibold text-gray-900">
          <Grid3x3 size={17} /> Publicações
        </span>
        <span className="text-[12px] font-semibold text-gray-400">
          {carregando ? '—' : `${lista.length} ${lista.length === 1 ? 'post' : 'posts'}`}
        </span>
      </div>
      {carregando ? (
        <div className="grid grid-cols-3 gap-[2px]">
          {Array.from({ length: 6 }).map((_, i) => <div key={i} className="aspect-[4/5] bg-gray-100 animate-pulse" />)}
        </div>
      ) : lista.length === 0 ? (
        <div className="text-center py-10 px-6">
          <p className="text-[13px] text-gray-500">{vazio}</p>
          {dicaVazio && <p className="text-[11px] text-gray-400 mt-1">{dicaVazio}</p>}
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-[2px] bg-white">
          {lista.map((p) => {
            const curtidas = Number(p.like_count) || 0
            return (
              <button key={p.id} type="button" onClick={() => onOpen?.(p.id)} aria-label={p.title || 'Abrir publicação'}
                className="group relative block w-full aspect-[4/5] bg-gray-100 overflow-hidden active:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand">
                {p.image_url ? (
                  <img src={p.image_url} alt={p.title || ''} loading="lazy" className="absolute inset-0 w-full h-full object-cover" />
                ) : (
                  // Vídeo sem capa: o 1º quadro (#t=0.1) no lugar da miniatura.
                  <video src={`${p.video_url}#t=0.1`} muted playsInline preload="metadata" className="absolute inset-0 w-full h-full object-cover" />
                )}
                {p.video_url && (
                  <span className="absolute top-1.5 right-1.5 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,.6)]"><Clapperboard size={16} /></span>
                )}
                {curtidas > 0 && (
                  <span className="absolute left-1.5 bottom-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,.7)]">
                    <Heart size={12} className="fill-white" /> {curtidas}
                  </span>
                )}
                <span className="absolute inset-0 bg-black/0 group-hover:bg-black/15 transition-colors" />
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}
