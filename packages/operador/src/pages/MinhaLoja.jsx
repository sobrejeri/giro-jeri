import { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Store, Camera, Loader2, Copy, Check, ExternalLink, MessageCircle, Plus, X } from 'lucide-react'
import { api } from '../lib/api'
import { PageSpinner } from '../components/ui/Spinner'
import MeusServicos from '../components/MeusServicos'

// Minha loja: a agência monta a própria lojinha (/loja/<slug> no app do
// turista). O cliente escolhe o passeio e pede a cotação no WhatsApp que a
// agência cadastra aqui; por isso a loja só liga com o WhatsApp preenchido.
// O logo é a foto do perfil e a capa usa o mesmo envio de capa do perfil.
// O painel roda em <domínio>/operador/: o app do turista fica na raiz do mesmo
// domínio (turivabrasil.com). No endereço github.io, fica em /giro-jeri.
const TURISTA_URL = import.meta.env.VITE_TURISTA_URL
  || (typeof window !== 'undefined' && !window.location.hostname.endsWith('github.io') && !/^(localhost|127\.)/.test(window.location.hostname)
    ? window.location.origin : 'https://turivabrasil.com')
const ENDERECO = TURISTA_URL.replace(/^https?:\/\//, '') + '/loja/'

const CORES = [['#e35400', 'Laranja'], ['#0e7c86', 'Verde-água'], ['#1d4ed8', 'Azul'], ['#7c3aed', 'Roxo'], ['#be185d', 'Rosa'], ['#15803d', 'Verde'], ['#111827', 'Preto']]
const mascara = d => { const n = d.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '').slice(0, 11); return n.length > 10 ? `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}` : n.length > 6 ? `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}` : n.length > 2 ? `(${n.slice(0, 2)}) ${n.slice(2)}` : n }

// Reduz a foto no aparelho (o envio aceita até 2 MB).
function reduzir(file, largura = 1600) {
  return new Promise((ok, erro) => {
    const img = new Image(); const url = URL.createObjectURL(file)
    img.onload = () => {
      const escala = Math.min(1, largura / img.width)
      const c = document.createElement('canvas'); c.width = Math.round(img.width * escala); c.height = Math.round(img.height * escala)
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', 0.85))
    }
    img.onerror = () => { URL.revokeObjectURL(url); erro(new Error('Não foi possível ler a imagem.')) }
    img.src = url
  })
}

