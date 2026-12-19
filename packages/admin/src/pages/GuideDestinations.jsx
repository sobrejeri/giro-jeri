// Destinos do Guia Turiva (19/12/2026): cadastro numa tela só.
// As fotos saem direto do celular ou do computador (sem link), vão para a
// galeria do destino e são publicadas junto com ele. Tipo e região são
// escolhidos em botões. Uma lista mostra o que ainda falta para publicar.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ImagePlus, X, MapPin, Check, Plus, Trash2, Pencil, Link2, Send, Loader2, Globe2, Sparkles } from 'lucide-react'
import { api, adminRequest } from '../lib/api'
import Button from '../components/ui/Button'
import Modal from '../components/ui/Modal'
import Input, { Textarea } from '../components/ui/Input'

const empty = { slug: '', name: '', municipality: '', region: 'jeri', type: '', summary: '', sections: [], source_url: '', image_url: '', is_published: false }
const slugify = v => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100).replace(/-+$/, '')

const regioes = [
  { id: 'jeri', rotulo: 'Jericoacoara', municipio: 'Jijoca de Jericoacoara' },
  { id: 'prea', rotulo: 'Preá', municipio: 'Cruz' },
  { id: 'regiao', rotulo: 'Outros da região', municipio: '' },
]
const tipos = ['Praia', 'Lagoa', 'Duna', 'Mirante', 'Trilha', 'Formação rochosa', 'Vila', 'Mangue']
const sugestoes = ['Como chegar?', 'Melhor horário para visitar', 'O que levar?', 'Curiosidade', 'História do lugar']
const formatos = 'image/jpeg,image/png,image/webp,video/mp4,video/webm'
const LIMITE = 25 * 1024 * 1024

// Fotos grandes do celular são reduzidas antes do envio (máx. 2000 px, JPEG).
async function prepararArquivo(file) {
  if (!file.type.startsWith('image/') || (file.size < 1.5 * 1024 * 1024)) return file
  try {
    const bmp = await createImageBitmap(file)
    const escala = Math.min(1, 2000 / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * escala); c.height = Math.round(bmp.height * escala)
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85))
    return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file
  } catch { return file }
}

