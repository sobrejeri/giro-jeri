import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Camera, Loader2, Pencil, Trash2, X, Clock, CheckCircle2, XCircle } from 'lucide-react'
import { api } from '../lib/api'
import { duracao } from '../lib/duracao'
import { mascaraDinheiro, dinheiroDe, paraNumero } from './pdv/comum'

// Meus serviços: a agência cadastra serviços exclusivos dela. Cada um passa
// pela aprovação do admin; aprovado, aparece no app da Turiva para todos e na
// lojinha, e os pedidos de cotação dele vão só para esta agência.
const SITUACAO = {
  pending:  { rot: 'Aguardando aprovação', cls: 'bg-amber-50 text-amber-800', Ic: Clock },
  approved: { rot: 'No ar', cls: 'bg-emerald-50 text-emerald-700', Ic: CheckCircle2 },
  rejected: { rot: 'Recusado', cls: 'bg-red-50 text-red-700', Ic: XCircle },
}
const brl = v => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })

function reduzir(file, largura = 1400) {
  return new Promise((ok, erro) => {
    const img = new Image(); const url = URL.createObjectURL(file)
    img.onload = () => {
      const k = Math.min(1, largura / img.width); const c = document.createElement('canvas')
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', 0.85))
    }
    img.onerror = () => { URL.revokeObjectURL(url); erro(new Error('Não foi possível ler a imagem.')) }
    img.src = url
  })
}

export default function MeusServicos() {
  const qc = useQueryClient()
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['meus-servicos'], queryFn: () => api.getMyServices() })
  const [editando, setEditando] = useState(null) // null | {} (novo) | servico
  const arquivar = useMutation({ mutationFn: id => api.deleteMyService(id), onSuccess: () => qc.invalidateQueries({ queryKey: ['meus-servicos'] }), onError: e => window.alert(e.message || 'Não foi possível arquivar.') })
  if (data?.available === false) return null
  const lista = data?.services || []

  return <section className="min-w-0 rounded-2xl border border-gray-200 bg-white p-4 lg:col-start-1" aria-labelledby="meus-servicos">
    <div className="flex items-start gap-3">
      <div className="flex-1"><h2 id="meus-servicos" className="font-bold text-gray-900">Meus serviços</h2>
        <p className="text-xs text-gray-500">Serviços exclusivos da sua agência. Depois da aprovação da Turiva, aparecem no site oficial e na sua loja. Os pedidos chegam primeiro para você.</p></div>
      <button type="button" onClick={() => setEditando({})} className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg bg-brand px-3 text-[13px] font-bold text-white"><Plus size={15} aria-hidden="true"/>Cadastrar</button>
    </div>
    {isLoading ? <p className="mt-3 text-sm text-gray-500">Carregando…</p>
    : isError ? <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">Não foi possível carregar seus serviços. <button type="button" onClick={() => refetch()} className="font-bold underline">Tentar de novo</button></p>
    : lista.length ? <ul className="mt-3 divide-y divide-gray-100">{lista.map(s => { const st = SITUACAO[s.status] || SITUACAO.pending; return <li key={s.id} className="flex gap-3 py-3">
      <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-gray-100">{s.cover_image_url && <img src={s.cover_image_url} alt="" className="h-full w-full object-cover"/>}</div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-gray-900">{s.name}</p>
        <p className="text-xs text-gray-500">{s.price_from ? 'a partir de ' + brl(s.price_from) : 'Sob cotação'}{duracao(s.duration_hours) ? ' · ' + duracao(s.duration_hours) : ''}</p>
        <span className={'mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ' + st.cls}><st.Ic size={12} aria-hidden="true"/>{st.rot}</span>
        {s.status === 'rejected' && s.approval_note && <p className="mt-1 text-xs text-red-700">Motivo: {s.approval_note}</p>}
      </div>
      <div className="flex shrink-0 gap-1">
        <button type="button" onClick={() => setEditando(s)} aria-label={'Editar ' + s.name} className="grid h-9 w-9 place-items-center rounded-lg border border-gray-200 text-gray-600"><Pencil size={15}/></button>
        <button type="button" onClick={() => { if (window.confirm('Tirar "' + s.name + '" do ar e arquivar?')) arquivar.mutate(s.id) }} aria-label={'Arquivar ' + s.name} className="grid h-9 w-9 place-items-center rounded-lg border border-gray-200 text-gray-500 hover:text-red-600"><Trash2 size={15}/></button>
      </div>
    </li> })}</ul> : <p className="mt-3 rounded-lg bg-gray-50 p-3 text-sm text-gray-500">Você ainda não cadastrou serviços próprios.</p>}
    {editando && <FormServico servico={editando} onClose={() => setEditando(null)} onSaved={() => { setEditando(null); qc.invalidateQueries({ queryKey: ['meus-servicos'] }) }}/>}
  </section>
}

