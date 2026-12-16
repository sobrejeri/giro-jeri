// Fechar cotação pelo WhatsApp (dono, 16/12/2026).
// A negociação acontece no WhatsApp oficial da Turiva. Depois, aqui:
// valor cobrado, valor já pago pelo cliente, (Admin) operador que executa e
// nome + CPF de cada passageiro. A cotação vira reserva PAGA e vai direto para
// o Despacho — o cliente não precisa aceitar nada no app. O saldo
// (cobrado − pago) o motorista recebe no embarque.
import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { MessageCircle, Users, Wallet, CheckCircle2, AlertTriangle } from 'lucide-react'
import Modal from './ui/Modal'
import { abrirPropostaWhatsappUrl, calcularTaxaReservaCentavos, montarPropostaWhatsapp, percentualReservaBps, valorPropostaCentavos } from '../lib/propostaWhatsapp.mjs'
import { horarioCotacao } from '../lib/cotacaoHorario.mjs'
import { useAgoraCotacoes } from '../lib/useAgoraCotacoes'
import { api } from '../lib/api'

export const soDigitos = (s) => String(s || '').replace(/\D/g, '')

export function formatarCpf(v) {
  const d = soDigitos(v).slice(0, 11)
  return d.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1-$2')
}

export function cpfValido(cpf) {
  const d = soDigitos(cpf)
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false
  const dv = (n) => {
    let soma = 0
    for (let i = 0; i < n; i++) soma += Number(d[i]) * (n + 1 - i)
    const r = (soma * 10) % 11
    return r === 10 ? 0 : r
  }
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10])
}

/** "1.234,56" → 1234.56 (ou NaN) */
export function lerValor(v) {
  const t = String(v || '').trim().replace(/^R\$\s*/i, '')
  if (!t) return NaN
  return Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t)
}

const brl = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const nomeCompleto = (n) => String(n || '').trim().split(/\s+/).filter(Boolean).length >= 2

// Prévia igual ao WhatsApp: *negrito* e _itálico_ (o texto enviado leva os símbolos).
function comoNoWhatsapp(texto) {
  return String(texto).split(/(\*[^*\n]+\*|_[^_\n]+_)/g).map((parte, i) =>
    /^\*[^*\n]+\*$/.test(parte) ? <strong key={i} className="font-bold text-gray-900">{parte.slice(1, -1)}</strong>
      : /^_[^_\n]+_$/.test(parte) ? <em key={i} className="text-gray-500">{parte.slice(1, -1)}</em>
      : parte)
}