function Chip({ ativo, onClick, children }) {
  return <button type="button" onClick={onClick} aria-pressed={ativo}
    className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${ativo ? 'border-brand bg-brand text-white' : 'border-gray-600 text-gray-300 hover:border-gray-400'}`}>
    {ativo && <Check size={13} />}{children}
  </button>
}

function Bloco({ titulo, dica, children }) {
  return <section className="space-y-2.5">
    <div><h4 className="text-[13px] font-bold uppercase tracking-wide text-gray-400">{titulo}</h4>{dica && <p className="text-xs text-gray-500">{dica}</p>}</div>
    {children}
  </section>
}

export default function GuideDestinations() {
  const qc = useQueryClient()
  const [editing, setEditing] = useState(null), [form, setForm] = useState(empty)
  const [removing, setRemoving] = useState(null)
  const [fotos, setFotos] = useState([])           // [{ file, url }]
  const [autorizado, setAutorizado] = useState(false)
  const [credito, setCredito] = useState('Turiva')
  const [editarEndereco, setEditarEndereco] = useState(false)
  const [tipoOutro, setTipoOutro] = useState(false)
  const [progresso, setProgresso] = useState('')
  const [erroFoto, setErroFoto] = useState('')
  const entrada = useRef(null)

  const invalidar = () => { qc.invalidateQueries({ queryKey: ['guide-destinations-admin'] }); qc.invalidateQueries({ queryKey: ['guide-destinations-public'] }) }
  const removal = useMutation({ mutationFn: slug => api.deleteGuideDestination(slug), onSuccess: () => { invalidar(); qc.invalidateQueries({ queryKey: ['guide-content-admin'] }); setRemoving(null) } })
  const list = useQuery({ queryKey: ['guide-destinations-admin'], queryFn: () => api.getGuideDestinations(), retry: false })
  const galeria = useQuery({
    queryKey: ['guide-admin-resources', editing?.slug], enabled: !!editing?.slug, retry: false,
    queryFn: () => adminRequest('/api/guide-resources/admin/' + encodeURIComponent(editing.slug)),
  })
  const fotosNaGaleria = (galeria.data?.media || []).filter(m => !m.pending_delete).length

  useEffect(() => () => fotos.forEach(f => URL.revokeObjectURL(f.url)), [fotos])

  const change = (k, v) => setForm(f => ({ ...f, [k]: v }))
  const abrir = row => {
    save.reset(); setErroFoto(''); setProgresso(''); setFotos([]); setAutorizado(false); setEditarEndereco(false)
    setEditing(row || {})
    const dados = row ? Object.fromEntries(Object.keys(empty).map(k => [k, row[k] ?? empty[k]])) : { ...empty, municipality: regioes[0].municipio, sections: [] }
    setForm(dados)
    setTipoOutro(!!dados.type && !tipos.includes(dados.type))
  }
  const fechar = () => { if (!save.isPending) setEditing(null) }

  const escolherFotos = lista => {
    setErroFoto('')
    const ok = [...lista].filter(f => formatos.split(',').includes(f.type) && f.size <= LIMITE)
    if (ok.length < lista.length) setErroFoto('Alguns arquivos foram ignorados: use JPEG, PNG, WebP, MP4 ou WebM de até 25 MB.')
    setFotos(atual => [...atual, ...ok.map(file => ({ file, url: URL.createObjectURL(file) }))].slice(0, 12))
  }
  const tirarFoto = i => setFotos(atual => atual.filter((_, j) => j !== i))

  const secoesValidas = form.sections.filter(s => s.title.trim() && s.text.trim())
  const titulosDistintos = new Set(secoesValidas.map(s => s.title.trim().toLocaleLowerCase('pt-BR'))).size
  const pendencias = useMemo(() => [
    !form.name.trim() && 'nome',
    form.type.trim().length < 2 && 'tipo',
    form.municipality.trim().length < 2 && 'município',
    form.summary.trim().length < 10 && 'descrição (mín. 10 letras)',
    titulosDistintos < 2 && `${2 - Math.min(titulosDistintos, 2)} curiosidade${titulosDistintos === 1 ? '' : 's'}`,
    !/^https:\/\//i.test(form.source_url.trim()) && 'link de referência',
    fotos.length > 0 && !autorizado && 'autorização das fotos',
  ].filter(Boolean), [form, titulosDistintos, fotos.length, autorizado])
  const podeRascunho = form.name.trim() && form.type.trim().length >= 2 && form.municipality.trim().length >= 2 && form.summary.trim().length >= 10 && (!fotos.length || autorizado)

  const save = useMutation({
    mutationFn: async publicar => {
      const body = { ...form, is_published: publicar, source_url: form.source_url.trim() || null, image_url: null,
        sections: form.sections.filter(s => s.title.trim() && s.text.trim()).map(s => ({ title: s.title.trim(), text: s.text.trim() })) }
      const salvo = editing?.slug ? await api.updateGuideDestination(editing.slug, body) : await api.createGuideDestination(body)
      const slug = salvo?.slug || body.slug
      const base = '/api/guide-resources/admin/' + encodeURIComponent(slug)
      for (let i = 0; i < fotos.length; i++) {
        setProgresso(`Enviando foto ${i + 1} de ${fotos.length}…`)
        const arquivo = await prepararArquivo(fotos[i].file)
        const meta = new URLSearchParams({ upload_id: crypto.randomUUID(), caption: `${form.name.trim()} — foto ${fotosNaGaleria + i + 1}`.slice(0, 300), credit: credito.trim() || 'Turiva', rights_confirmed: 'true' })
        const { id } = await adminRequest(base + '/media?' + meta, { method: 'POST', body: arquivo })
        if (publicar && id) await adminRequest(`${base}/media/${id}`, { method: 'PATCH', body: { is_published: true } })
      }
      return salvo
    },
    onSuccess: () => { invalidar(); qc.invalidateQueries({ queryKey: ['guide-admin-resources'] }); setProgresso(''); setFotos([]); setEditing(null) },
    onError: () => setProgresso(''),
  })

  const linhas = list.data || []
  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h3 className="font-bold text-gray-100">Destinos do guia</h3>
        <p className="text-sm text-gray-500">Praias, lagoas e passeios que aparecem no Guia Turiva.</p>
      </div>
      <Button disabled={list.isLoading || list.isError} onClick={() => abrir(null)}><Plus size={16} /> Novo destino</Button>
    </div>

    {list.isLoading ? <p className="text-gray-400">Carregando…</p>
      : list.isError ? <p className="text-red-400">{list.error?.message || 'Cadastro ainda indisponível'}</p>
      : !linhas.length ? <button type="button" onClick={() => abrir(null)} className="w-full rounded-2xl border-2 border-dashed border-gray-700 py-10 text-center hover:border-brand/60">
          <MapPin className="mx-auto text-brand" size={28} /><p className="mt-2 font-semibold text-gray-200">Cadastre o primeiro destino</p><p className="text-sm text-gray-500">Leva menos de 2 minutos.</p>
        </button>
      : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{linhas.map(row => <div key={row.slug} className="flex flex-col rounded-2xl border border-gray-700 bg-gray-900/40 p-4">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand/15 text-brand"><MapPin size={20} /></span>
            <div className="min-w-0 flex-1">
              <p className="truncate font-bold text-gray-100">{row.name}</p>
              <p className="truncate text-xs text-gray-400">{[row.type, row.municipality].filter(Boolean).join(' · ')}</p>
            </div>
            <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${row.is_published ? 'bg-emerald-900/70 text-emerald-200' : 'bg-gray-700 text-gray-300'}`}>{row.is_published ? 'Publicado' : 'Rascunho'}</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => abrir(row)}><Pencil size={14} /> Editar</Button>
            {!row.is_published&&<Button variant="danger" size="sm" onClick={() => { removal.reset(); setRemoving(row) }}><Trash2 size={14} /> Excluir</Button>}
          </div>
        </div>)}</div>}

    <Modal open={!!removing} title="Excluir destino em rascunho?" onClose={() => { if (!removal.isPending) setRemoving(null) }}><div className="space-y-4">
      <p className="text-sm text-gray-300">Excluir {removing?.name}? As publicações ligadas a ele continuam no ar, só perdem o vínculo. Se houver artigos, fotos ou passeios ligados, o sistema pode impedir a exclusão.</p>
      {removal.isError && <p role="alert" className="text-red-400">{removal.error.message}</p>}
      <div className="flex justify-end gap-2"><Button variant="secondary" disabled={removal.isPending} onClick={() => setRemoving(null)}>Cancelar</Button><Button variant="danger" disabled={removal.isPending || !removing} onClick={() => removal.mutate(removing.slug)}>Confirmar exclusão</Button></div>
    </div></Modal>

    <Modal open={!!editing} title={editing?.slug ? 'Editar destino' : 'Novo destino'} onClose={fechar} size="lg">
      <form className="space-y-6" onSubmit={e => { e.preventDefault(); save.mutate(true) }}>
        <Bloco titulo="Fotos e vídeos" dica={editing?.slug ? `${fotosNaGaleria} na galeria. As novas entram junto.` : 'Escolha do celular ou do computador. A primeira vira a capa.'}>
          <input ref={entrada} type="file" accept={formatos} multiple hidden onChange={e => { escolherFotos(e.target.files); e.target.value = '' }} />
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4"
            onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); escolherFotos(e.dataTransfer.files) }}>
            {fotos.map((f, i) => <div key={f.url} className="relative aspect-square overflow-hidden rounded-xl bg-gray-900">
              {f.file.type.startsWith('video/') ? <video src={f.url} muted className="h-full w-full object-cover" /> : <img src={f.url} alt="" className="h-full w-full object-cover" />}
              {i === 0 && !fotosNaGaleria && <span className="absolute left-1.5 top-1.5 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-bold text-white">Capa</span>}
              <button type="button" onClick={() => tirarFoto(i)} aria-label="Remover foto" className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-white"><X size={14} /></button>
            </div>)}
            {fotos.length < 12 && <button type="button" onClick={() => entrada.current?.click()}
              className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-gray-600 text-gray-400 hover:border-brand hover:text-brand">
              <ImagePlus size={24} /><span className="text-xs font-semibold">{fotos.length ? 'Mais' : 'Adicionar'}</span>
            </button>}
          </div>
          {erroFoto && <p className="text-xs text-amber-300">{erroFoto}</p>}
          {fotos.length > 0 && <div className="space-y-2 rounded-xl bg-gray-900/60 p-3">
            <label className="flex items-start gap-2 text-sm text-gray-200"><input type="checkbox" className="mt-0.5" checked={autorizado} onChange={e => setAutorizado(e.target.checked)} /> As fotos são minhas ou tenho autorização para publicar.</label>
            <label className="flex items-center gap-2 text-xs text-gray-400">Crédito: <input value={credito} maxLength={150} onChange={e => setCredito(e.target.value)} className="flex-1 rounded-lg border border-gray-700 bg-gray-900 px-2 py-1 text-sm text-gray-100" /></label>
          </div>}
        </Bloco>

        <Bloco titulo="Nome">
          <Input required placeholder="Ex.: Lagoa do Paraíso" value={form.name} maxLength={150}
            onChange={e => { const name = e.target.value; setForm(f => ({ ...f, name, ...(!editing?.slug ? { slug: slugify(name) } : {}) })) }} />
          <p className="flex flex-wrap items-center gap-1 text-xs text-gray-500"><Link2 size={12} /> conteudo.turivabrasil.com/destinos/
            {editarEndereco && !editing?.slug
              ? <input autoFocus value={form.slug} maxLength={100} onChange={e => change('slug', slugify(e.target.value))} onBlur={() => setEditarEndereco(false)} className="rounded border border-gray-600 bg-gray-900 px-1.5 py-0.5 text-gray-100" />
              : <><span className="text-gray-300">{form.slug || '…'}</span>{!editing?.slug && <button type="button" className="text-brand" onClick={() => setEditarEndereco(true)}>alterar</button>}</>}
          </p>
        </Bloco>

        <Bloco titulo="Onde fica">
          <div className="flex flex-wrap gap-2">{regioes.map(r => <Chip key={r.id} ativo={form.region === r.id}
            onClick={() => setForm(f => ({ ...f, region: r.id, municipality: (!f.municipality || regioes.some(x => x.municipio === f.municipality)) ? r.municipio : f.municipality }))}>{r.rotulo}</Chip>)}</div>
          <Input required placeholder="Município" value={form.municipality} onChange={e => change('municipality', e.target.value)} />
        </Bloco>

        <Bloco titulo="Tipo">
          <div className="flex flex-wrap gap-2">
            {tipos.map(t => <Chip key={t} ativo={!tipoOutro && form.type === t} onClick={() => { setTipoOutro(false); change('type', t) }}>{t}</Chip>)}
            <Chip ativo={tipoOutro} onClick={() => { setTipoOutro(true); if (tipos.includes(form.type)) change('type', '') }}>Outro</Chip>
          </div>
          {tipoOutro && <Input autoFocus placeholder="Ex.: Cachoeira, restaurante…" value={form.type} maxLength={100} onChange={e => change('type', e.target.value)} />}
        </Bloco>

        <Bloco titulo="Descrição" dica="Conte em poucas linhas o que torna o lugar especial.">
          <Textarea required rows={4} value={form.summary} maxLength={2000} onChange={e => change('summary', e.target.value)} placeholder="Ex.: Lagoa de água doce e cristalina, famosa pelas redes dentro d'água…" />
        </Bloco>

        <Bloco titulo="Curiosidades e dicas" dica="Para publicar, inclua pelo menos duas, com títulos diferentes.">
          {form.sections.map((s, i) => <div key={i} className="space-y-2 rounded-xl border border-gray-700 p-3">
            <div className="flex items-center gap-2">
              <input value={s.title} placeholder="Título" maxLength={200} onChange={e => change('sections', form.sections.map((x, j) => j === i ? { ...x, title: e.target.value } : x))}
                className="flex-1 rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-sm font-semibold text-gray-100" />
              <button type="button" aria-label="Remover" onClick={() => change('sections', form.sections.filter((_, j) => j !== i))} className="rounded-lg p-2 text-gray-500 hover:bg-gray-700 hover:text-red-400"><Trash2 size={16} /></button>
            </div>
            <textarea value={s.text} rows={2} placeholder="Escreva a dica ou a informação" onChange={e => change('sections', form.sections.map((x, j) => j === i ? { ...x, text: e.target.value } : x))}
              className="w-full rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-gray-100" />
          </div>)}
          {form.sections.length < 20 && <div className="flex flex-wrap gap-2">
            {sugestoes.filter(t => !form.sections.some(s => s.title === t)).map(t => <button key={t} type="button" onClick={() => change('sections', [...form.sections, { title: t, text: '' }])}
              className="inline-flex items-center gap-1 rounded-full border border-dashed border-gray-600 px-3 py-1.5 text-[13px] text-gray-300 hover:border-brand hover:text-brand"><Plus size={13} />{t}</button>)}
            <button type="button" onClick={() => change('sections', [...form.sections, { title: '', text: '' }])} className="inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[13px] font-semibold text-brand"><Sparkles size={13} /> Outra</button>
          </div>}
        </Bloco>

        <Bloco titulo="Link de referência" dica="Site da prefeitura, do ICMBio ou matéria que confirme as informações. Obrigatório para publicar.">
          <div className="relative"><Globe2 size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input type="url" value={form.source_url} placeholder="https://…" onChange={e => change('source_url', e.target.value)}
              className="w-full rounded-lg border border-gray-700 bg-gray-900 py-2 pl-9 pr-3 text-sm text-gray-100" /></div>
        </Bloco>

        {save.isError && <p role="alert" className="text-sm text-red-400">{save.error?.message}</p>}

        <div className="sticky -bottom-6 -mx-6 -mb-6 space-y-2 border-t border-gray-700 bg-gray-800 px-6 py-4">
          {pendencias.length > 0
            ? <p className="text-xs text-amber-300">Para publicar, falta: {pendencias.join(', ')}.</p>
            : <p className="flex items-center gap-1 text-xs text-emerald-300"><Check size={13} /> Tudo pronto para publicar.</p>}
          {progresso && <p role="status" className="flex items-center gap-2 text-xs text-gray-300"><Loader2 size={13} className="animate-spin" /> {progresso}</p>}
          <div className="flex gap-2">
            <Button type="button" variant="secondary" className="flex-1" disabled={save.isPending || !podeRascunho} onClick={() => save.mutate(false)}>Salvar como rascunho</Button>
            <Button type="submit" className="flex-1" disabled={save.isPending || pendencias.length > 0}>{save.isPending ? 'Salvando…' : <><Send size={15} /> Publicar destino</>}</Button>
          </div>
        </div>
      </form>
    </Modal>
  </section>
}
