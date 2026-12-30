import { useTranslation } from 'react-i18next'
import { ExternalLink } from 'lucide-react'
import Miniatura from './Miniatura'

// Topo do detalhe da reserva e da janela da cotação: a situação e o serviço num
// cartão só, para a pessoa entender em que pé está sem procurar pela tela.
const TONS = {
  espera:    { faixa: 'bg-amber-50',   selo: 'bg-amber-100 text-amber-700',     titulo: 'text-amber-900',   texto: 'text-amber-800',   barra: 'bg-amber-500'   },
  ok:        { faixa: 'bg-emerald-50', selo: 'bg-emerald-100 text-emerald-700', titulo: 'text-emerald-900', texto: 'text-emerald-800', barra: 'bg-emerald-500' },
  andamento: { faixa: 'bg-blue-50',    selo: 'bg-blue-100 text-blue-700',       titulo: 'text-blue-900',    texto: 'text-blue-800',    barra: 'bg-blue-500'    },
  fim:       { faixa: 'bg-gray-100',   selo: 'bg-white text-gray-600',          titulo: 'text-gray-900',    texto: 'text-gray-600',    barra: 'bg-emerald-500' },
  ruim:      { faixa: 'bg-red-50',     selo: 'bg-red-100 text-red-600',         titulo: 'text-red-900',     texto: 'text-red-800',     barra: 'bg-red-500'     },
}
export const tomDaSituacao = (tom) => TONS[tom] || TONS.fim

export function FaixaDeSituacao({ tom, Icone, titulo, texto, pulsa = false, acao, children }) {
  const c = tomDaSituacao(tom)
  return <div className={`px-4 py-3.5 ${c.faixa}`}>
    <div className="flex items-center gap-3">
      <span className="relative h-10 w-10 shrink-0">
        {pulsa && <span className={`absolute inset-0 animate-ping rounded-full opacity-25 ${c.barra}`} />}
        <span className={`relative flex h-10 w-10 items-center justify-center rounded-full ${c.selo}`}><Icone size={20} /></span>
      </span>
      <div className="min-w-0 flex-1">
        <p className={`text-[16px] font-bold leading-tight ${c.titulo}`}>{titulo}</p>
        {texto && <div className={`mt-0.5 text-[13px] leading-snug ${c.texto}`}>{texto}</div>}
      </div>
      {acao}
    </div>
    {children}
  </div>
}

export function DadosDoServico({ foto, Icone, tipo, titulo, data, hora, pessoas, campos, trajeto = [], id }) {
  const { t } = useTranslation()
  const quando = campos || [[t('bookingDetailPg.details.date'), data], [t('bookingDetailPg.details.time'), hora], [t('bookingDetailPg.details.people'), pessoas]]
  return <div className="p-4">
    <div className="flex items-center gap-3">
      <Miniatura foto={foto} Icone={Icone} />
      <div className="min-w-0 flex-1">
        {tipo && <p className="text-[12px] text-gray-500">{tipo}</p>}
        <h2 id={id} className="break-words text-[17px] font-bold leading-snug text-gray-900">{titulo}</h2>
      </div>
    </div>
    <dl className={`mt-4 grid gap-2 rounded-2xl bg-gray-50 px-3.5 py-3 ${campos ? 'grid-cols-2' : 'grid-cols-[1.35fr_0.85fr_0.8fr]'}`}>
      {quando.map(([rotulo, valor]) => <div key={rotulo} className="min-w-0">
        <dt className="text-[12px] text-gray-500">{rotulo}</dt>
        <dd className="text-[14px] font-bold text-gray-900">{valor}</dd>
      </div>)}
    </dl>
    {trajeto.length > 0 && <ol className="mt-4">
      {trajeto.map(({ rotulo, valor, nota, mapa }, i) => <li key={i} className="relative flex gap-3 pb-3 last:pb-0">
        {i < trajeto.length - 1 && <span className="absolute bottom-0 left-[5px] top-4 w-0.5 bg-gray-200" />}
        <span className={`relative mt-1 h-3 w-3 shrink-0 rounded-full border-[3px] border-brand ${i === trajeto.length - 1 && i > 0 ? 'bg-brand' : 'bg-white'}`} />
        <span className="min-w-0 flex-1">
          <span className="block text-[12px] leading-tight text-gray-500">{rotulo}</span>
          <span className="block break-words text-[14px] font-semibold leading-snug text-gray-900">{valor}</span>
          {nota && <span className="mt-0.5 block whitespace-pre-line break-words text-[13px] leading-snug text-gray-600">{nota}</span>}
          {mapa && <a href={mapa} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1.5 text-[13px] font-bold text-brand hover:underline"><ExternalLink size={13} aria-hidden="true" /> {t('tourDetailPg.fixedBoardingMap')}</a>}
        </span>
      </li>)}
    </ol>}
  </div>
}