export default function FecharPeloWhatsapp({ quote, isAdmin, onClose, onDone, onPropostaEnviada }) {
  const pax = Math.max(1, Number(quote?.people_count || quote?.passengers || 1))
  const [cobrado, setCobrado] = useState('')
  const [etapa, setEtapa]     = useState('proposta')
  const [taxaPercentual, setTaxaPercentual] = useState('')
  const [avisoProposta, setAvisoProposta] = useState('')
  const [pago, setPago]       = useState('')
  const [meio, setMeio]       = useState('pix_externo')
  const [conferido, setConferido] = useState(false)
  const [ref, setRef]         = useState('')
  const [operador, setOperador] = useState('')
  const [passageiros, setPassageiros] = useState([])
  const [tentou, setTentou]   = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro]       = useState('')

  useEffect(() => {
    if (!quote) return
    const registrada = quote.proposta_whatsapp
    setCobrado(registrada ? (registrada.total_centavos / 100).toFixed(2).replace('.', ',') : quote.quoted_price ? String(quote.quoted_price).replace('.', ',') : '')
    setEtapa(isAdmin && !registrada ? 'proposta' : 'baixa')
    setTaxaPercentual(registrada?.taxa_bps != null ? String(registrada.taxa_bps / 100).replace('.', ',') : '')
    setAvisoProposta('')
    setPago(''); setRef(''); setMeio('pix_externo'); setConferido(false); setOperador(''); setErro(''); setTentou(false)
    setPassageiros(Array.from({ length: pax }, (_, i) => ({ nome: i === 0 ? (quote.client_name || quote.users?.full_name || '') : '', cpf: '' })))
  }, [quote?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const montandoProposta = !!isAdmin && etapa === 'proposta'
  const agora = useAgoraCotacoes()
  const cotacaoAberta = !!quote && horarioCotacao(quote, agora) === 'futuro'
  const contato = useQuery({
    queryKey: ['contato-proposta-whatsapp', quote?._kind, quote?.id],
    queryFn: () => api.contatoPropostaWhatsapp(quote._kind, quote.id),
    enabled: !!quote && montandoProposta && cotacaoAberta,
    staleTime: 0, gcTime: 0, retry: false, refetchOnMount: 'always', refetchOnWindowFocus: 'always',
  })
  const registrada = quote?.proposta_whatsapp
  const totalProposto = registrada?.total_centavos ?? valorPropostaCentavos(cobrado)
  const taxaBps = registrada ? (registrada.taxa_bps ?? null) : percentualReservaBps(taxaPercentual)
  const taxaCentavos = registrada ? registrada.sinal_centavos : calcularTaxaReservaCentavos(totalProposto, taxaBps)
  const proposta = cotacaoAberta && montandoProposta
    ? montarPropostaWhatsapp(quote, totalProposto, taxaCentavos, taxaBps) : ''
  const propostaDisponivel = !contato.isError && contato.data?.estado !== undefined
  const linkProposta = propostaDisponivel && !contato.isFetching && contato.data?.estado === 'contato_verificado'
    ? abrirPropostaWhatsappUrl(contato.data.numero, proposta) : null

  async function marcarEnviada() {
    if (!proposta || quote.proposta_whatsapp || enviando) return
    setEnviando(true)
    setAvisoProposta('')
    try {
      await api.registrarPropostaEnviada(quote._kind, quote.id, {
        envio_confirmado: true,
        total_centavos: totalProposto,
        sinal_centavos: taxaCentavos,
        taxa_bps: taxaBps,
      })
      onPropostaEnviada?.()
    } catch (error) {
      setAvisoProposta(error.message || 'Não foi possível registrar a proposta.')
    } finally {
      setEnviando(false)
    }
  }

  async function copiarProposta() {
    try {
      await navigator.clipboard.writeText(proposta)
      setAvisoProposta('Proposta copiada. Confira a conversa antes de enviar.')
    } catch {
      setAvisoProposta('Selecione e copie o texto da prévia.')
    }
  }

  const { data: operadores } = useQuery({
    queryKey: ['operadores-ativos'],
    queryFn:  () => api.getOperadoresAtivos(),
    enabled:  !!quote && isAdmin && !montandoProposta,
    staleTime: 5 * 60_000,
  })

  const total = lerValor(cobrado)
  const pg    = lerValor(pago)
  const saldo = Number.isFinite(total) && Number.isFinite(pg) ? Math.max(0, total - pg) : null
  const valoresOk = total > 0 && pg > 0 && pg <= total
  const cpfs = passageiros.map((p) => soDigitos(p.cpf))
  const repetido = (i) => cpfs[i].length === 11 && cpfs.indexOf(cpfs[i]) !== i
  const passageiroOk = (p, i) => nomeCompleto(p.nome) && cpfValido(p.cpf) && !repetido(i)
  const refOk = (meio === 'pix_externo' ? /^E[A-Z0-9]{31}$/i : /^(?:NSU:\s*)?\d{6,12}$/i).test(ref.trim())
  const tudoOk = conferido && refOk && valoresOk && (!isAdmin || operador) && passageiros.length === pax && passageiros.every(passageiroOk)

  const prontos = useMemo(() => passageiros.filter(passageiroOk).length, [passageiros]) // eslint-disable-line react-hooks/exhaustive-deps

  function mudar(i, campo, valor) {
    setPassageiros((lista) => lista.map((p, j) => (j === i ? { ...p, [campo]: campo === 'cpf' ? formatarCpf(valor) : valor } : p)))
  }

  async function enviar(e) {
    e.preventDefault()
    setTentou(true)
    if (!tudoOk || enviando || montandoProposta) return
    setEnviando(true); setErro('')
    try {
      const r = await api.fecharCotacaoWhatsapp(quote._kind, quote.id, {
        valor_cobrado: cobrado, valor_pago: pago, meio, referencia: ref, conferido,
        ...(isAdmin ? { operador_id: operador } : {}),
        passageiros: passageiros.map((p) => ({ nome: p.nome.trim(), cpf: soDigitos(p.cpf) })),
      })
      onDone?.(r)
    } catch (err) {
      setErro(err.message || 'Não foi possível fechar a cotação.')
    } finally {
      setEnviando(false)
    }
  }

  const campo = 'w-full rounded-xl border border-gray-200 px-3 py-2.5 text-[14px] focus:outline-none focus:ring-2 focus:ring-[#25D366]/40 focus:border-[#25D366]'
  const rotulo = 'block text-[12px] font-semibold text-gray-600 mb-1'

  return (
    <Modal open={!!quote} onClose={onClose} title="Fechar pelo WhatsApp" size="sm">
      {quote && isAdmin && (
        <div role="group" aria-label="Etapa do atendimento" className="mb-4 grid grid-cols-2 gap-2">
          <button type="button" aria-pressed={montandoProposta} disabled={enviando} onClick={() => setEtapa('proposta')}
            className={`rounded-xl border px-2 py-2.5 text-sm font-semibold ${montandoProposta ? 'border-green-700 bg-green-50 text-green-800' : 'border-gray-200 text-gray-600'}`}>Proposta</button>
          <button type="button" aria-pressed={!montandoProposta} disabled={enviando} onClick={() => setEtapa('baixa')}
            className={`rounded-xl border px-2 py-2.5 text-sm font-semibold ${!montandoProposta ? 'border-green-700 bg-green-50 text-green-800' : 'border-gray-200 text-gray-600'}`}>Registrar pagamento</button>
        </div>
      )}
      {quote && montandoProposta && (
        <section className="space-y-3" aria-label="Proposta pelo WhatsApp">
          <p className="text-sm text-gray-600">Prepare a proposta e revise no WhatsApp, na conta oficial da Turiva. Nada será enviado, cobrado ou confirmado aqui.</p>
          <div className="grid grid-cols-2 gap-3">
            <label><span className={rotulo}>Valor total (R$)</span>
              <input className={campo} inputMode="decimal" placeholder="0,00"
                value={registrada ? (totalProposto / 100).toFixed(2).replace('.', ',') : cobrado}
                readOnly={!!registrada} onChange={e => {setCobrado(e.target.value);setConferido(false);setAvisoProposta('')}} />
            </label>
            <label><span className={rotulo}>{registrada && taxaBps === null ? 'Taxa de Reserva registrada' : 'Taxa de Reserva (%)'}</span>
              {registrada && taxaBps === null
                ? <input className={campo} value={taxaCentavos == null ? 'Não informada' : brl(taxaCentavos / 100)} readOnly />
                : <input className={campo} inputMode="decimal" placeholder="Ex.: 15" value={taxaPercentual}
                    readOnly={!!registrada} maxLength={8} onChange={e => {setTaxaPercentual(e.target.value);setAvisoProposta('')}} />}
            </label>
          </div>
          {Number.isInteger(taxaCentavos) && <p className="text-xs text-gray-600">Taxa calculada: <strong>{brl(taxaCentavos / 100)}</strong></p>}
          {proposta ? <div className="rounded-xl bg-gray-50 p-3 text-sm">
            <p className="mb-2 font-semibold">Prévia da mensagem</p>
            <div className="space-y-2.5">
              {proposta.split('\n\n').map((bloco, i) => (
                <p key={i} className={`whitespace-pre-wrap break-words ${i === 0 ? 'text-gray-900' : 'text-gray-700'}`}>{comoNoWhatsapp(bloco)}</p>
              ))}
            </div>
          </div> : <p className="text-xs text-gray-600">{cotacaoAberta ? 'Confira o total e a taxa de 0 a 100%. Uma taxa parcial deve deixar pelo menos R$ 0,01 para cada pagamento.' : 'Esta cotação não tem mais um horário disponível.'}</p>}
          {linkProposta && <a href={linkProposta} target="_blank" rel="noopener noreferrer"
            className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-green-700 px-2 text-center text-sm font-bold text-white">
            <MessageCircle size={16} /> Abrir WhatsApp com a proposta pronta
          </a>}
          {cotacaoAberta && contato.isPending && <p role="status" className="text-xs text-gray-600">Conferindo o WhatsApp do cliente…</p>}
          {contato.isError && <p role="alert" className="text-xs text-amber-800">Não foi possível conferir o contato. Atualize a cotação antes de prosseguir.</p>}
          {contato.data?.estado === 'sem_contato_verificado' &&
            <p className="text-xs text-amber-800">O cliente não tem WhatsApp verificado. Copie a proposta somente se já estiver falando com ele por um número que você conferiu.</p>}
          {propostaDisponivel && proposta && <button type="button" onClick={copiarProposta}
            className="min-h-10 text-sm font-semibold text-green-800 underline">Copiar proposta</button>}
          {proposta && !quote.proposta_whatsapp && (
            <div className="border-t border-gray-200 pt-3">
              <p className="mb-2 text-xs text-gray-600">Já enviou no WhatsApp? Marque aqui para tirar da fila de cotações sem resposta.</p>
              <button type="button" disabled={enviando} onClick={marcarEnviada}
                className="min-h-10 w-full rounded-xl border border-gray-300 px-3 text-sm font-semibold text-gray-800 disabled:opacity-50">
                {enviando ? 'Registrando…' : 'Marcar como enviada'}
              </button>
            </div>
          )}
          {quote.proposta_whatsapp && <p className="text-xs font-semibold text-blue-800">Proposta enviada já registrada.</p>}
          {avisoProposta && <p role="status" className="text-xs text-gray-600">{avisoProposta}</p>}
        </section>
      )}
      {quote && !montandoProposta && (
        <form onSubmit={enviar} className="space-y-4" noValidate>
          <div className="flex items-start gap-2.5 rounded-xl bg-[#25D366]/10 border border-[#25D366]/30 px-3 py-2.5">
            <MessageCircle size={16} className="text-[#128C7E] mt-0.5 shrink-0" />
            <p className="text-[12px] text-[#0b5e55] leading-snug">
              Negociou com o cliente no WhatsApp? Registre aqui o que foi combinado.
              Depois de conferir o recebimento, a reserva segue para o <b>Despacho</b>. O saldo fica com o prestador.
            </p>
          </div>

          <div className="rounded-xl bg-gray-50 px-3 py-2 text-[12px] text-gray-600 space-y-0.5">
            <p className="font-bold text-gray-900 text-[13px]">{quote.client_name || quote.users?.full_name || 'Cliente'}</p>
            <p>{quote._kind === 'tour' ? (quote.tour_name ? `Passeio: ${quote.tour_name}` : 'Passeio personalizado') : 'Translado'}
              {' · '}{quote.service_date}{quote.service_time ? ` ${quote.service_time.slice(0, 5)}` : ''} · {pax} pax</p>
          </div>

          {/* Valores */}
          <section className="space-y-3">
            <h3 className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-gray-500"><Wallet size={13} /> Valores combinados</h3>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className={rotulo}>Valor cobrado (R$)</span>
                <input className={campo} inputMode="decimal" placeholder="0,00" value={cobrado} onChange={(e) => setCobrado(e.target.value)} />
              </label>
              <label className="block">
                <span className={rotulo}>Já pago pelo cliente (R$)</span>
                <input className={campo} inputMode="decimal" placeholder="0,00" value={pago} onChange={(e) => { setPago(e.target.value); setConferido(false) }} />
              </label>
            </div>
            {saldo !== null && valoresOk && (
              <div className={`flex items-center justify-between rounded-xl px-3 py-2 text-[13px] ${saldo > 0 ? 'bg-amber-50 text-amber-800 border border-amber-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'}`}>
                <span className="font-semibold">{saldo > 0 ? 'Saldo a receber no embarque' : 'Pago integralmente'}</span>
                <span className="font-extrabold">{saldo > 0 ? brl(saldo) : <CheckCircle2 size={16} />}</span>
              </div>
            )}
            {tentou && !valoresOk && (
              <p className="text-[12px] text-red-600">O valor pago deve ser maior que zero e no máximo o valor cobrado.</p>
            )}
            <label className="block">
              <span className={rotulo}>Forma de pagamento</span>
              <select className={campo} value={meio} onChange={(e) => { setMeio(e.target.value); setRef(''); setConferido(false) }}>
                <option value="pix_externo">Pix</option>
                <option value="cartao_externo_1x">Cartão de crédito à vista</option>
              </select>
            </label>
            <label className="block">
              <span className={rotulo}>{meio === 'pix_externo' ? 'ID Pix' : 'ID do cartão'} *</span>
              <input className={campo} maxLength={40} autoComplete="off" value={ref} aria-describedby="ajuda-id-pagamento-whatsapp"
                onChange={(e) => { setRef(e.target.value); setConferido(false) }} />
              <span id="ajuda-id-pagamento-whatsapp" className="mt-1 block text-xs text-gray-500">
                {meio === 'pix_externo'
                  ? 'No comprovante, procure o ID da transação (EndToEnd). Começa com E.'
                  : 'Informe o NSU que aparece no comprovante do cartão.'}
              </span>
              {ref && !refOk && <span role="status" className="text-xs text-gray-600">Confira o código da transação no comprovante.</span>}
            </label>
            <label className="flex gap-2 items-start text-sm text-gray-700">
              <input type="checkbox" className="mt-1" checked={conferido} onChange={(e) => setConferido(e.target.checked)} />
              Conferi o crédito na conta ou no painel do cartão.
            </label>
          </section>

          {isAdmin && (
            <label className="block">
              <span className={rotulo}>Operador que vai executar</span>
              <select className={campo} value={operador} onChange={(e) => setOperador(e.target.value)}>
                <option value="">Escolha o operador…</option>
                {(Array.isArray(operadores) ? operadores : []).map((o) => <option key={o.id} value={o.id}>{o.full_name}</option>)}
              </select>
              {tentou && !operador && <p className="text-[12px] text-red-600 mt-1">Escolha quem vai executar.</p>}
            </label>
          )}

          {/* Passageiros */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-gray-500"><Users size={13} /> Passageiros</h3>
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${prontos === pax ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>{prontos}/{pax} completos</span>
            </div>
            {passageiros.map((p, i) => {
              const nomeRuim = tentou && !nomeCompleto(p.nome)
              const cpfRuim  = (tentou || soDigitos(p.cpf).length === 11) && (!cpfValido(p.cpf) || repetido(i))
              return (
                <div key={i} className="rounded-xl border border-gray-100 bg-white p-3 space-y-2">
                  <p className="text-[11px] font-bold text-gray-400">Passageiro {i + 1}</p>
                  <input className={`${campo} ${nomeRuim ? 'border-red-300' : ''}`} placeholder="Nome completo" autoComplete="off"
                    value={p.nome} onChange={(e) => mudar(i, 'nome', e.target.value)} />
                  <input className={`${campo} ${cpfRuim ? 'border-red-300' : ''}`} placeholder="CPF" inputMode="numeric" autoComplete="off"
                    value={p.cpf} onChange={(e) => mudar(i, 'cpf', e.target.value)} />
                  {cpfRuim && <p className="text-[11px] text-red-600">{repetido(i) ? 'CPF repetido.' : 'CPF inválido.'}</p>}
                </div>
              )
            })}
          </section>

          {erro && (
            <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-[12px] text-red-700">
              <AlertTriangle size={14} className="shrink-0 mt-0.5" /> {erro}
            </div>
          )}

          <button type="submit" disabled={enviando}
            className="w-full flex items-center justify-center gap-2 bg-[#25D366] hover:bg-[#20BA5A] text-white font-bold py-3 rounded-xl text-[14px] active:scale-95 transition-all shadow-md shadow-green-500/20 disabled:opacity-60">
            {enviando
              ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              : <><CheckCircle2 size={16} /> Confirmar e enviar para o Despacho</>}
          </button>
        </form>
      )}
    </Modal>
  )
}
