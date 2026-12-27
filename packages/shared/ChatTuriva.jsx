import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { ArrowRight, ArrowUp, MessageCircle, Square, SquarePen, X } from 'lucide-react'
import VerifiedBadge from '../turista/src/components/VerifiedBadge.jsx'
import { ehCodigo, lerFluxo, lerResposta } from './chat.js'
import './chat.css'

// Janela do chat "turivabrasil", uma só para o painel da agência e o site do
// cliente. Cada app passa os textos, as sugestões, a chamada ao servidor e as
// telas que o chat pode abrir. As animações ficam em shared/chat.css.

const LIMITE = 1000
const CURVA = 'cubic-bezier(.22,.8,.3,1)'
const semMovimento = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const noPc = () => window.matchMedia('(min-width: 1024px)').matches

// A conversa fica só na memória do aparelho: some ao recarregar a página ou sair
// da conta. Guardar aqui deixa abrir uma tela pelo chat e voltar sem perder nada.
const guarda = { de: null, mensagens: [] }

/** O chat fala como o perfil oficial: mesma foto, @ e selo dourado do Descubra. */
export const FotoTuriva = ({ className }) => <img src={import.meta.env.BASE_URL + 'turivabrasil.webp'} alt="" className={'shrink-0 rounded-full bg-black object-cover ' + className}/>
export const NomeTuriva = ({ selo = 17 }) => <span className="inline-flex items-center gap-1 whitespace-nowrap">turivabrasil <VerifiedBadge tipo="admin" size={selo}/></span>
// **negrito** da resposta, sem interpretar mais nada (nunca HTML).
const Texto = ({ t }) => String(t || '').split(/\*\*(.+?)\*\*/g).map((p, i) => (i % 2 ? <strong key={i} className="font-semibold text-gray-900">{p}</strong> : p))
const Quem = () => <p className="mb-2.5 flex items-center gap-2 text-[14px] font-semibold leading-none text-gray-900"><FotoTuriva className="h-7 w-7"/><NomeTuriva selo={15}/></p>

function Resposta({ m, chegando, destino, zap, aoSair, Extra }) {
  const { blocos, links: todos } = lerResposta(m.texto, chegando, (h) => destino(h, chegando ? null : m)), links = todos.filter((l) => !ehCodigo(l.para))
  // O primeiro botão é o caminho principal; os outros ficam só contornados.
  const botao = (i) => `inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 py-2 text-[14.5px] font-semibold ${i ? 'border border-gray-300 text-gray-900 active:bg-gray-100' : 'bg-[#121214] text-white active:bg-black'}`
  return <div className="space-y-3 text-[15px] leading-relaxed text-gray-700">
    {blocos.map((b, i) => b.tipo === 'p' ? <p key={i} className="[overflow-wrap:anywhere]"><Texto t={b.itens[0]}/></p>
      : b.tipo === 'ol' ? <ol key={i}>{b.itens.map((t, n) => <li key={n} className="relative flex gap-3 pb-3 last:pb-0">
          {n < b.itens.length - 1 && <span aria-hidden="true" className="absolute bottom-0 left-[12.5px] top-[26px] w-px bg-gray-200"/>}
          <span aria-hidden="true" className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full bg-gray-100 text-[12.5px] font-bold text-gray-900">{n + 1}</span>
          <span className="min-w-0 pt-px [overflow-wrap:anywhere]"><Texto t={t}/></span></li>)}</ol>
        : <ul key={i} className="list-disc space-y-1.5 pl-5 marker:text-gray-400">{b.itens.map((t, n) => <li key={n} className="[overflow-wrap:anywhere]"><Texto t={t}/></li>)}</ul>)}
    {!chegando && Extra && <Extra m={m} aoSair={aoSair}/>}
    {!chegando && links.length > 0 && <div className="flex flex-wrap gap-2 pt-1">{links.map((l, i) => l.para === 'whatsapp'
      ? zap && <a key={l.para} href={zap} target="_blank" rel="noreferrer" className={botao(i)}><MessageCircle size={17} aria-hidden="true"/>{l.nome}</a>
      : <Link key={l.para} to={l.para} onClick={aoSair} className={botao(i)}>{l.nome}{!i && <ArrowRight size={16} aria-hidden="true"/>}</Link>)}</div>}
  </div>
}

