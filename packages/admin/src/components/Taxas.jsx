import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Building2, Percent, Wallet, Car, CheckCircle, Circle } from 'lucide-react'
import { api } from '../lib/api'
import Modal from './ui/Modal'
import { SINAL_PADRAO, dividir, lerPct, pctDaAgencia, taxaDe, textoPct } from '../../../api/src/lib/taxas.js'

// Quanto a Turiva cobra e quanto fica com a agência, com qualquer valor. Toda taxa é % do
// VALOR TOTAL da reserva. As duas somadas são o sinal; o resto o cliente paga no embarque.
// Servidor sem o SQL novo (`livre` ausente): o sinal segue em 15% e uma parte mexe na outra.
const EXEMPLO = 1000
const brl = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const campo = 'h-12 w-full rounded-lg border border-gray-700 bg-gray-900 pl-3 pr-9 text-lg font-bold text-gray-100'
const campoTipo = 'h-11 w-full rounded-lg border border-gray-700 bg-gray-900 pl-2.5 pr-6 text-gray-100 placeholder:text-gray-600'
const paraCampo = v => v == null ? '' : String(v).replace('.', ',')
const soNumero = v => v.replace(/[^\d.,]/g, '')
const somar = (a, b) => Math.round((a + b) * 100) / 100
const daCasa = t => (t.livre ? t.sinal : SINAL_PADRAO)

/** As duas partes digitadas → { turiva, sinal } ou { erro }. */
export function lerPartes(turiva, agencia) {
  const t = lerPct(turiva), a = lerPct(agencia)
  if (t == null || a == null) return { erro: 'Preencha as duas partes. Use 0 para quem não recebe.' }
  const sinal = somar(t, a)
  if (sinal > 100) return { erro: `As duas somam ${textoPct(sinal)}. O máximo é 100%.` }
  if (sinal < 1) return { erro: 'O sinal precisa ser de pelo menos 1%, para o cliente confirmar a reserva.' }
  return { turiva: t, sinal }
}

export const useTaxas = () => useQuery({ queryKey: ['taxas'], queryFn: () => api.getTaxas(), staleTime: 30_000, retry: 1 })

/** "5%" ou "5% a 7%", quando muda por tipo de serviço. */
export const faixaTuriva = x => !x ? null : x.min === x.max ? textoPct(x.min) : `${textoPct(x.min)} a ${textoPct(x.max)}`

const Parte = ({ icone: Ic, nome, pct, valor, nota, cor, compacto }) => <div className={'flex min-w-0 items-center gap-3 ' + (compacto ? 'py-2.5' : 'py-3 lg:block lg:py-0')}>
  <span className={'grid h-9 w-9 shrink-0 place-items-center rounded-full ' + cor}><Ic size={17} aria-hidden="true"/></span>
    <div className={'min-w-0 flex-1 ' + (compacto ? '' : 'lg:mt-3')}><p className="text-sm font-semibold text-gray-200">{nome} <span className="text-gray-400">· {pct}</span></p>
      <p className="text-xs text-gray-500">{nota}</p></div>
    <p className={'shrink-0 font-bold tabular-nums text-white ' + (compacto ? 'text-base' : 'text-lg lg:mt-1 lg:text-2xl')}>{brl(valor)}</p></div>

// As três partes de uma venda, com o exemplo em reais.
function Partes({ turiva, sinal, nota = 'Repasse após o serviço', compacto = false }) {
  const d = dividir(EXEMPLO, turiva, { sinal }), resto = somar(100, -sinal)
  return <div>
    <div className="flex items-baseline justify-between gap-3 text-sm"><p className="font-semibold text-gray-300">Sinal de {textoPct(sinal)}, no Pix</p><p className="font-bold tabular-nums text-gray-100">{brl(d.sinal)}</p></div>
    <div className={'divide-y divide-gray-800 ' + (compacto ? '' : 'lg:mt-3 lg:grid lg:grid-cols-3 lg:gap-6 lg:divide-y-0')}>
      <Parte compacto={compacto} icone={Building2} nome="Turiva" pct={textoPct(turiva)} valor={d.turiva} nota="Do valor total" cor="bg-orange-500/15 text-orange-300"/>
      <Parte compacto={compacto} icone={Wallet} nome="Agência" pct={textoPct(pctDaAgencia(turiva, sinal))} valor={d.agencia} nota={d.agencia ? nota : 'O sinal fica todo com a Turiva'} cor="bg-emerald-500/15 text-emerald-300"/>
      <Parte compacto={compacto} icone={Car} nome="No embarque" pct={textoPct(resto)} valor={d.embarque} nota={resto ? 'Direto a quem atende' : 'O cliente já pagou tudo'} cor="bg-sky-500/15 text-sky-300"/>
    </div></div>
}

