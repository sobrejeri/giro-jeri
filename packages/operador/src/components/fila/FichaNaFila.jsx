import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, Plus } from 'lucide-react'
import { categoriaDe, categorias as categoriasDe, mesmaCategoria } from '../../../../api/src/lib/filaCooperativa.js'
import { campo } from '../pdv/comum'
import { TIPOS_PIX } from '../ConfirmarExecutor'

// Cadastro de quem está na fila da cooperativa: categoria, o que a pessoa executa e o Pix.

/** O começo do formulário. `coop` = { papel, frota, categorias }. */
export function fichaInicial(v, coop) {
  if (!coop) return {}
  const c = v || coop.papel !== 'outro' ? categoriaDe(v, coop) : null
  return { categoria: c?.nome || '', com_veiculo: c ? c.com_veiculo : false, propria: false, nova: '', nova_com_veiculo: false,
    veiculos: Object.fromEntries((v?.veiculos || []).map((x) => [x.id, x.texto || ''])), pix_key: v?.pix_key || '', pix_key_type: v?.pix_key_type || '' }
}
const escolhida = (f) => (f.propria ? { nome: f.nova.trim(), com_veiculo: f.nova_com_veiculo } : { nome: f.categoria, com_veiculo: f.com_veiculo })
/** O que ainda falta, ou null. */
export function faltaNaFicha(f) {
  const c = escolhida(f)
  return c.nome.length < 3 ? 'a categoria' : !Object.keys(f.veiculos).length ? 'escolher o que a pessoa faz' : f.pix_key.trim() && !f.pix_key_type ? 'o tipo da chave Pix' : null
}
export function corpoDaFicha(f) {
  const c = escolhida(f)
  return { categoria: c.nome, com_veiculo: c.com_veiculo, veiculos: Object.entries(f.veiculos).map(([id, texto]) => ({ id, texto: texto.trim() })),
    pix_key: f.pix_key.trim() || null, pix_key_type: f.pix_key.trim() ? f.pix_key_type : null }
}

