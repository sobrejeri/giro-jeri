import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Camera, Loader2, Plus, Trash2, X } from 'lucide-react'
import { CNHS, DIAS_SEMANA, TIPOS_ALUGUEL } from '../../../../api/src/lib/aluguel.js'
import { api } from '../../lib/api'
import { mascaraDinheiro, valorDaMascara } from '../../lib/dinheiro'
import MunicipiosSelector from '../MunicipiosSelector'
import Button from '../ui/Button'
import Input, { Select, Textarea } from '../ui/Input'
import Modal from '../ui/Modal'

const MAX_FOTOS = 6
const digitos = (max) => (e) => e.target.value.replace(/\D/g, '').slice(0, max)
const preco = (v) => (valorDaMascara(v) > 0 ? valorDaMascara(v) : null)
const doBanco = (n) => (Number(n) > 0 ? mascaraDinheiro(Math.round(Number(n) * 100)) : '')
const Dinheiro = ({ valor, onChange, ...p }) => <Input value={valor} onChange={(e) => onChange(mascaraDinheiro(e.target.value))} inputMode="numeric" placeholder="R$ 0,00" className="!h-11" {...p}/>
const alternativa = (on) => 'min-h-11 rounded-lg border px-2 text-sm font-semibold ' + (on ? 'border-brand bg-brand/15 text-gray-100' : 'border-gray-700 text-gray-400')