// O que sai da parte da Turiva, e o alerta quando a indicação come a taxa inteira.
function CustosDaTuriva({ t, turiva, sinal }) {
  const d = dividir(EXEMPLO, turiva, { sinal, pix: t.pix, afiliado: t.afiliado })
  const semGanho = t.afiliado > 0 && d.turiva - d.afiliado - d.pix <= 0
  return <>{t.direto?.ligado ? <p className="text-xs leading-relaxed text-gray-500">Com a conta conectada, a taxa do Pix ({brl(d.pix)} neste exemplo) sai da parte da agência. Sem conta, sai da parte da Turiva.{t.afiliado > 0 && ` Em venda com indicação, a Turiva ainda paga a comissão do afiliado (${textoPct(t.afiliado)} do total, ${brl(d.afiliado)}).`}</p>
    : <p className="text-xs leading-relaxed text-gray-500">Da parte da Turiva ainda saem a taxa do Pix ({brl(d.pix)} neste exemplo){t.afiliado > 0 ? ` e, em venda com indicação, a comissão do afiliado (${textoPct(t.afiliado)} do total, ${brl(d.afiliado)})` : ''}.</p>}
    {semGanho && <p className="mt-2 rounded-lg bg-amber-900/30 p-3 text-sm text-amber-200">Em venda com indicação não sobra nada para a Turiva: ela recebe {brl(d.turiva)} e paga {brl(d.afiliado)} ao afiliado. <Link to="/afiliados" className="font-bold underline">Ajustar em Afiliados</Link></p>}</>
}

const doTipo = (t, c) => { const turiva = c.pct ?? t.padrao; return { turiva, sinal: Math.max(c.sinal ?? daCasa(t), turiva) } }
const textoDoTipo = (t, c) => { const x = doTipo(t, c); return `${c.nome}: Turiva ${textoPct(x.turiva)}, agência ${textoPct(pctDaAgencia(x.turiva, x.sinal))}` }

export function ResumoTaxas({ consulta, onEditar }) {
  const t = consulta.data
  if (consulta.isLoading) return null
  if (consulta.isError || !t || t.padrao == null) return <p className="mt-4 rounded-lg bg-amber-900/30 p-3 text-sm text-amber-200">As taxas aparecem aqui assim que o servidor for atualizado no Render. <button type="button" onClick={() => consulta.refetch()} className="font-bold underline">Tentar de novo</button></p>
  const sinal = daCasa(t), proprias = t.categorias.filter(c => { const x = doTipo(t, c); return x.turiva !== t.padrao || x.sinal !== sinal })
  return <section aria-label="Como cada venda é dividida" className="mt-4 rounded-2xl border border-gray-800 bg-[#121214] p-4 lg:p-5">
    <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-3"><div className="min-w-0 flex-1 basis-64"><h2 className="font-bold text-gray-100">Como cada venda é dividida</h2>
      <p className="text-sm text-gray-500">Exemplo: reserva de {brl(EXEMPLO)}</p></div>
      <button type="button" onClick={onEditar} className="flex h-10 w-full shrink-0 items-center justify-center gap-2 rounded-lg bg-gray-100 px-3 text-sm font-bold text-gray-900 sm:w-auto"><Percent size={15} aria-hidden="true"/>Mudar taxa padrão</button></div>
    <Partes turiva={t.padrao} sinal={sinal} nota={t.direto?.ligado ? 'Na hora, com conta conectada' : undefined}/>
    <div className="mt-3 border-t border-gray-800 pt-3"><CustosDaTuriva t={t} turiva={t.padrao} sinal={sinal}/>
      {proprias.length > 0 && <p className="mt-2 text-sm text-gray-300">Diferente por tipo de serviço. {proprias.map(c => textoDoTipo(t, c)).join(' · ')}</p>}</div>
  </section>
}

