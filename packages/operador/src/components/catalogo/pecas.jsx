import { Link } from 'react-router-dom'
import { Camera, Car, CheckCircle2, Clock, Loader2, Lock, PauseCircle, Pencil, Plus, Trash2, XCircle } from 'lucide-react'
import { reduzir } from '../loja/imagem'
import { campo, dinheiroDe, mascaraDinheiro } from '../pdv/comum'

export const reais = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: Number(v) % 1 ? 2 : 0 })
export const dataBR = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '')

export function Situacao({ item }) {
  const [rot, cls, Ic] = item.status === 'pending' ? ['Aguardando aprovação', 'bg-amber-50 text-amber-800', Clock]
    : item.status === 'rejected' ? ['Recusado', 'bg-red-50 text-red-700', XCircle]
    : item.is_active && item.meio_desligado ? ['Modalidade desligada', 'bg-amber-50 text-amber-800', PauseCircle]
    : item.is_active && item.sem_veiculo && !item.compartilhado ? ['Sem veículo no ar', 'bg-amber-50 text-amber-800', PauseCircle]
    : item.is_active ? ['No ar', 'bg-emerald-50 text-emerald-700', CheckCircle2] : ['Pausado', 'bg-gray-100 text-gray-600', PauseCircle]
  return <span className={'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ' + cls}><Ic size={12} aria-hidden="true"/>{rot}</span>
}

const icone = 'grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-gray-200 text-gray-600 disabled:opacity-40'
/** Linha da lista (ou cartão da fileira): foto, nome, detalhe, situação e ações. */
export function Item({ como: El = 'li', className = '', nome, detalhe, foto, Icone, etiqueta, aviso, ativo, onAtivo, onEditar, onApagar, ocupado }) {
  return <El className={'rounded-2xl border border-gray-200 bg-white p-3 ' + className}>
    <div className="flex gap-3">
      <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-gray-100 text-gray-400">{foto ? <img src={foto} alt="" className="h-full w-full object-cover"/> : Icone && <Icone size={22} aria-hidden="true"/>}</div>
      <div className="min-w-0 flex-1"><p className="line-clamp-2 text-[15px] font-bold leading-snug text-gray-900">{nome}</p>
        <p className="text-[13px] text-gray-500">{detalhe}</p>{etiqueta && <div className="mt-1">{etiqueta}</div>}</div>
    </div>
    {aviso && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-[12px] text-red-700">{aviso}</p>}
    <div className={'flex items-center gap-2 border-t border-gray-100 pt-3 ' + (El === 'li' ? 'mt-3' : 'mt-auto')}>
      {onAtivo ? <button type="button" role="switch" aria-checked={ativo} aria-label={nome + (ativo ? ': ligado' : ': desligado')} disabled={ocupado} onClick={() => onAtivo(!ativo)} className="mr-auto inline-flex h-10 items-center gap-2 text-[13px] font-semibold text-gray-700 disabled:opacity-60">
        <span aria-hidden="true" className={'relative h-6 w-11 rounded-full transition-colors ' + (ativo ? 'bg-emerald-600' : 'bg-gray-300')}><span className={'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-[left] ' + (ativo ? 'left-[22px]' : 'left-0.5')}/></span>{ativo ? 'Ligado' : 'Desligado'}</button> : <span className="mr-auto"/>}
      <button type="button" onClick={onEditar} aria-label={'Editar ' + nome} className={icone}><Pencil size={16}/></button>
      <button type="button" onClick={onApagar} disabled={ocupado} aria-label={'Apagar ' + nome} className={icone}><Trash2 size={16}/></button>
    </div>
  </El>
}

export function Vazio({ Icone, texto, botao, onClick }) {
  return <div className="rounded-2xl border border-dashed border-gray-300 bg-white px-6 py-10 text-center">
    <Icone size={30} className="mx-auto text-gray-300" aria-hidden="true"/><p className="mx-auto mt-3 max-w-xs text-sm text-gray-500">{texto}</p>
    <button type="button" onClick={onClick} className="mt-4 inline-flex h-11 items-center gap-1.5 rounded-xl bg-brand px-5 text-sm font-bold text-white"><Plus size={17} aria-hidden="true"/>{botao}</button></div>
}

export function Foto({ atual, onFoto, onErro, rotulo = 'Foto' }) {
  return <label className="relative flex h-36 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-dashed border-gray-300 bg-gray-50 text-sm font-semibold text-gray-600">
    {atual && <img src={atual} alt="" className="absolute inset-0 h-full w-full object-cover"/>}
    <span className="relative inline-flex items-center gap-2 rounded-lg bg-white/90 px-3 py-2 shadow-sm"><Camera size={16} aria-hidden="true"/>{atual ? 'Trocar foto' : rotulo}</span>
    <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { try { onFoto(await reduzir(f, 1400)) } catch (err) { onErro(err.message) } } }}/>
  </label>
}

