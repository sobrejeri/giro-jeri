import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Car, Check, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, FileText, Loader2, MapPin, Minus, Plus, ShieldCheck } from 'lucide-react'
import Calendario, { escrever, idiomaDe } from '../components/CalendarioAluguel'
import { PageSpinner } from '../components/ui/Spinner'
import { useAuth } from '../contexts/AuthContext'
import { useRegion } from '../contexts/RegionContext'
import { MAX_DIAS, MAX_HORAS, calcularAluguel, diaLocal, horaLocal, periodoAluguel, somarDias } from '../../../api/src/lib/aluguel.js'
import { api } from '../lib/api'
import { linkDoMapa } from '../lib/embarqueFixo'
import { setSEO } from '../lib/seo'
import { reais, restanteDe, sinalDe } from '../lib/sinal'
import { EtiquetasDoVeiculo } from './Aluguel'

const CARTAO = 'rounded-2xl border border-gray-200 bg-white p-4 shadow-sm lg:p-5'
function Fotos({ v }) {
  const { t } = useTranslation(), [n, setN] = useState(0)
  if (!v.fotos?.length) return <div className="flex aspect-[4/3] items-center justify-center bg-brand/10 text-brand lg:aspect-[16/9] lg:rounded-2xl"><Car size={64} /></div>
  return (
    <div className="relative overflow-hidden lg:rounded-2xl">
      <div className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none]" onScroll={(e) => setN(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
        {v.fotos.map((f, i) => <img key={f} src={f} alt={t('aluguelPg.foto', { n: i + 1, total: v.fotos.length })} className="aspect-[4/3] w-full shrink-0 snap-center bg-gray-100 object-cover lg:aspect-[16/9]" />)}
      </div>
      {v.fotos.length > 1 && <span className="absolute bottom-3 right-3 rounded-full bg-black/70 px-2.5 py-1 text-[12px] font-semibold text-white">{n + 1}/{v.fotos.length}</span>}
    </div>
  )
}

const guardar = (id, x) => { try { sessionStorage.setItem(`aluguel:${id}`, JSON.stringify(x)) } catch { /* só não lembra */ } }
const lembrar = (id) => { try { const x = JSON.parse(sessionStorage.getItem(`aluguel:${id}`)); sessionStorage.removeItem(`aluguel:${id}`); return x } catch { return null } }

const daBusca = (url) => { const q = Number(url.get('n')), d = url.get('dia'); return d && d >= diaLocal(Date.now()) && q > 0 ? { unidade: url.get('por') === 'hora' ? 'hora' : 'dia', quantidade: Math.min(q, MAX_DIAS), dia: d, hora: url.get('hora') } : null }

export default function AluguelDetalhe() {
  const { id } = useParams(), { t } = useTranslation(), navigate = useNavigate(), { region } = useRegion()
  const { data: v, isLoading, isError } = useQuery({ queryKey: ['aluguel', id, region?.id || null], queryFn: () => api.aluguel(id, region?.id), retry: 1 })
  useEffect(() => { if (v?.nome) setSEO({ title: `${v.nome} · ${t('aluguelPg.titulo')}` }) }, [v?.nome, t])
  if (isLoading) return <PageSpinner />
  if (isError || !v) return (
    <div className="mx-auto max-w-md px-4 py-16 text-center">
      <Car size={40} className="mx-auto text-gray-400" /><p className="mt-3 text-[16px] font-bold text-gray-900">{t('aluguelPg.fora')}</p>
      <button type="button" onClick={() => navigate('/aluguel')} className="mt-5 h-12 w-full rounded-xl bg-brand text-[15px] font-bold text-white">{t('aluguelPg.verOutros')}</button>
    </div>
  )
  return <Veiculo key={v.id + v.region_id} v={v} />
}