// A parte da agência cai na conta dela quando o cliente paga. Servidor antigo: não aparece.
export function RecebimentoNaHora({ consulta }) {
  const qc = useQueryClient(), t = consulta.data, d = t?.direto
  const mudar = useMutation({ mutationFn: ligado => api.ligarRecebimentoDireto(ligado), onSuccess: x => qc.setQueryData(['taxas'], x) })
  if (!d) return null
  const contas = Object.values(d.contas), ok = contas.filter(x => x === 'conectada').length, vencidas = contas.length - ok
  const pronto = d.banco && d.aplicativo && d.turiva
  const falta = [[d.banco, 'Comando do recebimento na hora rodado no Supabase'], [d.aplicativo, 'MP_CLIENT_ID e MP_CLIENT_SECRET preenchidos no Render'], [d.turiva, 'Conta da Turiva que recebe o sinal definida no Render']]
  return <section aria-label="Receber na hora pelo Mercado Pago" className="mt-3 rounded-2xl border border-gray-800 bg-gray-900 p-4 lg:p-5">
    <div className="flex items-start gap-4"><div className="min-w-0 flex-1"><h2 className="font-bold text-gray-100">Agência recebe na hora</h2>
      <p className="mt-0.5 text-sm leading-relaxed text-gray-400">{d.ligado ? 'Ligado. O Mercado Pago divide o sinal quando o cliente paga: a parte da agência cai na conta dela e a da Turiva na sua.' : 'Desligado. A Turiva recebe o sinal inteiro e passa a parte da agência em Repasses, depois do serviço.'}</p></div>
      <button type="button" role="switch" aria-checked={d.ligado} aria-label="Agência recebe na hora" disabled={mudar.isPending || (!pronto && !d.ligado)} onClick={() => mudar.mutate(!d.ligado)} className="grid h-11 shrink-0 place-items-center disabled:opacity-40">
        <span className={'relative block h-7 w-12 rounded-full transition-colors ' + (d.ligado ? 'bg-emerald-600' : 'bg-gray-700')}><span className={'absolute left-0 top-0.5 h-6 w-6 rounded-full bg-white transition-transform ' + (d.ligado ? 'translate-x-[22px]' : 'translate-x-0.5')}/></span></button></div>
    {mudar.isError && <div className="mt-3"><Erro>{mudar.error.message}</Erro></div>}
    {!pronto ? <div className="mt-3 border-t border-gray-800 pt-3"><p className="text-sm font-semibold text-gray-200">Falta para poder ligar</p>
        <ul className="mt-2 space-y-1.5 text-sm">{falta.map(([feito, texto]) => <li key={texto} className={'flex items-start gap-2 ' + (feito ? 'text-gray-500' : 'text-amber-200')}>{feito ? <CheckCircle size={16} className="mt-0.5 shrink-0 text-emerald-500" aria-label="Feito"/> : <Circle size={16} className="mt-0.5 shrink-0" aria-label="Falta"/>}{texto}</li>)}</ul></div>
      : <div className="mt-3 border-t border-gray-800 pt-3 text-sm leading-relaxed text-gray-400">
        <p><strong className="text-gray-100">{ok === 0 ? 'Nenhuma agência conectou a conta ainda.' : ok === 1 ? '1 agência com conta conectada.' : `${ok} agências com conta conectada.`}</strong>{vencidas > 0 && <span className="text-amber-200"> {vencidas === 1 ? '1 precisa conectar de novo.' : `${vencidas} precisam conectar de novo.`}</span>} Cada uma conecta em Meu Perfil, no painel dela. Sem conta, segue em Repasses.</p>
        <p className="mt-1">A taxa do Mercado Pago sai da parte da agência. Motorista, guia e serviço opcional recebem no embarque.</p></div>}
  </section>
}

const CONTA = { conectada: ['text-emerald-400', 'recebe na hora', 'conta conectada'], vencida: ['text-amber-300', 'conectar conta de novo', 'conectar conta de novo'] }