function FormServico({ servico, onClose, onSaved }) {
  const novo = !servico.id
  const [f, setF] = useState({ name: servico.name || '', short_description: servico.short_description || '', full_description: servico.full_description || '',
    duration_hours: servico.duration_hours ?? '', price_from: dinheiroDe(servico.price_from) })
  const [foto, setFoto] = useState(null)
  const [erro, setErro] = useState(null)
  const salvar = useMutation({
    mutationFn: body => novo ? api.createMyService(body) : api.updateMyService(servico.id, body),
    onSuccess: onSaved, onError: e => setErro(e.message || 'Não foi possível salvar.'),
  })
  const campo = 'mt-1 block w-full rounded-lg border border-gray-200 px-3 py-2.5 text-[15px] text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand/40'
  const set = (k, v) => { setErro(null); setF(x => ({ ...x, [k]: v })) }
  function enviar(e) {
    e.preventDefault()
    const num = v => v === '' || v == null ? null : Number(String(v).replace(',', '.'))
    salvar.mutate({ name: f.name, short_description: f.short_description, full_description: f.full_description,
      duration_hours: num(f.duration_hours), price_from: f.price_from ? paraNumero(f.price_from) : null, ...(foto ? { photo_data: foto } : {}) })
  }
  const imagem = foto || servico.cover_image_url
  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="titulo-servico">
    <form onSubmit={enviar} className="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 sm:max-w-lg sm:rounded-2xl">
      <div className="mb-4 flex items-center"><h2 id="titulo-servico" className="flex-1 text-lg font-bold text-gray-900">{novo ? 'Cadastrar serviço' : 'Editar serviço'}</h2>
        <button type="button" onClick={onClose} aria-label="Fechar" className="grid h-9 w-9 place-items-center rounded-full hover:bg-gray-100"><X size={18}/></button></div>
      <label className="relative flex h-40 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-dashed border-gray-300 bg-gray-50 text-sm font-semibold text-gray-600">
        {imagem && <img src={imagem} alt="" className="absolute inset-0 h-full w-full object-cover"/>}
        <span className="relative inline-flex items-center gap-2 rounded-lg bg-white/90 px-3 py-2 shadow-sm"><Camera size={16} aria-hidden="true"/>{imagem ? 'Trocar foto' : 'Foto do serviço'}</span>
        <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={async e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) { try { setFoto(await reduzir(file)) } catch (err) { setErro(err.message) } } }}/>
      </label>
      <label className="mt-4 block text-sm font-semibold text-gray-700">Nome do serviço *<input value={f.name} onChange={e => set('name', e.target.value)} maxLength={120} required placeholder="Ex.: Passeio de quadriciclo nas dunas" className={campo}/></label>
      <label className="mt-3 block text-sm font-semibold text-gray-700">Resumo *<input value={f.short_description} onChange={e => set('short_description', e.target.value)} maxLength={300} required placeholder="Uma frase sobre o que o cliente vai viver" className={campo}/></label>
      <label className="mt-3 block text-sm font-semibold text-gray-700">Detalhes<textarea value={f.full_description} onChange={e => set('full_description', e.target.value)} rows={4} maxLength={3000} placeholder="Roteiro, o que inclui, ponto de encontro…" className={campo}/></label>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <label className="block text-sm font-semibold text-gray-700">Duração (horas)<input value={f.duration_hours} onChange={e => set('duration_hours', e.target.value.replace(/[^\d.,]/g, '').slice(0, 5))} inputMode="decimal" placeholder="Ex.: 3" className={campo}/></label>
        <label className="block text-sm font-semibold text-gray-700">A partir de (R$)<input value={f.price_from} onChange={e => set('price_from', mascaraDinheiro(e.target.value))} inputMode="numeric" placeholder="Vazio = sob cotação" className={campo}/></label>
      </div>
      <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">{novo ? 'O serviço vai para a aprovação da Turiva antes de aparecer.' : 'Mudar nome, textos ou foto manda o serviço de novo para a aprovação (ele sai do ar até ser aprovado).'} O valor final é combinado na cotação.</p>
      {erro && <p role="alert" className="mt-3 text-sm font-semibold text-red-600">{erro}</p>}
      <div className="mt-4 flex gap-2"><button type="button" onClick={onClose} className="flex-1 rounded-xl border border-gray-200 py-3 font-bold text-gray-700">Cancelar</button>
        <button type="submit" disabled={salvar.isPending} className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-brand py-3 font-bold text-white disabled:opacity-60">{salvar.isPending && <Loader2 size={16} className="animate-spin"/>}{novo ? 'Enviar para aprovação' : 'Salvar'}</button></div>
    </form>
  </div>
}
