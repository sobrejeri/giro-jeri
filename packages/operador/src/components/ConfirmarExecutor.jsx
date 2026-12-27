import { useAuth } from '../contexts/AuthContext'
import { ehVendedor } from '../lib/vendedores'
import { saldoDireto } from '../lib/saldoDireto'
// ── ConfirmarExecutor ───────────────────────────────────
// Ao concluir a corrida, o operador confirma QUEM de fato executou — com
// documento e chave PIX. É o que a tela de repasses do admin mostra para saber
// a quem pagar (migrations 079/080/081).
//
// Vem pré-preenchido com o despacho: no caso comum quem rodou é quem foi
// escalado, e a ação é um toque em "Confirmar e concluir". O formulário existe
// para o caso em que trocaram o motorista na hora — que é justamente quando o
// repasse iria para a pessoa errada.
//
// Concluir SEM confirmar continua possível de propósito: a corrida já aconteceu
// e travar o encerramento por falta de uma chave PIX deixaria a reserva presa
// em "em andamento" — pior para todo mundo que um repasse pendente.

import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, UserCheck } from 'lucide-react'
import Modal from './ui/Modal'
import Input, { Select } from './ui/Input'
import Button from './ui/Button'
import { api } from '../lib/api'

export const TIPOS_PIX = [
  { value: '',           label: 'Tipo da chave' },
  { value: 'cpf',        label: 'CPF' },
  { value: 'cnpj',       label: 'CNPJ' },
  { value: 'email',      label: 'E-mail' },
  { value: 'phone',      label: 'Telefone' },
  { value: 'random_key', label: 'Chave aleatória' },
]