/** Linha da taxa no cartão de cada agência. */
export function TaxaDaAgencia({ t, agencia, completo, onEditar }) {
  const x = taxaDe(t, agencia.id)
  if (!x) return null
  return <div className="mt-3 flex items-center gap-3 border-t border-gray-800 pt-3">
    <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-gray-100">Turiva {faixaTuriva(x)} <span className="font-normal text-gray-500">·</span> agência {faixaTuriva(x.agencia)}</p>
      <p className="mt-0.5 text-xs text-gray-500">Sinal {faixaTuriva(x.sinal)} · <span className={x.propria ? 'font-semibold text-amber-300' : ''}>{x.propria ? 'taxa própria' : 'taxa padrão'}</span>{completo && ' · zero na loja dela'}</p>
      {t.direto?.banco && <p className="mt-0.5 text-xs text-gray-500">Mercado Pago: <span className={CONTA[t.direto.contas[agencia.id]]?.[0] || ''}>{CONTA[t.direto.contas[agencia.id]]?.[t.direto.ligado ? 1 : 2] || 'sem conta conectada'}</span></p>}</div>
    <button type="button" onClick={onEditar} aria-label={'Mudar a taxa de ' + agencia.name} className="h-10 min-w-[6.75rem] shrink-0 rounded-lg border border-gray-700 px-3 text-sm font-bold text-gray-200">Mudar taxa</button>
  </div>
}

const Entrada = ({ rotulo, valor, onChange, classe = campo, ...resto }) => <span className="relative block">
  <input inputMode="decimal" value={valor} maxLength={5} aria-label={rotulo} onChange={e => onChange(soNumero(e.target.value))} className={classe} {...resto}/>
  <span className={'pointer-events-none absolute top-1/2 -translate-y-1/2 text-gray-500 ' + (classe === campo ? 'right-3' : 'right-2')}>%</span></span>

// Cada parte aceita qualquer valor; o sinal é a soma das duas.
function DoisCampos({ livre, partes, onChange }) {
  const [t, setT] = useState(paraCampo(partes.turiva)), [a, setA] = useState(paraCampo(pctDaAgencia(partes.turiva, partes.sinal)))
  const mudar = (qual, texto) => {
    let novo = qual === 't' ? [texto, a] : [t, texto]
    const n = lerPct(texto)
    if (!livre && n != null && n <= SINAL_PADRAO) novo = qual === 't' ? [texto, paraCampo(pctDaAgencia(n))] : [paraCampo(pctDaAgencia(n)), texto]
    setT(novo[0]); setA(novo[1])
    const x = lerPartes(...novo)
    onChange(!livre && x.sinal !== SINAL_PADRAO ? { erro: `A taxa sai do sinal de ${textoPct(SINAL_PADRAO)}, então não pode passar disso.` } : x)
  }
  const nt = lerPct(t), na = lerPct(a), soma = nt == null || na == null ? '—' : textoPct(somar(nt, na))
  return <div><div className="grid grid-cols-2 gap-3">
      <label className="block text-sm text-gray-400">Turiva<span className="mt-1 block"><Entrada rotulo="Parte da Turiva" valor={t} onChange={v => mudar('t', v)}/></span></label>
      <label className="block text-sm text-gray-400">Agência<span className="mt-1 block"><Entrada rotulo="Parte da agência" valor={a} onChange={v => mudar('a', v)}/></span></label></div>
    <p className="mt-2 text-sm text-gray-400">{livre ? <>As duas somadas são o sinal: <strong className="text-gray-100">{soma}</strong> do valor total.</> : <>Porcentagem do valor total da reserva. As duas somam o sinal de {textoPct(SINAL_PADRAO)}.</>}</p></div>
}

function useSalvar(fn, onClose) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: fn, onSuccess: d => { qc.setQueryData(['taxas'], d); qc.invalidateQueries({ queryKey: ['settings'] }); onClose() } })
}
const Erro = ({ children }) => <p role="alert" className="text-sm font-semibold text-red-400">{children}</p>
const Rodape = ({ acao, livre, ok, mudou }) => <>
  <p className="text-sm text-gray-400">{livre ? 'Vale para os próximos pedidos. Reserva já aceita continua com o sinal que o cliente viu.' : 'Vale para os próximos pagamentos. O que já foi pago continua com a taxa do dia.'}</p>
  {acao.isError && <Erro>{acao.error.message}</Erro>}
  <button type="submit" disabled={acao.isPending || !ok || !mudou} className="h-12 w-full rounded-xl bg-emerald-600 font-bold text-white disabled:opacity-50">{acao.isPending ? 'Salvando…' : 'Salvar taxa'}</button></>