export default function ChatTuriva({ usuario, textos: T, sugestoes, perguntar, destino, zap, onFechar, Extra }) {
  if (guarda.de !== usuario) { guarda.de = usuario; guarda.mensagens = [] }
  const [mensagens, setMensagens] = useState(guarda.mensagens)
  const [texto, setTexto] = useState('')
  const [chegando, setChegando] = useState(null) // null = parado; texto = resposta até agora
  const [erro, setErro] = useState(null)
  const janela = useRef(null), caixa = useRef(null), altura = useRef(0), dedo = useRef(null), saindo = useRef(false), rolagem = useRef(null), campo = useRef(null), parar = useRef(null), grudado = useRef(true)
  const ocupado = chegando !== null, conversando = mensagens.length > 0
  // Aberto como aplicativo no iPhone, a barra branca do aparelho fica por cima do rodapé.
  const appIphone = navigator.standalone === true
  const guardar = (l) => { guarda.mensagens = l; setMensagens(l) }

  // Desce antes de fechar. A trava evita voltar duas telas em toques seguidos.
  function sair() {
    if (saindo.current) return
    saindo.current = true
    const c = caixa.current
    if (semMovimento() || !c?.animate) return onFechar()
    const de = c.style.transform || 'none'
    c.animate(noPc() ? [{ opacity: 1 }, { opacity: 0, transform: 'translateY(12px)' }] : [{ transform: de }, { transform: 'translateY(100%)' }], { duration: 180, easing: 'ease-in', fill: 'forwards' })
      .finished.then(() => { if (caixa.current) onFechar() }, () => {})
  }

  // Fecha com Esc, devolve o foco e, no PC, já deixa pronto para digitar.
  useEffect(() => {
    const antes = document.activeElement
    const tecla = (e) => { if (e.key === 'Escape') sair() }
    document.addEventListener('keydown', tecla)
    if (noPc()) campo.current?.focus(); else caixa.current?.focus()
    return () => { document.removeEventListener('keydown', tecla); parar.current?.abort(); antes?.focus?.() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // iPhone: com o teclado aberto, a janela acompanha a parte visível da tela.
  useEffect(() => {
    const vv = window.visualViewport, el = janela.current
    if (!vv || !el) return undefined
    const ajustar = () => {
      const celular = !noPc()
      el.style.height = celular ? `${vv.height}px` : ''
      el.style.top = celular ? `${vv.offsetTop}px` : ''
      el.toggleAttribute('data-teclado', celular && document.documentElement.clientHeight - vv.height > 120)
    }
    ajustar(); vv.addEventListener('resize', ajustar); vv.addEventListener('scroll', ajustar)
    return () => { vv.removeEventListener('resize', ajustar); vv.removeEventListener('scroll', ajustar) }
  }, [])

  // Sem conversa, a janela tem o tamanho do conteúdo; com a primeira pergunta, cresce.
  useLayoutEffect(() => {
    const c = caixa.current, antes = altura.current
    altura.current = c.offsetHeight
    if (antes && antes !== c.offsetHeight && c.animate && !semMovimento()) c.animate([{ height: antes + 'px' }, { height: c.offsetHeight + 'px' }], { duration: 300, easing: CURVA })
  }, [conversando])

  // Puxar o topo para baixo fecha, como nas janelas do celular.
  const arrastar = {
    onTouchStart: (e) => { dedo.current = noPc() ? null : e.touches[0].clientY },
    onTouchMove: (e) => { if (dedo.current !== null) caixa.current.style.transform = `translateY(${Math.max(0, e.touches[0].clientY - dedo.current)}px)` },
    onTouchEnd: (e) => {
      if (dedo.current === null) return
      const d = e.changedTouches[0].clientY - dedo.current, c = caixa.current; dedo.current = null
      if (d > 90) return sair()
      if (d > 0 && !semMovimento()) c.animate([{ transform: c.style.transform }, { transform: 'none' }], { duration: 180, easing: CURVA })
      c.style.transform = ''
    },
    onTouchCancel: () => { dedo.current = null; caixa.current.style.transform = '' },
  }

  // Acompanha a resposta até a pergunta chegar ao topo: resposta longa se lê do
  // começo. Para se a pessoa rolar para reler.
  useEffect(() => {
    const r = rolagem.current, q = [...(r?.querySelectorAll('[data-pergunta]') || [])].at(-1)
    if (r && grudado.current) r.scrollTop = q ? Math.min(r.scrollHeight, q.getBoundingClientRect().top - r.getBoundingClientRect().top + r.scrollTop - 12) : 0
  }, [mensagens, chegando, erro])
  useEffect(() => { const c = campo.current; if (c) { c.style.height = 'auto'; c.style.height = Math.min(c.scrollHeight, 132) + 'px' } }, [texto])

  async function enviar(pergunta, base = guarda.mensagens) {
    const t = String(pergunta || '').trim()
    if (!t || ocupado) return
    const lista = [...base, { de: 'eu', texto: t }]
    grudado.current = true
    guardar(lista); setTexto(''); setErro(null); setChegando('')
    const c = new AbortController(); parar.current = c
    let resposta = ''
    try {
      const res = await perguntar(lista.slice(-12).map(({ de, texto: x }) => ({ de, texto: x })), c.signal)
      if (!res) return
      const { cortou, cartoes, conferir } = await lerFluxo(res, (p) => { resposta += p; setChegando(resposta) })
      guardar([...lista, { de: 'ajuda', texto: resposta, cortou, cartoes, conferir }])
    } catch (e) {
      if (resposta.trim()) guardar([...lista, { de: 'ajuda', texto: resposta, cortou: true }])
      const code = (e.dados || e.payload)?.code
      if (!c.signal.aborted) setErro({ texto: T.erros?.[code] || (!T.erros && e.message) || T.falhou, repetir: !resposta.trim() && code !== 'pessoa' && code !== 'dia' })
    } finally { setChegando(null); parar.current = null }
  }
  const repetir = () => { const u = mensagens.findLastIndex((m) => m.de === 'eu'); if (u >= 0) enviar(mensagens[u].texto, mensagens.slice(0, u)) }
  const limpar = () => { parar.current?.abort(); guardar([]); setErro(null); setTexto('') }

  const redondo = 'grid h-11 w-11 place-items-center rounded-full text-gray-600 active:bg-gray-100 [@media(hover:hover)]:hover:bg-gray-100'

  // Abaixo do aviso de novo pedido (z-80): pedido tem prazo e aparece por cima do chat.
  return createPortal(<div className="fixed inset-0 z-[70] lg:pointer-events-none">
    <div onClick={sair} aria-hidden="true" className="chat-fundo absolute inset-0 touch-none bg-black/45 lg:hidden"/>
    <div ref={janela} className="group pointer-events-none absolute inset-x-0 top-0 flex h-full items-end justify-center lg:inset-auto lg:bottom-6 lg:right-6 lg:h-[calc(100%-3rem)]">
      <section ref={caixa} tabIndex={-1} role="dialog" aria-label={T.janela}
        className={`chat-janela pointer-events-auto flex w-full max-w-[560px] flex-col overflow-hidden rounded-t-[28px] bg-white shadow-2xl outline-none lg:w-[400px] lg:rounded-[28px] lg:shadow-[0_24px_64px_rgba(18,18,20,0.24)] lg:ring-1 lg:ring-black/5 ${conversando ? 'h-[calc(100%-2.5rem)] group-data-[teclado]:h-[calc(100%-0.5rem)] lg:h-full lg:max-h-[720px]' : 'max-h-[calc(100%-2.5rem)] group-data-[teclado]:max-h-[calc(100%-0.5rem)] lg:max-h-full'}`}>
        <header {...arrastar} className="shrink-0 touch-none pt-2 lg:pt-3">
          <span aria-hidden="true" className="mx-auto block h-1 w-9 rounded-full bg-gray-300 lg:hidden"/>
          <div className="flex items-center gap-3 py-2 pl-5 pr-3">
            <FotoTuriva className="h-11 w-11"/>
            <div className="min-w-0 flex-1"><h2 className="text-[17px] font-bold leading-tight text-gray-900 max-[359px]:text-[15px]"><NomeTuriva/></h2><p className="mt-0.5 text-[13px] leading-tight text-gray-600">{T.papel}</p></div>
            <div className="flex">
              {conversando && <button type="button" onClick={limpar} aria-label={T.outra} title={T.outra} className={redondo}><SquarePen size={19}/></button>}
              <button type="button" onClick={sair} aria-label={T.fechar} className={redondo}><X size={21}/></button>
            </div>
          </div>
        </header>

        <div ref={rolagem} onScroll={(e) => { const r = e.currentTarget; grudado.current = r.scrollHeight - r.scrollTop - r.clientHeight < 60 }} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6 pt-3">
          {!conversando && <>
            <p className="text-[27px] font-bold leading-[1.15] tracking-[-0.02em] text-gray-900">{T.titulo}</p>
            <p className="mt-2 text-[15px] leading-relaxed text-gray-600">{T.subtitulo}</p>
            <div className="mt-5 grid grid-cols-2 gap-2.5">{sugestoes.map(({ nome, pergunta, Icone }) => <button key={nome} type="button" onClick={() => enviar(pergunta)} className="flex min-h-[116px] flex-col justify-between gap-3 rounded-[20px] bg-[#F5F5F7] p-4 text-left transition-colors active:bg-gray-200 [@media(hover:hover)]:hover:bg-gray-200/70">
              <Icone size={21} strokeWidth={1.8} className="text-brand" aria-hidden="true"/><span className="text-[15px] font-semibold leading-snug text-gray-900">{nome}</span></button>)}</div>
          </>}
          <ol className="space-y-6" aria-live="polite" aria-busy={ocupado}>
            {mensagens.map((m, i) => <li key={i} data-pergunta={m.de === 'eu' ? '' : undefined} className="chat-entra">{m.de === 'eu'
              ? <p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-[22px] rounded-br-lg bg-[#121214] px-4 py-2.5 text-[15px] leading-snug text-white [overflow-wrap:anywhere]"><span className="sr-only">{T.voce}: </span>{m.texto}</p>
              : <><Quem/><Resposta m={m} destino={destino} zap={zap} aoSair={onFechar.bind(null, true)} Extra={Extra}/>{m.cortou && <p className="mt-2 text-[13px] text-gray-500">{T.parou}</p>}</>}</li>)}
            {ocupado && <li><Quem/>{chegando.trim() ? <Resposta m={{ texto: chegando }} destino={destino} chegando/> : <p className="animate-pulse text-[15px] text-gray-600 motion-reduce:animate-none">{T.pensando}</p>}</li>}
          </ol>
          {erro && <div role="alert" className="chat-entra mt-6 rounded-[20px] bg-[#F5F5F7] p-4 text-[15px] leading-relaxed text-gray-800">{erro.texto}
            <div className="mt-3 flex flex-wrap gap-2 empty:hidden">{erro.repetir && <button type="button" onClick={repetir} className="min-h-[44px] rounded-full bg-[#121214] px-5 text-[14.5px] font-semibold text-white">{T.repetir}</button>}
              {zap && <a href={zap} target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center rounded-full border border-gray-300 bg-white px-5 text-[14.5px] font-semibold text-gray-900">{T.falar}</a>}</div></div>}
        </div>

        <form onSubmit={(e) => { e.preventDefault(); enviar(texto) }} className={`relative shrink-0 bg-white px-4 pt-1 group-data-[teclado]:pb-2 lg:pb-4 ${appIphone ? 'pb-[34px]' : 'pb-[max(14px,env(safe-area-inset-bottom))]'}`}>
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-full h-5 bg-gradient-to-t from-white to-white/0"/>
          <div className="flex items-end gap-2 rounded-[28px] border border-gray-300 bg-white p-[5px] pl-5 transition-colors focus-within:border-gray-900">
            <textarea ref={campo} rows={1} value={texto} maxLength={LIMITE} onChange={(e) => setTexto(e.target.value)} aria-label={T.campo} placeholder={T.exemplo} enterKeyHint="send"
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); enviar(texto) } }}
              className="max-h-[132px] min-h-[44px] min-w-0 flex-1 resize-none bg-transparent py-2.5 text-[16px] leading-6 text-gray-900 outline-none placeholder:text-gray-500"/>
            {ocupado ? <button type="button" onClick={() => parar.current?.abort()} aria-label={T.parar} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#121214] text-white"><Square size={14} fill="currentColor"/></button>
              : <button type="submit" disabled={!texto.trim()} aria-label={T.enviar} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand text-white transition-colors disabled:bg-gray-100 disabled:text-gray-500"><ArrowUp size={20}/></button>}
          </div>
          <p className="mx-auto mt-2 max-w-[340px] text-balance text-center text-[12px] leading-snug text-gray-500">{conversando ? T.avisoCurto : T.aviso}{' '}<a className="underline text-gray-600" href="https://turivabrasil.com/privacidade" target="_blank" rel="noreferrer">{T.privacidade || 'Privacidade'}</a></p>
        </form>
      </section>
    </div>
  </div>, document.body)
}