function Veiculo({ v }) {
  const { t, i18n } = useTranslation(), idioma = idiomaDe(i18n), navigate = useNavigate(), local = useLocation(), qc = useQueryClient(), { token } = useAuth()
  // Quem vem da lista já escolheu quando; quem voltou do login também.
  const [url] = useSearchParams(), [antes] = useState(() => lembrar(v.id) || daBusca(url))
  const unidades = [v.preco_dia > 0 && 'dia', v.preco_hora > 0 && 'hora'].filter(Boolean)
  const [unidade, setUnidade] = useState(unidades.includes(antes?.unidade) ? antes.unidade : unidades[0])
  const minimo = unidade === 'hora' ? Math.max(1, v.min_horas || 1) : 1, maximo = unidade === 'hora' ? MAX_HORAS : MAX_DIAS
  const [quantidade, setQuantidade] = useState(antes?.quantidade || (unidade === 'hora' ? minimo : 1))
  const [diaPedido, setDia] = useState(antes?.dia || null), [horaPedida, setHora] = useState(antes?.hora || null)
  const [trocar, setTrocar] = useState(!antes?.hora)
  const [verTermo, setVerTermo] = useState(false), [indo, setIndo] = useState(false), [erro, setErro] = useState('')
  const agenda = useQuery({ queryKey: ['aluguel-agenda', v.id, v.region_id, unidade, quantidade, diaPedido], queryFn: () => api.aluguelAgenda(v.id, { regiao: v.region_id, unidade, quantidade, ...(diaPedido ? { dia: diaPedido } : {}) }), placeholderData: keepPreviousData, staleTime: 20_000, refetchInterval: 60_000 })
  const dia = agenda.data?.dia || null, livres = agenda.data?.horarios || [], temDia = !!agenda.data?.dias?.some((d) => d.livre)
  const hora = livres.some((h) => h.hora === horaPedida) ? horaPedida : null
  const conta = dia ? calcularAluguel(v, { unidade, dia, quantidade }) : null, periodo = dia && hora ? periodoAluguel({ unidade, dia, hora, quantidade }) : null
  const pct = v.sinal_pct || 15, menor = v.sinal_min || pct, tudo = menor === 100, sinal = conta ? sinalDe(conta.total, pct) : 0, atualizando = agenda.isPlaceholderData
  const pronto = !!periodo && !!conta && !indo && !atualizando
  // Já escolheu quando na lista: aqui só confere. Se o horário foi ocupado nesse meio tempo, a escolha reabre.
  const resumido = !trocar && (agenda.isLoading || (!!periodo && !agenda.isError))
  const trocarUnidade = (u) => { setUnidade(u); setQuantidade(u === 'hora' ? Math.max(1, v.min_horas || 1) : 1); setHora(null); setErro('') }

  async function reservar() {
    if (!pronto) return
    if (!token) { guardar(v.id, { unidade, quantidade, dia, hora }); navigate('/login', { state: { from: local.pathname } }); return }
    setIndo(true); setErro('')
    try {
      const r = await api.alugar({ modelo_id: v.id, regiao: v.region_id, unidade, dia, hora, quantidade, total: conta.total })
      if (!r?.booking_id) { guardar(v.id, { unidade, quantidade, dia, hora }); navigate('/login', { state: { from: local.pathname } }); return }
      qc.invalidateQueries({ queryKey: ['my-bookings'] })
      navigate(`/minhas-reservas/${r.booking_id}`, { replace: true })
    } catch (e) {
      setErro(e.message); qc.invalidateQueries({ queryKey: ['aluguel-agenda', v.id] }); qc.invalidateQueries({ queryKey: ['aluguel', v.id] })
    } finally { setIndo(false) }
  }

  const nomeDaLinha = (texto) => { const m = /^A partir de (\d+) diárias$/.exec(texto || ''); return m ? t('aluguelPg.faixa', { n: m[1] }) : texto }
  const linha = (g, i) => <li key={i} className="flex justify-between gap-3 text-[14px]"><span className="min-w-0 text-gray-700">{g.qtd} × {reais(g.valor)}{g.texto && <span className="block text-[12px] text-gray-600">{nomeDaLinha(g.texto)}</span>}</span><span className="shrink-0 font-semibold text-gray-900">{reais(g.valor * g.qtd)}</span></li>
  const antecedencia = v.antecedencia_min % 60 ? `${v.antecedencia_min} min` : v.antecedencia_min === 60 ? t('aluguelPg.umaHora') : t('aluguelPg.nHoras', { n: v.antecedencia_min / 60 })
  const botao = (texto) => <button type="button" onClick={reservar} disabled={!pronto} className="flex h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-brand px-5 text-[15px] font-bold text-white transition-transform active:scale-[0.98] disabled:bg-gray-200 disabled:text-gray-600">{indo && <Loader2 size={17} className="animate-spin" />}{texto}</button>
  const textoBotao = indo ? t('aluguelPg.pedindo') : !periodo ? t('aluguelPg.escolha') : t(token ? 'aluguelPg.pedir' : 'aluguelPg.entrar')
  const passo = (a) => { const n = Math.min(maximo, Math.max(minimo, quantidade + a)); setQuantidade(n); setErro('') }

  return (
    <div className="mx-auto max-w-[1180px] pb-[104px] lg:px-8 lg:pb-14 lg:pt-6">
      <button type="button" onClick={() => (local.key === 'default' ? navigate('/aluguel') : navigate(-1))} aria-label={t('bookingDetailPg.actions.back')}
        className="absolute left-4 top-4 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white text-gray-900 shadow-md lg:static lg:mb-4 lg:border lg:border-gray-200 lg:shadow-none"><ChevronLeft size={21} /></button>
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-7">
        <div className="lg:col-start-1 lg:row-start-1">
          <Fotos v={v} />
          <header className="px-4 pt-4 lg:px-0">
            <p className="text-[13px] text-gray-600">{t(`aluguelPg.tipos.${v.tipo}`)}{v.cidade ? ` · ${v.cidade}` : ''}</p>
            <h1 className="mt-0.5 break-words text-[24px] font-bold leading-tight text-gray-900 lg:text-[30px]">{v.nome}</h1>
            <EtiquetasDoVeiculo v={v} className="mt-2.5" />
            {v.descricao && <p className="mt-3 whitespace-pre-line break-words text-[15px] leading-relaxed text-gray-700">{v.descricao}</p>}
          </header>
        </div>

        <section className="mt-5 px-4 lg:sticky lg:top-[76px] lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0 lg:px-0" aria-labelledby="quando">
          <div className={CARTAO}>
            <div className="flex min-h-10 items-center justify-between gap-3">
              <h2 id="quando" className="text-[18px] font-bold text-gray-900">{t(resumido ? 'aluguelPg.seuPeriodo' : 'aluguelPg.quando')}</h2>
              {resumido && <button type="button" onClick={() => setTrocar(true)} className="-mr-2 h-11 shrink-0 rounded-xl px-2 text-[14px] font-bold text-brand">{t('aluguelPg.trocarPeriodo')}</button>}
            </div>
            {resumido ? agenda.isLoading && <p role="status" className="py-6 text-center text-[14px] text-gray-600">{t('aluguelPg.carregando')}</p> : <>
            {unidades.length > 1 && <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1" role="group">{unidades.map((u) => <button key={u} type="button" aria-pressed={unidade === u} onClick={() => trocarUnidade(u)} className={`rounded-lg px-2 py-2 text-[14px] font-bold leading-tight ${unidade === u ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600'}`}>{t(u === 'hora' ? 'aluguelPg.porHora' : 'aluguelPg.porDia')}<span className="block text-[12px] font-semibold">{reais(u === 'hora' ? v.preco_hora : v.preco_dia)}</span></button>)}</div>}
            <div className="mt-4 flex items-center justify-between gap-3">
              <p className="min-w-0 text-[15px] font-semibold text-gray-900">{t(unidade === 'hora' ? 'aluguelPg.quantasHoras' : 'aluguelPg.quantosDias')}
                {(unidade === 'dia' || minimo > 1) && <span className="block text-[12px] font-normal text-gray-600">{unidade === 'dia' ? t('aluguelPg.diaria24') : t('aluguelPg.minHoras', { n: minimo })}</span>}</p>
              <div className="flex shrink-0 items-center gap-1.5">
                <button type="button" onClick={() => passo(-1)} disabled={quantidade <= minimo} aria-label={t('aluguelPg.menos')} className="flex h-11 w-11 items-center justify-center rounded-full border border-gray-300 text-gray-900 active:bg-gray-100 disabled:border-gray-200 disabled:text-gray-300"><Minus size={18} /></button>
                <strong className="w-9 text-center text-[20px] tabular-nums text-gray-900" aria-live="polite">{quantidade}</strong>
                <button type="button" onClick={() => passo(1)} disabled={quantidade >= maximo} aria-label={t('aluguelPg.mais')} className="flex h-11 w-11 items-center justify-center rounded-full border border-gray-300 text-gray-900 active:bg-gray-100 disabled:border-gray-200 disabled:text-gray-300"><Plus size={18} /></button>
              </div>
            </div>
            <div className="mt-4 border-t border-gray-200 pt-3">
              {agenda.isError ? <div role="alert" className="py-3 text-center text-[14px] text-gray-700">{t('aluguelPg.erroAgenda')}<button type="button" onClick={() => agenda.refetch()} className="mx-auto mt-2 block h-11 rounded-xl border border-gray-300 px-5 font-bold text-gray-900">{t('aluguelPg.tentar')}</button></div>
                : !agenda.data ? <p role="status" className="py-10 text-center text-[14px] text-gray-600">{t('aluguelPg.carregando')}</p>
                  : <div className={atualizando ? 'opacity-60' : ''}>
                    <h3 className="mb-1 text-[13px] font-semibold text-gray-700">{t('aluguelPg.dataRetirada')}</h3>
                    <Calendario dias={agenda.data.dias} dia={dia} onEscolher={(d) => { setDia(d); setErro('') }} />
                    <p className="mt-1.5 text-[12px] text-gray-600">{t(temDia ? 'aluguelPg.legenda' : 'aluguelPg.semDia')}</p>
                    {temDia && <><h3 className="mb-2 mt-4 text-[13px] font-semibold text-gray-700">{t('aluguelPg.horaRetirada')} · {escrever(idioma, dia, { weekday: 'long', day: 'numeric', month: 'short' })}</h3>
                      {livres.length ? <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-4">{livres.map((h) => <button key={h.hora} type="button" aria-pressed={hora === h.hora} onClick={() => { setHora(h.hora); setErro('') }} className={`h-11 rounded-xl border text-[15px] font-semibold tabular-nums ${hora === h.hora ? 'border-brand bg-brand text-white' : 'border-gray-300 text-gray-900 active:bg-gray-100'}`}>{h.hora}</button>)}</div>
                        : <p className="rounded-xl bg-amber-50 px-3.5 py-3 text-[14px] text-amber-900">{t('aluguelPg.semHorario')}</p>}</>}
                  </div>}
            </div>
            </>}
            {conta && (!resumido || periodo) && <div className={resumido ? 'mt-3' : 'mt-4 border-t border-gray-200 pt-4'}>
              {periodo && <dl className="mb-3 grid grid-cols-2 gap-2 rounded-xl bg-gray-50 px-3.5 py-3">{[['retirada', periodo.inicio], ['devolucao', periodo.fim]].map(([k, d]) => <div key={k}><dt className="text-[12px] text-gray-600">{t(`aluguelPg.${k}`)}</dt><dd className="text-[14px] font-bold leading-snug text-gray-900">{escrever(idioma, diaLocal(d), { weekday: 'short', day: 'numeric', month: 'short' })}<span className="block">{horaLocal(d)}</span></dd></div>)}</dl>}
              <ul className="space-y-1.5">{conta.conta.map(linha)}</ul>
              {conta.dica && <button type="button" onClick={() => trocarUnidade('dia')} className="mt-2 w-full rounded-xl bg-amber-50 px-3.5 py-2.5 text-left text-[13px] font-semibold text-amber-900">{t('aluguelPg.dica', { valor: reais(conta.dica) })}</button>}
              <p className="mt-3 flex items-baseline justify-between gap-3 border-t border-gray-200 pt-3"><span className="text-[15px] font-bold text-gray-900">{t('aluguelPg.total')}</span><strong className="text-[24px] font-bold leading-none text-gray-900">{reais(conta.total)}</strong></p>
              <p className="mt-1.5 text-[14px] text-gray-700"><strong className="text-gray-900">{t('aluguelPg.nadaAgora')}</strong><span className="block">{tudo ? t('aluguelPg.tudoDepois') : <>{t(menor < pct ? 'aluguelPg.sinalAte' : 'aluguelPg.sinalDepois', { valor: reais(sinal) })} {menor < pct ? t('aluguelPg.restoNaEntrega') : t('aluguelPg.naEntrega', { valor: reais(restanteDe(conta.total, pct)) })}</>}</span></p>
            </div>}
            {erro && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3.5 py-3 text-[14px] font-semibold text-red-800">{erro}</p>}
            <div className="mt-4 hidden lg:block">{botao(textoBotao)}</div>
          </div>
        </section>

        <div className="mt-4 space-y-4 px-4 lg:col-start-1 lg:row-start-2 lg:mt-6 lg:px-0">
          <section className={CARTAO}>
            <h2 className="text-[17px] font-bold text-gray-900">{t('aluguelPg.precisa')}</h2>
            <ul className="mt-3 space-y-2.5 text-[15px] leading-snug text-gray-800">
              {[t('aluguelPg.idade', { n: v.idade_min }), v.cnh === 'nenhuma' ? t('aluguelPg.levarDoc') : t('aluguelPg.levarCnh', { c: v.cnh }), v.caucao > 0 ? t('aluguelPg.caucao', { valor: reais(v.caucao) }) : t('aluguelPg.semCaucao'), v.km_dia ? t('aluguelPg.km', { n: v.km_dia }) : t('aluguelPg.kmLivre'), t('aluguelPg.antes', { n: antecedencia })]
                .map((x) => <li key={x} className="flex gap-2.5"><Check size={18} strokeWidth={2.5} className="mt-px shrink-0 text-emerald-700" aria-hidden="true" /><span className="min-w-0">{x}</span></li>)}
            </ul>
            {v.regras && <div className="mt-4 border-t border-gray-200 pt-3"><h3 className="text-[13px] font-semibold text-gray-700">{t('aluguelPg.regrasDeUso')}</h3><p className="mt-1 whitespace-pre-line break-words text-[14px] leading-relaxed text-gray-800">{v.regras}</p></div>}
          </section>
          {(v.faixas?.length > 0 || v.especiais?.length > 0) && <section className={CARTAO}>
            <h2 className="text-[17px] font-bold text-gray-900">{t('aluguelPg.valores')}</h2>
            <ul className="mt-2 divide-y divide-gray-200 text-[15px]">
              {[[t('aluguelPg.porHora'), v.preco_hora, 'cadaHora'], [t('aluguelPg.porDia'), v.preco_dia, 'cadaDia'], ...(v.faixas || []).map((f) => [t('aluguelPg.faixa', { n: f.dias }), f.preco, 'cadaDia'])].filter(([, n]) => n > 0).map(([k, n, u]) => <li key={k} className="flex justify-between gap-3 py-2.5"><span className="text-gray-700">{k}</span><span className="shrink-0 text-gray-900"><strong>{reais(n)}</strong> <span className="text-[13px] text-gray-600">{t(`aluguelPg.${u}`)}</span></span></li>)}
              {(v.especiais || []).filter((e) => !e.ate || e.ate >= diaLocal(Date.now())).map((e, i) => <li key={i} className="flex justify-between gap-3 py-2.5"><span className="min-w-0 text-gray-700">{e.nome}<span className="block text-[13px] text-gray-600">{[e.de && [e.de, e.ate].filter(Boolean).map((d) => escrever(idioma, d, { day: '2-digit', month: '2-digit' })).join(' – '), e.dias_semana?.length > 0 && e.dias_semana.map((n) => escrever(idioma, somarDias('2026-02-01', n), { weekday: 'short' })).join(', ')].filter(Boolean).join(' · ')}</span></span>
                <span className="shrink-0 text-right text-gray-900">{[[e.preco_hora, 'cadaHora'], [e.preco_dia, 'cadaDia']].filter(([n]) => n > 0).map(([n, u]) => <span key={u} className="block"><strong>{reais(n)}</strong> <span className="text-[13px] text-gray-600">{t(`aluguelPg.${u}`)}</span></span>)}</span></li>)}
            </ul>
          </section>}
          <section className={CARTAO}>
            <h2 className="text-[17px] font-bold text-gray-900">{t('aluguelPg.funciona')}</h2>
            <ol className="mt-3 space-y-3">{['passo1', tudo ? 'passo2Tudo' : 'passo2', 'passo3', tudo ? 'passo4Tudo' : 'passo4'].map((k, i) => <li key={k} className="flex gap-3 text-[15px] leading-snug text-gray-800"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#121214] text-[13px] font-bold text-white">{i + 1}</span><span className="min-w-0 pt-0.5">{t(`aluguelPg.${k}`)}</span></li>)}</ol>
            <button type="button" onClick={() => setVerTermo((x) => !x)} aria-expanded={verTermo} className="mt-4 flex min-h-12 w-full items-center gap-2.5 border-t border-gray-200 pt-3 text-left text-[15px] font-bold text-gray-900"><FileText size={18} className="shrink-0 text-brand" /><span className="flex-1">{t('aluguelPg.lerTermo')}</span><ChevronDown size={18} className={`shrink-0 transition-transform ${verTermo ? 'rotate-180' : ''}`} /></button>
            {verTermo && <p className="mt-2 whitespace-pre-line break-words text-[14px] leading-relaxed text-gray-700">{v.termo}</p>}
          </section>
          <section className={`${CARTAO} flex items-start gap-3`}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand"><MapPin size={19} /></span>
            <div className="min-w-0"><h2 className="text-[13px] text-gray-600">{t('aluguelPg.local')}</h2><p className="break-words text-[15px] font-bold leading-snug text-gray-900">{v.local?.nome || v.cidade}</p><p className="mt-0.5 text-[13px] leading-snug text-gray-600">{v.abre} – {v.fecha}{!v.local && <span className="mt-0.5 block">{t('aluguelPg.localDepois')}</span>}</p>
              {linkDoMapa(v.local) && <a href={linkDoMapa(v.local)} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1.5 text-[14px] font-bold text-brand"><ExternalLink size={14} /> {t('aluguelPg.mapa')}</a>}</div>
          </section>
          <p className="flex items-start gap-2 px-1 text-[13px] leading-snug text-gray-600"><ShieldCheck size={16} className="mt-px shrink-0 text-emerald-700" aria-hidden="true" /><span>{t('policy.cancel')}</span></p>
        </div>
      </div>
      {createPortal(<div className="fixed bottom-[68px] left-1/2 z-40 w-full max-w-[430px] -translate-x-1/2 border-t border-gray-200 bg-white px-4 py-3 lg:hidden">
        <div className="flex items-center gap-3">
          <p className="min-w-0 shrink-0"><span className="block text-[12px] leading-tight text-gray-600">{t('aluguelPg.total')}</span><strong className="block text-[19px] leading-tight text-gray-900">{conta ? reais(conta.total) : '—'}</strong></p>
          <div className="min-w-0 flex-1">{botao(textoBotao)}</div>
        </div>
      </div>, document.body)}
    </div>
  )
}
