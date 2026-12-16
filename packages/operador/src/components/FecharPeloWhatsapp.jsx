// Fechar cotação pelo WhatsApp (dono, 16/12/2026).
// A negociação acontece no WhatsApp oficial da Turiva. Depois, aqui:
// valor cobrado, valor já pago pelo cliente, (Admin) operador que executa e
// nome + CPF de cada passageiro. A cotação vira reserva PAGA e vai direto para
// o Despacho — o cliente não precisa aceitar nada no app. O saldo
// (cobrado − pago) o motorista recebe no embarque.
import { useEffect, useMemo, useState } from 'react'
import { MessageCircle, Users, Wallet, CheckCircle2, AlertTriangle } from 'lucide-react'
import Modal from './ui/Modal'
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

export default function FecharPeloWhatsapp({ quote, isAdmin, onClose, onDone }) {
  const pax = Math.max(1, Number(quote?.people_count || quote?.passengers || 1))
  const [cobrado, setCobrado] = useState('')
  const [pago, setPago]       = useState('')
  const [ref, setRef]         = useState('')
  const [meio, setMeio] = useState('pix_externo')
  const [conferido, setConferido] = useState(false)
  const [responsavel, setResponsavel] = useState({ nome: '', cpf: '' })
  const [viaja, setViaja] = useState(true)
  const [passageiros, setPassageiros] = useState([])
  const [tentou, setTentou]   = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro]       = useState('')

  useEffect(() => {
    if (!quote) return
    setCobrado(quote.quoted_price ? String(quote.quoted_price).replace('.', ',') : '')
    setPago(''); setRef(''); setMeio('pix_externo'); setConferido(false); setViaja(true); setErro(''); setTentou(false)
    setResponsavel({ nome: quote.client_name || quote.users?.full_name || '', cpf: '' })
    setPassageiros(Array.from({ length: pax - 1 }, () => ({ nome: '', cpf: '' })))
  }, [quote?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const total = lerValor(cobrado)
  const pg    = lerValor(pago)
  const saldo = Number.isFinite(total) && Number.isFinite(pg) ? Math.max(0, total - pg) : null
  const valoresOk = total > 0 && pg > 0 && pg <= total
  const cpfs = passageiros.map((p) => soDigitos(p.cpf))
  const repetido = (i) => cpfs[i].length === 11 && (cpfs.indexOf(cpfs[i]) !== i || cpfs[i] === soDigitos(responsavel.cpf))
  const passageiroOk = (p, i) => nomeCompleto(p.nome) && cpfValido(p.cpf) && !repetido(i)
  const referenciaOk = meio === 'pix_externo' ? /^E[A-Z0-9]{31}$/i.test(ref.trim()) : /^NSU:[0-9]{6,12}$/i.test(ref.trim())
  const responsavelOk = nomeCompleto(responsavel.nome) && cpfValido(responsavel.cpf)
  const tudoOk = isAdmin && valoresOk && referenciaOk && conferido && responsavelOk
    && passageiros.length + Number(viaja) === pax && passageiros.every(passageiroOk)
  function mudarViaja(proximo) {
    setViaja(proximo)
    setPassageiros(lista => Array.from({ length: pax - Number(proximo) }, (_, i) => lista[i] || { nome: '', cpf: '' }))
  }

  const prontos = useMemo(() => passageiros.filter(passageiroOk).length, [passageiros]) // eslint-disable-line react-hooks/exhaustive-deps

  function mudar(i, campo, valor) {
    setPassageiros((lista) => lista.map((p, j) => (j === i ? { ...p, [campo]: campo === 'cpf' ? formatarCpf(valor) : valor } : p)))
  }

  async function enviar(e) {
    e.preventDefault()
    setTentou(true)
    if (!tudoOk || enviando) return
    setEnviando(true); setErro('')
    try {
      const r = await api.fecharCotacaoWhatsapp(quote._kind, quote.id, {
        valor_cobrado: cobrado, valor_pago: pago, referencia: ref.trim(), meio, conferido,
        responsavel: { nome: responsavel.nome.trim(), cpf: soDigitos(responsavel.cpf) }, responsavel_viaja: viaja,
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
      {quote && (
        <form onSubmit={enviar} className="space-y-4" noValidate>
          <div className="flex items-start gap-2.5 rounded-xl bg-[#25D366]/10 border border-[#25D366]/30 px-3 py-2.5">
            <MessageCircle size={16} className="text-[#128C7E] mt-0.5 shrink-0" />
            <p className="text-[12px] text-[#0b5e55] leading-snug">
              Negociou com o cliente no WhatsApp? Registre aqui o que foi combinado.
              O valor conferido fica registrado. Se restar saldo, o cliente paga diretamente ao motorista.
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
                <input className={campo} inputMode="decimal" placeholder="0,00" value={cobrado} onChange={(e) => { setCobrado(e.target.value); setConferido(false) }} />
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
              <span className={rotulo}>Meio de pagamento</span>
              <select className={campo} value={meio} onChange={(e) => { setMeio(e.target.value); setRef(''); setConferido(false) }}>
                <option value="pix_externo">Pix direto</option><option value="cartao_externo_1x">Cartão à vista</option>
              </select>
            </label>
            <label className="block">
              <span className={rotulo}>{meio === 'pix_externo' ? 'EndToEnd do Pix' : 'Referência do cartão (NSU: seguido do número)'}</span>
              <input className={campo} maxLength={40} value={ref} onChange={(e) => { setRef(e.target.value); setConferido(false) }} />
              {tentou && !referenciaOk && <p className="text-[12px] text-red-600">Confira a referência no extrato ou no painel do cartão.</p>}
            </label>
            <label className="flex items-start gap-2 text-[13px]">
              <input type="checkbox" checked={conferido} onChange={(e) => setConferido(e.target.checked)} />
              Conferi o crédito do valor informado no extrato ou no painel do cartão.
            </label>
          </section>

          <section className="space-y-2">
            <h3 className={rotulo}>Responsável pela reserva</h3>
            <input className={campo} aria-label="Nome completo do responsável" placeholder="Nome completo" value={responsavel.nome}
              onChange={(e) => setResponsavel((p) => ({ ...p, nome: e.target.value }))} />
            <input className={campo} aria-label="CPF do responsável" inputMode="numeric" placeholder="CPF"
              value={responsavel.cpf} onChange={(e) => setResponsavel((p) => ({ ...p, cpf: formatarCpf(e.target.value) }))} />
            {tentou && !responsavelOk && <p className="text-[12px] text-red-600">Informe o nome completo e um CPF válido.</p>}
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={viaja} onChange={(e) => mudarViaja(e.target.checked)} /> O responsável também viaja
            </label>
          </section>

          {/* Passageiros */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wide text-gray-500"><Users size={13} /> Passageiros</h3>
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${prontos === pax ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>{prontos + Number(viaja && responsavelOk)}/{pax} completos</span>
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
