import { useState, useEffect, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { User, CreditCard, Building2, CheckCircle, Camera, Loader2, Wallet, AlertCircle, Link2, Copy, Check } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import { PageSpinner } from '../components/ui/Spinner'
import Card, { CardHeader, CardBody } from '../components/ui/Card'
import Input, { Select } from '../components/ui/Input'
import Button from '../components/ui/Button'
import UserIdentity from '../components/UserIdentity'

// ── Meu link de vendas (venda direta, sem fila) ────────────────
// Reservas feitas por este link nascem atribuídas ao operador e já vão
// direto para o pagamento — sem disputa com as demais.
const TURISTA_URL = import.meta.env.VITE_TURISTA_URL || 'https://sobrejeri.github.io/giro-jeri'

function MeuLink({ slug }) {
  const [copied, setCopied] = useState(false)
  if (!slug) return null
  const url = `${TURISTA_URL}/c/${slug}`

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2500)
    } catch { /* clipboard bloqueado — o campo abaixo permite copiar manualmente */ }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Link2 size={16} className="text-gray-400" />
          <h2 className="text-sm font-semibold text-gray-700">Meu link de vendas</h2>
        </div>
      </CardHeader>
      <CardBody>
        <p className="text-xs text-gray-500 mb-3">
          Compartilhe com seus clientes: as reservas feitas por este link chegam
          <span className="font-semibold"> direto para você</span> — sem entrar na fila
          das outros operadores — e o cliente já paga na hora.
        </p>
        <div className="flex items-center gap-2">
          <input
            readOnly
            value={url}
            onFocus={(e) => e.target.select()}
            className="flex-1 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-[12px] text-gray-700 font-mono min-w-0"
          />
          <button
            type="button"
            onClick={copy}
            className={`shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-lg text-[12px] font-bold active:scale-95 transition-all ${
              copied ? 'bg-emerald-100 text-emerald-700' : 'bg-brand text-white'
            }`}
          >
            {copied ? <><Check size={13} /> Copiado!</> : <><Copy size={13} /> Copiar</>}
          </button>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(`Reserve seu passeio comigo: ${url}`)}`}
            target="_blank" rel="noreferrer"
            className="shrink-0 px-3 py-2 rounded-lg text-[12px] font-bold bg-emerald-500 text-white active:scale-95 transition-all"
          >
            WhatsApp
          </a>
        </div>
      </CardBody>
    </Card>
  )
}

// ── Recebimento automático via Pagar.me (recebedor do split) ───
// O operador vira recebedor no Pagar.me a partir dos dados que já preencheu
// aqui (documento + chave PIX). Sem isso, o split não fecha e a venda pelo
// cartão cai inteira na plataforma, com repasse manual depois. O card só
// aparece quando o administrador habilitou o Pagar.me.
// A situação vinda do servidor vira uma faixa de status legível. 'apto' é o
// único estado verde — é o que recebe com split. Os demais explicam o que
// está acontecendo e o que dá para fazer.
const SITUACAO = {
  apto:        { cor: 'text-green-700',  Icone: CheckCircle, texto: 'Apto a receber com split' },
  analise:     { cor: 'text-amber-700',  Icone: Loader2,     texto: 'Cadastro em análise pelo Pagar.me' },
  recusado:    { cor: 'text-red-600',    Icone: AlertCircle, texto: 'Verificação recusada — precisa corrigir os dados' },
  suspenso:    { cor: 'text-red-600',    Icone: AlertCircle, texto: 'Recebedor suspenso — fale com o suporte' },
  desconhecido:{ cor: 'text-gray-500',   Icone: AlertCircle, texto: 'Cadastrado — status indisponível no momento' },
}

// Traduz os códigos de `missing` numa frase do que falta preencher.
function listaFaltas(missing = []) {
  const m = []
  if (missing.includes('documento')) m.push('o CPF/CNPJ')
  if (missing.includes('banco'))     m.push('os dados bancários')
  if (missing.includes('dados'))     m.push('os dados de cadastro (nascimento, endereço, telefone…)')
  return m.join(', ') || 'os dados'
}

// Faixa de status do recebedor + botão "Salvar e validar". O botão primeiro
// SALVA o perfil (onBeforeRegister, vindo do form) e só então chama o
// register-recipient — assim o operador valida tudo num clique. Pendência/recusa
// oferecem o link de verificação do Pagar.me (o operador não tem painel próprio).
function PagarmeRecipient({ onBeforeRegister, saving }) {
  const qc = useQueryClient()
  const [err, setErr] = useState(null)
  const [aviso, setAviso] = useState(null)
  const [kyc, setKyc] = useState(null)   // { url } quando a plataforma gera o link
  const [busy, setBusy] = useState(false)

  const { data: status, isLoading, isFetching } = useQuery({
    queryKey: ['pagarme-recipient-status'],
    queryFn:  () => api.getRecipientStatus(),
  })

  const registerMut = useMutation({ mutationFn: () => api.registerRecipient() })
  const antecipMut = useMutation({
    mutationFn: () => api.recipientAnticipation(),
    onSuccess: (r) => {
      setErr(null)
      const t = r?.transfer?.ok ? 'Transferência automática ativada (diária).' : `Transferência: ${r?.transfer?.error || 'não ativada'}.`
      const a = r?.anticipation?.ok ? 'Antecipação automática ativada (recebimento em D+X).' : `Antecipação: ${r?.anticipation?.error || 'não ativada'}.`
      setAviso(`${t} ${a}`)
    },
    onError: (e) => { setAviso(null); setErr(e?.message || 'Não foi possível ativar as automações agora.') },
  })
  const kycMut = useMutation({
    mutationFn: () => api.recipientKycLink(),
    onSuccess: (r) => { setErr(null); setKyc(r); if (r?.url) window.open(r.url, '_blank', 'noopener') },
    onError: (e) => setErr(e?.message || 'Não foi possível gerar o link agora.'),
  })

  if (isLoading || !status?.configured) return null

  const sit = SITUACAO[status.situacao] || SITUACAO.desconhecido
  const pendente = status.registered && !status.apto && status.situacao !== 'desconhecido'
  const ocupado  = busy || saving || registerMut.isPending

  // Salva o perfil e valida no Pagar.me num passo só. Erros do gateway (campo
  // inválido/faltando) voltam acionáveis para o operador corrigir e reenviar.
  async function handleValidar() {
    setErr(null); setBusy(true)
    try {
      if (onBeforeRegister) await onBeforeRegister()
      await registerMut.mutateAsync()
      qc.invalidateQueries({ queryKey: ['pagarme-recipient-status'] })
      qc.invalidateQueries({ queryKey: ['operator-profile'] })
    } catch (e) {
      setErr(e?.message || 'Não foi possível validar agora.')
    } finally { setBusy(false) }
  }

  return (
    <div className="mt-2">
      {status.registered ? (
        <div className="space-y-3">
          <div className={`flex items-center gap-1.5 text-sm font-medium ${sit.cor}`}>
            <sit.Icone size={15} className={status.situacao === 'analise' ? 'animate-spin' : ''} />
            {sit.texto}
            <button
              type="button"
              onClick={() => qc.invalidateQueries({ queryKey: ['pagarme-recipient-status'] })}
              disabled={isFetching}
              className="ml-1 text-xs text-gray-400 hover:text-gray-600 underline disabled:opacity-50"
            >
              {isFetching ? 'atualizando…' : 'atualizar'}
            </button>
          </div>
          {status.recipient_id && <p className="text-xs text-gray-400 font-mono">{status.recipient_id}</p>}

          {status.apto && (
            <div className="space-y-2">
              <p className="text-xs text-green-700 leading-relaxed">
                Validado — sua parte cai na sua conta bancária a cada venda no cartão.
              </p>
              <Button type="button" variant="secondary" onClick={() => antecipMut.mutate()} disabled={antecipMut.isPending}>
                {antecipMut.isPending ? 'Ativando…' : 'Ativar transferência e antecipação automáticas'}
              </Button>
              {aviso && <p className="text-xs text-gray-600 leading-relaxed">{aviso}</p>}
            </div>
          )}

          {pendente && (
            <div>
              <p className="text-xs text-gray-500 mb-2 leading-relaxed">
                {status.situacao === 'recusado'
                  ? 'A verificação foi recusada. Confira os dados abaixo, salve e reenvie — ou confirme pelo link do Pagar.me.'
                  : 'Falta concluir a verificação do Pagar.me. Confira os dados e, se precisar, abra o link para confirmar.'}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" onClick={handleValidar} disabled={ocupado}>
                  {ocupado ? 'Reenviando…' : 'Salvar e reenviar'}
                </Button>
                <Button type="button" variant="secondary" onClick={() => kycMut.mutate()} disabled={kycMut.isPending}>
                  {kycMut.isPending ? 'Gerando link…' : 'Resolver pendência'}
                </Button>
              </div>
              {kyc?.url && (
                <p className="text-xs text-gray-500 mt-2 break-all">
                  Se a aba não abrir: <a href={kyc.url} target="_blank" rel="noreferrer" className="text-brand underline">{kyc.url}</a>
                </p>
              )}
            </div>
          )}
          {err && <p className="text-sm text-red-500">{err}</p>}
        </div>
      ) : (
        <div>
          {status.missing?.length > 0 && (
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2 leading-relaxed mb-3">
              Complete {listaFaltas(status.missing)} acima e clique em validar. O Pagar.me exige conta bancária — a chave PIX sozinha não basta.
            </p>
          )}
          <Button type="button" onClick={handleValidar} disabled={ocupado}>
            {ocupado ? 'Validando…' : 'Salvar e validar no Pagar.me'}
          </Button>
          {err && <p className="text-sm text-red-500 mt-2">{err}</p>}
          <p className="text-xs text-gray-400 mt-2 leading-relaxed">
            Enviamos seus dados ao Pagar.me. Aprovando, o status fica verde aqui; se
            ficar em análise, você resolve por um link — sem sair do Turiva.
          </p>
        </div>
      )}
    </div>
  )
}

// ── Recebimento via Mercado Pago (split de pagamentos) ─────────
// O operador conecta a própria conta MP por OAuth; depois disso, sua parte de
// cada reserva cai direto na conta dela, já com a comissão da plataforma
// descontada automaticamente.
function MercadoPagoConnect() {
  const qc = useQueryClient()
  const [returnMsg, setReturnMsg] = useState(null)
  const [connecting, setConnecting] = useState(false)
  const [err, setErr] = useState(null)

  const { data: status, isLoading } = useQuery({
    queryKey: ['mp-status'],
    queryFn:  () => api.getMpStatus(),
  })

  // Lê o retorno do OAuth (?mp=connected | ?mp=erro) e limpa a URL.
  useEffect(() => {
    const mp = new URLSearchParams(window.location.search).get('mp')
    if (!mp) return
    setReturnMsg(mp)
    qc.invalidateQueries({ queryKey: ['mp-status'] })
    const url = new URL(window.location.href)
    url.searchParams.delete('mp'); url.searchParams.delete('motivo')
    window.history.replaceState({}, '', url.toString())
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function handleConnect() {
    setErr(null); setConnecting(true)
    try {
      const { url } = await api.getMpConnectUrl()
      if (!url) throw new Error('Não foi possível iniciar a conexão')
      window.location.href = url
    } catch (e) {
      setErr(e.message || 'Erro ao conectar'); setConnecting(false)
    }
  }

  const disconnectMut = useMutation({
    mutationFn: () => api.disconnectMp(),
    onSuccess:  () => qc.invalidateQueries({ queryKey: ['mp-status'] }),
  })

  const connected  = !!status?.connected
  const configured = status?.configured !== false

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Wallet size={16} className="text-gray-400" />
          <h2 className="text-sm font-semibold text-gray-700">Recebimento via Mercado Pago</h2>
        </div>
      </CardHeader>
      <CardBody>
        {returnMsg === 'connected' && (
          <div className="mb-3 flex items-center gap-2 text-sm text-green-700 bg-green-50 border border-green-100 rounded-xl px-3 py-2">
            <CheckCircle size={15} /> Conta conectada com sucesso!
          </div>
        )}
        {returnMsg === 'erro' && (
          <div className="mb-3 flex items-center gap-2 text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
            <AlertCircle size={15} /> Não foi possível conectar. Tente novamente.
          </div>
        )}

        <p className="text-xs text-gray-500 mb-3 leading-relaxed">
          Conecte sua conta Mercado Pago para receber sua parte de cada reserva
          direto na sua conta, automaticamente, já com a comissão da plataforma
          descontada.
        </p>

        {isLoading ? (
          <p className="text-sm text-gray-400">Carregando…</p>
        ) : !configured ? (
          <p className="text-sm text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
            O recebimento via Mercado Pago ainda não foi habilitado pelo administrador.
          </p>
        ) : connected ? (
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="flex items-center gap-1.5 text-sm font-medium text-green-700">
              <CheckCircle size={15} /> Conta conectada
              {status?.mp_user_id ? <span className="text-gray-400 font-normal">· ID {status.mp_user_id}</span> : null}
            </span>
            <Button type="button" variant="secondary" onClick={() => disconnectMut.mutate()} disabled={disconnectMut.isPending}>
              {disconnectMut.isPending ? 'Desconectando…' : 'Desconectar'}
            </Button>
          </div>
        ) : (
          <div>
            <Button type="button" onClick={handleConnect} disabled={connecting}>
              {connecting ? 'Abrindo Mercado Pago…' : 'Conectar Mercado Pago'}
            </Button>
            {err && <p className="text-sm text-red-500 mt-2">{err}</p>}
          </div>
        )}
      </CardBody>
    </Card>
  )
}

const PIX_TYPES = [
  { value: 'cpf',        label: 'CPF'             },
  { value: 'cnpj',       label: 'CNPJ'            },
  { value: 'email',      label: 'E-mail'          },
  { value: 'phone',      label: 'Telefone'        },
  { value: 'random_key', label: 'Chave aleatória' },
]

const ACCOUNT_TYPES = [
  { value: 'corrente', label: 'Conta Corrente' },
  { value: 'poupanca', label: 'Conta Poupança' },
]

// Bancos com o CÓDIGO febraban — o Pagar.me exige o código, não o nome. O valor
// é salvo em `bank_name` como "260 - Nubank" (sem migration nova): o backend lê
// os 3 dígitos da esquerda. Lista dos bancos e carteiras digitais mais usados
// por aqui; dá para crescer sem tocar em mais nada.
export const BANCOS = [
  ['001', 'Banco do Brasil'], ['104', 'Caixa Econômica'], ['237', 'Bradesco'],
  ['341', 'Itaú'],            ['033', 'Santander'],       ['260', 'Nubank'],
  ['077', 'Banco Inter'],     ['336', 'C6 Bank'],         ['323', 'Mercado Pago'],
  ['290', 'PagBank (PagSeguro)'], ['380', 'PicPay'],      ['212', 'Banco Original'],
  ['756', 'Sicoob'],          ['748', 'Sicredi'],         ['085', 'Ailos'],
  ['422', 'Banco Safra'],     ['041', 'Banrisul'],        ['070', 'BRB'],
  ['208', 'BTG Pactual'],     ['655', 'Neon'],            ['136', 'Unicred'],
]

// "260 - Nubank" → "260". Casa o valor salvo em bank_name com o item da lista.
export const codigoDoNome = (nome) => (String(nome || '').match(/^\s*(\d{3})\b/) || [])[1] || ''

const DOC_TYPES = [
  { value: 'cpf',  label: 'CPF',  placeholder: '000.000.000-00',      maxLength: 14 },
  { value: 'cnpj', label: 'CNPJ', placeholder: '00.000.000/0001-00',  maxLength: 18 },
]

// ── KYC do recebedor (register_information do Pagar.me) ─────────
const EMPTY_ADDR   = { street: '', number: '', complement: '', neighborhood: '', city: '', state: '', zip: '', reference: '' }
const EMPTY_PERSON = {
  name: '', document: '', email: '', birthdate: '', mother_name: '',
  monthly_income: '', professional_occupation: '', phone: { ddd: '', number: '' }, address: { ...EMPTY_ADDR },
}
const DEFAULT_KYC = {
  kind: 'individual',
  // PF (e dados do próprio recebedor quando é empresa não se aplica)
  mother_name: '', monthly_income: '', professional_occupation: '',
  phone: { ddd: '', number: '' }, address: { ...EMPTY_ADDR },
  // PJ
  company_name: '', trading_name: '', annual_revenue: '', founding_date: '',
  partner: { ...EMPTY_PERSON },
}

// Campos de endereço (Pagar.me exige endereço completo no recebedor).
export function AddressFields({ data = {}, set }) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Input label="CEP" value={data.zip || ''} onChange={(e) => set('zip', e.target.value)} placeholder="00000-000" />
        <div className="sm:col-span-2">
          <Input label="Rua / logradouro" value={data.street || ''} onChange={(e) => set('street', e.target.value)} />
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Input label="Número" value={data.number || ''} onChange={(e) => set('number', e.target.value)} />
        <Input label="Complemento" value={data.complement || ''} onChange={(e) => set('complement', e.target.value)} />
        <Input label="Bairro" value={data.neighborhood || ''} onChange={(e) => set('neighborhood', e.target.value)} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Input label="Cidade" value={data.city || ''} onChange={(e) => set('city', e.target.value)} />
        <Input label="UF" value={data.state || ''} maxLength={2} onChange={(e) => set('state', e.target.value.toUpperCase())} placeholder="CE" />
      </div>
    </div>
  )
}

// Bloco de dados de uma PESSOA FÍSICA — reaproveitado no PF e no sócio
// responsável do PJ. `comIdentificacao` acrescenta nome/CPF/e-mail/nascimento
// (o PF reaproveita esses do perfil; o sócio precisa dos próprios).
export function PessoaFisicaFields({ data = {}, set, comIdentificacao = false }) {
  return (
    <div className="space-y-3">
      {comIdentificacao && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Nome completo" value={data.name || ''} onChange={(e) => set('name', e.target.value)} />
            <Input label="CPF" value={data.document || ''} onChange={(e) => set('document', e.target.value)} placeholder="000.000.000-00" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="E-mail" value={data.email || ''} onChange={(e) => set('email', e.target.value)} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
            <Input label="Data de nascimento" type="date" value={data.birthdate || ''} onChange={(e) => set('birthdate', e.target.value)} />
          </div>
        </>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Input label="Nome da mãe" value={data.mother_name || ''} onChange={(e) => set('mother_name', e.target.value)} />
        <Input label="Profissão / ocupação" value={data.professional_occupation || ''} onChange={(e) => set('professional_occupation', e.target.value)} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Input label="Faturamento mensal (R$)" type="number" inputMode="numeric" value={data.monthly_income || ''} onChange={(e) => set('monthly_income', e.target.value)} />
        <Input label="DDD" value={data.phone?.ddd || ''} maxLength={3} onChange={(e) => set('phone.ddd', e.target.value.replace(/\D/g, ''))} placeholder="88" />
        <Input label="Telefone" value={data.phone?.number || ''} onChange={(e) => set('phone.number', e.target.value)} placeholder="99999-9999" />
      </div>
      <AddressFields data={data.address} set={(k, v) => set('address.' + k, v)} />
    </div>
  )
}

const EMPTY = {
  full_name:           '',
  email:               '',
  username:            '',
  phone:               '',
  document_type:       'cpf',
  document_number:     '',
  birth_date:          '',
  address:             '',
  cep:                 '',
  pix_key_type:        '',
  pix_key:             '',
  bank_name:           '',
  bank_agency:         '',
  bank_account_number: '',
  bank_account_type:   '',
  bank_document:       '',
  recipient_kyc:       { ...DEFAULT_KYC },
}

// Mescla o KYC salvo (parcial) com os defaults, garantindo que os objetos
// aninhados (phone/address/partner) existam para o form controlado.
export function mergeKyc(saved) {
  const s = saved || {}
  const p = s.partner || {}
  return {
    ...DEFAULT_KYC, ...s,
    phone:   { ...DEFAULT_KYC.phone,   ...(s.phone   || {}) },
    address: { ...DEFAULT_KYC.address, ...(s.address || {}) },
    partner: {
      ...DEFAULT_KYC.partner, ...p,
      phone:   { ...DEFAULT_KYC.partner.phone,   ...(p.phone   || {}) },
      address: { ...DEFAULT_KYC.partner.address, ...(p.address || {}) },
    },
  }
}

export default function Perfil() {
  const { user } = useAuth()
  const avatarKey = ['profile-avatar', user?.id]
  const qc            = useQueryClient()
  const fileRef       = useRef(null)
  const [form, setForm]           = useState(EMPTY)
  const [saved, setSaved]         = useState(false)
  const [photoPreview, setPreview] = useState(null)
  const [photoError, setPhotoError] = useState(null)

  const { data: profile, isLoading } = useQuery({
    queryKey: ['operator-profile'],
    queryFn:  () => api.getProfile(),
  })

  // Mesma chave do card PagarmeRecipient (o react-query deduplica) — só para
  // decidir se a seção do Pagar.me aparece (plataforma habilitou a chave).
  const { data: recipientStatus } = useQuery({
    queryKey: ['pagarme-recipient-status'],
    queryFn:  () => api.getRecipientStatus(),
  })

  useEffect(() => {
    if (!profile) return
    setForm({
      full_name:           profile.full_name           || '',
      email:               profile.email               || '',
      username:            profile.username            || '',
      phone:               profile.phone               || '',
      document_type:       profile.document_type       || 'cpf',
      document_number:     profile.document_number     || '',
      birth_date:          profile.birth_date          || '',
      address:             profile.address             || '',
      cep:                 profile.cep                 || '',
      pix_key_type:        profile.pix_key_type        || '',
      pix_key:             profile.pix_key             || '',
      bank_name:           profile.bank_name           || '',
      bank_agency:         profile.bank_agency         || '',
      bank_account_number: profile.bank_account_number || '',
      bank_account_type:   profile.bank_account_type   || '',
      bank_document:       profile.bank_document       || '',
      recipient_kyc:       mergeKyc(profile.recipient_kyc),
    })
  }, [profile])

  const saveMut = useMutation({
    mutationFn: (body) => api.updateProfile(body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['operator-profile'] })
      // Documento ou PIX podem ter mudado — o card do Pagar.me recalcula se já
      // dá para ativar (missing → can_register).
      qc.invalidateQueries({ queryKey: ['pagarme-recipient-status'] })
      setSaved(true)
      setTimeout(() => setSaved(false), 3000)
    },
  })

  const photoMut = useMutation({
    mutationFn: (photo_data) => api.uploadPhoto(photo_data),
    onSuccess: (data) => {
      setPhotoError(null)
      setPreview(data?.url || null)
      if (user?.id && data?.url) {
        qc.setQueryData(avatarKey, (previous) => previous?.user
          ? { ...previous, user: { ...previous.user, profile_photo_url: data.url } }
          : previous ? { ...previous, profile_photo_url: data.url } : { user: { id: user.id, profile_photo_url: data.url } })
      }
      qc.invalidateQueries({ queryKey: avatarKey })
      qc.invalidateQueries({ queryKey: ['operator-profile'] })
    },
    onError: (err) => {
      setPreview(null)
      setPhotoError(err.message || 'Erro ao enviar foto')
    },
  })

  function set(key, value) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  // Setter profundo do recipient_kyc por caminho ("address.city",
  // "partner.phone.ddd") — mantém o JSX dos campos aninhados enxuto.
  function setKycPath(path, value) {
    setForm((f) => {
      const kyc = JSON.parse(JSON.stringify(f.recipient_kyc || DEFAULT_KYC))
      const parts = path.split('.')
      let o = kyc
      for (let i = 0; i < parts.length - 1; i++) { o[parts[i]] = o[parts[i]] || {}; o = o[parts[i]] }
      o[parts[parts.length - 1]] = value
      return { ...f, recipient_kyc: kyc }
    })
  }

  // Monta o corpo do PATCH /profile (usado ao salvar e ao validar no Pagar.me).
  function buildPayload() {
    const payload = {
      full_name:           form.full_name           || undefined,
      email:               form.email?.trim()       || undefined,
      phone:               form.phone               || undefined,
      document_type:       form.document_number ? form.document_type : null,
      document_number:     form.document_number     || null,
      birth_date:          form.birth_date          || null,
      address:             form.address             || null,
      cep:                 form.cep                 || null,
      pix_key_type:        form.pix_key_type        || null,
      pix_key:             form.pix_key             || null,
      bank_name:           form.bank_name           || null,
      bank_agency:         form.bank_agency         || null,
      bank_account_number: form.bank_account_number || null,
      bank_account_type:   form.bank_account_type   || null,
      bank_document:       form.bank_document       || null,
      recipient_kyc:       form.recipient_kyc
        ? { ...form.recipient_kyc, kind: form.document_type === 'cnpj' ? 'company' : 'individual' }
        : undefined,
    }
    if (profile?.company_id) {
      for (const field of ['pix_key_type', 'pix_key', 'bank_name', 'bank_agency',
        'bank_account_number', 'bank_account_type', 'bank_document', 'recipient_kyc']) {
        delete payload[field]
      }
    }
    // Só envia o username se REALMENTE mudou — evita reprocessar a unicidade.
    if ((form.username || '') !== (profile?.username || '')) {
      payload.username = form.username?.trim() ? form.username.trim() : null
    }
    return payload
  }

  function handlePhotoChange(e) {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 2 * 1024 * 1024) {
      setPhotoError('Imagem muito grande. Máximo 2 MB.')
      return
    }
    setPhotoError(null)
    const reader = new FileReader()
    reader.onload = (ev) => {
      const base64 = ev.target.result
      setPreview(base64)
      photoMut.mutate(base64)
    }
    reader.readAsDataURL(file)
  }

  function handleSubmit(e) {
    e.preventDefault()
    saveMut.mutate(buildPayload())
  }

  if (isLoading) return <PageSpinner />

  const currentPhoto = photoPreview || profile?.profile_photo_url
  const initials     = (form.full_name || profile?.full_name || 'O')[0].toUpperCase()
  const isAdmin      = profile?.user_type === 'admin'
  const docMeta      = DOC_TYPES.find((d) => d.value === form.document_type) || DOC_TYPES[0]
  const isPJ         = form.document_type === 'cnpj'
  const kyc          = form.recipient_kyc || DEFAULT_KYC

  return (
    <form onSubmit={handleSubmit} className="space-y-5 max-w-2xl">

      {/* Cabeçalho de identidade — quando é admin, aparece com a logo do Turiva,
          selo azul de verificado e "Administrador", para ser visto como
          administrador da plataforma (e não um operador comum). */}
      <Card>
        <CardBody>
          <UserIdentity name={profile?.full_name} userType={profile?.user_type} photo={currentPhoto} size={56} subtitle={profile?.email} />
        </CardBody>
      </Card>

      {/* Link de vendas direto */}
      <MeuLink slug={profile?.partner_slug} />

      {/* Recebimento via Mercado Pago (split — divisão automática) */}
      {profile?.company_id ? (
        <Card>
          <CardBody>
            <h2 className="text-sm font-semibold text-gray-700">Recebimento pela empresa</h2>
            <p className="mt-1 text-sm text-gray-600">
              {profile.receiving_company || 'A empresa vinculada'} administra os dados de recebimento.
            </p>
          </CardBody>
        </Card>
      ) : <MercadoPagoConnect />}

      {/* Dados Pessoais */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <User size={16} className="text-gray-400" />
            <h2 className="text-sm font-semibold text-gray-700">Dados Pessoais</h2>
          </div>
        </CardHeader>
        <CardBody>
          <div className="space-y-4">

            {/* Avatar */}
            <div className="flex items-center gap-4">
              <div className="relative group">
                <div
                  onClick={() => fileRef.current?.click()}
                  className="w-20 h-20 rounded-full overflow-hidden bg-brand/10 flex items-center justify-center cursor-pointer ring-2 ring-white shadow-sm"
                >
                  {currentPhoto ? (
                    <img src={currentPhoto} alt="Foto" className="w-full h-full object-cover" />
                  ) : isAdmin ? (
                    <div className="w-full h-full bg-black flex items-center justify-center">
                      <span className="font-giro font-bold text-white text-2xl leading-none">T</span>
                    </div>
                  ) : (
                    <span className="text-2xl font-bold text-brand">{initials}</span>
                  )}
                  <div className="absolute inset-0 bg-black/40 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                    {photoMut.isPending
                      ? <Loader2 size={20} className="text-white animate-spin" />
                      : <Camera size={20} className="text-white" />}
                  </div>
                </div>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={handlePhotoChange}
                />
              </div>
              <div>
                <p className="text-sm font-medium text-gray-700">Foto de perfil</p>
                <p className="text-xs text-gray-400 mt-0.5">JPG, PNG ou WebP · máx. 2 MB</p>
                {photoError && <p className="text-xs text-red-500 mt-1">{photoError}</p>}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Nome completo"
                value={form.full_name}
                onChange={(e) => set('full_name', e.target.value)}
                required
              />
              <Input
                label="E-mail"
                type="email"
                value={form.email}
                onChange={(e) => set('email', e.target.value)}
                placeholder="seu@email.com"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
              />
            </div>

            {/* Nome de usuário: o que permite ENTRAR no app de turista
                (turivabrasil.com), cujo login é por @usuário — o operador é
                criado só com e-mail e sem usuário, então define aqui. */}
            <div>
              <Input
                label="Nome de usuário"
                value={form.username}
                onChange={(e) => set('username', e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, ''))}
                placeholder="seu_usuario"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                maxLength={30}
              />
              <p className="text-xs text-gray-400 mt-1">
                É o <b>@</b> que aparece nos seus posts, stories e no seu perfil. Também serve para entrar no app
                de turista (turivabrasil.com). Letras, números, ponto e sublinhado — de 3 a 30 caracteres.
                Pode ser alterado até <b>2 vezes a cada 15 dias</b> e não pode repetir o de outro usuário.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Telefone / WhatsApp"
                placeholder="+55 88 99999-9999"
                value={form.phone || '+55 '}
                onFocus={(e) => { if (!form.phone) set('phone', '+55 ') }}
                onChange={(e) => {
                  // Mantém o prefixo +55 fixo — apaga só os dígitos depois.
                  let v = e.target.value
                  if (!v.startsWith('+55')) v = '+55 ' + v.replace(/^\+?5?5?\s?/, '')
                  set('phone', v)
                }}
              />
              <Input
                label="Data de nascimento"
                type="date"
                value={form.birth_date}
                onChange={(e) => set('birth_date', e.target.value)}
              />
            </div>

          </div>
        </CardBody>
      </Card>

      {/* Chave PIX para receber o repasse (pagamento manual) */}
      {!profile?.company_id && <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Wallet size={16} className="text-gray-400" />
            <h2 className="text-sm font-semibold text-gray-700">Chave PIX para repasse</h2>
          </div>
        </CardHeader>
        <CardBody>
          <div className="space-y-4">
            <p className="text-xs text-gray-500 leading-relaxed">
              Os repasses são feitos manualmente por PIX. Cadastre sua chave aqui —
              ela é enviada junto com o valor da sua comissão na hora do repasse.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Select
                label="Tipo de chave"
                value={form.pix_key_type}
                onChange={(e) => set('pix_key_type', e.target.value)}
              >
                <option value="">Selecione</option>
                {PIX_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </Select>
              <div className="sm:col-span-2">
                <Input
                  label="Chave PIX"
                  placeholder={
                    form.pix_key_type === 'cpf'        ? '000.000.000-00'       :
                    form.pix_key_type === 'cnpj'       ? '00.000.000/0001-00'   :
                    form.pix_key_type === 'email'      ? 'seu@email.com'        :
                    form.pix_key_type === 'phone'      ? '+55 88 99999-9999'    :
                    form.pix_key_type === 'random_key' ? 'Cole a chave aleatória' :
                    'Sua chave PIX'
                  }
                  value={form.pix_key}
                  onChange={(e) => set('pix_key', e.target.value)}
                />
              </div>
            </div>
          </div>
        </CardBody>
      </Card>}

      {/* Recebimento automático via Pagar.me (split) — só quando a plataforma
          habilitou a chave. Coleta o KYC completo (PF/PJ) que o Pagar.me exige
          para VALIDAR o recebedor e, num clique, salva e envia para validação. */}
      {!profile?.company_id && recipientStatus?.configured && (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <CreditCard size={16} className="text-gray-400" />
              <h2 className="text-sm font-semibold text-gray-700">Recebimento automático no cartão (Pagar.me)</h2>
            </div>
          </CardHeader>
          <CardBody>
            <div className="space-y-4">
              <p className="text-xs text-gray-500 leading-relaxed">
                Receba sua parte de cada venda no cartão direto na sua conta, já com a
                comissão da plataforma descontada — sem repasse manual. Preencha os dados
                abaixo e clique em <strong>Salvar e validar</strong>. O Pagar.me confere e
                o status aparece aqui.
              </p>

              {/* Tipo de recebedor + documento */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Select label="Tipo de recebedor" value={form.document_type} onChange={(e) => set('document_type', e.target.value)}>
                  <option value="cpf">Pessoa Física (CPF)</option>
                  <option value="cnpj">Pessoa Jurídica (CNPJ)</option>
                </Select>
                <Input
                  label={isPJ ? 'CNPJ' : 'CPF'}
                  value={form.document_number}
                  onChange={(e) => set('document_number', e.target.value)}
                  placeholder={docMeta.placeholder}
                  maxLength={docMeta.maxLength}
                />
              </div>

              {/* PF — dados do titular (nome/e-mail/nascimento vêm de Dados Pessoais) */}
              {!isPJ && (
                <div className="space-y-3">
                  <p className="text-xs font-semibold text-gray-600">Dados do titular</p>
                  <p className="text-[11px] text-gray-400 -mt-1">Nome, e-mail e data de nascimento vêm de “Dados Pessoais” acima.</p>
                  <PessoaFisicaFields data={kyc} set={setKycPath} />
                </div>
              )}

              {/* PJ — dados da empresa + sócio responsável */}
              {isPJ && (
                <div className="space-y-4">
                  <div className="space-y-3">
                    <p className="text-xs font-semibold text-gray-600">Dados da empresa</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Input label="Razão social" value={kyc.company_name || ''} onChange={(e) => setKycPath('company_name', e.target.value)} />
                      <Input label="Nome fantasia" value={kyc.trading_name || ''} onChange={(e) => setKycPath('trading_name', e.target.value)} />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Input label="Faturamento anual (R$)" type="number" inputMode="numeric" value={kyc.annual_revenue || ''} onChange={(e) => setKycPath('annual_revenue', e.target.value)} />
                      <Input label="Data de fundação" type="date" value={kyc.founding_date || ''} onChange={(e) => setKycPath('founding_date', e.target.value)} />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <Input label="DDD" value={kyc.phone?.ddd || ''} maxLength={3} onChange={(e) => setKycPath('phone.ddd', e.target.value.replace(/\D/g, ''))} placeholder="88" />
                      <div className="sm:col-span-2">
                        <Input label="Telefone da empresa" value={kyc.phone?.number || ''} onChange={(e) => setKycPath('phone.number', e.target.value)} placeholder="99999-9999" />
                      </div>
                    </div>
                    <AddressFields data={kyc.address} set={(k, v) => setKycPath('address.' + k, v)} />
                  </div>
                  <div className="space-y-3 border-t border-gray-100 pt-3">
                    <p className="text-xs font-semibold text-gray-600">Sócio responsável</p>
                    <p className="text-[11px] text-gray-400 -mt-1 leading-relaxed">
                      Informe o sócio administrador / representante legal da empresa. O Pagar.me
                      exige uma pessoa física responsável pela conta para validar o recebimento
                      (verificação de identidade/KYC) — basta 1. Se for MEI ou autônomo, é mais
                      simples cadastrar como Pessoa Física (CPF) acima.
                    </p>
                    <PessoaFisicaFields data={kyc.partner} set={(k, v) => setKycPath('partner.' + k, v)} comIdentificacao />
                  </div>
                </div>
              )}

              {/* Conta bancária (destino do split) */}
              <div className="space-y-3 border-t border-gray-100 pt-3">
                <p className="text-xs font-semibold text-gray-600">Conta bancária (destino do repasse)</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Select
                    label="Banco"
                    value={codigoDoNome(form.bank_name)}
                    onChange={(e) => {
                      const c = e.target.value
                      const nome = (BANCOS.find((b) => b[0] === c) || [])[1]
                      set('bank_name', c ? `${c} - ${nome}` : '')
                    }}
                  >
                    <option value="">Selecione</option>
                    {BANCOS.map(([code, nome]) => <option key={code} value={code}>{code} - {nome}</option>)}
                  </Select>
                  <Select label="Tipo de conta" value={form.bank_account_type} onChange={(e) => set('bank_account_type', e.target.value)}>
                    <option value="">Selecione</option>
                    {ACCOUNT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </Select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <Input label="Agência" value={form.bank_agency} onChange={(e) => set('bank_agency', e.target.value)} placeholder="0001" />
                  <Input label="Conta com dígito" value={form.bank_account_number} onChange={(e) => set('bank_account_number', e.target.value)} placeholder="12345-6" />
                  <Input label="CPF/CNPJ do titular" value={form.bank_document} onChange={(e) => set('bank_document', e.target.value)} placeholder="se diferente do acima" />
                </div>
              </div>

              {/* Status + botão Salvar e validar (salva o perfil e envia ao Pagar.me) */}
              <div className="border-t border-gray-100 pt-3">
                <PagarmeRecipient
                  onBeforeRegister={() => saveMut.mutateAsync(buildPayload())}
                  saving={saveMut.isPending}
                />
              </div>
            </div>
          </CardBody>
        </Card>
      )}

      {/* Ações */}
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={saveMut.isPending}>
          {saveMut.isPending ? 'Salvando…' : 'Salvar alterações'}
        </Button>

        {saved && (
          <span className="flex items-center gap-1.5 text-sm text-green-600">
            <CheckCircle size={15} />
            Salvo com sucesso
          </span>
        )}

        {saveMut.isError && (
          <span className="text-sm text-red-500">
            {saveMut.error?.message || 'Erro ao salvar'}
          </span>
        )}
      </div>
    </form>
  )
}