const brl = (centavos) => (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const VAZIO = { name: '', phone: '', document: '', pix_key: '', pix_key_type: '' }

export default function ConfirmarExecutor({ booking, executores = [], onCancel, onConfirm, isSending, errorMsg }) {
  const [form, setForm] = useState(VAZIO)
  const [pin, setPin]   = useState('')
  const [recebi, setRecebi]       = useState(false)
  const [erroSaldo, setErroSaldo] = useState('')
  const [registrando, setRegistrando] = useState(false)
  const qc = useQueryClient()

  // Recarrega a cada corrida aberta — sem isto o formulário manteria os dados
  // da corrida anterior e o operador confirmaria o motorista errado.
  useEffect(() => {
    const a = booking?.operational_assignments?.[0]
    setForm({
      name:         a?.driver_name         || '',
      phone:        a?.driver_phone        || '',
      document:     a?.driver_document     || '',
      pix_key:      a?.driver_pix_key      || '',
      pix_key_type: a?.driver_pix_key_type || '',
    })
    setPin('')
    setRecebi(false)
    setErroSaldo('')
  }, [booking?.id])

  function usar(ex) {
    setForm({
      name:         ex.name         || '',
      phone:        ex.phone        || '',
      document:     ex.document     || '',
      pix_key:      ex.pix_key      || '',
      pix_key_type: ex.pix_key_type || '',
    })
  }

  const vendedor = ehVendedor(useAuth().user)
  const direto = vendedor || saldoDireto(booking)
  const temNome = !!form.name.trim()
  const semPix  = temNome && !form.pix_key.trim()
  const whatsapp = booking?.fechamento_whatsapp === true
  const pinOk   = whatsapp || /^\d{4}$/.test(pin.trim())

  // Reserva com sinal online: o servidor só conclui depois do saldo registrado.
  // Antes o operador digitava o PIN certo e batia num erro mandando procurar o
  // quadro "Saldos presenciais"; agora ele confirma o valor aqui mesmo.
  const { data: saldos } = useQuery({
    queryKey: ['sinais-admin', 'concluir', booking?.id],
    queryFn:  () => api.sinaisAdmin(),
    enabled:  !!booking && !whatsapp,
    retry:    1,
    gcTime:   0,
  })
  // Venda fechada pelo WhatsApp: o saldo vem na própria reserva e é registrado
  // aqui também, sem procurar a reserva na lista.
  const ordem = booking?.dados_ordem
  const saldo = whatsapp
    ? (ordem?.saldo_centavos > 0 && !ordem.saldo_recebido ? { saldo: ordem.saldo_centavos, sinal: ordem.sinal_centavos } : null)
    : (Array.isArray(saldos?.lista) ? saldos.lista : [])
      .find((x) => x.id === booking?.id && x.saldo > 0 && !x.recebido && !x.cancelada)
  const faltaSaldo = !!saldo && !recebi

  async function concluir() {
    setErroSaldo('')
    if (saldo) {
      setRegistrando(true)
      try {
        if (whatsapp) {
          await api.registrarSaldoWhatsapp(booking.id)
          qc.invalidateQueries({ queryKey: ['fechamento-whatsapp', booking.id] })
        } else {
          await api.decidirSinal(booking.id, { acao: 'receber', centavos: saldo.saldo, conferido: true })
          await qc.invalidateQueries({ queryKey: ['sinais-admin'] })
        }
      } catch (e) {
        setErroSaldo(e.message || 'Não foi possível registrar o saldo. Tente de novo.')
        return
      } finally { setRegistrando(false) }
    }
    onConfirm(direto ? null : (temNome ? form : null), pin.trim())
  }

  return (
    <Modal open={!!booking} onClose={onCancel} title="Concluir corrida" size="md">
      <div className="space-y-4">
        {/* ── PIN de conclusão (trava de segurança) ───────────────── */}
        {!whatsapp && <div className="rounded-xl border border-brand/30 bg-brand/5 p-3 space-y-2">
          <p className="text-[13px] font-bold text-gray-900">Código de conclusão (PIN)</p>
          <p className="text-[12px] text-gray-600">
            Peça ao cliente o código de 4 dígitos que aparece no app dele e digite abaixo para encerrar.
          </p>
          <input
            inputMode="numeric" maxLength={4} placeholder="0000"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
            className="w-full text-center tracking-[0.5em] text-2xl font-bold font-mono border border-gray-300 rounded-lg py-2 focus:ring-2 focus:ring-brand/30 focus:border-brand outline-none"
          />
          {errorMsg && (
            <p className="text-[12px] text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{errorMsg}</p>
          )}
        </div>}
        {whatsapp && errorMsg && <p role="alert" className="text-red-700 text-sm">{errorMsg}</p>}

        {saldo && (
          <label className="flex items-start gap-3 rounded-xl border border-gray-200 p-3 cursor-pointer">
            <input type="checkbox" checked={recebi} onChange={(e) => setRecebi(e.target.checked)}
              className="mt-0.5 w-5 h-5 shrink-0 accent-[#FF6A00]" />
            <span className="text-[13px] text-gray-700">
              <strong className="block text-gray-900">Saldo de {brl(saldo.saldo)} recebido</strong>
              O cliente já pagou o sinal de {brl(saldo.sinal)}. Marque depois de receber o restante.
            </span>
          </label>
        )}
        {erroSaldo && <p role="alert" className="text-[12px] text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{erroSaldo}</p>}

        {direto ? (
          <p className="text-[13px] text-gray-600">Prestador do despacho · {booking?.operational_assignments?.[0]?.driver_name || 'Identificado no despacho'}</p>
        ) : <>
        <p className="text-[13px] text-gray-600">
          Confira quem foi a campo. É por aqui que o pagamento chega até a pessoa.
        </p>

        {executores.length > 0 && (
          <div>
            <p className="text-[11px] font-medium text-gray-500 mb-1.5">Quem já rodou com vocês</p>
            <div className="flex flex-wrap gap-1.5">
              {executores.map((ex) => (
                <button
                  key={ex.name} type="button" onClick={() => usar(ex)}
                  className={`px-2.5 py-1 rounded-full text-[12px] border transition-colors ${
                    form.name === ex.name
                      ? 'bg-brand text-white border-brand'
                      : 'bg-white text-gray-700 border-gray-300 hover:border-brand hover:text-brand'
                  }`}
                >
                  {ex.name}
                </button>
              ))}
            </div>
          </div>
        )}

        <Input label="Nome de quem executou" placeholder="Ex: João da Silva"
          value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <div className="grid grid-cols-2 gap-3">
          <Input label="WhatsApp" placeholder="(88) 99999-9999"
            value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <Input label="CPF / CNPJ" placeholder="000.000.000-00"
            value={form.document} onChange={(e) => setForm({ ...form, document: e.target.value })} />
        </div>
        <div className="grid grid-cols-[1fr_9rem] gap-3">
          <Input label="Chave PIX" placeholder="chave para receber"
            value={form.pix_key} onChange={(e) => setForm({ ...form, pix_key: e.target.value })} />
          <Select label="Tipo" value={form.pix_key_type}
            onChange={(e) => setForm({ ...form, pix_key_type: e.target.value })}>
            {TIPOS_PIX.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </Select>
        </div>

        {semPix && (
          <p className="text-[12px] text-amber-700 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
            Sem chave PIX o repasse fica pendente até alguém informar a chave.
          </p>
        )}

        </>}
        <div className="flex flex-col gap-2 pt-1">
          <Button onClick={concluir} disabled={isSending || registrando || !pinOk || faltaSaldo} className="w-full">
            {isSending || registrando
              ? 'Concluindo…'
              : <span className="flex items-center justify-center gap-2">
                  <UserCheck size={16} /> Confirmar e concluir
                </span>}
          </Button>
          {!pinOk && (
            <p className="text-[11px] text-amber-600 text-center">Digite o PIN de 4 dígitos do cliente para concluir.</p>
          )}
          {pinOk && faltaSaldo && (
            <p className="text-[11px] text-amber-600 text-center">Confirme o saldo recebido para concluir.</p>
          )}
          {/* Sem escape hatch: a conclusão exige o PIN. Se o cliente estiver sem
              acesso ao código, o admin conclui pela exceção no painel. */}
        </div>
      </div>
    </Modal>
  )
}
