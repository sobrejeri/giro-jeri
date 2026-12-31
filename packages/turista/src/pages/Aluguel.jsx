import { CnpjDaLoja } from '../loja/pecas'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Car, ChevronLeft, ChevronRight, KeyRound, MapPin, ShoppingCart } from 'lucide-react'
import AbasDaLojinha from '../components/AbasDaLojinha'
import ApresentacaoDaLoja from '../components/ApresentacaoDaLoja'
import BuscaAluguel, { buscaInicial, guardarBusca } from '../components/BuscaAluguel'
import FalhaAoCarregar from '../components/FalhaAoCarregar'
import HeaderLanguagePicker from '../components/HeaderLanguagePicker'
import NotificationBell from '../components/NotificationBell'
import SeloDaLoja from '../components/SeloDaLoja'
import { useCart } from '../contexts/CartContext'
import { useRegion } from '../contexts/RegionContext'
import { TIPOS_ALUGUEL } from '../../../api/src/lib/aluguel.js'
import { logoDaMarca, nomeDaMarca } from '../lib/lojaAberta'
import { setSEO } from '../lib/seo'
import { reais } from '../lib/sinal'
import { useAlugueis, useAlugueisLivres } from '../lib/useAlugueis'
import { useTelas } from '../lib/useTelas'
import { soAluguel } from '../loja/cotacao'
import './ToursVisual2026.css'

/** Lugares, câmbio e habilitação, em etiquetas. */
export function EtiquetasDoVeiculo({ v, className = '' }) {
  const { t } = useTranslation()
  const itens = [v.lugares > 0 && (v.lugares === 1 ? t('aluguelPg.lugar') : t('aluguelPg.lugares', { n: v.lugares })), v.cambio && t(`aluguelPg.cambio.${v.cambio}`),
    v.cnh && (v.cnh === 'nenhuma' ? t('aluguelPg.semCnh') : t('aluguelPg.cnh', { c: v.cnh }))].filter(Boolean)
  return <span className={`flex flex-wrap gap-1.5 ${className}`}>{itens.map((x) => <span key={x} className="rounded-full border border-gray-200 bg-gray-100 px-2.5 py-1 text-[12px] font-semibold leading-tight text-gray-700">{x}</span>)}</span>
}

// Com o período já escolhido, o cartão mostra o total e quantos ainda estão livres.
function CartaoVeiculo({ v, quando, onAbrir, compacto }) {
  const { t } = useTranslation(), [semFoto, setSemFoto] = useState(!v.fotos?.[0]), n = quando.quantidade, hora = quando.unidade === 'hora'
  const duracao = hora ? (n === 1 ? t('aluguelPg.reserva.hora1') : t('aluguelPg.reserva.horas', { n })) : n === 1 ? t('aluguelPg.reserva.dia1') : t('aluguelPg.reserva.dias', { n })
  return (
    <button type="button" onClick={onAbrir} className="flex h-full w-full flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white text-left shadow-sm transition-transform active:scale-[0.99]">
      <span className="relative block w-full">
        {semFoto ? <span className="flex aspect-[16/10] w-full items-center justify-center bg-brand/10 text-brand"><Car size={40} /></span>
          : <img src={v.fotos[0]} alt="" loading="lazy" onError={() => setSemFoto(true)} className="aspect-[16/10] w-full bg-gray-100 object-cover" />}
        <span className="absolute left-2.5 top-2.5 rounded-full bg-white px-2.5 py-1 text-[12px] font-bold leading-tight text-gray-900 shadow-sm">{v.livres === 1 ? t('aluguelPg.busca.ultimo') : t('aluguelPg.busca.restam', { n: v.livres })}</span>
      </span>
      <span className={`flex flex-1 flex-col ${compacto ? 'p-2.5 sm:p-3.5' : 'p-3.5'}`}>
        <span className="line-clamp-2 break-words text-[16px] font-bold leading-snug text-gray-900">{v.nome}</span>
        <EtiquetasDoVeiculo v={v} className="mt-2" />
        <span className={`mt-auto flex items-end justify-between gap-2 pt-3 ${compacto ? 'flex-wrap' : ''}`}>
          <span className="min-w-0"><span className="block text-[12px] leading-tight text-gray-600">{duracao}</span><strong className="block whitespace-nowrap text-[18px] font-bold leading-snug text-gray-900">{reais(v.total)}</strong></span>
          <span className="inline-flex h-10 shrink-0 items-center gap-0.5 rounded-xl bg-brand/10 px-3 text-[13px] font-bold text-brand">{t('aluguelPg.escolher')} <ChevronRight size={15} aria-hidden="true" /></span>
        </span>
      </span>
    </button>
  )
}

