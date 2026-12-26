import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ExternalLink, FileDown, Loader2, Search, ShieldCheck, Ticket } from 'lucide-react'
import { api } from '../lib/api'
import { BOTAO_CHEIO, BOTAO_CLARO, CARTAO, moeda } from '../pages/checkout/pecas'

const PORTAL = 'https://speedgov.com.br/satjij/servlet/com.satweb.gerataxaturs'
const TIPOS = ['CPF', 'PASSAPORTE'], ERROS = ['documento', 'desligado', 'andamento', 'cheia', 'limite', 'demorou', 'portal', 'semPdf', 'sumiu']
const mascara = (x) => x.replace(/\D/g, '').slice(0, 11).replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3}\.\d{3})(\d)/, '$1.$2').replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/, '$1-$2')
const baixar = (bytes, nome) => {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })), a = document.createElement('a')
  a.href = url; a.download = nome; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000)
}

// Consulta real no site da Prefeitura. Documento, lista e PDFs vivem só nesta tela:
// saiu dela, some tudo.
export default function BuscaTaxa() {
  const { t } = useTranslation(), tr = (k, o) => t('taxaJeri.' + k, o)
  const [tipo, setTipo] = useState('CPF'), [numero, setNumero] = useState('')
  const [busca, setBusca] = useState(null), [buscando, setBuscando] = useState(false), [erro, setErro] = useState('')
  const [pdf, setPdf] = useState(''), [erroPdf, setErroPdf] = useState(null)
  const pedido = useRef(null), guardados = useRef(new Map()), resultado = useRef(null)
  useEffect(() => () => pedido.current?.abort(), [])
  const pronto = tipo === 'CPF' ? numero.replace(/\D/g, '').length === 11 : /^[A-Z0-9]{5,20}$/.test(numero)
  const codigo = (e) => ERROS.includes(e.payload?.codigo) ? e.payload.codigo : 'portal'
  const limpar = () => { setBusca(null); setErro(''); setErroPdf(null); guardados.current.clear() }
  const trocar = (v) => { if (v === tipo) return; setTipo(v); setNumero(''); limpar() }

  // No celular a resposta nasce abaixo do formulário: traz para a vista.
  const mostrar = () => requestAnimationFrame(() => resultado.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
  async function buscar(e) {
    e.preventDefault(); if (!pronto || buscando || pdf) return
    const doc = { docType: tipo, docNumber: numero.replace(/[^A-Z0-9]/g, '') }, c = pedido.current = new AbortController()
    limpar(); setBuscando(true)
    try { const r = await api.taxaBuscar(doc, c.signal); if (c.signal.aborted) return; setBusca({ doc, itens: r.itens }); mostrar() }
    catch (x) { if (!c.signal.aborted) { setErro(codigo(x)); mostrar() } } finally { if (!c.signal.aborted) setBuscando(false) }
  }
  async function abrir(ref, qual) {
    const chave = ref + qual, nome = `taxa-turismo-${qual}-${ref}.pdf`
    if (guardados.current.has(chave)) return baixar(guardados.current.get(chave), nome)
    if (pdf || buscando) return
    const c = pedido.current = new AbortController(); setPdf(chave); setErroPdf(null)
    try {
      const r = await api.taxaBuscarPdf({ ...busca.doc, ref, tipo: qual }, c.signal); if (c.signal.aborted) return
      const bytes = Uint8Array.from(atob(r.content), (x) => x.charCodeAt(0)); guardados.current.set(chave, bytes); baixar(bytes, nome)
    } catch (x) { if (!c.signal.aborted) setErroPdf({ ref, codigo: codigo(x) }) } finally { if (!c.signal.aborted) setPdf('') }
  }

  const site = (classe = '') => <a href={PORTAL} target="_blank" rel="noopener noreferrer" className={`${BOTAO_CLARO} ${classe}`}><ExternalLink size={17} aria-hidden="true" />{tr('portalAbrir')}</a>
  const cartao = (i) => <li key={i.ref} className={`${CARTAO} p-4`}>
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0"><p className="break-words text-[16px] font-bold leading-snug text-gray-900">{i.nome || tr('guiaNumero', { n: i.ref })}</p>{i.nome && <p className="mt-0.5 text-[13px] text-gray-600">{tr('guiaNumero', { n: i.ref })}</p>}</div>
      <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-bold ${i.paga ? 'bg-emerald-50 text-emerald-800' : i.boleto && !i.voucher ? 'bg-amber-50 text-amber-800' : 'bg-gray-100 text-gray-700'}`}>{i.paga ? tr('sitPaga') : /^abert[oa]$/i.test(i.situacao) ? tr('sitAberta') : i.situacao || '—'}</span>
    </div>
    {i.valor !== null && <p className="mt-2 text-[22px] font-bold leading-none text-gray-900">{moeda(i.valor / 100)}</p>}
    {(i.boleto || i.voucher) && <div className={`mt-3.5 grid gap-2 ${i.boleto && i.voucher ? 'grid-cols-2' : ''}`}>{[['boleto', 'pdfBoleto', i.boleto], ['voucher', 'pdfVoucher', i.voucher]].map(([qual, rotulo, tem]) => tem && <button key={qual} type="button" disabled={!!pdf || buscando} onClick={() => abrir(i.ref, qual)} aria-label={`${tr(rotulo)} · ${tr('guiaNumero', { n: i.ref })}`} className={i.boleto && i.voucher ? BOTAO_CLARO : BOTAO_CHEIO}>
      {pdf === i.ref + qual ? <><Loader2 size={17} aria-hidden="true" className="animate-spin" />{tr('pdfBuscando')}</> : <><FileDown size={17} aria-hidden="true" />{tr(rotulo)}</>}</button>)}</div>}
    {erroPdf?.ref === i.ref && <p role="alert" className="mt-2.5 text-[13px] leading-snug text-red-700">{tr('bE' + erroPdf.codigo)}</p>}
  </li>

  return <div className="lg:grid lg:grid-cols-[360px_minmax(0,1fr)] lg:items-start lg:gap-5">
    <form onSubmit={buscar} className={`${CARTAO} p-4 lg:p-5`}>
      <h2 className="text-[18px] font-bold leading-snug text-gray-900">{tr('buscaTitulo')}</h2>
      <p className="mt-1 text-[14px] leading-snug text-gray-600">{tr('buscaDica')}</p>
      <div role="group" aria-label={tr('document')} className="mt-4 grid grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1">{TIPOS.map((v) => <button key={v} type="button" aria-pressed={tipo === v} disabled={buscando || !!pdf} onClick={() => trocar(v)} className={`min-h-[40px] rounded-lg text-[14px] font-bold ${tipo === v ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600'}`}>{v === 'CPF' ? 'CPF' : tr('passport')}</button>)}</div>
      <label className="mt-3.5 block text-[13px] font-semibold text-gray-700">{tr(tipo === 'CPF' ? 'buscaCpf' : 'buscaPass')}
        <input value={numero} disabled={buscando || !!pdf} onChange={(e) => { setNumero(tipo === 'CPF' ? mascara(e.target.value) : e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20)); if (busca || erro) limpar() }}
          inputMode={tipo === 'CPF' ? 'numeric' : 'text'} autoComplete="off" autoCorrect="off" spellCheck={false} placeholder={tipo === 'CPF' ? '000.000.000-00' : 'AB123456'} aria-invalid={erro === 'documento' || undefined}
          className="mt-1.5 block h-12 w-full rounded-xl border border-gray-300 bg-white px-3.5 text-[17px] font-semibold tracking-wide text-gray-900 outline-none placeholder:font-normal placeholder:text-gray-400 focus:border-brand focus:ring-2 focus:ring-brand/15 disabled:bg-gray-50 disabled:text-gray-600 aria-[invalid]:border-red-500" />
      </label>
      {erro === 'documento' && <p role="alert" className="mt-1.5 text-[13px] font-semibold leading-snug text-red-700">{tr('bEdocumento')}</p>}
      <button type="submit" disabled={!pronto || buscando || !!pdf} className={`${BOTAO_CHEIO} mt-3.5`}>{buscando ? <><Loader2 size={18} aria-hidden="true" className="animate-spin" />{tr('buscando')}</> : <><Search size={18} aria-hidden="true" />{tr('buscar')}</>}</button>
      <p role="status" className="mt-3 flex items-start gap-1.5 text-[12.5px] leading-snug text-gray-600">{buscando ? tr('buscandoDica') : <><ShieldCheck size={15} aria-hidden="true" className="mt-px shrink-0 text-emerald-700" /><span>{tr('buscaSigilo')} {tr('buscaAdmin')}</span></>}</p>
    </form>
    <div ref={resultado} aria-live="polite" className="mt-3 scroll-mb-28 empty:hidden lg:mt-0">
      {erro && erro !== 'documento' && <div role="alert" className={`${CARTAO} p-4`}><p className="text-[15px] font-semibold leading-snug text-gray-900">{tr('bE' + erro)}</p>{site('mt-3')}</div>}
      {busca && (busca.itens.length
        ? <><h3 className="mb-2.5 text-[15px] font-bold text-gray-900">{tr('achadas', { count: busca.itens.length })}</h3><ul className="grid gap-3 lg:grid-cols-2 lg:items-start">{busca.itens.map(cartao)}</ul></>
        : <div className={`${CARTAO} p-5 text-center`}><Ticket size={28} aria-hidden="true" className="mx-auto text-gray-400" /><p className="mt-2 text-[16px] font-bold text-gray-900">{tr('semTaxa')}</p><p className="mt-1 text-[14px] leading-snug text-gray-600">{tr('semTaxaDica')}</p>{site('mt-3.5')}</div>)}
    </div>
  </div>
}