const SemSql = () => <p className="rounded-lg bg-amber-900/30 p-3 text-sm text-amber-200">Para usar um sinal diferente de 15%, falta rodar o comando no Supabase e atualizar o servidor no Render.</p>

// Taxa por tipo de serviço: em branco segue o padrão. Preenchida, guarda as duas partes.
function PorTipo({ t, partes, cats, setCats, erros }) {
  const agencia = partes.erro ? null : pctDaAgencia(partes.turiva, partes.sinal)
  const Linha = c => { const v = cats[c.slug], mudar = (k, x) => setCats(tudo => ({ ...tudo, [c.slug]: { ...tudo[c.slug], [k]: x } }))
    return <li key={c.slug} className="py-2"><div className="grid grid-cols-[minmax(0,1fr)_5.25rem_5.25rem] items-center gap-2">
      <span className="truncate text-sm text-gray-200">{c.nome}</span>
      <Entrada rotulo={`Turiva em ${c.nome}`} valor={v.t} onChange={x => mudar('t', x)} classe={campoTipo} placeholder={paraCampo(partes.turiva)}/>
      <Entrada rotulo={`Agência em ${c.nome}`} valor={v.a} onChange={x => mudar('a', x)} classe={campoTipo} placeholder={paraCampo(agencia)} disabled={!t.livre}/></div>
      {erros[c.slug] && <Erro>{erros[c.slug]}</Erro>}</li> }
  return <fieldset><legend className="text-sm font-bold text-gray-200">Por tipo de serviço (opcional)</legend>
    <p className="mt-0.5 text-sm text-gray-500">Em branco, vale a taxa padrão.</p>
    <div className="mt-2 grid grid-cols-[minmax(0,1fr)_5.25rem_5.25rem] gap-2 text-xs text-gray-500" aria-hidden="true"><span/><span>Turiva</span><span>Agência</span></div>
    <ul className="divide-y divide-gray-800">{t.categorias.map(Linha)}</ul></fieldset>
}

export function EditarTaxaPadrao({ t, quantas, proprias, onClose }) {
  const inicio = { turiva: t.padrao, sinal: Math.max(daCasa(t), t.padrao) }
  const [partes, setPartes] = useState(inicio)
  const [cats, setCats] = useState(() => Object.fromEntries(t.categorias.map(c => { const x = doTipo(t, c), tem = c.pct != null || c.sinal != null
    return [c.slug, { t: tem ? paraCampo(x.turiva) : '', a: tem && t.livre ? paraCampo(pctDaAgencia(x.turiva, x.sinal)) : '' }] })))
  const casa = partes.erro ? null : partes, erros = {}, pcts = {}, sinais = {}
  for (const c of t.categorias) { const v = cats[c.slug]
    if (!v.t.trim() && !v.a.trim()) { pcts[c.slug] = null; sinais[c.slug] = null; continue }
    const x = lerPartes(v.t.trim() || paraCampo(casa?.turiva), t.livre ? v.a.trim() || paraCampo(casa && pctDaAgencia(casa.turiva, casa.sinal)) : '0')
    if (!t.livre && x.turiva > SINAL_PADRAO) x.erro = `Não pode passar do sinal de ${textoPct(SINAL_PADRAO)}.`
    if (x.erro && (casa || v.t.trim())) erros[c.slug] = x.erro
    pcts[c.slug] = x.turiva ?? null; sinais[c.slug] = x.sinal ?? null }
  const mudou = casa && (casa.turiva !== inicio.turiva || casa.sinal !== inicio.sinal || t.categorias.some(c => { const tem = c.pct != null || c.sinal != null, x = doTipo(t, c)
    return pcts[c.slug] !== (tem ? x.turiva : null) || (t.livre && sinais[c.slug] !== (tem ? x.sinal : null)) }))
  const acao = useSalvar(() => api.salvarTaxaPadrao({ padrao: casa.turiva, categorias: pcts, ...(t.livre ? { sinal: casa.sinal, sinais } : {}) }), onClose)
  return <Modal open onClose={onClose} title="Taxa padrão"><form className="space-y-5" onSubmit={e => { e.preventDefault(); acao.mutate() }}>
    <p className="-mt-2 text-sm text-gray-400">Vale para {quantas === 1 ? '1 agência' : `${quantas} agências`}{proprias ? ` (${proprias === 1 ? '1 tem' : `${proprias} têm`} taxa própria e não ${proprias === 1 ? 'muda' : 'mudam'})` : ''}.</p>
    {!t.livre && <SemSql/>}
    <DoisCampos livre={t.livre} partes={inicio} onChange={setPartes}/>
    {partes.erro ? <Erro>{partes.erro}</Erro> : <div className="rounded-xl bg-gray-900 p-4"><p className="mb-3 text-xs text-gray-500">Reserva de {brl(EXEMPLO)}</p><Partes {...partes} compacto/><div className="border-t border-gray-800 pt-3"><CustosDaTuriva t={t} {...partes}/></div></div>}
    {t.categorias.length > 0 && <PorTipo t={t} partes={partes} cats={cats} setCats={setCats} erros={erros}/>}
    <Rodape acao={acao} livre={t.livre} ok={!!casa && !Object.keys(erros).length} mudou={mudou}/>
  </form></Modal>
}

