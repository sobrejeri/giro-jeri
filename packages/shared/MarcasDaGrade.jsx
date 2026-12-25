import { Copy, Play } from 'lucide-react'
import { ehCarrossel, numeroCurto, temVideo } from './midias.mjs'

// Sinais na miniatura da publicação: várias mídias em cima e, no vídeo,
// quantas pessoas já assistiram. Serve o painel da agência e o Admin.
export default function MarcasDaGrade({ p, canto = 'left-1.5 top-1.5' }) {
  const sombra = 'drop-shadow-[0_1px_2px_rgba(0,0,0,.8)]'
  const n = Number(p.view_count) || 0
  return (
    <>
      {ehCarrossel(p) && <Copy size={15} aria-label="Várias fotos e vídeos" className={`absolute ${canto} -scale-x-100 fill-white/40 text-white ${sombra}`} />}
      {temVideo(p) && (
        <span title={`${n} ${n === 1 ? 'visualização' : 'visualizações'}`} aria-label={`${n} ${n === 1 ? 'visualização' : 'visualizações'}`} className={`absolute ${ehCarrossel(p) ? 'left-7' : 'left-1.5'} top-1 inline-flex items-center gap-1 text-[12px] font-semibold text-white ${sombra}`}>
          <Play size={12} className="fill-white" /> {numeroCurto(n)}
        </span>
      )}
    </>
  )
}
