export const campo = 'mt-1 block w-full rounded-lg border border-gray-200 px-3 py-2.5 text-[15px] text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand/40'

export function Bloco({ titulo, dica, children }) {
  return <section className="rounded-2xl border border-gray-200 bg-white p-4"><h2 className="font-bold text-gray-900">{titulo}</h2>
    {dica && <p className="text-xs text-gray-500">{dica}</p>}<div className="mt-3 space-y-4">{children}</div></section>
}

export function Texto({ rotulo, valor, onChange, max, dica, linhas, ...resto }) {
  const v = valor || '', Campo = linhas ? 'textarea' : 'input'
  return <label className="block text-sm font-semibold text-gray-700">{rotulo}
    <Campo value={v} onChange={e => onChange(e.target.value)} maxLength={max} rows={linhas} className={campo} {...resto}/>
    {(dica || (max && linhas)) && <span className="mt-1 flex gap-3 text-xs font-normal text-gray-500"><span className="flex-1">{dica}</span>{max && linhas && <span className="text-gray-400">{v.length}/{max}</span>}</span>}
  </label>
}

export function Chave({ rotulo, dica, ligada, onChange, disabled }) {
  return <button type="button" role="switch" aria-checked={ligada} disabled={disabled} onClick={() => onChange(!ligada)} className="flex min-h-[52px] w-full items-center gap-3 py-2 text-left disabled:opacity-60">
    <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-gray-900">{rotulo}</span>{dica && <span className="block text-xs text-gray-500">{dica}</span>}</span>
    <span aria-hidden="true" className={'relative h-7 w-12 shrink-0 rounded-full transition-colors ' + (ligada ? 'bg-emerald-600' : 'bg-gray-300')}><span className={'absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-[left] ' + (ligada ? 'left-6' : 'left-1')}/></span>
  </button>
}