/** Uma categoria: título, quantos há e os veículos de lado, de todas as agências juntas. */
function CarrosselDoTipo({ tipo, lista, cartao, grade }) {
  const { t } = useTranslation(), trilho = useRef(null), titulo = t(`aluguelPg.busca.plural.${tipo}`), muitos = lista.length > 1
  const andar = (n) => trilho.current?.scrollBy({ left: n * trilho.current.clientWidth * 0.8, behavior: 'smooth' })
  const seta = 'hidden h-10 w-10 items-center justify-center rounded-full border border-gray-300 bg-white text-gray-900 hover:bg-gray-50 lg:flex'
  return (
    <section aria-label={titulo}>
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <h2 className="text-[18px] font-bold text-gray-900">{titulo} <span className="text-[14px] font-semibold text-gray-600">{lista.length}</span></h2>
        {!grade && lista.length > 3 && <div className="flex gap-2"><button type="button" className={seta} aria-label={t('aluguelPg.busca.anterior')} onClick={() => andar(-1)}><ChevronLeft size={19} /></button><button type="button" className={seta} aria-label={t('aluguelPg.busca.proximo')} onClick={() => andar(1)}><ChevronRight size={19} /></button></div>}
      </div>
      <ul ref={trilho} data-layout={grade ? 'grade' : 'carrossel'} className={grade ? 'grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-4' : '-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:mx-0 lg:scroll-px-0 lg:px-0'}>
        {lista.map((v) => <li key={v.id} className={grade ? 'min-w-0' : `shrink-0 snap-start lg:w-[290px] ${muitos ? 'w-[76%] max-w-[300px]' : 'w-full max-w-[400px]'}`}>{cartao(v, grade)}</li>)}
      </ul>
    </section>
  )
}

