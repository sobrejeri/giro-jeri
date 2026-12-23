import { useEffect, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Store, Camera, Loader2, Copy, Check, ExternalLink, MessageCircle, Plus, X, Share2, AtSign, Circle, CheckCircle2, ChevronRight } from 'lucide-react'
import { api } from '../lib/api'
import { PageSpinner } from '../components/ui/Spinner'
import ResultadosLoja from '../components/ResultadosLoja'
import MeusServicos from '../components/MeusServicos'
import { ConvitePersonalizada } from '../components/Mensalidade'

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

const paraForm = s => ({ ...s, whatsapp: mascara(s.whatsapp || '') })
const corpoDe = f => ({ whatsapp: f.whatsapp || '', bio: f.bio || '', city: f.city || '', instagram: f.instagram || '', color: f.color || null })

export default function MinhaLoja() {
  const qc = useQueryClient()
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['minha-loja'], queryFn: () => api.getStore() })
  const { data: perfil } = useQuery({ queryKey: ['operator-profile'], queryFn: () => api.getProfile() })
  const [form, setForm] = useState(null)
  const [capa, setCapa] = useState(null)
  const [aviso, setAviso] = useState(null)
  const [copiado, setCopiado] = useState(false)

  useEffect(() => {
    if (data && !form) setForm(paraForm(data.store))
  }, [data, form])
  const campoZap = useRef(null)
  const [erroZap, setErroZap] = useState(false)
  // O aviso aparece flutuando: antes ficava no fim do formulário, fora da tela.
  useEffect(() => {
    if (!aviso) return
    const t = setTimeout(() => setAviso(null), aviso.ok ? 3000 : 7000)
    return () => clearTimeout(t)
  }, [aviso])

  // Vitrine: passeios da Turiva ativados na loja (salva na hora).
  const vitrine = useMutation({
    mutationFn: tour_ids => api.saveStore({ tour_ids }),
    onSuccess: r => qc.setQueryData(['minha-loja'], old => ({ ...old, store: { ...old.store, tour_ids: r.store.tour_ids } })),
    onError: e => setAviso({ ok: false, texto: e.message || 'Não foi possível atualizar os passeios.' }),
  })
  const salvar = useMutation({
    mutationFn: body => api.saveStore(body),
    onSuccess: r => { qc.setQueryData(['minha-loja'], old => ({ ...old, store: r.store })); setForm(paraForm(r.store)); setAviso({ ok: true, texto: 'Loja salva.' }) },
    onError: e => setAviso({ ok: false, texto: e.message || 'Não foi possível salvar.' }),
  })
  // Desligar manda só a situação: não depende dos campos em edição nem os perde.
  const situacao = useMutation({
    mutationFn: ({ active, body }) => api.saveStore({ ...body, active }),
    onSuccess: (r, { active }) => {
      qc.setQueryData(['minha-loja'], old => ({ ...old, store: r.store }))
      setForm(f => active ? paraForm(r.store) : { ...f, active: false })
      setAviso({ ok: true, texto: active ? 'Sua loja está no ar.' : 'Loja desligada.' })
    },
    onError: e => setAviso({ ok: false, texto: e.message || 'Não foi possível mudar a situação da loja.' }),
  })
  const enviarCapa = useMutation({
    mutationFn: foto => api.uploadCover(foto),
    onSuccess: r => { qc.setQueryData(['minha-loja'], old => ({ ...old, cover_url: r.url })); setAviso({ ok: true, texto: 'Capa atualizada.' }) },
    onError: e => { setCapa(null); setAviso({ ok: false, texto: e.message || 'Não foi possível enviar a capa.' }) },
  })

  if (isError && !data) return <div className="mx-auto max-w-md p-8 text-center"><Store className="mx-auto mb-2 text-gray-300" size={36}/><p className="font-semibold text-gray-900">Não foi possível carregar a sua loja.</p>
    <button type="button" onClick={() => refetch()} className="mt-3 rounded-xl bg-gray-900 px-5 py-2.5 text-sm font-bold text-white">Tentar de novo</button></div>
  if (isLoading || !form) return <PageSpinner />
  if (data?.available === false) return <div className="max-w-2xl mx-auto p-6 text-center text-gray-600"><Store className="mx-auto mb-2 text-gray-300" size={36}/>A lojinha ainda não foi liberada. Avise o administrador da Turiva.</div>

  const url = data.slug ? `${TURISTA_URL}/loja/${data.slug}` : null
  const cor = form.color || '#e35400'
  const telPerfil = /^\+?[\d\s().-]{10,20}$/.test(perfil?.phone || '') ? mascara(perfil.phone) : ''
  const capaAtual = capa || data.cover_url
  const set = (k, v) => { setForm(f => ({ ...f, [k]: v })) }
  const corpo = () => corpoDe(form)
  const pendente = JSON.stringify(corpo()) !== JSON.stringify(corpoDe(paraForm(data.store)))
  const zapOk = /^\d{10,11}$/.test((form.whatsapp || '').replace(/\D/g, ''))
  const irPara = id => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  function pedirZap() {
    setErroZap(true)
    setAviso({ ok: false, texto: 'Informe o WhatsApp da agência com DDD.' })
    campoZap.current?.focus({ preventScroll: true }); irPara('loja-atendimento')
  }
  function alternarLoja() {
    if (form.active) return situacao.mutate({ active: false })
    if (!zapOk) return pedirZap()
    situacao.mutate({ active: true, body: corpo() })
  }
  function enviarForm(e) {
    e.preventDefault()
    if (form.active && !zapOk) return pedirZap()
    salvar.mutate(corpo())
  }
  async function trocarCapa(e) {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    try { const foto = await reduzir(f); setCapa(foto); enviarCapa.mutate(foto) } catch (err) { setAviso({ ok: false, texto: err.message }) }
  }
  async function copiar() {
    try { await navigator.clipboard.writeText(url); setCopiado(true); setTimeout(() => setCopiado(false), 2000) }
    catch { setAviso({ ok: false, texto: 'O aparelho bloqueou a cópia. Segure o endereço para copiar.' }) }
  }
  async function compartilhar() {
    if (!navigator.share) return copiar()
    try { await navigator.share({ title: perfil?.full_name || 'Minha loja', url }) } catch { /* cancelado */ }
  }
  const passeiosNaLoja = (data.store.tour_ids || []).filter(id => (data.catalog || []).some(t => t.id === id)).length
  const passos = [
    [zapOk, 'WhatsApp da agência', 'obrigatório para ligar', 'loja-atendimento'],
    [passeiosNaLoja > 0, 'Passeios na loja', 'escolha o que você vende', 'passeios-loja'],
    [!!(form.bio || '').trim(), 'Descrição', 'conte o que você faz', 'loja-aparencia'],
    [!!capaAtual, 'Foto de capa', 'deixa a loja com a sua cara', 'loja-aparencia'],
  ]
  const faltam = passos.filter(([ok]) => !ok)
  const campo = 'mt-1 block w-full rounded-lg border border-gray-200 px-3 py-2.5 text-[15px] text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand/40'

  const tile = 'flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-2xl bg-white/[0.07] py-3.5 text-[12px] font-semibold text-white/90 active:bg-white/15'

  return <div className="mx-auto max-w-5xl lg:p-6">
    <div className="mb-5 hidden lg:block"><h1 className="text-xl font-bold text-gray-900">Minha loja</h1>
      <p className="text-sm text-gray-500">Uma página da sua agência para divulgar no Instagram e no WhatsApp. O cliente escolhe o passeio e pede a cotação direto no seu WhatsApp.</p></div>

    {/* grid-cols-1: sem ele, no celular a coluna crescia até caber o nome mais
        comprido dos serviços e a tela saía cortada. */}
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <form className="min-w-0 space-y-5" onSubmit={enviarForm}>
        {/* Situação da loja + link, no estilo dos outros painéis */}
        <section className="rounded-3xl bg-[#121214] p-3 text-white" aria-label="Situação da loja">
          <div className="rounded-2xl bg-white/[0.07] p-4">
            <div className="flex items-center gap-3">
              <span className={'h-2.5 w-2.5 shrink-0 rounded-full ' + (form.active ? 'bg-emerald-400' : 'bg-white/30')} aria-hidden="true"/>
              <p className="min-w-0 flex-1 text-[16px] font-bold leading-tight">{form.active ? 'Sua loja está no ar' : 'Sua loja está desligada'}</p>
              <button type="button" disabled={situacao.isPending} onClick={alternarLoja}
                className={'inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-4 text-[13px] font-bold disabled:opacity-60 ' + (form.active ? 'bg-white/10 text-white' : 'bg-brand text-white')}>{situacao.isPending && <Loader2 size={14} className="animate-spin"/>}{form.active ? 'Desligar' : 'Ligar loja'}</button>
            </div>
            {data.store.personalizada && <p className="mt-1 text-[12px] font-semibold text-emerald-300">Loja personalizada com a sua marca</p>}
            {url ? <p className="mt-3 select-all break-all text-[14px] text-white/60">{ENDERECO}<strong className="text-white">{data.slug}</strong></p>
              : <p className="mt-3 text-[13px] text-amber-300">Escolha o seu @ em Perfil para criar o endereço da loja.</p>}
          </div>
          {url && <div className="mt-2 grid grid-cols-4 gap-2">
            <button type="button" onClick={copiar} className={tile}>{copiado ? <Check size={20} className="text-emerald-400" aria-hidden="true"/> : <Copy size={20} aria-hidden="true"/>}{copiado ? 'Copiado' : 'Copiar'}</button>
            <button type="button" onClick={compartilhar} className={tile}><Share2 size={20} aria-hidden="true"/>Enviar</button>
            {form.active ? <a href={url} target="_blank" rel="noopener noreferrer" className={tile}><ExternalLink size={20} aria-hidden="true"/>Ver loja</a>
              : <button type="button" onClick={() => setAviso({ ok: false, texto: 'Ligue a loja para abrir a página.' })} className={tile + ' opacity-40'}><ExternalLink size={20} aria-hidden="true"/>Ver loja</button>}
            <Link to="/perfil" className={tile}><AtSign size={20} aria-hidden="true"/>Trocar @</Link>
          </div>}
        </section>

        {faltam.length > 0 && <section className="rounded-2xl border border-gray-200 bg-white p-4" aria-label="O que falta na loja">
          <h2 className="font-bold text-gray-900">Complete a sua loja <span className="font-normal text-gray-400">{passos.length - faltam.length} de {passos.length}</span></h2>
          <ul className="mt-1 divide-y divide-gray-100">{passos.map(([ok, nome, dica, alvo]) => <li key={nome}>
            <button type="button" onClick={() => irPara(alvo)} className="flex w-full items-center gap-3 py-2.5 text-left">
              {ok ? <CheckCircle2 size={18} className="shrink-0 text-emerald-600" aria-hidden="true"/> : <Circle size={18} className="shrink-0 text-gray-300" aria-hidden="true"/>}
              <span className="min-w-0 flex-1 text-sm"><span className={'font-semibold ' + (ok ? 'text-gray-400' : 'text-gray-900')}>{nome}</span>{ok ? <span className="sr-only"> (pronto)</span> : <span className="text-gray-500"> · {dica}</span>}</span>
              {!ok && <ChevronRight size={16} className="shrink-0 text-gray-300" aria-hidden="true"/>}</button></li>)}</ul>
        </section>}

        <section id="loja-atendimento" className="scroll-mt-20 rounded-2xl border border-gray-200 bg-white p-4 space-y-4">
          <h2 className="font-bold text-gray-900">Atendimento</h2>
          <label className="block text-sm font-semibold text-gray-700">WhatsApp da agência <span className="text-red-600">*</span>
            <input ref={campoZap} aria-invalid={erroZap || undefined} value={form.whatsapp || ''} onChange={e => { setErroZap(false); setAviso(null); set('whatsapp', mascara(e.target.value)) }} inputMode="tel" autoComplete="tel-national" placeholder="(88) 99999-9999" className={campo + (erroZap ? ' !border-red-500' : '')}/>
            <span className="mt-1 block text-xs font-normal text-gray-500">Aparece na loja. É por ele que os clientes pedem cotação.</span>
          </label>
          {!form.whatsapp && telPerfil && <button type="button" onClick={() => { setErroZap(false); setAviso(null); set('whatsapp', telPerfil) }} className="!mt-2 text-[13px] font-semibold text-brand">Usar o telefone do cadastro: {telPerfil}</button>}
          <label className="block text-sm font-semibold text-gray-700">Instagram
            <input value={form.instagram || ''} onChange={e => set('instagram', e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="@suaagencia" className={campo}/>
          </label>
          <label className="block text-sm font-semibold text-gray-700">Cidade
            <input value={form.city || ''} onChange={e => set('city', e.target.value)} maxLength={60} placeholder="Jijoca de Jericoacoara" className={campo}/>
          </label>
        </section>

        <section id="loja-aparencia" className="scroll-mt-20 rounded-2xl border border-gray-200 bg-white p-4 space-y-4">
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

        {/* Fica à mão enquanto houver mudança sem salvar (o canto é do assistente). */}
        <div className={pendente ? 'sticky bottom-4 z-20 mr-16 lg:mr-0' : ''}>
          <button type="submit" disabled={salvar.isPending || !pendente} className="w-full rounded-xl bg-brand py-3 font-bold text-white shadow-lg disabled:bg-gray-200 disabled:text-gray-500 disabled:shadow-none lg:w-auto lg:px-8">{salvar.isPending ? 'Salvando…' : pendente ? 'Salvar alterações' : 'Tudo salvo'}</button>
        </div>
      </form>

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

      <ResultadosLoja personalizada={data.store.personalizada}/>
      <MeusServicos/>
      {!data.store.personalizada && <ConvitePersonalizada/>}

      <PasseiosDaLoja catalogo={data.catalog || []} ativos={data.store.tour_ids || []} salvando={vitrine.isPending} onChange={ids => vitrine.mutate(ids)}/>
    </div>
    {aviso && <div role={aviso.ok ? 'status' : 'alert'} className="fixed inset-x-4 top-20 z-[60] mx-auto flex max-w-sm items-center gap-3 rounded-2xl bg-[#121214] px-4 py-3 text-sm font-semibold text-white shadow-xl">
      {aviso.ok ? <CheckCircle2 size={18} className="shrink-0 text-emerald-400" aria-hidden="true"/> : <X size={18} className="shrink-0 text-red-400" aria-hidden="true"/>}<span className="min-w-0 flex-1">{aviso.texto}</span>
      <button type="button" onClick={() => setAviso(null)} aria-label="Fechar aviso" className="text-white/60"><X size={16}/></button></div>}
  </div>
}

// Passeios da loja: os ativos aparecem na vitrine; o resto do catálogo da
// Turiva vira sugestão para ativar com um toque.
function PasseiosDaLoja({ catalogo, ativos, salvando, onChange }) {
  const porId = new Map(catalogo.map(t => [t.id, t]))
  const naLoja = ativos.map(id => porId.get(id)).filter(Boolean)
  const sugestoes = catalogo.filter(t => !ativos.includes(t.id))
  const [todas, setTodas] = useState(false)
  const visiveis = todas ? sugestoes : sugestoes.slice(0, 5)
  const brl = v => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
  const Linha = ({ t, acao }) => <li className="flex items-center gap-3 py-2.5">
    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-gray-100">{t.cover_image_url && <img src={t.cover_image_url} alt="" className="h-full w-full object-cover"/>}</div>
    <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-gray-900">{t.name}</p><p className="text-xs text-gray-500">{t.price_from ? 'a partir de ' + brl(t.price_from) : 'Sob cotação'}</p></div>
    {acao}
  </li>
  return <section className="min-w-0 rounded-2xl border border-gray-200 bg-white p-4 lg:col-start-1" aria-labelledby="passeios-loja">
    <h2 id="passeios-loja" className="scroll-mt-20 font-bold text-gray-900">Passeios da loja</h2>
    <p className="text-xs text-gray-500">Escolha o que aparece na sua loja. Isso não muda os pedidos que você recebe da Turiva.</p>
    <h3 className="mt-4 text-xs font-bold uppercase tracking-wide text-gray-400">Na sua loja ({naLoja.length})</h3>
    {naLoja.length ? <ul className="divide-y divide-gray-100">{naLoja.map(t => <Linha key={t.id} t={t} acao={
      <button type="button" disabled={salvando} onClick={() => onChange(ativos.filter(id => id !== t.id))} aria-label={'Remover ' + t.name + ' da loja'} className="grid h-9 w-9 place-items-center rounded-lg border border-gray-200 text-gray-500 hover:text-red-600"><X size={16}/></button>}/>)}</ul>
      : <p className="mt-2 rounded-lg bg-gray-50 p-3 text-sm text-gray-500">Nenhum passeio ainda. Ative abaixo os que você faz.</p>}
    {sugestoes.length > 0 && <>
      <h3 className="mt-5 text-xs font-bold uppercase tracking-wide text-gray-400">Sugestões da Turiva</h3>
      <ul className="divide-y divide-gray-100">{visiveis.map(t => <Linha key={t.id} t={t} acao={
        <button type="button" disabled={salvando} onClick={() => onChange([...ativos, t.id])} className="inline-flex h-9 items-center gap-1 rounded-lg bg-brand px-3 text-[13px] font-bold text-white disabled:opacity-60"><Plus size={15} aria-hidden="true"/>Ativar</button>}/>)}</ul>
      {sugestoes.length > 5 && <button type="button" onClick={() => setTodas(v => !v)} className="mt-2 h-10 w-full rounded-xl bg-gray-50 text-[13px] font-semibold text-gray-700">{todas ? 'Mostrar menos' : `Ver todas (${sugestoes.length})`}</button>}
    </>}
  </section>
}
