import { AtSign, Eye, Loader2, Lock } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Secao } from '../pdv/comum'

// Primeira montagem da loja: uma etapa por vez, na ordem. A próxima só abre com
// a anterior pronta e salva, e ligar a loja é a última. Etapa pronta pode ser
// reaberta pelo lápis. As ferramentas são as mesmas da loja já montada.
export default function MontarLoja({ etapas, atual, onAbrir, onContinuar, salvando, endereco, slug, onPrevia, onLigar, ligando }) {
  const prontas = etapas.filter(e => e.feita).length
  const falta = etapas.findIndex(e => !e.feita) // -1 = tudo pronto
  const final = etapas.length + 1
  return <>
    <section className="rounded-3xl bg-[#121214] p-5 text-white" aria-label="Montagem da loja">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1"><p className="text-[17px] font-bold leading-tight">{falta < 0 ? 'Sua loja está pronta' : 'Monte a sua loja'}</p>
          <p className="mt-0.5 text-[13px] text-white/60">{prontas} de {etapas.length} etapas prontas</p></div>
        {onPrevia && <button type="button" onClick={onPrevia} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-white/10 px-4 text-[13px] font-bold"><Eye size={16} aria-hidden="true"/>Prévia</button>}
      </div>
      <div className="mt-4 flex gap-1.5" aria-hidden="true">{etapas.map(e => <span key={e.titulo} className={'h-1.5 flex-1 rounded-full ' + (e.feita ? 'bg-emerald-400' : 'bg-white/15')}/>)}</div>
    </section>

    <div className="space-y-3">
      {etapas.map((e, i) => <Secao key={e.titulo} n={i + 1} titulo={e.titulo} resumo={e.resumo} aberta={atual === i + 1} feita={e.feita} liberada={e.feita || atual === i + 1}
        onAbrir={() => onAbrir(i + 1)} onProximo={() => onContinuar(i + 1)} podeAvancar={e.ok && !salvando} falta={salvando ? null : e.falta} textoAvancar={salvando ? 'Salvando…' : 'Salvar e continuar'}>{e.conteudo}</Secao>)}

      {falta < 0 && atual === final ? <section className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm" aria-label="Ligar a loja">
        <h2 className="text-[15px] font-bold text-gray-900">Ligar a loja</h2>
        {slug ? <>
          <p className="mt-1 text-sm text-gray-600">Confira o endereço. Ele começa a funcionar quando você ligar.</p>
          <div className="mt-3 rounded-xl bg-gray-50 p-3"><p className="break-all text-sm text-gray-500">{endereco}<strong className="text-gray-900">{slug}</strong></p>
            <Link to="/perfil" className="mt-2 inline-flex h-8 items-center gap-1 text-[13px] font-bold text-brand"><AtSign size={14} aria-hidden="true"/>Trocar o @</Link></div>
          <button type="button" onClick={onLigar} disabled={ligando} className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand font-bold text-white disabled:opacity-60">{ligando && <Loader2 size={16} className="animate-spin"/>}Ligar loja</button>
        </> : <p className="mt-1 text-sm text-gray-600">Falta o endereço. <Link to="/perfil" className="font-bold text-brand">Escolha o seu @ no Perfil</Link>.</p>}
      </section>
        : <div aria-disabled="true" className="flex items-center gap-2.5 rounded-2xl border border-gray-100 bg-gray-50/70 p-4">
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-gray-200 text-gray-500"><Lock size={12} aria-hidden="true"/></span>
          <span className="min-w-0 flex-1 text-[15px] font-bold text-gray-400">Ligar a loja</span></div>}
    </div>
  </>
}
