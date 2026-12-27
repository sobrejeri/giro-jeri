import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { ArrowUp, ChevronRight, MessageCircle, MessageCircleQuestion, RotateCcw, Square, X } from 'lucide-react'
import { api } from '../../lib/api'
import { lerFluxo, lerResposta } from '../../lib/ajuda'
import Texto from './Texto'

export const SUGESTOES = ['Como envio uma cotação?', 'Quando posso despachar uma reserva?', 'Como fecho um dia na agenda?', 'O cliente pediu para cancelar. O que eu faço?']
const LIMITE = 1000

// A conversa fica só na memória do aparelho: some ao recarregar a página ou sair
// da conta. Guardar aqui deixa abrir uma tela pelo chat e voltar sem perder nada.
const guarda = { de: null, mensagens: [] }

function Resposta({ m, chegando, zap, aoSair }) {
  const { blocos, links } = lerResposta(m.texto, chegando)
  const botao = 'flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-left text-[14px] font-semibold text-gray-900 hover:border-gray-300'
  return <div className="space-y-2.5 text-[15px] leading-relaxed text-gray-700">
    {blocos.map((b, i) => b.tipo === 'p' ? <p key={i} className="[overflow-wrap:anywhere]"><Texto t={b.itens[0]}/></p>
      : b.tipo === 'ol' ? <ol key={i} className="space-y-2">{b.itens.map((t, n) => <li key={n} className="flex gap-2.5"><span aria-hidden="true" className="mt-0.5 grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full bg-[#121214] text-[12px] font-bold text-white">{n + 1}</span><span className="min-w-0 [overflow-wrap:anywhere]"><Texto t={t}/></span></li>)}</ol>
        : <ul key={i} className="list-disc space-y-1 pl-5 marker:text-gray-400">{b.itens.map((t, n) => <li key={n} className="[overflow-wrap:anywhere]"><Texto t={t}/></li>)}</ul>)}
    {!chegando && links.length > 0 && <div className="space-y-2 pt-1">{links.map((l) => l.para === 'whatsapp'
      ? zap && <a key={l.para} href={zap} target="_blank" rel="noreferrer" className={botao}><span className="flex items-center gap-2"><MessageCircle size={17} className="text-gray-500" aria-hidden="true"/>Falar com a Turiva</span><ChevronRight size={17} className="text-gray-400" aria-hidden="true"/></a>
      : <Link key={l.para} to={l.para} onClick={aoSair} className={botao}>{l.nome}<ChevronRight size={17} className="shrink-0 text-gray-400" aria-hidden="true"/></Link>)}</div>}
  </div>
}