export function EditarTaxaAgencia({ t, agencia, completo, onClose }) {
  const tem = t.agencias[agencia.id] != null || t.sinais?.[agencia.id] != null, semAcordo = taxaDe({ ...t, agencias: {}, sinais: {} })
  const turiva = t.agencias[agencia.id] ?? t.padrao, inicio = { turiva, sinal: Math.max(t.sinais?.[agencia.id] ?? daCasa(t), turiva) }
  const [propria, setPropria] = useState(tem)
  const [partes, setPartes] = useState(inicio)
  const acao = useSalvar(() => api.salvarTaxaAgencia(agencia.id, { pct: propria ? partes.turiva : null, ...(t.livre ? { sinal: propria ? partes.sinal : null } : {}) }), onClose)
  const mudou = propria !== tem || (propria && (partes.turiva !== inicio.turiva || partes.sinal !== inicio.sinal))
  const opcao = (valor, titulo, texto) => <button type="button" role="radio" aria-checked={propria === valor} onClick={() => { setPropria(valor); if (valor) setPartes(inicio) }}
    className={'min-h-14 rounded-xl border px-3 py-2 text-left ' + (propria === valor ? 'border-gray-100 bg-gray-700/40' : 'border-gray-700 bg-gray-900')}><span className="block text-sm font-bold text-gray-100">{titulo}</span><span className="block text-xs text-gray-400">{texto}</span></button>
  return <Modal open onClose={onClose} title={agencia.name}><form className="space-y-5" onSubmit={e => { e.preventDefault(); acao.mutate() }}>
    <div role="radiogroup" aria-label="Qual taxa vale" className="grid grid-cols-2 gap-3">{opcao(false, 'Taxa padrão', `Turiva ${faixaTuriva(semAcordo)} · sinal ${faixaTuriva(semAcordo.sinal)}`)}{opcao(true, 'Taxa própria', 'Só desta agência')}</div>
    {propria && !t.livre && <SemSql/>}
    {propria && <DoisCampos livre={t.livre} partes={inicio} onChange={setPartes}/>}
    {propria && partes.erro ? <Erro>{partes.erro}</Erro>
      : <div className="rounded-xl bg-gray-900 p-4"><p className="mb-3 text-xs text-gray-500">Reserva de {brl(EXEMPLO)}</p><Partes {...(propria ? partes : { turiva: t.padrao, sinal: Math.max(daCasa(t), t.padrao) })} nota={t.direto?.ligado && t.direto.contas[agencia.id] === 'conectada' ? 'Na hora, na conta dela' : undefined} compacto/>
        {!propria && (semAcordo.min !== semAcordo.max || semAcordo.sinal.min !== semAcordo.sinal.max) && <p className="border-t border-gray-800 pt-3 text-xs text-gray-500">{t.categorias.map(c => textoDoTipo(t, c)).join(' · ')}</p>}</div>}
    {completo && <p className="text-sm text-gray-400">No plano Completo, a venda na loja da própria agência não paga comissão, e ela escolhe o sinal. Esta taxa vale nas vendas pelo turivabrasil.com.</p>}
    <Rodape acao={acao} livre={t.livre} ok={!propria || !partes.erro} mudou={mudou}/>
  </form></Modal>
}