export default function MinhaLoja() {
  const qc = useQueryClient()
  const { data, isLoading } = useQuery({ queryKey: ['minha-loja'], queryFn: () => api.getStore() })
  const { data: perfil } = useQuery({ queryKey: ['operator-profile'], queryFn: () => api.getProfile() })
  const [form, setForm] = useState(null)
  const [capa, setCapa] = useState(null)
  const [aviso, setAviso] = useState(null)
  const [copiado, setCopiado] = useState(false)

  useEffect(() => {
    if (data && !form) setForm({ ...data.store, whatsapp: mascara(data.store.whatsapp || '') })
  }, [data, form])

  // Vitrine: passeios da Turiva ativados na loja (salva na hora).
  const vitrine = useMutation({
    mutationFn: tour_ids => api.saveStore({ tour_ids }),
    onSuccess: r => qc.setQueryData(['minha-loja'], old => ({ ...old, store: { ...old.store, tour_ids: r.store.tour_ids } })),
    onError: e => setAviso({ ok: false, texto: e.message || 'Não foi possível atualizar os passeios.' }),
  })
  const salvar = useMutation({
    mutationFn: body => api.saveStore(body),
    onSuccess: r => { qc.setQueryData(['minha-loja'], old => ({ ...old, store: r.store })); setForm(f => ({ ...f, active: r.store.active })); setAviso({ ok: true, texto: 'Loja salva.' }) },
    onError: e => setAviso({ ok: false, texto: e.message || 'Não foi possível salvar.' }),
  })
  const enviarCapa = useMutation({
    mutationFn: foto => api.uploadCover(foto),
    onSuccess: r => { qc.setQueryData(['minha-loja'], old => ({ ...old, cover_url: r.url })); setAviso({ ok: true, texto: 'Capa atualizada.' }) },
    onError: e => { setCapa(null); setAviso({ ok: false, texto: e.message || 'Não foi possível enviar a capa.' }) },
  })

  if (isLoading || !form) return <PageSpinner />
  if (data?.available === false) return <div className="max-w-2xl mx-auto p-6 text-center text-gray-600"><Store className="mx-auto mb-2 text-gray-300" size={36}/>A lojinha ainda não foi liberada. Avise o administrador da Turiva.</div>

  const url = data.slug ? `${TURISTA_URL}/loja/${data.slug}` : null
  const cor = form.color || '#e35400'
  const capaAtual = capa || data.cover_url
  const set = (k, v) => { setAviso(null); setForm(f => ({ ...f, [k]: v })) }
  const corpo = extra => ({ whatsapp: form.whatsapp || '', bio: form.bio || '', city: form.city || '', instagram: form.instagram || '', color: form.color || null, ...extra })
  async function trocarCapa(e) {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    try { const foto = await reduzir(f); setCapa(foto); enviarCapa.mutate(foto) } catch (err) { setAviso({ ok: false, texto: err.message }) }
  }
  async function copiar() { try { await navigator.clipboard.writeText(url); setCopiado(true); setTimeout(() => setCopiado(false), 2000) } catch { /* bloqueado */ } }
  const campo = 'mt-1 block w-full rounded-lg border border-gray-200 px-3 py-2.5 text-[15px] text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand/40'

  return <div className="max-w-5xl mx-auto p-4 lg:p-6">
    <div className="mb-5"><h1 className="text-xl font-bold text-gray-900">Minha loja</h1>
      <p className="text-sm text-gray-500">Uma página da sua agência para divulgar no Instagram e no WhatsApp. O cliente escolhe o passeio e pede a cotação direto no seu WhatsApp.</p></div>

    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px] items-start">
      <form className="space-y-5" onSubmit={e => { e.preventDefault(); salvar.mutate(corpo()) }}>
        {/* Situação da loja + link */}
        <section className={'rounded-2xl border p-4 ' + (form.active ? 'border-emerald-200 bg-emerald-50' : 'border-gray-200 bg-white')}>
          <div className="flex items-center gap-3">
            <span className={'h-2.5 w-2.5 rounded-full ' + (form.active ? 'bg-emerald-500' : 'bg-gray-300')} aria-hidden="true"/>
            <p className="flex-1 font-semibold text-gray-900">{form.active ? 'Sua loja está no ar' : 'Sua loja está desligada'}</p>
            <button type="button" disabled={salvar.isPending} onClick={() => salvar.mutate(corpo({ active: !form.active }))}
              className={'rounded-lg px-4 py-2 text-sm font-bold ' + (form.active ? 'border border-gray-300 bg-white text-gray-700' : 'bg-brand text-white')}>{form.active ? 'Desligar' : 'Ligar loja'}</button>
          </div>
          {url && <div className="mt-3 flex items-center gap-2">
            <input readOnly value={url} onFocus={e => e.target.select()} aria-label="Link da loja" className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-3 py-2 font-mono text-[12px] text-gray-700"/>
            <button type="button" onClick={copiar} className={'shrink-0 inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[12px] font-bold ' + (copiado ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-900 text-white')}>{copiado ? <><Check size={13}/>Copiado</> : <><Copy size={13}/>Copiar</>}</button>
            {form.active && <a href={url} target="_blank" rel="noopener noreferrer" aria-label="Abrir a loja" className="shrink-0 grid h-9 w-9 place-items-center rounded-lg border border-gray-200 bg-white text-gray-600"><ExternalLink size={15}/></a>}
          </div>}
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-4 space-y-4">
          <h2 className="font-bold text-gray-900">Atendimento</h2>
          <div className="text-sm font-semibold text-gray-700">Endereço da sua loja
            <p className="mt-1 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5 text-[15px] font-normal text-gray-500">{ENDERECO}<strong className="text-gray-900">{data.slug}</strong></p>
            <span className="mt-1 block text-xs font-normal text-gray-500">{data.username ? <>É o seu @{data.username}. Para mudar, troque o @ em <Link to="/perfil" className="font-semibold text-brand underline">Perfil</Link>.</> : <>Escolha o seu @ em <Link to="/perfil" className="font-semibold text-brand underline">Perfil</Link> para ter um endereço com o nome da agência.</>}</span>
          </div>
          <label className="block text-sm font-semibold text-gray-700">WhatsApp da agência <span className="text-red-600">*</span>
            <input value={form.whatsapp || ''} onChange={e => set('whatsapp', mascara(e.target.value))} inputMode="tel" autoComplete="tel-national" placeholder="(88) 99999-9999" className={campo}/>
            <span className="mt-1 block text-xs font-normal text-gray-500">Aparece na loja. É por ele que os clientes pedem cotação.</span>
          </label>
          <label className="block text-sm font-semibold text-gray-700">Instagram
            <input value={form.instagram || ''} onChange={e => set('instagram', e.target.value)} placeholder="@suaagencia" className={campo}/>
          </label>
          <label className="block text-sm font-semibold text-gray-700">Cidade
            <input value={form.city || ''} onChange={e => set('city', e.target.value)} maxLength={60} placeholder="Jijoca de Jericoacoara" className={campo}/>
          </label>
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-4 space-y-4">
          <h2 className="font-bold text-gray-900">Aparência</h2>
          <label className="block text-sm font-semibold text-gray-700">Descrição
            <textarea value={form.bio || ''} onChange={e => set('bio', e.target.value)} maxLength={280} rows={3} placeholder="Ex.: Passeios de buggy e 4x4 por Jeri e lagoas, com guias da região." className={campo}/>
            <span className="mt-1 block text-right text-xs font-normal text-gray-400">{(form.bio || '').length}/280</span>
          </label>
          <fieldset>
            <legend className="text-sm font-semibold text-gray-700">Cor da loja</legend>
            <div className="mt-2 flex flex-wrap gap-2">{CORES.map(([c, nome]) => <button key={c} type="button" onClick={() => set('color', c)} aria-label={nome} aria-pressed={cor === c}
              className={'h-9 w-9 rounded-full ring-offset-2 ' + (cor === c ? 'ring-2 ring-gray-900' : '')} style={{ background: c }}/>)}</div>
          </fieldset>
          <div>
            <p className="text-sm font-semibold text-gray-700">Foto de capa</p>
            <label className="mt-2 relative flex h-32 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-dashed border-gray-300 text-sm font-semibold text-gray-600" style={capaAtual ? undefined : { background: cor + '1a' }}>
              {capaAtual && <img src={capaAtual} alt="" className="absolute inset-0 h-full w-full object-cover"/>}
              <span className="relative inline-flex items-center gap-2 rounded-lg bg-white/90 px-3 py-2 shadow-sm">{enviarCapa.isPending ? <Loader2 size={16} className="animate-spin"/> : <Camera size={16}/>}{capaAtual ? 'Trocar capa' : 'Enviar capa'}</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={trocarCapa} className="sr-only"/>
            </label>
            <p className="mt-1 text-xs text-gray-500">O logo da loja é a foto do seu perfil.</p>
          </div>
        </section>

        {aviso && <p role="status" className={'text-sm font-semibold ' + (aviso.ok ? 'text-emerald-700' : 'text-red-600')}>{aviso.texto}</p>}
        <button type="submit" disabled={salvar.isPending} className="w-full rounded-xl bg-brand py-3 font-bold text-white disabled:opacity-60 lg:w-auto lg:px-8">{salvar.isPending ? 'Salvando…' : 'Salvar loja'}</button>
      </form>

      <MeusServicos/>

      <PasseiosDaLoja catalogo={data.catalog || []} ativos={data.store.tour_ids || []} salvando={vitrine.isPending} onChange={ids => vitrine.mutate(ids)}/>

      {/* Prévia de como o cliente vê o topo da loja */}
      <aside className="lg:sticky lg:top-4 lg:col-start-2 lg:row-start-1 lg:row-span-3 self-start" aria-label="Prévia da loja">
        <p className="mb-2 text-xs font-bold uppercase tracking-wide text-gray-400">Prévia</p>
        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
          <div className="relative h-24" style={{ background: capaAtual ? undefined : `linear-gradient(135deg, ${cor}, ${cor}cc)` }}>{capaAtual && <img src={capaAtual} alt="" className="absolute inset-0 h-full w-full object-cover"/>}</div>
          <div className="px-4 pb-4">
            <div className="relative z-10 -mt-8 h-16 w-16 overflow-hidden rounded-full border-4 border-white bg-white">
              {perfil?.profile_photo_url ? <img src={perfil.profile_photo_url} alt="" className="h-full w-full object-cover"/> : <span className="grid h-full place-items-center text-xl font-extrabold text-white" style={{ background: cor }}>{perfil?.full_name?.[0]}</span>}
            </div>
            <p className="mt-2 font-extrabold text-gray-900">{perfil?.full_name}</p>
            {form.city && <p className="text-xs text-gray-500">{form.city}</p>}
            {form.bio && <p className="mt-2 line-clamp-3 text-[13px] text-gray-700">{form.bio}</p>}
            <span className="mt-3 flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#1fa855] text-[13px] font-bold text-white"><MessageCircle size={15}/>Pedir cotação no WhatsApp</span>
          </div>
        </div>
      </aside>
    </div>
  </div>
}

// Passeios da loja: os ativos aparecem na vitrine; o resto do catálogo da
// Turiva vira sugestão para ativar com um toque.
function PasseiosDaLoja({ catalogo, ativos, salvando, onChange }) {
  const porId = new Map(catalogo.map(t => [t.id, t]))
  const naLoja = ativos.map(id => porId.get(id)).filter(Boolean)
  const sugestoes = catalogo.filter(t => !ativos.includes(t.id))
  const brl = v => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
  const Linha = ({ t, acao }) => <li className="flex items-center gap-3 py-2.5">
    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-gray-100">{t.cover_image_url && <img src={t.cover_image_url} alt="" className="h-full w-full object-cover"/>}</div>
    <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-gray-900">{t.name}</p><p className="text-xs text-gray-500">{t.price_from ? 'a partir de ' + brl(t.price_from) : 'Sob cotação'}</p></div>
    {acao}
  </li>
  return <section className="rounded-2xl border border-gray-200 bg-white p-4 lg:col-start-1" aria-labelledby="passeios-loja">
    <h2 id="passeios-loja" className="font-bold text-gray-900">Passeios da loja</h2>
    <p className="text-xs text-gray-500">Escolha o que aparece na sua loja. Isso não muda os pedidos que você recebe da Turiva.</p>
    <h3 className="mt-4 text-xs font-bold uppercase tracking-wide text-gray-400">Na sua loja ({naLoja.length})</h3>
    {naLoja.length ? <ul className="divide-y divide-gray-100">{naLoja.map(t => <Linha key={t.id} t={t} acao={
      <button type="button" disabled={salvando} onClick={() => onChange(ativos.filter(id => id !== t.id))} aria-label={'Remover ' + t.name + ' da loja'} className="grid h-9 w-9 place-items-center rounded-lg border border-gray-200 text-gray-500 hover:text-red-600"><X size={16}/></button>}/>)}</ul>
      : <p className="mt-2 rounded-lg bg-gray-50 p-3 text-sm text-gray-500">Nenhum passeio ainda. Ative abaixo os que você faz.</p>}
    {sugestoes.length > 0 && <>
      <h3 className="mt-5 text-xs font-bold uppercase tracking-wide text-gray-400">Sugestões da Turiva</h3>
      <ul className="divide-y divide-gray-100">{sugestoes.map(t => <Linha key={t.id} t={t} acao={
        <button type="button" disabled={salvando} onClick={() => onChange([...ativos, t.id])} className="inline-flex h-9 items-center gap-1 rounded-lg bg-brand px-3 text-[13px] font-bold text-white disabled:opacity-60"><Plus size={15} aria-hidden="true"/>Ativar</button>}/>)}</ul>
    </>}
  </section>
}