const legenda = 'mb-1.5 text-[13px] font-semibold text-gray-600'
const Chip = ({ on, onClick, children }) => <button type="button" role="radio" aria-checked={on} onClick={onClick} className={'inline-flex min-h-10 max-w-full items-center gap-1.5 rounded-full border px-4 py-1.5 text-sm font-semibold ' + (on ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 bg-white text-gray-700')}>{children}</button>
const Caixinha = ({ on }) => <span aria-hidden="true" className={'grid h-6 w-6 shrink-0 place-items-center rounded-md border-2 peer-focus-visible:ring-2 peer-focus-visible:ring-brand peer-focus-visible:ring-offset-2 ' + (on ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300')}>{on && <Check size={15} strokeWidth={3}/>}</span>

export default function FichaNaFila({ f, setF, coop }) {
  const [abrirNova, setAbrirNova] = useState(false), dirige = escolhida(f).com_veiculo
  const lista = coop.categorias?.length ? coop.categorias : categoriasDe([])
  const opcoes = f.categoria && !lista.some((c) => mesmaCategoria(c.nome, f.categoria)) ? [...lista, { nome: f.categoria, com_veiculo: f.com_veiculo }] : lista
  const mudar = (x) => setF((a) => ({ ...a, ...x })), propria = f.propria || abrirNova
  // Escreveu uma que já existe: fica com a que existe.
  const escrever = (nova) => { const igual = opcoes.find((c) => mesmaCategoria(c.nome, nova)); mudar({ nova, ...(igual ? { nova_com_veiculo: igual.com_veiculo } : {}) }) }
  const marcar = (id) => setF((a) => { const v = { ...a.veiculos }; if (id in v) delete v[id]; else v[id] = ''; return { ...a, veiculos: v } })
  const grupos = [['Veículos', coop.frota.filter((v) => !v.opcional)], ['Serviços opcionais', coop.frota.filter((v) => v.opcional)]].filter(([, l]) => l.length)
  if (!dirige) grupos.reverse()
  return <>
    <fieldset><legend className={legenda}>Categoria</legend>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Categoria">
        {opcoes.map((c) => <Chip key={c.nome} on={!propria && mesmaCategoria(c.nome, f.categoria)} onClick={() => { setAbrirNova(false); mudar({ propria: false, categoria: c.nome, com_veiculo: c.com_veiculo }) }}>{c.nome}</Chip>)}
        <Chip on={propria} onClick={() => { setAbrirNova(true); mudar({ propria: true }) }}><Plus size={16} aria-hidden="true"/>Acrescentar</Chip>
      </div>
      {propria && <div className="mt-2.5 rounded-xl border border-gray-200 p-3">
        <label className="block text-[13px] font-semibold text-gray-600">Nome da categoria<input autoFocus value={f.nova} onChange={(e) => escrever(e.target.value)} maxLength={40} placeholder="Ex.: Fotógrafo, Condutor, Piloto" autoComplete="off" className={campo}/></label>
        <label className="mt-3 flex cursor-pointer items-center gap-3 text-sm text-gray-800"><input type="checkbox" checked={f.nova_com_veiculo} onChange={(e) => mudar({ nova_com_veiculo: e.target.checked })} className="peer sr-only"/><Caixinha on={f.nova_com_veiculo}/><span>Usa veículo próprio<span className="block text-[12px] text-gray-500">O despacho pede a placa</span></span></label>
      </div>}
      <p className="mt-1.5 text-[12px] text-gray-500">{dirige ? 'O despacho sai com os dados da pessoa e do veículo.' : 'O despacho sai com os dados da pessoa, sem pedir placa.'}</p>
    </fieldset>
    <fieldset><legend className={legenda}>O que essa pessoa faz</legend>
      {!coop.frota.length && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950 ring-1 ring-amber-200">Primeiro ligue os veículos e serviços da cooperativa em <Link to="/servicos#veiculos" className="font-bold underline underline-offset-2">Serviços</Link>.</p>}
      {grupos.map(([titulo, itens]) => <div key={titulo} className="mt-2 first-of-type:mt-0">
        {grupos.length > 1 && <p className="mb-1.5 text-[13px] font-bold text-gray-900">{titulo}</p>}
        <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200">{itens.map((v) => { const on = v.id in f.veiculos
          return <li key={v.id} className="px-3 py-1">
            <label className="flex min-h-11 cursor-pointer items-center gap-3"><input type="checkbox" checked={on} onChange={() => marcar(v.id)} className="peer sr-only"/><Caixinha on={on}/><span className="min-w-0 flex-1 text-sm font-semibold text-gray-900">{v.nome}</span>{!v.opcional && v.lugares > 0 && <span className="shrink-0 text-[12px] text-gray-500">{v.lugares} {v.lugares === 1 ? 'lugar' : 'lugares'}</span>}</label>
            {on && dirige && !v.opcional && <input value={f.veiculos[v.id]} onChange={(e) => setF((a) => ({ ...a, veiculos: { ...a.veiculos, [v.id]: e.target.value } }))} maxLength={120} aria-label={`Placa e modelo: ${v.nome}`} placeholder="Placa e modelo (vai pronto no despacho)" className={campo + ' mb-2 !mt-0'}/>}
          </li> })}</ul>
      </div>)}
      <p className="mt-1.5 text-[12px] text-gray-500">Cada item marcado é uma fila. Quem entra agora começa no final dela.</p>
    </fieldset>
    <div className="grid grid-cols-[1fr_9rem] gap-3">
      <label className="block min-w-0 text-[13px] font-semibold text-gray-600">Chave Pix<input value={f.pix_key} onChange={(e) => mudar({ pix_key: e.target.value })} maxLength={200} autoComplete="off" placeholder="Para o repasse" className={campo}/></label>
      <label className="block min-w-0 text-[13px] font-semibold text-gray-600">Tipo<select value={f.pix_key_type} onChange={(e) => mudar({ pix_key_type: e.target.value })} className={campo}>{TIPOS_PIX.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></label>
    </div>
  </>
}