function reduzir(file, max = 1280) {
  return new Promise((ok, erro) => {
    const url = URL.createObjectURL(file), img = new Image()
    img.onerror = () => { URL.revokeObjectURL(url); erro(new Error('Não consegui abrir esta foto. Use JPG, PNG ou WebP.')) }
    img.onload = () => { const k = Math.min(1, max / img.width), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', 0.84)) }
    img.src = url
  })
}

function Fotos({ fotos, onChange, onErro }) {
  return <div><p className="text-sm font-medium text-gray-300">Fotos ({fotos.length} de {MAX_FOTOS})</p>
    <ul className="mt-1.5 grid grid-cols-3 gap-2 sm:grid-cols-4">{fotos.map((f, i) => <li key={f.slice(-40) + i} className="relative aspect-[4/3] overflow-hidden rounded-lg bg-gray-900"><img src={f} alt={`Foto ${i + 1}`} className="h-full w-full object-cover"/>
      <button type="button" onClick={() => onChange(fotos.filter((_, n) => n !== i))} aria-label={`Tirar foto ${i + 1}`} className="absolute right-1 top-1 grid h-9 w-9 place-items-center rounded-full bg-black/70 text-white"><X size={16}/></button>
      {i === 0 ? <span className="absolute bottom-1 left-1 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-bold text-white">Capa</span>
        : <button type="button" onClick={() => onChange([f, ...fotos.filter((_, n) => n !== i)])} className="absolute bottom-1 left-1 min-h-7 rounded-md bg-black/70 px-1.5 text-[11px] font-bold text-white">Usar de capa</button>}</li>)}
      {fotos.length < MAX_FOTOS && <li><label className="flex aspect-[4/3] cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-gray-600 bg-gray-900 text-sm font-semibold text-gray-300 focus-within:ring-2 focus-within:ring-brand/40"><Camera size={18} aria-hidden="true"/>Adicionar
        <input type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={async (e) => { const fs = [...e.target.files].slice(0, MAX_FOTOS - fotos.length); e.target.value = ''; try { const novas = []; for (const f of fs) novas.push(await reduzir(f)); onChange([...fotos, ...novas]) } catch (err) { onErro(err.message) } }}/></label></li>}
    </ul></div>
}

const Bloco = ({ titulo, children }) => <fieldset className="space-y-3 border-t border-gray-700 pt-4 first:border-0 first:pt-0"><legend className="float-left mb-3 w-full text-base font-bold text-gray-100">{titulo}</legend><div className="clear-both space-y-3">{children}</div></fieldset>
function Cobranca({ titulo, dica, marcada, onChange, children }) {
  return <div className={'rounded-lg border p-3 ' + (marcada ? 'border-gray-500' : 'border-gray-700')}><label className="flex min-h-8 cursor-pointer items-center gap-3"><input type="checkbox" checked={marcada} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 shrink-0 accent-brand"/><span className="text-sm font-bold text-gray-100">{titulo}{dica && <span className="block text-xs font-normal text-gray-400">{dica}</span>}</span></label>
    {marcada && <div className="mt-3 space-y-3">{children}</div>}</div>
}
const Tirar = ({ onClick, rotulo }) => <button type="button" onClick={onClick} aria-label={rotulo} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-red-400 hover:bg-red-900/20"><Trash2 size={17}/></button>

/** Modelo do catálogo de aluguel: o que o cliente vê, quanto custa e as condições. Vale para todas as agências. */
export default function FormModelo({ item = {}, onClose, onSalvo }) {
  const novo = !item.id, [erro, setErro] = useState(null)
  const [f, setF] = useState({ nome: item.nome || '', tipo: item.tipo || 'buggy', descricao: item.descricao || '', regras: item.regras || '', lugares: item.lugares ?? 4, cambio: item.cambio || 'manual', cnh: item.cnh || 'B', idade_min: item.idade_min ?? 21,
    porHora: item.preco_hora > 0, preco_hora: doBanco(item.preco_hora), min_horas: item.min_horas ?? 1, porDia: novo || item.preco_dia > 0, preco_dia: doBanco(item.preco_dia),
    faixas: (item.faixas || []).map((x) => ({ dias: x.dias, preco: doBanco(x.preco) })), especiais: (item.especiais || []).map((x) => ({ ...x, datas: !!(x.de || x.ate), preco_hora: doBanco(x.preco_hora), preco_dia: doBanco(x.preco_dia) })),
    caucao: doBanco(item.caucao), km_dia: item.km_dia ?? '', fotos: item.fotos || [], regioes: item.regioes || [] })
  const set = (k, v) => { setErro(null); setF((x) => ({ ...x, [k]: v })) }
  const troca = (k, i, m) => set(k, f[k].map((x, n) => (n === i ? { ...x, ...m } : x))), tira = (k, i) => set(k, f[k].filter((_, n) => n !== i))
  const semCarro = f.tipo === 'bicicleta'
  const falta = f.nome.trim().length < 2 ? 'Escreva o nome do veículo.' : !(f.lugares > 0) ? 'Informe quantos lugares tem.' : !f.porHora && !f.porDia ? 'Marque se cobra por hora, por diária ou os dois.' : f.porHora && !preco(f.preco_hora) ? 'Informe o valor da hora.' : f.porDia && !preco(f.preco_dia) ? 'Informe o valor da diária.'
    : f.porDia && f.faixas.some((x) => !(x.dias >= 2) || !preco(x.preco)) ? 'Complete os dias e o valor de cada desconto.' : f.especiais.some((x) => x.nome.trim().length < 2 || !(x.datas ? x.de || x.ate : x.dias_semana?.length) || !((f.porDia && preco(x.preco_dia)) || (f.porHora && preco(x.preco_hora)))) ? 'Complete o valor especial: nome, dias e valor.'
    : !(f.idade_min >= 16 && f.idade_min <= 80) ? 'A idade mínima vai de 16 a 80 anos.' : null
  const m = useMutation({ onSuccess: onSalvo, onError: (e) => setErro(e.message || 'Não foi possível salvar.'),
    mutationFn: () => api.aluguelSalvarModelo(item.id, { nome: f.nome.trim(), tipo: f.tipo, descricao: f.descricao.trim() || null, regras: f.regras.trim() || null, lugares: Number(f.lugares), cambio: semCarro ? null : f.cambio, cnh: f.cnh, idade_min: Number(f.idade_min),
      preco_hora: f.porHora ? preco(f.preco_hora) : null, min_horas: Number(f.min_horas) || 1, preco_dia: f.porDia ? preco(f.preco_dia) : null, faixas: f.porDia ? f.faixas.map((x) => ({ dias: Number(x.dias), preco: preco(x.preco) })) : [],
      especiais: f.especiais.map((x) => ({ nome: x.nome.trim(), de: x.datas ? x.de || null : null, ate: x.datas ? x.ate || null : null, dias_semana: x.datas ? [] : x.dias_semana || [], preco_hora: f.porHora ? preco(x.preco_hora) : null, preco_dia: f.porDia ? preco(x.preco_dia) : null })),
      caucao: preco(f.caucao) || 0, km_dia: Number(f.km_dia) || null, fotos: f.fotos, regioes: f.regioes }) })
  const mudaTipo = (tipo) => { setErro(null); setF((x) => ({ ...x, tipo, cnh: tipo === 'bicicleta' ? 'nenhuma' : tipo === 'moto' ? 'A' : x.cnh === 'nenhuma' || x.tipo === 'moto' ? 'B' : x.cnh })) }
  return <Modal open onClose={onClose} size="lg" title={novo ? 'Novo veículo para alugar' : 'Editar veículo'}>
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (falta) return setErro(falta); m.mutate() }}>
      <Bloco titulo="O veículo">
        <Fotos fotos={f.fotos} onChange={(v) => set('fotos', v)} onErro={setErro}/>
        <Input label="Nome *" value={f.nome} onChange={(e) => set('nome', e.target.value)} maxLength={80} placeholder="Ex.: Buggy 4 lugares" className="!h-11"/>
        <div className="grid grid-cols-2 gap-3">
          <Select label="Tipo *" value={f.tipo} onChange={(e) => mudaTipo(e.target.value)} className="!h-11">{Object.entries(TIPOS_ALUGUEL).map(([k, r]) => <option key={k} value={k}>{r}</option>)}</Select>
          <Input label="Lugares *" value={f.lugares} onChange={(e) => set('lugares', digitos(2)(e))} inputMode="numeric" className="!h-11"/>
        </div>
        {!semCarro && <div role="radiogroup" aria-label="Câmbio" className="grid grid-cols-2 gap-2">{[['manual', 'Câmbio manual'], ['automatico', 'Automático']].map(([k, r]) => <button key={k} type="button" role="radio" aria-checked={f.cambio === k} onClick={() => set('cambio', k)} className={alternativa(f.cambio === k)}>{r}</button>)}</div>}
        <Textarea label="Descrição (opcional)" value={f.descricao} onChange={(e) => set('descricao', e.target.value)} rows={2} maxLength={1500} placeholder="Ex.: com capota e som, ideal para as lagoas"/>
        <MunicipiosSelector label="Cidades onde aparece" help="Sem marcar nenhuma, aparece em todas as cidades com agência que tem este veículo." value={f.regioes} onChange={(v) => set('regioes', v)}/>
      </Bloco>

      <Bloco titulo="Valores (iguais em todas as agências)">
        <Cobranca titulo="Por diária" dica="Vale 24 horas: retirou às 9h, devolve às 9h." marcada={f.porDia} onChange={(v) => set('porDia', v)}>
          <Dinheiro label="Valor da diária *" valor={f.preco_dia} onChange={(v) => set('preco_dia', v)}/>
          {f.faixas.map((x, i) => <div key={i} className="flex items-end gap-2"><div className="min-w-0 flex-1"><Input label="A partir de (dias)" value={x.dias} onChange={(e) => troca('faixas', i, { dias: digitos(2)(e) })} inputMode="numeric" className="!h-11"/></div><div className="min-w-0 flex-1"><Dinheiro label="Diária sai por" valor={x.preco} onChange={(v) => troca('faixas', i, { preco: v })}/></div><Tirar onClick={() => tira('faixas', i)} rotulo="Tirar desconto"/></div>)}
          {f.faixas.length < 6 && <button type="button" onClick={() => set('faixas', [...f.faixas, { dias: f.faixas.length ? Number(f.faixas.at(-1).dias) + 4 : 3, preco: '' }])} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-brand"><Plus size={16}/>Valor menor para mais dias</button>}
        </Cobranca>
        <Cobranca titulo="Por hora" marcada={f.porHora} onChange={(v) => set('porHora', v)}><div className="grid grid-cols-2 gap-3">
          <Dinheiro label="Valor da hora *" valor={f.preco_hora} onChange={(v) => set('preco_hora', v)}/>
          <Select label="Mínimo de horas" value={f.min_horas} onChange={(e) => set('min_horas', e.target.value)} className="!h-11">{Array.from({ length: 12 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n === 1 ? '1 hora' : `${n} horas`}</option>)}</Select></div></Cobranca>
        {f.especiais.map((x, i) => <div key={i} role="group" aria-label={`Valor especial ${i + 1}`} className="space-y-3 rounded-lg border border-gray-700 p-3">
          <div className="flex items-end gap-2"><div className="min-w-0 flex-1"><Input label="Valor especial" value={x.nome} onChange={(e) => troca('especiais', i, { nome: e.target.value })} maxLength={40} placeholder="Ex.: Fim de semana, Réveillon" className="!h-11"/></div><Tirar onClick={() => tira('especiais', i)} rotulo="Tirar valor especial"/></div>
          <div role="radiogroup" aria-label="Quando vale" className="grid grid-cols-2 gap-2">{[[false, 'Dias da semana'], [true, 'Datas']].map(([k, r]) => <button key={r} type="button" role="radio" aria-checked={x.datas === k} onClick={() => troca('especiais', i, { datas: k })} className={alternativa(x.datas === k)}>{r}</button>)}</div>
          {x.datas ? <div className="grid grid-cols-2 gap-3"><Input label="De" type="date" value={x.de || ''} onChange={(e) => troca('especiais', i, { de: e.target.value })} className="!h-11 [color-scheme:dark]"/><Input label="Até" type="date" value={x.ate || ''} min={x.de || undefined} onChange={(e) => troca('especiais', i, { ate: e.target.value })} className="!h-11 [color-scheme:dark]"/></div>
            : <div className="grid grid-cols-7 gap-1" role="group" aria-label="Dias da semana">{DIAS_SEMANA.map((d, n) => { const on = (x.dias_semana || []).includes(n); return <button key={d} type="button" aria-pressed={on} onClick={() => troca('especiais', i, { dias_semana: on ? x.dias_semana.filter((k) => k !== n) : [...(x.dias_semana || []), n].sort() })} className={alternativa(on) + ' !px-0 !text-[13px]'}>{d}</button> })}</div>}
          <div className="grid grid-cols-2 gap-3">{f.porDia && <Dinheiro label="Valor da diária" valor={x.preco_dia} onChange={(v) => troca('especiais', i, { preco_dia: v })}/>}{f.porHora && <Dinheiro label="Valor da hora" valor={x.preco_hora} onChange={(v) => troca('especiais', i, { preco_hora: v })}/>}</div>
        </div>)}
        {f.especiais.length < 20 && <button type="button" onClick={() => set('especiais', [...f.especiais, { nome: '', datas: false, dias_semana: [], de: '', ate: '', preco_hora: '', preco_dia: '' }])} className="flex h-11 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-gray-600 text-sm font-bold text-gray-200"><Plus size={16}/>Valor diferente em certos dias</button>}
      </Bloco>

      <Bloco titulo="Condições">
        <div className="grid grid-cols-2 gap-3">
          <Select label="CNH de quem dirige" value={f.cnh} onChange={(e) => set('cnh', e.target.value)} className="!h-11">{Object.entries(CNHS).map(([k, r]) => <option key={k} value={k}>{r}</option>)}</Select>
          <Input label="Idade mínima" value={f.idade_min} onChange={(e) => set('idade_min', digitos(2)(e))} inputMode="numeric" className="!h-11"/>
          <Dinheiro label="Caução (opcional)" valor={f.caucao} onChange={(v) => set('caucao', v)}/>
          <Input label="Km por diária" value={f.km_dia} onChange={(e) => set('km_dia', digitos(4)(e))} inputMode="numeric" placeholder="Livre" className="!h-11"/>
        </div>
        <p className="text-xs text-gray-400">A caução é paga direto à agência, na entrega. Pela plataforma o cliente paga só o sinal.</p>
        <Textarea label="Regras de uso (opcional)" value={f.regras} onChange={(e) => set('regras', e.target.value)} rows={3} maxLength={1500} placeholder={'Ex.: não entrar no mar nem em lagoas\nDevolver com o mesmo combustível'}/>
      </Bloco>
      <div className="sticky -bottom-6 -mx-6 -mb-6 border-t border-gray-700 bg-gray-800 px-6 py-4">
        {erro && <p role="alert" className="mb-2 text-sm font-semibold text-red-400">{erro}</p>}
        <Button type="submit" size="lg" className="!h-12 w-full" disabled={m.isPending}>{m.isPending && <Loader2 size={16} className="animate-spin"/>}{novo ? 'Colocar no catálogo' : 'Salvar'}</Button>
      </div>
    </form>
  </Modal>
}
