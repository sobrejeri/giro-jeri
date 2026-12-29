import { Eye, EyeOff } from 'lucide-react'

// O estado mostrado é o que está salvo. A ação é explícita, inclusive no celular.
// Nenhum clique neste componente exclui o cadastro.
export default function StatusCatalogo({ ativo, nome, onChange, disabled = false }) {
  const acao = ativo ? 'Desativar' : 'Ativar'
  return (
    <button type="button" aria-label={`${acao} ${nome}`} aria-pressed={ativo}
      title={`${acao} ${nome}`} disabled={disabled}
      onClick={() => onChange(!ativo)}
      className={`shrink-0 inline-flex min-w-[70px] min-h-[42px] flex-col items-center justify-center gap-0.5 whitespace-nowrap rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50 ${ativo
        ? 'bg-emerald-900/25 text-emerald-300 border-emerald-800/60 hover:bg-gray-700 hover:border-gray-500'
        : 'bg-gray-700 text-gray-200 border-gray-600 hover:bg-emerald-900/30 hover:border-emerald-700'}`}>
      <span className="inline-flex items-center gap-1">{ativo ? <Eye size={12} aria-hidden="true" /> : <EyeOff size={12} aria-hidden="true" />}{ativo ? 'Ativo' : 'Inativo'}</span>
      <span className="text-[10px] underline underline-offset-2">{acao}</span>
    </button>
  )
}
