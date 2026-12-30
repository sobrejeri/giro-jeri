import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Check, CheckCircle2, Clock, Gift, Loader2, MessageCircle, Store, AlertTriangle, XCircle } from 'lucide-react'
import { api } from '../lib/api'
import { arrobaDe, formatDoc, mascaraFone } from '../lib/documento'
import { TURISTA_URL, loginDoCliente } from '../lib/enderecoSite'
import { emMeses, linkZap, resumoPlano } from '../lib/mensalidade'
import ComparaPlanos from '../components/ComparaPlanos'
import CodigoZap, { useEspera } from '../components/CodigoZap'

// Cadastro de agência por link: confirma o WhatsApp, preenche os dados e espera a
// análise do admin. A conta do painel só nasce quando o cadastro é aprovado.
const GUARDADO = 'turiva_cadastro_agencia'
const ler = () => { try { return JSON.parse(sessionStorage.getItem(GUARDADO)) || {} } catch { return {} } }
const guardar = (v) => { try { sessionStorage.setItem(GUARDADO, JSON.stringify({ ...ler(), ...v })) } catch { /* sem armazenamento */ } }
const LOJA = TURISTA_URL.replace(/^https?:\/\//, '') + '/loja/'
// Mantém os destinos principais juntos; demais locais em ordem alfabética.
const ORDEM_LOCAIS = ['Jericoacoara', 'Praia do Preá', 'Jijoca de Jericoacoara']
const indiceLocal = (nome) => { const i = ORDEM_LOCAIS.indexOf(nome); return i < 0 ? ORDEM_LOCAIS.length : i }
const compararLocais = (a, b) => indiceLocal(a.name) - indiceLocal(b.name) || a.name.localeCompare(b.name, 'pt-BR')
const ZERADO = { agencia: '', documento: '', username: '', responsavel: '', email: '', region_ids: [], pacote: null, cadastur: '', instagram: '', mensagem: '', aceite: false }
const campo = 'mt-1.5 block h-12 w-full rounded-xl border bg-white px-3.5 text-[16px] font-medium text-gray-900 placeholder:font-normal placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-brand/30 '
const botao = 'flex h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-brand text-[16px] font-bold text-white disabled:opacity-50'
const brl = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: Number(v) % 1 ? 2 : 0 })
const quando = (iso) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(', ', ' às ')