/** Opção que liga e desliga um bloco do formulário. */
// Só no plano Completo: aparece, mas não liga. Já ligada, dá para desligar.
export const OpcaoCompleto = ({ titulo }) => <div className="flex items-start gap-3 rounded-xl border border-gray-200 bg-gray-50 p-3"><Lock size={18} className="mt-0.5 shrink-0 text-gray-400" aria-hidden="true"/>
  <div className="min-w-0 flex-1"><p className="text-[14px] font-bold text-gray-500">{titulo}</p><p className="text-[12px] text-gray-500">Disponível no plano Completo. <Link to="/plano" className="font-bold text-gray-900 underline">Ver planos</Link></p></div></div>
export function Opcao({ titulo, dica, marcada, onChange, children }) {
  return <div className={'rounded-xl border p-3 ' + (marcada ? 'border-gray-900' : 'border-gray-200')}>
    <label className="flex cursor-pointer items-start gap-3"><input type="checkbox" checked={marcada} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-gray-900"/>
      <span className="min-w-0 flex-1"><span className="block text-[14px] font-bold text-gray-900">{titulo}</span>{dica && <span className="block text-[12px] text-gray-500">{dica}</span>}</span></label>
    {marcada && children && <div className="mt-3">{children}</div>}</div>
}
export function Segmento({ rotulo, opcoes, valor, onChange }) {
  return <div role="radiogroup" aria-label={rotulo} className="grid gap-1 rounded-xl bg-gray-100 p-1" style={{ gridTemplateColumns: `repeat(${opcoes.length}, minmax(0, 1fr))` }}>
    {opcoes.map(([k, r]) => <button key={k} type="button" role="radio" aria-checked={valor === k} onClick={() => onChange(k)} className={'min-h-[42px] rounded-lg px-2 text-[13px] font-bold ' + (valor === k ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500')}>{r}</button>)}</div>
}

/** Preço de cada veículo: em branco = não oferece. precos = { id: 'R$ 0,00' } */
export function PrecosVeiculos({ veiculos, precos, onChange, nome }) {
  const linha = (v) => <li key={v.id} className="flex items-center gap-3 py-2">
    <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-gray-100 text-gray-300">{v.foto ? <img src={v.foto} alt="" className="h-full w-full object-cover"/> : v.opcional ? <Plus size={16} aria-hidden="true"/> : <Car size={17} aria-hidden="true"/>}</div>
    <div className="min-w-0 flex-1"><p className="line-clamp-2 break-words text-[14px] font-semibold leading-snug text-gray-900">{v.nome}</p>
      {!v.opcional && <p className="text-[12px] text-gray-500">{v.lugares} {v.lugares === 1 ? 'lugar' : 'lugares'}</p>}
      {v.pendente && <p className="text-[12px] font-semibold leading-snug text-amber-700">Aguardando aprovação</p>}</div>
    <input aria-label={'Preço: ' + v.nome} value={precos[v.id] || ''} onChange={(e) => onChange({ ...precos, [v.id]: mascaraDinheiro(e.target.value) })} inputMode="numeric" placeholder="Não uso" className={campo + ' !mt-0 !w-[112px] shrink-0 !px-2.5 text-right'}/></li>
  // Os da própria agência primeiro: numa lista longa, ficavam lá no fim.
  const meus = veiculos.filter((v) => !v.opcional && v.meu), outros = veiculos.filter((v) => !v.opcional && !v.meu), extras = veiculos.filter((v) => v.opcional)
  const bloco = (titulo, lista, topo) => lista.length > 0 && <>{titulo && <p className={'text-[12px] font-bold uppercase tracking-wide text-gray-400' + (topo ? '' : ' mt-3')}>{titulo}</p>}<ul className="divide-y divide-gray-100">{lista.map(linha)}</ul></>
  return <div>
    {bloco('Seus veículos', meus, true)}{bloco(meus.length ? 'Veículos da Turiva' : null, outros)}
    {!meus.length && !outros.length && <p className="rounded-lg bg-gray-50 p-3 text-[13px] text-gray-500">Nenhum veículo disponível para {nome}. Cadastre um na aba Veículos.</p>}
    {bloco('Serviços opcionais', extras)}
    <p className="mt-2 text-[12px] text-gray-500">Em branco, o cliente não vê a opção.</p></div>
}
export const precosIniciais = (lista) => Object.fromEntries((lista || []).map((v) => [v.id, dinheiroDe(v.preco)]))

export function Rodape({ erro, salvando, texto = 'Salvar', pronto = true, onClick }) {
  return <div className="sticky -bottom-5 -mx-5 mt-4 border-t border-gray-100 bg-white px-5 pb-5 pt-3">
    {erro && <p role="alert" className="mb-2 text-sm font-semibold text-red-600">{erro}</p>}
    {pronto ? <button type="button" onClick={onClick} disabled={salvando} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand font-bold text-white disabled:opacity-60">{salvando && <Loader2 size={16} className="animate-spin"/>}{texto}</button>
      : <p className="rounded-xl bg-gray-100 py-3 text-center text-[13px] font-semibold text-gray-500">Preencha as etapas para concluir</p>}</div>
}