export default function ChatAjuda({ usuario, tela, zap, onFechar }) {
  if (guarda.de !== usuario) { guarda.de = usuario; guarda.mensagens = [] }
  const [mensagens, setMensagens] = useState(guarda.mensagens)
  const [texto, setTexto] = useState('')
  const [chegando, setChegando] = useState(null) // null = parado; texto = resposta até agora
  const [erro, setErro] = useState(null)
  const caixa = useRef(null), rolagem = useRef(null), campo = useRef(null), parar = useRef(null), grudado = useRef(true)
  const ocupado = chegando !== null
  const guardar = (l) => { guarda.mensagens = l; setMensagens(l) }

  // Fecha com Esc, devolve o foco e, no PC, já deixa pronto para digitar.
  useEffect(() => {
    const antes = document.activeElement
    const tecla = (e) => { if (e.key === 'Escape') onFechar() }
    document.addEventListener('keydown', tecla)
    if (window.matchMedia('(min-width: 1024px)').matches) campo.current?.focus(); else caixa.current?.focus()
    return () => { document.removeEventListener('keydown', tecla); parar.current?.abort(); antes?.focus?.() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // iPhone: com o teclado aberto, a janela acompanha a parte visível da tela.
  useEffect(() => {
    const vv = window.visualViewport, el = caixa.current
    if (!vv || !el) return undefined
    const ajustar = () => {
      const celular = !window.matchMedia('(min-width: 1024px)').matches
      el.style.height = celular ? `${vv.height}px` : ''
      el.style.transform = celular ? `translateY(${vv.offsetTop}px)` : ''
    }
    ajustar(); vv.addEventListener('resize', ajustar); vv.addEventListener('scroll', ajustar)
    return () => { vv.removeEventListener('resize', ajustar); vv.removeEventListener('scroll', ajustar) }
  }, [])

  // Acompanha a resposta, a não ser que a pessoa tenha rolado para reler.
  useEffect(() => { const r = rolagem.current; if (r && grudado.current) r.scrollTop = r.scrollHeight }, [mensagens, chegando, erro])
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
      const res = await api.perguntarAjuda({ mensagens: lista.slice(-12), tela }, c.signal)
      if (!res) return
      const fim = await lerFluxo(res, (p) => { resposta += p; setChegando(resposta) })
      guardar([...lista, { de: 'ajuda', texto: resposta, cortou: fim.cortou }])
    } catch (e) {
      if (resposta.trim()) guardar([...lista, { de: 'ajuda', texto: resposta, cortou: true }])
      if (!c.signal.aborted) setErro({ texto: e.message || 'Não consegui responder agora.', repetir: !resposta.trim() && e.dados?.code !== 'pessoa' && e.dados?.code !== 'dia' })
    } finally { setChegando(null); parar.current = null }
  }
  const repetir = () => { const u = mensagens.findLastIndex((m) => m.de === 'eu'); if (u >= 0) enviar(mensagens[u].texto, mensagens.slice(0, u)) }
  const limpar = () => { parar.current?.abort(); guardar([]); setErro(null); setTexto('') }

  // Abaixo do aviso de novo pedido (z-80): pedido tem prazo e aparece por cima do chat.
  return createPortal(<div className="fixed inset-0 z-[70] lg:pointer-events-none">
    <section ref={caixa} tabIndex={-1} role="dialog" aria-label="Pergunte à Turiva"
      className="pointer-events-auto absolute inset-x-0 top-0 flex h-full flex-col bg-white outline-none lg:left-auto lg:w-[420px] lg:border-l lg:border-gray-200 lg:shadow-2xl">
      <header className="flex shrink-0 items-center gap-3 bg-[#121214] px-4 pb-3 pt-[max(12px,env(safe-area-inset-top))] text-white">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand"><MessageCircleQuestion size={21} aria-hidden="true"/></span>
        <div className="min-w-0 flex-1"><h2 className="text-[17px] font-bold leading-tight">Pergunte à Turiva</h2><p className="text-[12.5px] leading-tight text-white/60">Tira dúvidas sobre o painel</p></div>
        {mensagens.length > 0 && <button type="button" onClick={limpar} aria-label="Começar outra conversa" title="Começar outra conversa" className="grid h-11 w-11 place-items-center rounded-full text-white/80 hover:bg-white/10"><RotateCcw size={18}/></button>}
        <button type="button" onClick={onFechar} aria-label="Fechar o chat" className="-mr-2 grid h-11 w-11 place-items-center rounded-full text-white/80 hover:bg-white/10"><X size={21}/></button>
      </header>

      <div ref={rolagem} onScroll={(e) => { const r = e.currentTarget; grudado.current = r.scrollHeight - r.scrollTop - r.clientHeight < 60 }} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5">
        {!mensagens.length && <div>
          <p className="text-[22px] font-bold leading-tight text-gray-900">O que você quer aprender?</p>
          <p className="mt-1.5 text-[14px] leading-relaxed text-gray-600">Pergunte com as suas palavras. Eu explico o passo a passo com base no manual.</p>
          <div className="mt-4 space-y-2">{SUGESTOES.map((s) => <button key={s} type="button" onClick={() => enviar(s)} className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl bg-gray-100 px-4 py-2.5 text-left text-[15px] font-medium text-gray-900 hover:bg-gray-200">{s}<ChevronRight size={17} className="shrink-0 text-gray-400" aria-hidden="true"/></button>)}</div>
        </div>}
        <ol className="space-y-5" aria-live="polite" aria-busy={ocupado}>
          {mensagens.map((m, i) => <li key={i}>{m.de === 'eu'
            ? <p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-[#121214] px-4 py-2.5 text-[15px] leading-snug text-white [overflow-wrap:anywhere]"><span className="sr-only">Você: </span>{m.texto}</p>
            : <><Resposta m={m} zap={zap} aoSair={onFechar.bind(null, true)}/>{m.cortou && <p className="mt-2 text-[13px] text-gray-500">A resposta parou aqui. Peça “continue” se precisar do resto.</p>}</>}</li>)}
          {ocupado && <li>{chegando.trim() ? <Resposta m={{ texto: chegando }} chegando/> : <p className="flex items-center gap-2 text-[14px] text-gray-500"><span className="flex gap-1" aria-hidden="true">{[0, 150, 300].map((d) => <span key={d} className="h-2 w-2 animate-pulse rounded-full bg-gray-400" style={{ animationDelay: d + 'ms' }}/>)}</span>Procurando no manual</p>}</li>}
        </ol>
        {erro && <div role="alert" className="mt-4 rounded-xl bg-red-50 p-3.5 text-[14px] text-red-800">{erro.texto}
          <div className="mt-2 flex flex-wrap gap-2">{erro.repetir && <button type="button" onClick={repetir} className="h-10 rounded-lg bg-red-700 px-4 text-[13px] font-bold text-white">Tentar de novo</button>}
            {zap && <a href={zap} target="_blank" rel="noreferrer" className="flex h-10 items-center rounded-lg border border-red-200 bg-white px-4 text-[13px] font-bold text-red-800">Falar com a Turiva</a>}</div></div>}
      </div>

      <form onSubmit={(e) => { e.preventDefault(); enviar(texto) }} className="shrink-0 border-t border-gray-200 bg-white px-3 pb-[max(10px,env(safe-area-inset-bottom))] pt-2.5">
        <div className="flex items-end gap-2 rounded-2xl border border-gray-300 bg-white p-1.5 pl-3.5 focus-within:border-gray-900">
          <textarea ref={campo} rows={1} value={texto} maxLength={LIMITE} onChange={(e) => setTexto(e.target.value)} aria-label="Sua pergunta" placeholder="Escreva a sua dúvida" enterKeyHint="send"
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); enviar(texto) } }}
            className="max-h-[132px] min-h-[44px] flex-1 resize-none bg-transparent py-2.5 text-[16px] leading-6 text-gray-900 outline-none placeholder:text-gray-500"/>
          {ocupado ? <button type="button" onClick={() => parar.current?.abort()} aria-label="Parar a resposta" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#121214] text-white"><Square size={15} fill="currentColor"/></button>
            : <button type="submit" disabled={!texto.trim()} aria-label="Enviar pergunta" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-brand text-white disabled:bg-gray-200 disabled:text-gray-500"><ArrowUp size={20}/></button>}
        </div>
        <p className="mt-1.5 px-1 text-[11.5px] leading-snug text-gray-500">Respostas de IA via Groq, que pode errar. Não envie nomes, documentos, senhas nem dados de clientes.</p>
      </form>
    </section>
  </div>, document.body)
}