const Erro = ({ children }) => (children ? <p role="alert" className="mt-2 flex items-start gap-1.5 text-[14px] font-semibold text-red-600"><AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true"/>{children}</p> : null)
const Titulo = ({ titulo, children }) => <><h2 className="text-[21px] font-extrabold leading-tight text-gray-900">{titulo}</h2>{children && <p className="mt-1.5 text-[15px] leading-relaxed text-gray-600">{children}</p>}</>

// ── Planos ──────────────────────────────────────────────────────────────────
// O mês grátis e os planos lado a lado, nas etapas 1 e 2. Preço e botão de
// escolher só no plano que o admin precificou. A escolha é uma só na tela toda.
const Gratis = ({ dias, className = '' }) => (dias > 0 ? <div className={'flex items-center gap-3 rounded-2xl bg-brand p-4 text-white ' + className}><Gift size={26} className="shrink-0" aria-hidden="true"/>
  <p className="text-[14px] leading-snug"><strong className="block text-[17px] font-extrabold leading-tight">{emMeses(dias)} grátis no plano Completo</strong>Começa quando o cadastro é aprovado. Sem cartão.</p></div> : null)
function Comparativo({ info, escolhido, onEscolher, escuro = false }) {
  const comPreco = info.planos.length > 0
  const base = 'mt-2 flex min-h-[40px] w-full items-center justify-center gap-1 rounded-xl px-1 text-[13px] font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand '
  return <>
    <ComparaPlanos escuro={escuro} planos={info.planos} desconto={info.desconto_anual} comissao={info.comissao} sinal={info.escolhe_sinal} sinalPadrao={info.sinal_padrao} topo={(id, nome) => (info.planos.some((p) => p.id === id) ? <button type="button" aria-pressed={escolhido === id} aria-label={(escolhido === id ? 'Escolhido: ' : 'Escolher ') + nome} onClick={() => onEscolher(id)}
      className={base + (escolhido === id ? 'bg-brand text-white' : escuro ? 'border border-white/30 text-white' : 'border border-gray-300 text-gray-900')}>{escolhido === id && <Check size={15} strokeWidth={3} aria-hidden="true"/>}{escolhido === id ? 'Escolhido' : 'Escolher'}</button> : null)}/>
    <p className={'mt-3 text-[13px] leading-relaxed ' + (escuro ? 'text-white/60' : 'text-gray-600')}>{info.dias_gratis > 0 ? (comPreco ? 'Escolher agora é opcional: você' : 'Você') + ' decide quando o período grátis terminar, sem cobrança automática.' : 'Nada é cobrado agora: o plano é combinado na aprovação.'} Zero comissão vale para as vendas na sua loja; a taxa do Mercado Pago é à parte.</p>
  </>
}

// ── Etapa 1: WhatsApp ───────────────────────────────────────────────────────
function Confirmar({ onPronto, onReconhecido, plano }) {
  const [phone, setPhone] = useState(() => ler().phone || '')
  const [enviado, setEnviado] = useState(false)
  const [espera, setEspera] = useEspera()
  // Número que já tem conta: a página leva para o login certo.
  const conhecido = (e) => { if (e.dados?.code !== 'numero_em_uso') return false; onReconhecido(e.dados.tipo, phone); return true }
  const pedir = useMutation({ mutationFn: () => api.cadastroCodigo(phone), onSuccess: (r) => { guardar({ phone }); setEnviado(true); conferir.reset(); setEspera(r?.retry_after || 60) },
    onError: (e) => { if (!conhecido(e) && e.status === 429 && e.dados?.retry_after <= 60) { setEspera(e.dados.retry_after); setEnviado(true) } } })
  const conferir = useMutation({ mutationFn: (code) => api.cadastroConferir({ phone, code }), onSuccess: (r) => onPronto(r.token, r.cadastro), onError: conhecido })

  if (!enviado) return <form onSubmit={(e) => { e.preventDefault(); pedir.mutate() }}>
    <Titulo titulo="Comece pelo WhatsApp da agência">Enviamos um código de 6 números para confirmar. É por ele que você recebe a resposta do cadastro.</Titulo>
    {plano && <p role="status" className="mt-3 flex items-center gap-2 rounded-xl bg-gray-100 px-3 py-2.5 text-[14px] text-gray-700"><Check size={16} className="shrink-0 text-emerald-600" aria-hidden="true"/><span>Plano escolhido: <strong className="text-gray-900">{plano.nome}</strong></span></p>}
    <label className="mt-5 block text-[14px] font-bold text-gray-800">WhatsApp com DDD
      <input type="tel" inputMode="tel" autoComplete="tel-national" required autoFocus value={phone} onChange={(e) => { setPhone(mascaraFone(e.target.value)); pedir.reset() }} placeholder="(88) 99999-9999" className={campo + (pedir.isError ? 'border-red-400' : 'border-gray-300')}/></label>
    <Erro>{pedir.error?.message}</Erro>
    <button type="submit" disabled={pedir.isPending || phone.replace(/\D/g, '').length < 10} className={botao + ' mt-5'}>{pedir.isPending ? <><Loader2 size={19} className="animate-spin" aria-hidden="true"/>Enviando…</> : <><MessageCircle size={19} aria-hidden="true"/>Receber código</>}</button>
    <p className="mt-3 text-center text-[13px] text-gray-500">Já enviou o cadastro? Confirme o mesmo número para ver a resposta.</p>
  </form>
  return <CodigoZap destino={phone} pedir={pedir} conferir={conferir} espera={espera} onTrocar={() => { setEnviado(false); pedir.reset(); conferir.reset() }}/>
}

// ── Etapa 2: dados ──────────────────────────────────────────────────────────
const Bloco = ({ titulo, children }) => <fieldset className="border-t border-gray-200 pt-5"><legend className="float-left mb-3 w-full text-[17px] font-extrabold text-gray-900">{titulo}</legend><div className="clear-both space-y-4">{children}</div></fieldset>
function Dados({ token, inicial, motivo, info, pacote, onPacote, onEnviado, onVenceu, onReconhecido, onTrocar }) {
  const [f, setF] = useState(() => ({ ...ZERADO, ...(inicial ? { ...inicial, documento: formatDoc(inicial.documento) } : ler().rascunho || {}), aceite: false }))
  const [arrobaMexida, setMexida] = useState(!!f.username)
  const [extras, setExtras] = useState(!!(f.cadastur || f.instagram || f.mensagem))
  const [estado,setEstado]=useState(''),[buscaCidade,setBuscaCidade]=useState(''),[limiteLocais,setLimiteLocais]=useState(80)
  const form = useRef(null)
  const set = (k, v) => setF((a) => {
    const n = { ...a, [k]: v }
    if (k === 'agencia' && !arrobaMexida) n.username = arrobaDe(v)
    guardar({ rascunho: { ...n, pacote } })
    return n
  })
  // Voltou para corrigir: o plano do envio anterior continua marcado.
  useEffect(() => { if (!pacote && inicial?.pacote) onPacote(inicial.pacote) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const enviar = useMutation({ mutationFn: () => api.cadastroEnviar({ token, ...f, ...(info.cooperativa ? { cooperativa: f.cooperativa || null } : { cooperativa: undefined }), pacote, instagram: (f.instagram || '').replace(/\s/g, '') }), onSuccess: (r) => { guardar({ rascunho: null }); onEnviado(r.cadastro) },
    onError: (e) => { if (e.dados?.code === 'confirmar_de_novo') return onVenceu(e.message); if (e.dados?.code === 'numero_em_uso') return onReconhecido(e.dados.tipo); const el = form.current?.querySelector(`[name="${e.dados?.campo}"]`); el?.scrollIntoView({ behavior: 'smooth', block: 'center' }); el?.focus?.({ preventScroll: true }) } })
  const errado = enviar.error?.dados?.campo
  // Campo escondido em "Mais informações", ou erro geral: aparece junto do botão.
  const noCampo = ['agencia', 'documento', 'username', 'responsavel', 'email', 'region_ids'].includes(errado) || (extras && ['cadastur', 'instagram'].includes(errado))
  const texto = (k, rotulo, resto = {}) => { const { dica, mudar, ...p } = resto; return <label className="block text-[14px] font-bold text-gray-800">{rotulo}
    <input name={k} value={f[k] || ''} onChange={(e) => { if (errado === k) enviar.reset(); set(k, mudar ? mudar(e.target.value) : e.target.value) }} required aria-invalid={errado === k} className={campo + (errado === k ? 'border-red-400' : 'border-gray-300')} {...p}/>
    {errado === k ? <Erro>{enviar.error.message}</Erro> : dica && <span className="mt-1 block text-[13px] font-normal text-gray-500">{dica}</span>}</label> }
  const chaveLocal=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
  const termos=chaveLocal(buscaCidade).split(/[^a-z0-9]+/).filter(Boolean)
  const locaisFiltrados=[...info.regioes].filter(r=>(!estado||(r.state||'Outras regiões')===estado)&&termos.every(t=>chaveLocal([r.name,r.city,r.state].join(' ')).includes(t))).sort(compararLocais)
  const cidade = (id) => { if (errado === 'region_ids') enviar.reset(); set('region_ids', f.region_ids.includes(id) ? f.region_ids.filter((x) => x !== id) : [...f.region_ids, id]) }

  return <form ref={form} onSubmit={(e) => { e.preventDefault(); enviar.mutate() }} className="space-y-6">
    <div>{motivo ? <><Titulo titulo="Falta um ajuste no cadastro"/><p className="mt-3 whitespace-pre-line rounded-2xl border border-amber-300 bg-amber-50 p-4 text-[15px] text-amber-950"><strong className="block">O que corrigir</strong>{motivo}</p></>
      : <><Titulo titulo="Agora, os dados da agência">Preencha e envie para análise.</Titulo>
        <p className="mt-3 flex items-center gap-2.5 rounded-xl bg-gray-100 px-3 py-1.5 text-[14px] text-gray-700"><Check size={18} className="shrink-0 text-emerald-600" aria-hidden="true"/><span className="min-w-0 flex-1 leading-snug">WhatsApp confirmado{ler().phone && <strong className="block text-gray-900">{ler().phone}</strong>}</span><button type="button" onClick={onTrocar} className="h-11 shrink-0 px-1 font-bold text-brand-600">Trocar</button></p></>}</div>
    <Bloco titulo="A agência">
      {texto('agencia', 'Nome da agência', { maxLength: 120, autoComplete: 'organization', placeholder: 'Como o cliente conhece', autoFocus: !motivo })}
      {texto('documento', 'CNPJ ou CPF', { inputMode: 'numeric', mudar: formatDoc, placeholder: '00.000.000/0000-00', dica: 'É com ele que você entra no painel.' })}
      {texto('username', 'Seu @ na Turiva', { maxLength: 31, autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false, mudar: (v) => { setMexida(true); return v.toLowerCase().replace(/^@|\s/g, '') }, placeholder: 'suaagencia',
        dica: <>Vira o link da sua loja: <strong className="break-all font-semibold text-gray-800">{LOJA}{f.username || 'suaagencia'}</strong></> })}
    </Bloco>
    {info.cooperativa && <Bloco titulo="Quem faz os serviços">
      <div className="space-y-2.5">{[['', 'Agência', 'Atende com a própria equipe ou com parceiros.'], ['driver', 'Cooperativa de motoristas', 'Cada pedido segue a ordem da fila, por veículo.'], ['guide', 'Cooperativa de guias', 'Cada pedido segue a ordem da fila, por serviço.'], ['outro', 'Cooperativa com outra categoria', 'Fotógrafos, condutores, pilotos ou equipe mista.']].map(([v, t, x]) => { const on = (f.cooperativa || '') === v
        return <button key={v} type="button" aria-pressed={on} onClick={() => set('cooperativa', v || null)} className={'flex w-full items-start gap-3 rounded-2xl border-2 px-4 py-3 text-left ' + (on ? 'border-[#121214]' : 'border-gray-200')}>
          <span aria-hidden="true" className={'mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ' + (on ? 'border-[#121214] bg-[#121214] text-white' : 'border-gray-300')}>{on && <Check size={12} strokeWidth={3.5}/>}</span>
          <span className="min-w-0 flex-1"><strong className="block text-[15px] text-gray-900">{t}</strong><span className="block text-[14px] leading-snug text-gray-600">{x}</span></span></button> })}</div>
    </Bloco>}
    <Bloco titulo="Quem responde por ela">
      {texto('responsavel', 'Nome completo', { maxLength: 120, autoComplete: 'name' })}
      {texto('email', 'E-mail', { type: 'email', inputMode: 'email', autoComplete: 'email', autoCapitalize: 'none' })}
    </Bloco>
    <Bloco titulo="Onde a agência atende">
      <p className="text-[13px] text-gray-500">Selecione todos os locais onde atende.</p>
      <p className="mt-2 text-xs font-semibold text-gray-700">{f.region_ids.length} local(is) selecionado(s)</p>
      {info.regioes.length>8&&<div className="grid gap-2 mt-2"><select value={estado} onChange={e=>{setEstado(e.target.value);setLimiteLocais(80)}} aria-label="Estado do atendimento" className="rounded-xl border px-3 py-2 text-base"><option value="">Todos os estados</option>{[...new Set(info.regioes.map(r=>r.state||'Outras regiões'))].sort((a,b)=>a.localeCompare(b,'pt-BR')).map(uf=><option key={uf} value={uf}>{uf}</option>)}</select><input value={buscaCidade} onChange={e=>{setBuscaCidade(e.target.value);setLimiteLocais(80)}} placeholder="Buscar cidade ou praia" className="rounded-xl border px-3 py-2 text-base"/></div>}
      <div role="group" aria-label="Locais de atendimento" className="!mt-2 grid grid-cols-1 gap-2 max-h-96 overflow-y-auto min-[360px]:grid-cols-2">{locaisFiltrados.slice(0,limiteLocais).map((r, i) => { const on = f.region_ids.includes(r.id); return <button key={r.id} type="button" name={i ? undefined : 'region_ids'} aria-pressed={on} disabled={r.ativavel===false&&!on} onClick={() => cidade(r.id)}
        className={'flex min-h-[52px] min-w-0 items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-[14px] font-semibold leading-tight focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand ' + (on ? 'border-[#121214] bg-[#121214] text-white' : 'border-gray-200 bg-white text-gray-800')}>
        <span aria-hidden="true" className={'grid h-5 w-5 shrink-0 place-items-center rounded-md border ' + (on ? 'border-white bg-white text-[#121214]' : 'border-gray-300')}>{on && <Check size={13} strokeWidth={3}/>}</span>
        <span className="min-w-0 flex-1 break-words">{r.name}{r.state&&<span className="block text-[10px] opacity-80">{[r.city&&r.city!==r.name?r.city:null,r.state].filter(Boolean).join(' · ')}</span>}{r.ativavel===false&&<span className="block text-[10px] opacity-80">Agenda local indisponível</span>}</span></button> })}</div>
      {locaisFiltrados.length>limiteLocais&&<button type="button" className="mt-2 font-semibold text-brand" onClick={()=>setLimiteLocais(limiteLocais+80)}>Mostrar mais locais ({locaisFiltrados.length-limiteLocais})</button>}
      {errado === 'region_ids' && <Erro>{enviar.error.message}</Erro>}
    </Bloco>
    {info.planos.length > 0 && <Bloco titulo={info.dias_gratis > 0 ? 'Qual plano interessa depois do período grátis?' : 'Qual plano interessa?'}>
      <div className="space-y-2.5">{info.planos.map((p) => { const on = pacote === p.id; return <button key={p.id} type="button" aria-pressed={on} onClick={() => onPacote(p.id)} className={'flex w-full items-start gap-3 rounded-2xl border-2 p-4 text-left ' + (on ? 'border-[#121214]' : 'border-gray-200')}>
        <span aria-hidden="true" className={'mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ' + (on ? 'border-[#121214] bg-[#121214] text-white' : 'border-gray-300')}>{on && <Check size={12} strokeWidth={3.5}/>}</span>
        <span className="min-w-0 flex-1"><span className="flex flex-wrap items-baseline justify-between gap-x-3"><strong className="text-[16px] text-gray-900">{p.nome}</strong><span className="text-[15px] font-bold text-gray-900">{brl(p.valor)}<span className="text-[13px] font-medium text-gray-500">/mês</span></span></span>
          <span className="mt-0.5 block text-[14px] leading-snug text-gray-600">{resumoPlano(p.id, info.comissao)}</span>{p.anual && <span className="mt-0.5 block text-[13px] text-gray-500">ou {brl(p.anual)} por ano{info.desconto_anual > 0 ? `, com ${info.desconto_anual}% de desconto` : ''}</span>}</span></button> })}</div>
      <p className="text-[13px] text-gray-500">{info.dias_gratis > 0 ? `Opcional. Você começa com ${emMeses(info.dias_gratis)} grátis no Completo e decide depois, sem cobrança automática.` : 'Opcional. Nada é cobrado agora: o plano é combinado na aprovação.'}</p>
    </Bloco>}
    <div className="border-t border-gray-200 pt-3">
      <button type="button" aria-expanded={extras} onClick={() => setExtras(!extras)} className="flex h-12 w-full items-center justify-between text-[15px] font-bold text-gray-800">Mais informações (opcional)<span aria-hidden="true" className="text-[22px] font-normal text-gray-500">{extras ? '−' : '+'}</span></button>
      {extras && <div className="mt-2 space-y-4">
        {texto('cadastur', 'Cadastur', { required: false, maxLength: 30, dica: 'Número do registro no Ministério do Turismo, se tiver.' })}
        {texto('instagram', 'Instagram', { required: false, maxLength: 31, autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false, placeholder: '@suaagencia' })}
        <label className="block text-[14px] font-bold text-gray-800">Conte sobre a agência<textarea name="mensagem" rows={3} maxLength={500} value={f.mensagem || ''} onChange={(e) => set('mensagem', e.target.value)} placeholder="Ex.: fazemos buggy e 4x4, com 3 veículos próprios" className={campo + '!h-auto resize-none border-gray-300 py-3'}/></label>
      </div>}
    </div>
    <div><label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-gray-50 p-4 text-[14px] leading-relaxed text-gray-700"><input type="checkbox" name="aceite" required checked={f.aceite} onChange={(e) => set('aceite', e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-gray-900"/>
      <span>Li e aceito os <a href={TURISTA_URL + '/termos'} target="_blank" rel="noreferrer" className="font-bold text-gray-900 underline">termos de uso</a> e a <a href={TURISTA_URL + '/privacidade'} target="_blank" rel="noreferrer" className="font-bold text-gray-900 underline">política de privacidade</a>.</span></label>
      {enviar.isError && !noCampo && <Erro>{enviar.error.message}</Erro>}
      <button type="submit" disabled={enviar.isPending} className={botao + ' mt-4'}>{enviar.isPending ? <><Loader2 size={19} className="animate-spin" aria-hidden="true"/>Enviando…</> : motivo ? 'Enviar de novo' : 'Enviar para análise'}</button></div>
  </form>
}

// ── Etapa 3: resposta ───────────────────────────────────────────────────────
const Passo = ({ feito, agora, titulo, children }) => <li className="flex gap-3"><span aria-hidden="true" className={'grid h-8 w-8 shrink-0 place-items-center rounded-full ' + (feito ? 'bg-emerald-600 text-white' : agora ? 'bg-brand text-white' : 'bg-gray-100 text-gray-400')}>{feito ? <Check size={17} strokeWidth={3}/> : agora ? <Clock size={17}/> : <Store size={16}/>}</span>
  <div className="pb-4"><p className={'text-[15px] font-bold ' + (feito || agora ? 'text-gray-900' : 'text-gray-500')}>{titulo}</p>{children && <p className="text-[14px] text-gray-600">{children}</p>}</div></li>
function Resposta({ c, whatsapp, atualizando }) {
  const navigate = useNavigate()
  if (c.status === 'aprovado') return <div className="text-center"><CheckCircle2 size={56} className="mx-auto text-emerald-600" aria-hidden="true"/><div className="mt-3"><Titulo titulo="Cadastro aprovado!">{c.senha ? `Crie a senha da ${c.agencia} e entre no painel.` : `A conta da ${c.agencia} está pronta. Entre com o CNPJ ou CPF do cadastro.`}</Titulo></div>
    <button type="button" onClick={() => navigate(c.senha ? '/criar-senha?token=' + encodeURIComponent(c.senha) : '/login')} className={botao + ' mt-6'}>{c.senha ? 'Criar minha senha' : 'Entrar no painel'}<ArrowRight size={19} aria-hidden="true"/></button></div>
  if (c.status === 'recusado') return <div className="text-center"><XCircle size={56} className="mx-auto text-gray-400" aria-hidden="true"/><div className="mt-3"><Titulo titulo="Cadastro não aprovado">Neste momento, não foi possível aprovar a {c.agencia}.</Titulo></div>
    {c.motivo && <p className="mt-4 whitespace-pre-line rounded-2xl bg-gray-100 p-4 text-left text-[15px] text-gray-800">{c.motivo}</p>}
    {whatsapp && <a href={linkZap(whatsapp, `Olá! Quero falar sobre o cadastro da agência ${c.agencia}.`)} target="_blank" rel="noreferrer" className={botao + ' mt-6 !bg-[#121214]'}><MessageCircle size={19} aria-hidden="true"/>Falar com a Turiva</a>}</div>
  return <div><Titulo titulo="Cadastro enviado">Agora é com a gente. A resposta chega no seu WhatsApp, e você também pode acompanhar por aqui.</Titulo>
    <ol className="mt-6"><Passo feito titulo="WhatsApp confirmado"/><Passo feito titulo="Dados enviados">{c.agencia}, em {quando(c.enviado_em)}</Passo><Passo agora titulo="Em análise pela Turiva">{atualizando ? 'Conferindo…' : 'Esta tela atualiza sozinha.'}</Passo><Passo titulo="Criar a senha e montar a loja">Depois da aprovação</Passo></ol></div>
}

export default function CadastroAgencia() {
  const [token, setToken] = useState(() => ler().token || null)
  const qc = useQueryClient()
  const [aviso, setAviso] = useState('')
  const info = useQuery({ queryKey: ['cadastro-agencia'], queryFn: api.cadastroInfo, staleTime: 60_000 })
  const [pacote, setPacote] = useState(() => ler().rascunho?.pacote || null)
  const recomecar = (msg = '') => { guardar({ token: null }); setToken(null); setAviso(msg); setPacote(ler().rascunho?.pacote || null) }
  // WhatsApp que já tem conta não abre outra: agência vai para o login do painel e
  // cliente para o do site, os dois já na etapa do código. O que foi digitado fica
  // guardado para quem voltar com outro número.
  const navigate = useNavigate()
  const [saindo, setSaindo] = useState(false)
  const reconhecido = (tipo, phone = ler().phone) => {
    guardar({ token: null, phone: '' })
    if (tipo !== 'cliente') return navigate('/login', { state: { zap: phone } })
    setSaindo(true); window.location.assign(loginDoCliente(phone, 'agencia'))
  }
  useEffect(() => { const v = (e) => { if (e.persisted) { setSaindo(false); recomecar() } }; window.addEventListener('pageshow', v); return () => window.removeEventListener('pageshow', v) }, [])
  const situacao = useQuery({ queryKey: ['cadastro-situacao', token], queryFn: () => api.cadastroSituacao(token), enabled: !!token, retry: (n, e) => ![409, 410].includes(e.status) && n < 2,
    refetchInterval: (q) => (q.state.data?.cadastro?.status === 'pendente' ? 20_000 : false) })
  const cadastro = situacao.data?.cadastro || null
  const mostrar = (t, c) => qc.setQueryData(['cadastro-situacao', t], { cadastro: c })
  useEffect(() => { if (situacao.error?.status === 410) recomecar('Sua confirmação venceu. Confirme o WhatsApp de novo.'); else if (situacao.error?.status === 409) reconhecido(situacao.error.dados?.tipo) }, [situacao.error])
  useEffect(() => { window.scrollTo?.(0, 0) }, [token, cadastro?.status])

  const etapa = !token ? 0 : !cadastro || cadastro.status === 'correcao' ? 1 : 2
  const carregando = info.isLoading || (!!token && situacao.isLoading)
  const fechado = info.data && !info.data.aberto && !token
  // Depois de enviar, a tela é só a resposta.
  const mostra = !!info.data?.aberto && !carregando && etapa < 2, planos = mostra ? info.data.planos || [] : [], gratis = mostra ? info.data.dias_gratis || 0 : 0
  const cartao = useRef(null)
  // Tocar de novo desmarca. Escolheu: volta para o WhatsApp, que é o próximo passo.
  const escolher = (id) => {
    const novo = pacote === id ? null : id
    setPacote(novo); guardar({ rascunho: { ...(ler().rascunho || {}), pacote: novo } })
    if (novo && !token) cartao.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
  return <div className="min-h-screen bg-gray-100 lg:grid lg:grid-cols-[minmax(340px,5fr)_7fr] lg:bg-white">
    <header className="bg-[#121214] px-5 pb-16 text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:overflow-y-auto lg:px-12 lg:pb-5" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 1.25rem)' }}>
      <div className={'mx-auto w-full max-w-lg lg:mx-0 lg:my-auto ' + (mostra ? 'lg:max-w-2xl' : '')}>
        <div className="flex items-center gap-3"><img src={import.meta.env.BASE_URL + 'logo-icon.jpeg'} alt="" className="h-11 w-11 rounded-xl"/><p className="font-giro text-[19px] font-semibold tracking-[0.09em]">TURIVA</p>
          <Link to="/login" className={'ml-auto inline-flex h-10 items-center rounded-full bg-white/10 px-4 text-[14px] font-bold ' + (mostra ? '' : 'lg:hidden')}>Entrar</Link></div>
        <h1 className={'mt-6 text-[27px] font-extrabold leading-tight ' + (mostra ? 'lg:text-[32px]' : 'lg:mt-10 lg:text-[38px]')}>Cadastre a sua agência</h1>
        <Gratis dias={gratis} className="mt-4"/>
        {mostra ? <>
          {!token && <a href="#planos" onClick={(e) => { e.preventDefault(); document.getElementById('planos')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }} className="mt-3 inline-flex h-11 items-center gap-2 rounded-full bg-white/10 px-4 text-[14px] font-bold lg:hidden">Comparar os planos<ArrowRight size={16} className="rotate-90" aria-hidden="true"/></a>}
          <div className="mt-6 hidden lg:block"><h2 className="mb-3 text-[17px] font-extrabold">Compare os planos</h2><Comparativo escuro info={info.data} escolhido={pacote} onEscolher={escolher}/></div></>
          : <ul className="mt-3 space-y-1.5 text-[15px] text-white/75 lg:mt-5 lg:space-y-3 lg:text-[17px]">{['Loja com a sua marca e link próprio', 'Caixa, reservas e ordem de serviço no celular', 'Seus passeios junto com os da Turiva'].map((t) => <li key={t} className="flex gap-2.5"><Check size={19} className="mt-0.5 shrink-0 text-brand" aria-hidden="true"/>{t}</li>)}</ul>}
        {!mostra && <p className="mt-10 hidden text-[15px] text-white/70 lg:block">Já tem conta? <Link to="/login" className="font-bold text-white underline">Entrar no painel</Link></p>}
      </div>
    </header>
    <main className="mx-auto -mt-10 w-full max-w-lg px-4 pb-12 lg:mt-0 lg:flex lg:min-h-screen lg:max-w-xl lg:flex-col lg:justify-center lg:py-12">
      <div ref={cartao} className="rounded-3xl bg-white p-5 shadow-sm lg:p-8 lg:shadow-none">
        <ol className="mb-6 grid grid-cols-3 gap-2" aria-label="Etapas">{['WhatsApp', 'Dados', 'Análise'].map((n, i) => <li key={n} aria-current={i === etapa ? 'step' : undefined}><span aria-hidden="true" className={'block h-1.5 rounded-full ' + (i < etapa ? 'bg-emerald-600' : i === etapa ? 'bg-brand' : 'bg-gray-200')}/><span className={'mt-1.5 block text-[13px] font-bold ' + (i <= etapa ? 'text-gray-900' : 'text-gray-500')}>{i + 1}. {n}</span></li>)}</ol>
        {aviso && <p role="status" className="mb-4 rounded-xl bg-amber-50 p-3 text-[14px] font-semibold text-amber-900">{aviso}</p>}
        {saindo ? <p role="status" className="flex h-48 flex-col items-center justify-center gap-3 text-center text-[15px] font-semibold text-gray-700"><Loader2 size={30} className="animate-spin text-gray-400" aria-hidden="true"/>Este WhatsApp já é de um cliente. Abrindo o login…</p>
          : carregando || situacao.error?.status === 409 ? <div className="grid h-48 place-items-center text-gray-400"><Loader2 size={30} className="animate-spin" aria-label="Carregando"/></div>
          : info.isError || (situacao.isError && ![409, 410].includes(situacao.error.status) && !situacao.data) ? <div className="py-8 text-center"><p className="text-[15px] font-semibold text-gray-900">Não foi possível carregar o cadastro.</p><button type="button" onClick={() => { info.refetch(); if (token) situacao.refetch() }} className="mt-3 h-11 rounded-xl border border-gray-300 px-5 text-[15px] font-bold text-gray-800">Tentar de novo</button></div>
          : !token ? <>{fechado && <p className="mb-5 rounded-2xl bg-gray-100 p-4 text-[15px] text-gray-800"><strong className="block text-gray-900">Cadastros fechados no momento</strong>Se você já enviou o seu, confirme o WhatsApp para acompanhar.</p>}
            <Confirmar onReconhecido={reconhecido} plano={planos.find((p) => p.id === pacote)} onPronto={(t, c) => { guardar({ token: t }); setAviso(''); mostrar(t, c); setToken(t) }}/></>
          : etapa === 1 ? <Dados key={cadastro?.motivo || 'novo'} token={token} inicial={cadastro?.dados} motivo={cadastro?.motivo} info={info.data} pacote={pacote} onPacote={escolher} onEnviado={(c) => mostrar(token, c)} onVenceu={recomecar} onReconhecido={reconhecido} onTrocar={() => { guardar({ phone: '' }); recomecar() }}/>
          : <Resposta c={cadastro} whatsapp={info.data.whatsapp} atualizando={situacao.isFetching}/>}
      </div>
      {mostra && !token && <section id="planos" className="mt-5 scroll-mt-4 rounded-3xl bg-white p-4 shadow-sm lg:hidden"><h2 className="mb-3 text-[19px] font-extrabold text-gray-900">Compare os planos</h2><Comparativo info={info.data} escolhido={pacote} onEscolher={escolher}/></section>}
      {token && etapa === 2 && <button type="button" onClick={() => { try { sessionStorage.removeItem(GUARDADO) } catch { /* nada guardado */ } recomecar() }} className="mx-auto mt-3 block h-11 px-4 text-[14px] font-semibold text-gray-600">Usar outro WhatsApp</button>}
    </main>
  </div>
}
