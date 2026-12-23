import { useEffect, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Store, Camera, Loader2, Copy, Check, ExternalLink, X, Share2, AtSign, Circle, CheckCircle2, ChevronRight, Eye, Pipette, Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import { PageSpinner } from '../components/ui/Spinner'
import ResultadosLoja from '../components/ResultadosLoja'
import MeusServicos from '../components/MeusServicos'
import { ConvitePersonalizada } from '../components/Mensalidade'
import PasseiosDaLoja from '../components/loja/PasseiosDaLoja'
import PreviaLoja from '../components/loja/PreviaLoja'
import { Bloco, Chave, Texto, campo } from '../components/loja/pecas'
import { quadrar, reduzir } from '../components/loja/imagem'

// Minha loja: a agência monta a própria lojinha (/loja/<slug> no app do
// turista). O cliente escolhe o passeio e pede a cotação no WhatsApp que a
// agência cadastra aqui; por isso a loja só liga com o WhatsApp preenchido.
// O logo é a foto do perfil e a capa usa o mesmo envio de capa do perfil. As
// ferramentas ficam em abas e a prévia é a própria loja (PreviaLoja).
// O painel roda em <domínio>/operador/: o app do turista fica na raiz do mesmo
// domínio (turivabrasil.com). No endereço github.io, fica em /giro-jeri.
const TURISTA_URL = import.meta.env.VITE_TURISTA_URL
  || (typeof window !== 'undefined' && !window.location.hostname.endsWith('github.io') && !/^(localhost|127\.)/.test(window.location.hostname)
    ? window.location.origin : 'https://turivabrasil.com')
const ENDERECO = TURISTA_URL.replace(/^https?:\/\//, '') + '/loja/'

const CORES = [['#e35400', 'Laranja'], ['#0e7c86', 'Verde-água'], ['#1d4ed8', 'Azul'], ['#7c3aed', 'Roxo'], ['#be185d', 'Rosa'], ['#15803d', 'Verde'], ['#111827', 'Preto']]
const mascara = d => { const n = d.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '').slice(0, 11); return n.length > 10 ? `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}` : n.length > 6 ? `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}` : n.length > 2 ? `(${n.slice(0, 2)}) ${n.slice(2)}` : n }

const paraForm = s => ({ ...s, whatsapp: mascara(s.whatsapp || '') })
// `completo` = API com as ferramentas novas (antes do deploy dela, os campos
// novos ficam escondidos e não são enviados).
const corpoDe = (f, completo) => ({ whatsapp: f.whatsapp || '', bio: f.bio || '', city: f.city || '', instagram: f.instagram || '', color: f.color || null,
  ...(completo ? { nome: f.nome || '', recado: f.recado || '', faixa_titulo: f.faixa_titulo || '', faixa_destaque: f.faixa_destaque || '', horario: f.horario || '', endereco: f.endereco || '', ocultar: f.ocultar || [] } : {}) })
const BLOCOS = [['montar', 'Montar meu passeio', 'Atalho para pedir um roteiro sob medida.'], ['translado', 'Pedir translado', 'Atalho para aeroporto, vila e pousada.'],
  ['faixa', 'Faixa com foto', 'A frase de boas-vindas em cima da sua capa.'], ['fotos', 'Fotos e vídeos', 'Suas últimas publicações no Descubra.'], ['como_funciona', 'Como funciona', 'Escolha, converse e combine.']]
const larga = () => window.matchMedia('(min-width: 1024px)')

export default function MinhaLoja() {
  const qc = useQueryClient()
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['minha-loja'], queryFn: () => api.getStore() })
  const { data: perfil } = useQuery({ queryKey: ['operator-profile'], queryFn: () => api.getProfile() })
  const servicos = useQuery({ queryKey: ['meus-servicos'], queryFn: () => api.getMyServices() })
  const [form, setForm] = useState(null)
  const [aba, setAba] = useState('visual')
  const [capa, setCapa] = useState(null)
  const [logo, setLogo] = useState(null) // { cheio, inteiro } quando precisa escolher
  const [aviso, setAviso] = useState(null)
  const [copiado, setCopiado] = useState(false)
  const [verPrevia, setVerPrevia] = useState(false)
  const [versao, setVersao] = useState(0) // passeios/fotos salvos: a prévia busca de novo
  const [pc, setPc] = useState(() => larga().matches)
  useEffect(() => { const m = larga(), f = () => setPc(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, [])

  useEffect(() => {
    if (data?.store && !form) setForm(paraForm(data.store))
  }, [data, form])
  const campoZap = useRef(null)
  const [erroZap, setErroZap] = useState(false)
  // O aviso aparece flutuando: antes ficava no fim do formulário, fora da tela.
  useEffect(() => {
    if (!aviso) return
    const t = setTimeout(() => setAviso(null), aviso.ok ? 3000 : 7000)
    return () => clearTimeout(t)
  }, [aviso])
  const falhou = padrao => e => setAviso({ ok: false, texto: e.message || padrao })
  const guardar = store => qc.setQueryData(['minha-loja'], old => ({ ...old, store: { ...store, destaque_ids: store.destaque_ids || old.store.destaque_ids } }))

  // Vitrine (passeios, ordem, destaques e preços): salva na hora.
  const vitrine = useMutation({
    mutationFn: corpo => api.saveStore(corpo),
    onMutate: corpo => { const antes = qc.getQueryData(['minha-loja']); guardar({ ...antes.store, ...corpo }); return antes },
    onSuccess: r => { guardar(r.store); setVersao(v => v + 1) },
    onError: (e, _c, antes) => { if (antes) qc.setQueryData(['minha-loja'], antes); falhou('Não foi possível atualizar os passeios.')(e) },
  })
  const salvar = useMutation({
    mutationFn: body => api.saveStore(body),
    onSuccess: r => { guardar(r.store); setForm(paraForm(r.store)); setAviso({ ok: true, texto: 'Loja salva.' }) },
    onError: falhou('Não foi possível salvar.'),
  })
  // Desligar manda só a situação: não depende dos campos em edição nem os perde.
  const situacao = useMutation({
    mutationFn: ({ active, body }) => api.saveStore({ ...body, active }),
    onSuccess: (r, { active }) => {
      guardar(r.store)
      setForm(f => active ? paraForm(r.store) : { ...f, active: false })
      setAviso({ ok: true, texto: active ? 'Sua loja está no ar.' : 'Loja desligada.' })
    },
    onError: falhou('Não foi possível mudar a situação da loja.'),
  })
  const enviarCapa = useMutation({
    mutationFn: foto => foto ? api.uploadCover(foto) : api.removeCover(),
    onSuccess: r => { setCapa(null); qc.setQueryData(['minha-loja'], old => ({ ...old, cover_url: r.url || null })); setVersao(v => v + 1); setAviso({ ok: true, texto: r.url ? 'Capa atualizada.' : 'Capa removida.' }) },
    onError: e => { setCapa(null); falhou('Não foi possível enviar a capa.')(e) },
  })
  const enviarLogo = useMutation({
    mutationFn: foto => api.uploadPhoto(foto),
    onSuccess: r => { setLogo(null); qc.setQueryData(['operator-profile'], old => old && { ...old, profile_photo_url: r.url }); qc.invalidateQueries({ queryKey: ['operator-profile'] }); setVersao(v => v + 1); setAviso({ ok: true, texto: 'Logo atualizado.' }) },
    onError: falhou('Não foi possível enviar o logo.'),
  })

  if (isError && !data) return <div className="mx-auto max-w-md p-8 text-center"><Store className="mx-auto mb-2 text-gray-300" size={36}/><p className="font-semibold text-gray-900">Não foi possível carregar a sua loja.</p>
    <button type="button" onClick={() => refetch()} className="mt-3 rounded-xl bg-gray-900 px-5 py-2.5 text-sm font-bold text-white">Tentar de novo</button></div>
  if (isLoading || !form) return <PageSpinner />
  if (data?.available === false) return <div className="max-w-2xl mx-auto p-6 text-center text-gray-600"><Store className="mx-auto mb-2 text-gray-300" size={36}/>A lojinha ainda não foi liberada. Avise o administrador da Turiva.</div>

  const url = data.slug ? `${TURISTA_URL}/loja/${data.slug}` : null
  const completo = Array.isArray(data.store.ocultar)
  const personalizada = data.store.personalizada
  const cor = form.color || '#e35400'
  const corPropria = !CORES.some(([c]) => c === cor)
  const telPerfil = /^\+?[\d\s().-]{10,20}$/.test(perfil?.phone || '') ? mascara(perfil.phone) : ''
  const capaAtual = capa || data.cover_url
  const set = (k, v) => { setForm(f => ({ ...f, [k]: v })) }
  const corpo = () => corpoDe(form, completo)
  const pendente = JSON.stringify(corpo()) !== JSON.stringify(corpoDe(paraForm(data.store), completo))
  const zapOk = /^\d{10,11}$/.test((form.whatsapp || '').replace(/\D/g, ''))
  const irPara = nova => { setAba(nova); setTimeout(() => document.getElementById('ferramentas-loja')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0) }
  function pedirZap() {
    setErroZap(true)
    setAviso({ ok: false, texto: 'Informe o WhatsApp da agência com DDD.' })
    irPara('contato'); setTimeout(() => campoZap.current?.focus({ preventScroll: true }), 0)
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
  async function trocarLogo(e) {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    try { const q = await quadrar(f); if (q.inteiro) setLogo(q); else enviarLogo.mutate(q.cheio) } catch (err) { setAviso({ ok: false, texto: err.message }) }
  }
  async function copiar() {
    try { await navigator.clipboard.writeText(url); setCopiado(true); setTimeout(() => setCopiado(false), 2000) }
    catch { setAviso({ ok: false, texto: 'O aparelho bloqueou a cópia. Segure o endereço para copiar.' }) }
  }
  async function compartilhar() {
    if (!navigator.share) return copiar()
    try { await navigator.share({ title: form.nome || perfil?.full_name || 'Minha loja', url }) } catch { /* cancelado */ }
  }
  const proprios = (servicos.data?.services || []).filter(s => s.status === 'approved')
  const passeiosNaLoja = (data.store.tour_ids || []).filter(id => (data.catalog || []).some(t => t.id === id)).length + proprios.length
  const passos = [
    [zapOk, 'WhatsApp da agência', 'obrigatório para ligar', 'contato'],
    ...(perfil ? [[!!perfil.profile_photo_url, 'Logo', 'a marca da sua agência', 'visual']] : []),
    [passeiosNaLoja > 0, 'Passeios na loja', 'escolha o que você vende', 'passeios'],
    [!!(form.bio || '').trim(), 'Descrição', 'conte o que você faz', 'textos'],
    [!!capaAtual, 'Foto de capa', 'deixa a loja com a sua cara', 'visual'],
  ]
  const faltam = passos.filter(([ok]) => !ok)
  // O que a prévia mostra agora: o salvo mais o que está sendo editado.
  const { tour_ids, destaque_ids, ...salvo } = data.store // eslint-disable-line no-unused-vars
  const rascunho = { ...salvo, ...corpo(), instagram: (form.instagram || '').replace(/^@/, '') || null, nome: (form.nome || '').trim() || null, whatsapp: null, cover_url: capaAtual || null }
  const abas = [['visual', 'Visual'], ['textos', 'Textos'], ['passeios', 'Passeios'], ['contato', 'Contato'], ['resultados', 'Resultados']]
  const previa = url && <PreviaLoja url={url} loja={rascunho} foto={perfil?.profile_photo_url} versao={versao} className="h-full w-full"/>

  const tile = 'flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-2xl bg-white/[0.07] py-3.5 text-[12px] font-semibold text-white/90 active:bg-white/15'

  return <div className="mx-auto max-w-5xl lg:p-6">
    <div className="mb-5 hidden lg:block"><h1 className="text-xl font-bold text-gray-900">Minha loja</h1>
      <p className="text-sm text-gray-500">Uma página da sua agência para divulgar no Instagram e no WhatsApp. O cliente escolhe o passeio e pede a cotação direto no seu WhatsApp.</p></div>

    {/* grid-cols-1: sem ele, no celular a coluna crescia até caber o nome mais
        comprido dos serviços e a tela saía cortada. */}
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="min-w-0 space-y-5">
        {/* Situação da loja + link, no estilo dos outros painéis */}
        <section className="rounded-3xl bg-[#121214] p-3 text-white" aria-label="Situação da loja">
          <div className="rounded-2xl bg-white/[0.07] p-4">
            <div className="flex items-center gap-3">
              <span className={'h-2.5 w-2.5 shrink-0 rounded-full ' + (form.active ? 'bg-emerald-400' : 'bg-white/30')} aria-hidden="true"/>
              <p className="min-w-0 flex-1 text-[16px] font-bold leading-tight">{form.active ? 'Sua loja está no ar' : 'Sua loja está desligada'}</p>
              <button type="button" disabled={situacao.isPending} onClick={alternarLoja}
                className={'inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-4 text-[13px] font-bold disabled:opacity-60 ' + (form.active ? 'bg-white/10 text-white' : 'bg-brand text-white')}>{situacao.isPending && <Loader2 size={14} className="animate-spin"/>}{form.active ? 'Desligar' : 'Ligar loja'}</button>
            </div>
            {personalizada && <p className="mt-1 text-[12px] font-semibold text-emerald-300">Loja personalizada com a sua marca</p>}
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
          <ul className="mt-1 divide-y divide-gray-100">{faltam.map(([, nome, dica, alvo]) => <li key={nome}>
            <button type="button" onClick={() => irPara(alvo)} className="flex min-h-[44px] w-full items-center gap-3 py-2 text-left">
              <Circle size={18} className="shrink-0 text-gray-300" aria-hidden="true"/>
              <span className="min-w-0 flex-1 text-sm"><span className="font-semibold text-gray-900">{nome}</span><span className="text-gray-500"> · {dica}</span></span>
              <ChevronRight size={16} className="shrink-0 text-gray-300" aria-hidden="true"/></button></li>)}</ul>
        </section>}

        <div id="ferramentas-loja" role="tablist" aria-label="Ferramentas da loja" className="-mx-4 flex scroll-mt-20 gap-2 overflow-x-auto px-4 scrollbar-hide lg:mx-0 lg:px-0">{abas.map(([k, nome]) =>
          <button key={k} type="button" role="tab" id={'aba-' + k} aria-selected={aba === k} aria-controls="painel-loja" onClick={e => { setAba(k); e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' }) }}
            className={'h-11 shrink-0 rounded-full px-5 text-[14px] font-bold ' + (aba === k ? 'bg-[#121214] text-white' : 'border border-gray-200 bg-white text-gray-600')}>{nome}</button>)}</div>

        <div id="painel-loja" role="tabpanel" aria-labelledby={'aba-' + aba} className="space-y-5">
        <form className={['passeios', 'resultados'].includes(aba) ? 'hidden' : 'space-y-5'} onSubmit={enviarForm}>
          {aba === 'visual' && <>
            <Bloco titulo="Sua marca">
              <div className="flex items-center gap-4">
                <span className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-2xl border border-gray-200 text-3xl font-extrabold text-white" style={{ background: perfil?.profile_photo_url ? '#fff' : cor }}>
                  {perfil?.profile_photo_url ? <img src={perfil.profile_photo_url} alt="Logo atual" className="h-full w-full object-cover"/> : (form.nome || perfil?.full_name || '?')[0]}</span>
                <div className="min-w-0 flex-1"><label className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-gray-200 px-4 text-sm font-bold text-gray-800 focus-within:ring-2 focus-within:ring-brand/40">
                  {enviarLogo.isPending ? <Loader2 size={16} className="animate-spin"/> : <Camera size={16} aria-hidden="true"/>}{perfil?.profile_photo_url ? 'Trocar logo' : 'Enviar logo'}
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={trocarLogo} disabled={enviarLogo.isPending} className="sr-only"/></label>
                  <p className="mt-1.5 text-xs text-gray-500">É também a foto do seu perfil na Turiva.</p></div>
              </div>
              {completo && <Texto rotulo="Nome da loja" valor={form.nome} onChange={v => set('nome', v)} max={60} placeholder={perfil?.full_name || ''} dica="Vazio, aparece o nome do seu cadastro."/>}
            </Bloco>
            <Bloco titulo="Cor da loja" dica="Topo, botões e detalhes seguem esta cor.">
              <div className="flex flex-wrap gap-3">{CORES.map(([c, nome]) => <button key={c} type="button" onClick={() => set('color', c)} aria-label={nome} aria-pressed={cor === c}
                className={'h-10 w-10 rounded-full ring-offset-2 ' + (cor === c ? 'ring-2 ring-gray-900' : '')} style={{ background: c }}/>)}
                {completo && <label className={'relative grid h-10 w-10 cursor-pointer place-items-center rounded-full text-white ring-offset-2 focus-within:ring-2 focus-within:ring-gray-900 ' + (corPropria ? 'ring-2 ring-gray-900' : '')}
                  style={{ background: corPropria ? cor : 'conic-gradient(#e11d48,#f59e0b,#16a34a,#0891b2,#4f46e5,#c026d3,#e11d48)' }}><Pipette size={16} aria-hidden="true" className="drop-shadow"/>
                  <input type="color" value={cor} onChange={e => set('color', e.target.value)} aria-label="Escolher outra cor" className="absolute inset-0 h-full w-full cursor-pointer opacity-0"/></label>}</div>
              {completo && <p className="text-xs text-gray-500">Toque no último círculo para usar a cor exata da sua marca. Cor muito clara é escurecida um pouco, para o texto branco aparecer.</p>}
            </Bloco>
            <Bloco titulo="Foto de capa" dica={personalizada ? 'Aparece na faixa da loja e na prévia do link no WhatsApp.' : 'Aparece no topo da loja.'}>
              <label className="relative flex h-36 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-dashed border-gray-300 text-sm font-semibold text-gray-600 focus-within:ring-2 focus-within:ring-brand/40" style={capaAtual ? undefined : { background: cor + '1a' }}>
                {capaAtual && <img src={capaAtual} alt="" className="absolute inset-0 h-full w-full object-cover"/>}
                <span className="relative inline-flex items-center gap-2 rounded-lg bg-white/90 px-3 py-2 shadow-sm">{enviarCapa.isPending ? <Loader2 size={16} className="animate-spin"/> : <Camera size={16}/>}{capaAtual ? 'Trocar capa' : 'Enviar capa'}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={trocarCapa} disabled={enviarCapa.isPending} className="sr-only"/>
              </label>
              {completo && data.cover_url && !capa && <button type="button" disabled={enviarCapa.isPending} onClick={() => { if (window.confirm('Remover a foto de capa? Ela também sai do seu perfil.')) enviarCapa.mutate(null) }} className="inline-flex h-10 items-center gap-2 text-sm font-semibold text-red-600"><Trash2 size={15} aria-hidden="true"/>Remover capa</button>}
            </Bloco>
          </>}

          {aba === 'textos' && <>
            <Bloco titulo="Textos da loja">
              <Texto rotulo="Descrição" valor={form.bio} onChange={v => set('bio', v)} max={280} linhas={4} placeholder="Ex.: Passeios de buggy e 4x4 por Jeri e lagoas, com guias da região."/>
              {completo && personalizada && <>
                <Texto rotulo="Recado em destaque" valor={form.recado} onChange={v => set('recado', v)} max={140} linhas={2} placeholder="Ex.: Atendimento normal no feriado." dica="Aparece no topo da loja. Vazio, não aparece."/>
                <Texto rotulo="Frase da faixa" valor={form.faixa_titulo} onChange={v => set('faixa_titulo', v)} max={40} placeholder="As melhores experiências"/>
                <Texto rotulo="Complemento da frase" valor={form.faixa_destaque} onChange={v => set('faixa_destaque', v)} max={40} placeholder={form.city ? 'em ' + form.city : 'com ' + (form.nome || perfil?.full_name || 'sua agência')} dica="Fica em cima da foto de capa, na cor da loja."/></>}
            </Bloco>
            {completo && personalizada && <Bloco titulo="O que aparece na loja" dica="Desligue o que você não usa.">
              <div className="!mt-1 divide-y divide-gray-100">{BLOCOS.map(([k, nome, dica]) => { const on = !(form.ocultar || []).includes(k)
                return <Chave key={k} rotulo={nome} dica={dica} ligada={on} onChange={v => set('ocultar', BLOCOS.map(b => b[0]).filter(b => b === k ? !v : (form.ocultar || []).includes(b)))}/> })}</div>
            </Bloco>}
          </>}

          {aba === 'contato' && <Bloco titulo="Atendimento">
            <label className="block text-sm font-semibold text-gray-700">WhatsApp da agência <span className="text-red-600">*</span>
              <input ref={campoZap} aria-invalid={erroZap || undefined} value={form.whatsapp || ''} onChange={e => { setErroZap(false); setAviso(null); set('whatsapp', mascara(e.target.value)) }} inputMode="tel" autoComplete="tel-national" placeholder="(88) 99999-9999" className={campo + (erroZap ? ' !border-red-500' : '')}/>
              <span className="mt-1 block text-xs font-normal text-gray-500">Aparece na loja. É por ele que os clientes falam com você.</span>
            </label>
            {!form.whatsapp && telPerfil && <button type="button" onClick={() => { setErroZap(false); setAviso(null); set('whatsapp', telPerfil) }} className="!mt-2 text-[13px] font-semibold text-brand">Usar o telefone do cadastro: {telPerfil}</button>}
            <Texto rotulo="Instagram" valor={form.instagram} onChange={v => set('instagram', v)} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="@suaagencia"/>
            <Texto rotulo="Cidade" valor={form.city} onChange={v => set('city', v)} max={60} placeholder="Jijoca de Jericoacoara"/>
            {completo && personalizada && <>
              <Texto rotulo="Horário de atendimento" valor={form.horario} onChange={v => set('horario', v)} max={80} placeholder="Ex.: Todos os dias, das 8h às 20h"/>
              <Texto rotulo="Endereço" valor={form.endereco} onChange={v => set('endereco', v)} max={140} placeholder="Ex.: Rua Principal, perto da praça" dica="Vazio, não aparece."/></>}
          </Bloco>}
        </form>

        {aba === 'passeios' && <>
          <PasseiosDaLoja catalogo={data.catalog || []} proprios={proprios} loja={data.store} completo={completo} salvando={vitrine.isPending} onChange={c => vitrine.mutate(c)}/>
          <MeusServicos/>
        </>}
        {aba === 'resultados' && <ResultadosLoja personalizada={personalizada}/>}
        </div>
        {!personalizada && <ConvitePersonalizada/>}

        {/* Prévia (no celular) e salvar ficam à mão (o canto é do assistente). */}
        {(pendente || (!pc && url)) && <div className="sticky bottom-4 z-20 mr-16 flex gap-2 lg:mr-0">
          {!pc && url && <button type="button" onClick={() => setVerPrevia(true)} className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#121214] px-5 text-sm font-bold text-white shadow-lg"><Eye size={17} aria-hidden="true"/>Prévia</button>}
          {pendente && <button type="button" onClick={enviarForm} disabled={salvar.isPending} className="h-12 flex-1 rounded-xl bg-brand px-4 text-sm font-bold text-white shadow-lg disabled:opacity-60 lg:flex-none lg:px-8">{salvar.isPending ? 'Salvando…' : 'Salvar alterações'}</button>}
        </div>}
      </div>

      {/* No computador, a loja de verdade ao lado, mudando enquanto a agência edita. */}
      {pc && url && <aside className="sticky top-4 self-start" aria-label="Prévia da loja">
        <p className="mb-2 text-xs font-bold uppercase tracking-wide text-gray-400">Prévia{pendente ? ' · ainda não salvo' : ''}</p>
        <div className="h-[calc(100vh-8rem)] max-h-[720px] overflow-hidden rounded-[30px] border-[7px] border-[#121214] shadow-xl">{previa}</div>
      </aside>}
    </div>

    {verPrevia && !pc && <div role="dialog" aria-modal="true" aria-label="Prévia da loja" className="fixed inset-0 z-[70] flex flex-col bg-[#121214]">
      <div className="flex h-14 shrink-0 items-center gap-3 px-4 text-white"><p className="min-w-0 flex-1 truncate text-sm font-bold">Prévia da loja{pendente && <span className="font-normal text-white/60"> · ainda não salvo</span>}</p>
        <button type="button" autoFocus onClick={() => setVerPrevia(false)} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-white/10 px-4 text-sm font-bold"><X size={16} aria-hidden="true"/>Fechar</button></div>
      <div className="min-h-0 flex-1">{previa}</div>
    </div>}

    {logo && <div role="dialog" aria-modal="true" aria-labelledby="titulo-logo" className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 sm:items-center"><div className="w-full rounded-t-3xl bg-white p-5 sm:max-w-md sm:rounded-3xl">
      <h2 id="titulo-logo" className="text-lg font-bold text-gray-900">Como mostrar o logo?</h2><p className="text-sm text-gray-500">A sua imagem não é quadrada. Toque na que ficou melhor.</p>
      <div className="mt-4 grid grid-cols-2 gap-3">{[['inteiro', 'Imagem inteira'], ['cheio', 'Preencher']].map(([k, nome]) => <button key={k} type="button" disabled={enviarLogo.isPending} onClick={() => enviarLogo.mutate(logo[k])} className="rounded-2xl border border-gray-200 p-3 text-sm font-bold text-gray-800 disabled:opacity-50">
        <img src={logo[k]} alt="" className="aspect-square w-full rounded-xl border border-gray-100"/><span className="mt-2 block">{nome}</span></button>)}</div>
      <button type="button" onClick={() => setLogo(null)} className="mt-4 h-11 w-full rounded-xl bg-gray-100 text-sm font-bold text-gray-700">{enviarLogo.isPending ? 'Enviando…' : 'Cancelar'}</button></div></div>}
    {aviso && <div role={aviso.ok ? 'status' : 'alert'} className="fixed inset-x-4 top-20 z-[60] mx-auto flex max-w-sm items-center gap-3 rounded-2xl bg-[#121214] px-4 py-3 text-sm font-semibold text-white shadow-xl">
      {aviso.ok ? <CheckCircle2 size={18} className="shrink-0 text-emerald-400" aria-hidden="true"/> : <X size={18} className="shrink-0 text-red-400" aria-hidden="true"/>}<span className="min-w-0 flex-1">{aviso.texto}</span>
      <button type="button" onClick={() => setAviso(null)} aria-label="Fechar aviso" className="text-white/60"><X size={16}/></button></div>}
  </div>
}