export default function Aluguel() {
  const { t } = useTranslation(), navigate = useNavigate(), { region, openPicker } = useRegion(), { count } = useCart(), telas = useTelas()
  // A lista da cidade diz o que existe (horários e jeitos de alugar); a outra, o que está livre no período.
  const { veiculos, isLoading, isError, refetch, isFetching } = useAlugueis(), [tipo, setTipo] = useState(null), [quando, setQuando] = useState(buscaInicial)
  const busca = useAlugueisLivres(quando), livres = busca.veiculos, mudar = (x) => { setQuando(x); guardarBusca(x) }
  // Se só há um jeito de alugar na cidade, a busca começa nele.
  const soHora = veiculos.length > 0 && !veiculos.some((v) => v.preco_dia > 0), soDia = veiculos.length > 0 && !veiculos.some((v) => v.preco_hora > 0)
  useEffect(() => { if (soHora && quando.unidade === 'dia') setQuando((q) => ({ ...q, unidade: 'hora', quantidade: 2 })); if (soDia && quando.unidade === 'hora') setQuando((q) => ({ ...q, unidade: 'dia', quantidade: 1 })) }, [soHora, soDia, quando.unidade])
  useEffect(() => setSEO({ title: t('aluguelPg.titulo') }), [t])
  const tipos = Object.keys(TIPOS_ALUGUEL).filter((x) => livres.some((v) => v.tipo === x)), escolhido = tipos.includes(tipo) ? tipo : null, trocando = busca.isPlaceholderData
  const abrir = (v) => navigate(`/aluguel/${v.id}?${new URLSearchParams({ por: quando.unidade, n: quando.quantidade, dia: quando.dia, hora: quando.hora })}`)
  const cartao = (v, compacto = false) => <CartaoVeiculo v={v} quando={quando} compacto={compacto} onAbrir={() => abrir(v)} />
  const vazio = (titulo, dica) => <div className="rounded-2xl border border-gray-200 bg-white px-6 py-12 text-center"><KeyRound size={34} className="mx-auto mb-3 text-gray-500" aria-hidden="true" /><p className="text-[16px] font-bold text-gray-900">{titulo}</p>{dica && <p className="mt-1 text-[14px] text-gray-700">{dica}</p>}</div>
  const esperando = <div className="flex gap-3 overflow-hidden">{[1, 2, 3].map((i) => <div key={i} className="h-[300px] w-[76%] max-w-[300px] shrink-0 animate-pulse rounded-2xl border border-gray-200 bg-white" />)}</div>
  return (
    <div className="turiva-tours-visual2026 min-h-screen pb-16">
      <div className="t2026-header px-4 pb-3 pt-5 lg:hidden">
        <div className="relative flex min-h-[44px] items-center justify-start">
          <div className="flex min-w-0 items-center gap-2.5">
            <img src={logoDaMarca()} alt="" className="h-10 w-10 shrink-0 rounded-2xl" />
            <div className="min-w-0 leading-none">
              <p className="font-giro text-[19px] font-bold leading-none tracking-[0.02em] text-gray-900">{nomeDaMarca('TURIVA')}<SeloDaLoja /></p>
              <p className="mt-1 text-[11.5px] leading-none text-gray-500">{telas.linha}</p>
            </div>
          </div>
          <div className="absolute right-0 flex items-center gap-2">
            <NotificationBell />
            {/* O aluguel não passa pelo carrinho: na loja que só aluga, ele não aparece. */}
            {(telas.passeios || telas.transfers) && <button type="button" onClick={() => navigate('/carrinho')} aria-label={t('toursPg.cartAria')} className="relative flex h-9 w-9 items-center justify-center rounded-full bg-gray-100 text-gray-600 transition-transform active:scale-95">
              <ShoppingCart size={16} />
              {count > 0 && <span className="absolute -right-1 -top-1 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-white">{count}</span>}
            </button>}
          </div>
        </div>
        <HeaderLanguagePicker />
      </div>
      {/* A loja que só aluga entrega em um lugar só: a cidade não muda nada aqui. */}
      {!soAluguel() && <button type="button" onClick={openPicker} aria-label={t('homePg.changeLeavingFrom')}
        className="t2026-location relative z-10 mx-4 -mt-5 flex w-[calc(100%-2rem)] items-center gap-3 rounded-[18px] bg-white px-4 py-3 text-left shadow-md lg:hidden">
        <MapPin size={19} className="shrink-0 text-brand" />
        <span className="min-w-0 flex-1 truncate text-[13px] text-gray-500">{t('homePg.leavingFrom')}: <strong className="ml-1 text-[15px] text-gray-900">{region?.name || 'Jericoacoara'}</strong></span>
        <ChevronRight size={18} className="shrink-0 text-gray-500" />
      </button>}

      <main className="t2026-content space-y-4 px-4 pb-10 pt-4 lg:px-8 lg:pt-8">
        {telas.daLoja && telas.inicio === '/aluguel' && <ApresentacaoDaLoja />}
        <div className="empty:hidden lg:hidden"><AbasDaLojinha atual="aluguel" /></div>
        <div>
          <h1 className="text-[22px] font-bold leading-tight text-gray-900 lg:text-[28px]">{t('aluguelPg.titulo')}</h1>
          <p className="mt-1 text-[14px] text-gray-600 lg:text-[15px]">{t('aluguelPg.sub')}</p>
        </div>
        {isLoading ? esperando : isError ? <FalhaAoCarregar aoTentar={refetch} lendo={isFetching} titulo={t('aluguelPg.falhaTitulo')} dica={t('aluguelPg.falhaDica')} />
          : veiculos.length === 0 ? vazio(t('aluguelPg.vazio')) : <>
            <BuscaAluguel quando={quando} onMudar={mudar} veiculos={veiculos} />
            {busca.isError ? <FalhaAoCarregar aoTentar={busca.refetch} lendo={busca.isFetching} titulo={t('aluguelPg.falhaTitulo')} dica={t('aluguelPg.falhaDica')} />
              : !busca.data ? esperando : <div className={`space-y-4 ${trocando ? 'opacity-60' : ''}`} aria-busy={trocando}>
                <p role="status" className="text-[14px] font-semibold text-gray-800">{trocando ? t('aluguelPg.busca.buscando') : livres.length === 1 ? t('aluguelPg.busca.livres1') : livres.length > 1 ? t('aluguelPg.busca.livres', { n: livres.length }) : ''}</p>
                {livres.length === 0 && !trocando && vazio(t('aluguelPg.busca.nadaLivre'), t('aluguelPg.busca.nadaLivreDica'))}
                {tipos.length > 1 && (
                  <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] lg:mx-0 lg:flex-wrap lg:px-0" role="group">
                    {[null, ...tipos].map((x) => <button key={x || 'todos'} type="button" data-tipo-aluguel={x || 'todos'} aria-pressed={escolhido === x} onClick={() => setTipo(x)}
                      className={`h-10 shrink-0 rounded-full border px-4 text-[14px] font-semibold ${escolhido === x ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300 bg-white text-gray-800'}`}>{t(x ? `aluguelPg.busca.plural.${x}` : 'aluguelPg.todos')}</button>)}
                  </div>
                )}
                <div className="space-y-6">{(escolhido ? [escolhido] : tipos).map((x) => { const lista = livres.filter((v) => v.tipo === x); return <CarrosselDoTipo key={x + lista.map((v) => v.id).join()} tipo={x} lista={lista} cartao={cartao} grade={!!escolhido || tipos.length === 1} /> })}</div>
              </div>}
          </>}
        <CnpjDaLoja/>
      </main>
    </div>
  )
}
