// Etapas da taxa: as concluídas e a atual em laranja, as próximas em cinza.
export default function Regua({ n, etapas }) {
  return (
    <ol className="flex gap-2">
      {etapas.map((nome, i) => {
        const feito = i + 1 < n, atual = i + 1 === n
        return (
          <li key={nome} aria-current={atual ? 'step' : undefined} className="min-w-0 flex-auto">
            <span className={`block h-1 rounded-full ${feito || atual ? 'bg-brand' : 'bg-gray-700'}`} />
            <span className={`mt-1.5 flex items-center gap-1 text-xs ${atual ? 'font-bold text-gray-100' : feito ? 'text-gray-300' : 'text-gray-400'}`}><span className="truncate">{nome}</span></span>
          </li>
        )
      })}
    </ol>
  )
}
