import { useState, useEffect, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Save, Settings, RotateCcw, CreditCard, Landmark, SplitSquareHorizontal,
  Eye, EyeOff, CheckCircle, Pencil, Image as ImageIcon, Upload, Trash2, Route,
  MessageCircle, Send, XCircle, MapPin, Rocket, ChevronDown, Search, Users,
} from 'lucide-react'
import { api } from '../lib/api'
import { PageSpinner } from '../components/ui/Spinner'
import Button from '../components/ui/Button'
import Card, { CardHeader, CardBody } from '../components/ui/Card'
import Input, { Select } from '../components/ui/Input'
import BotaoInfo from '../components/ui/BotaoInfo'
import SecaoRecolhivel, { Selo } from '../components/ui/SecaoRecolhivel'

// ── Sistema tab ───────────────────────────────────────────
const DISPLAY_TYPES = {
  integer: 'número inteiro',
  decimal: 'decimal',
  boolean: 'booleano',
  string:  'texto',
  json:    'JSON',
  number:  'número',
}

const SETTING_LABELS = {
  platform_fee_percent:       'Comissão da plataforma (%)',
  quote_expiry_hours:         'Expiração de cotações (horas)',
  transfer_min_advance_hours: 'Antecedência mínima transfer (h)',
  timezone_default:           'Fuso horário padrão',
  currency_default:           'Moeda padrão',
  gateway_fee_percent:        'Taxa do gateway (%)',
  whatsapp_number:            'WhatsApp da operação',
  email_from:                 'E-mail remetente',
  default_currency:           'Moeda padrão',
  default_timezone:           'Fuso horário padrão',
  whatsapp_support_number:    'WhatsApp do suporte',
  max_people_per_booking:     'Máx. pessoas por reserva',
  app_version:                'Versão do app',
  maintenance_mode:           'Modo de manutenção',
  google_maps_api_key_public: 'Google Maps API Key (pública)',
  quote_urgent_threshold_hours: 'Limiar de cotação urgente (h)',
  transfer_max_luggage:       'Máx. bagagens por transfer',
  affiliate_commission_percent: 'Comissão de afiliados (%)',
  booking_deposit_percent:      'Entrada para reserva com depósito (%)',
  booking_legs_engine_enabled:  'Motor de trechos (pedido dividido)',
  leg_payment_window_minutes:   'Prazo de pagamento por trecho (min)',
  tourism_tax_per_person:       'Taxa de turismo por pessoa (R$)',
  platform_name:                'Nome da plataforma',
}

// Chaves editadas na aba Aparência (banner da home): ficam fora da lista do
// Sistema, senão apareciam em dois lugares, uma delas como configuração crua.
const APARENCIA_KEYS = new Set(['home_banner_image_url', 'home_banner_title', 'home_banner_subtitle'])

// Prazos de "cancelamento grátis" da regra antiga: nenhuma tela nem o servidor
// lê estes valores. O cancelamento com sinal pago passa por revisão manual.
// A comissão cobrada é a da aba Pagamentos (Divisão de recebimento); `platform_fee_percent`
// é um valor antigo que nenhuma conta usa.
const SEM_EFEITO_KEYS = new Set(['cancellation_tour_hours', 'cancellation_transfer_days', 'cancellation_hours_tour', 'platform_fee_percent'])

// Grupos da aba Sistema, na ordem em que aparecem. A lista era corrida, com
// dezenas de chaves técnicas misturadas; agora cada parâmetro cai num assunto
// pelo nome (chave nova sem regra vai para "Outros", nunca some).
const GRUPOS_SISTEMA = [
  { id: 'reservas',   titulo: 'Reservas' },
  { id: 'translados', titulo: 'Translados' },
  { id: 'comissoes',  titulo: 'Comissões e taxas' },
  { id: 'pagamentos', titulo: 'Pagamentos (avançado)' },
  { id: 'contato',    titulo: 'Contato e avisos' },
  { id: 'app',        titulo: 'App, região e moeda' },
  { id: 'testes',     titulo: 'Recursos em teste' },
  { id: 'outros',     titulo: 'Outros' },
]
function grupoDoParametro(chave) {
  const k = String(chave || '')
  if (/(_enabled$|engine|beta|experimental|^zzz_)/.test(k)) return 'testes'
  if (/^(booking_|cancellation_|max_people|quote_|leg_)/.test(k)) return 'reservas'
  if (/^transfer_/.test(k)) return 'translados'
  if (/^payment_/.test(k)) return 'pagamentos'
  if (/(fee|commission|tax|split)/.test(k)) return 'comissoes'
  if (/(whatsapp|email|phone|support|notif)/.test(k)) return 'contato'
  if (/^(app_|maintenance|default_|timezone|currency|platform_|google_)/.test(k)) return 'app'
  return 'outros'
}

const PAYMENT_KEYS = new Set([
  'payment_gateway', 'payment_gateway_card', 'payment_gateway_pix',
  'payment_gateway_env', 'payment_gateway_api_key',
  'payment_gateway_webhook_secret', 'payment_split_admin_pct',
  'payment_admin_pix_key_type', 'payment_admin_pix_key',
  'payment_admin_bank_name', 'payment_admin_bank_agency',
  'payment_admin_bank_account', 'payment_admin_bank_account_type',
  'payment_admin_bank_document',
  // Sem isto, as chaves novas apareceriam TAMBÉM na aba Sistema, como
  // configuração crua — dois lugares editando a mesma coisa.
  'payment_method_pix', 'payment_method_credit', 'payment_method_debit',
  'payment_max_installments',
  'payment_card_flow', 'payment_mp_wallet_only',
  // Lista de adquirentes de cartão + a chave PRÓPRIA do Pagar.me (a genérica é
  // do gateway padrão, que é outro).
  'payment_card_acquirers', 'payment_pagarme_api_key',
  // Chave pública do Pagar.me (pk_): tokeniza o cartão no formulário inline.
  'payment_pagarme_public_key',
  // Recebedor da PRÓPRIA plataforma no split do Pagar.me. Sem ele o split
  // não fecha 100% e a cobrança é recusada antes de sair.
  'payment_pagarme_platform_recipient_id',
  'payment_card_form_inline',
  // Split de 2 recebedores (migration 087). A chave existia no banco e NÃO
  // aparecia em lugar nenhum do painel: não dava para ver se estava ligada nem
  // para ligar — só por SQL. Numa decisão que muda para onde o dinheiro vai,
  // isso é o pior estado possível.
  'payment_split_single_operator',
])

// ── Payment tab constants ─────────────────────────────────
const GATEWAYS = [
  { value: 'manual',       label: 'Manual (sem gateway)', curto: 'Manual' },
  { value: 'test',         label: 'Modo de Teste (aprova em 15s)', curto: 'Modo de teste' },
  // Faltava na lista, embora seja o gateway em uso. Sem a opção, o campo
  // aparecia EM BRANCO para quem já está no Mercado Pago — e quem tentasse
  // "corrigir" o branco escolheria outro gateway, desligando a cobrança de
  // produção sem perceber.
  { value: 'mercado_pago', label: 'Mercado Pago' },
  { value: 'asaas',        label: 'Asaas' },
  { value: 'pagarme',      label: 'Pagar.me' },
]

// Adquirentes de CARTÃO oferecidos ao cliente. É uma lista, e não uma escolha
// única, porque cada um cobre um público que o outro não cobre — ver a nota em
// acquirersDeCartao() na API, que é quem decide de verdade.
const ACQUIRERS_CARTAO = [
  { value: 'mercado_pago', label: 'Mercado Pago',
    nota: 'Cartão na página do Mercado Pago. Com "exigir conta" ligado, atende só quem tem conta lá — que é justamente quem aprova.' },
  { value: 'pagarme', label: 'Pagar.me',
    nota: 'Cartão na página do Pagar.me, sem exigir conta em lugar nenhum. É o caminho de quem não tem conta no Mercado Pago — inclusive turista estrangeiro. Sem split: a plataforma recebe e o repasse sai pela tela de Repasses.' },
]

// A lista vive como texto ('mercado_pago,pagarme') porque system_settings é
// chave/valor de texto. Marcar e desmarcar mexe nesse texto preservando a ORDEM
// de ACQUIRERS_CARTAO — é a ordem em que os botões aparecem no checkout, e não
// pode depender de em qual caixa o admin clicou primeiro.
function listaDeCartao(atual, valor, marcado) {
  const tem = new Set(String(atual || '').split(',').map((s) => s.trim()).filter(Boolean))
  if (marcado) tem.add(valor); else tem.delete(valor)
  return ACQUIRERS_CARTAO.map((a) => a.value).filter((v) => tem.has(v)).join(',')
}

const ENVS = [
  { value: 'sandbox',    label: 'Sandbox (testes)' },
  { value: 'production', label: 'Produção' },
]

const PIX_TYPES = [
  { value: 'cpf',        label: 'CPF' },
  { value: 'cnpj',       label: 'CNPJ' },
  { value: 'email',      label: 'E-mail' },
  { value: 'phone',      label: 'Telefone' },
  { value: 'random_key', label: 'Chave aleatória' },
]

const ACCOUNT_TYPES = [
  { value: 'corrente', label: 'Conta Corrente' },
  { value: 'poupanca', label: 'Conta Poupança' },
]

const PAYMENT_DEFAULTS = {
  payment_gateway:                'manual',
  // Vazio = usa o gateway padrão acima. Existem para separar PIX e cartão em
  // adquirentes diferentes, sem mover o que já funciona.
  payment_gateway_card:           '',
  payment_gateway_pix:            '',
  payment_gateway_env:            'sandbox',
  payment_gateway_api_key:        '',
  payment_gateway_webhook_secret: '',
  payment_split_admin_pct:        '15',
  payment_admin_pix_key_type:     'cnpj',
  payment_admin_pix_key:          '',
  payment_admin_bank_name:        '',
  payment_admin_bank_agency:      '',
  payment_admin_bank_account:     '',
  payment_admin_bank_account_type:'corrente',
  payment_admin_bank_document:    '',
  // Formas que o cliente vê no checkout. 'true' por padrão: uma instalação que
  // nunca abriu esta tela precisa continuar aceitando tudo.
  payment_method_pix:             'true',
  payment_method_credit:          'true',
  payment_method_debit:           'true',
  payment_split_single_operator:  'false',
  payment_max_installments:       '12',
  // Onde o cartão é digitado. 'checkout_pro' (padrão) = na página do Mercado
  // Pago; 'bricks' = dentro do nosso site. O padrão é o Checkout Pro porque o
  // caminho dentro do site vinha sendo recusado por risco. O PIX não é afetado.
  payment_card_flow:              'checkout_pro',
  // Cartão só para quem tem conta no Mercado Pago. MESMO PADRÃO do servidor
  // (routes/payments.js) e do app: ligado, e só um 'false' explícito desliga.
  // Se a tela mostrasse desligado e o servidor tratasse como ligado, o operador
  // estaria lendo uma configuração que não é a que decide a cobrança.
  payment_mp_wallet_only:         'true',
  // Vazio de propósito: a API entende vazio como "usa o adquirente legado", que
  // é o comportamento de hoje. Preencher aqui mudaria a cobrança de instalação
  // nenhuma ter aberto esta tela.
  payment_card_acquirers:         '',
  payment_pagarme_api_key:        '',
  payment_pagarme_public_key:     '',
  payment_pagarme_platform_recipient_id: '',
  // Formulário de cartão dentro do site, como TERCEIRA opção ao lado dos
  // botões. Ficou DESLIGADO por padrão: ele existia porque, com o Checkout Pro
  // exigindo conta no Mercado Pago, quem não tinha conta ficava sem caminho de
  // cartão nenhum. O Pagar.me passou a cobrir esse público — e este formulário
  // é justamente o que vinha sendo recusado por risco.
  payment_card_form_inline:       'false',
}

function settingsToMap(list) {
  return Object.fromEntries(list.map((s) => [s.setting_key, s.setting_value ?? '']))
}

// Chaves gravadas pelo "Salvar" de cada seção da aba Pagamentos. Cada chave
// editável mora em UMA seção só — a do controle que a edita. O Salvar manda
// esta lista explícita: chave fora dela é marcada na tela e nunca gravada.
const CHAVES_PAGAMENTO = {
  formas:      ['payment_method_pix', 'payment_method_credit', 'payment_method_debit', 'payment_max_installments'],
  roteamento:  ['payment_gateway', 'payment_gateway_card', 'payment_gateway_pix',
                'payment_gateway_env', 'payment_card_acquirers'],
  mercadopago: ['payment_gateway_api_key', 'payment_gateway_webhook_secret',
                'payment_card_flow', 'payment_mp_wallet_only', 'payment_card_form_inline'],
  pagarme:     ['payment_pagarme_api_key', 'payment_pagarme_public_key',
                'payment_pagarme_platform_recipient_id'],
  // O split no ato vale para os DOIS gateways: mora na Divisão de recebimento,
  // não dentro do Mercado Pago (onde ficava e quem olhava o Pagar.me não achava).
  divisao:     ['payment_split_admin_pct', 'payment_split_single_operator'],
  conta:       ['payment_admin_pix_key_type', 'payment_admin_pix_key',
                'payment_admin_bank_name', 'payment_admin_bank_agency',
                'payment_admin_bank_account', 'payment_admin_bank_account_type',
                'payment_admin_bank_document'],
}

// Título de grupo da aba Pagamentos (Checkout, Gateways…), com uma linha fina
// até a borda separando os assuntos.
function GrupoPagamento({ titulo, children }) {
  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
        {titulo}
        <span aria-hidden="true" className="h-px flex-1 bg-gray-800" />
      </h2>
      {children}
    </section>
  )
}

// Redimensiona/comprime uma imagem no cliente e devolve um data URL JPEG.
function fileToResizedDataUrl(file, max = 1600, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = reject
    reader.onload = (ev) => {
      const img = new Image()
      img.onerror = reject
      img.onload = () => {
        const scale  = Math.min(1, max / img.width)
        const canvas = document.createElement('canvas')
        canvas.width  = Math.round(img.width  * scale)
        canvas.height = Math.round(img.height * scale)
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/jpeg', quality))
      }
      img.src = ev.target.result
    }
    reader.readAsDataURL(file)
  })
}

function MaskedInput({ label, value, onChange, placeholder, className = '' }) {
  const [show, setShow] = useState(false)
  return (
    <div className={`relative ${className}`}>
      <Input
        label={label}
        type={show ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        className="pr-10"
        autoComplete="off"
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute right-3 bottom-2.5 text-gray-500 hover:text-gray-300 transition-colors"
        tabIndex={-1}
        aria-label={show ? 'Esconder' : 'Mostrar'}
      >
        {show ? <EyeOff size={15} /> : <Eye size={15} />}
      </button>
    </div>
  )
}

// ── Sistema tab ───────────────────────────────────────────
function TabSistema({ settings, qc }) {
  const [editing, setEditing] = useState({})
  const [saved, setSaved]     = useState(null)
  const [busca, setBusca]     = useState('')
  const [abertos, setAbertos] = useState(() => new Set())
  const [info, setInfo]       = useState(false)

  const saveMut = useMutation({
    mutationFn: ({ key, value }) => api.updateSetting(key, { setting_value: value }),
    onSuccess: (_, { key }) => {
      qc.invalidateQueries({ queryKey: ['settings'] })
      setEditing((prev) => { const n = { ...prev }; delete n[key]; return n })
      setSaved(key)
      setTimeout(() => setSaved(null), 2000)
    },
  })

  const filtered = settings.filter((s) => !PAYMENT_KEYS.has(s.setting_key) && !APARENCIA_KEYS.has(s.setting_key) && !SEM_EFEITO_KEYS.has(s.setting_key))
  const q = busca.trim().toLocaleLowerCase('pt-BR')
  const visiveis = q
    ? filtered.filter((s) => [s.setting_key, SETTING_LABELS[s.setting_key], s.description]
        .some((t) => String(t || '').toLocaleLowerCase('pt-BR').includes(q)))
    : filtered
  const grupos = GRUPOS_SISTEMA
    .map((g) => ({ ...g, itens: visiveis.filter((s) => grupoDoParametro(s.setting_key) === g.id) }))
    .filter((g) => g.itens.length > 0)
  const alternar = (id) => setAbertos((atual) => {
    const n = new Set(atual)
    if (n.has(id)) n.delete(id); else n.add(id)
    return n
  })

  function linha(s) {
    const isEditing = s.setting_key in editing
    const isSaved   = saved === s.setting_key
    const label     = SETTING_LABELS[s.setting_key] || s.setting_key
    return (
      <div key={s.setting_key} className="px-4 sm:px-5 py-3.5">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="text-sm font-medium text-gray-200">{label}</p>
          <span className="text-[11px] text-gray-500 bg-gray-900 px-1.5 rounded">
            {DISPLAY_TYPES[s.value_type] || s.value_type}
          </span>
        </div>
        {/* Com nome legível, a chave técnica fica pequena embaixo (é ela que
            aparece na Auditoria e no suporte). */}
        {SETTING_LABELS[s.setting_key] && (
          <p className="text-[11px] font-mono text-gray-600">{s.setting_key}</p>
        )}
        {s.description && (
          <p className="text-xs text-gray-500 mt-1">{s.description}</p>
        )}
        <div className="mt-2">
          {isEditing ? (
            <div className="flex items-center gap-2">
              <input
                value={editing[s.setting_key]}
                onChange={(e) => setEditing((prev) => ({ ...prev, [s.setting_key]: e.target.value }))}
                aria-label={label}
                className="flex-1 min-w-0 h-9 px-2 rounded-lg border border-gray-600 bg-gray-900 text-sm text-gray-100 focus:outline-none focus:border-brand"
              />
              <Button size="sm" onClick={() => saveMut.mutate({ key: s.setting_key, value: editing[s.setting_key] })} disabled={saveMut.isPending} aria-label="Salvar">
                <Save size={13} />
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing((prev) => { const n = { ...prev }; delete n[s.setting_key]; return n })} aria-label="Cancelar">
                <RotateCcw size={13} />
              </Button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setEditing((prev) => ({ ...prev, [s.setting_key]: s.setting_value }))}
              title="Tocar para editar"
              className={`font-mono text-sm px-2 py-0.5 rounded transition-colors
                ${isSaved ? 'bg-green-900/30 text-green-400' : 'bg-gray-900 text-brand hover:bg-gray-950'}`}
            >
              {isSaved ? 'Salvo!' : (s.setting_value || '(vazio)')}
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {/* Diagnóstico "Pronto para o ar?" — primeiro item, visão de go-live */}
      <GoLiveDiag />

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-gray-200">Parâmetros do sistema</h2>
          <p className="text-xs text-gray-500">{filtered.length} parâmetros, agrupados por assunto. Toque no valor para editar.</p>
        </div>
        <BotaoInfo aberto={info} onClick={() => setInfo((v) => !v)} controla="info-sistema" rotulo="Sobre os parâmetros do sistema" />
      </div>

      {info && (
        <div id="info-sistema" className="bg-blue-900/20 border border-blue-800/30 rounded-xl p-4 text-xs text-gray-400 leading-relaxed space-y-1.5">
          <p>
            Controlam prazos, moeda, fuso horário e limites globais da plataforma. Edite com cuidado —
            alguns afetam cálculos de preço e prazos.
          </p>
          <p>
            Isto não é a Auditoria: aqui ficam os <strong className="text-gray-300">valores atuais</strong>. O histórico
            de quem mudou o quê fica em <strong className="text-gray-300">Configurações › Auditoria</strong>.
            Pagamentos e o banner da página inicial têm abas próprias.
          </p>
        </div>
      )}

      <div className="relative">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
        <input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar parâmetro (nome ou descrição)…"
          aria-label="Buscar parâmetro"
          className="w-full h-10 pl-9 pr-3 rounded-lg border border-gray-700 bg-gray-900 text-sm text-gray-100 placeholder-gray-600 focus:outline-none focus:border-brand"
        />
      </div>

      {grupos.length === 0 && (
        <p className="text-sm text-gray-500 text-center py-6">Nenhum parâmetro encontrado para “{busca}”.</p>
      )}

      <div className="space-y-3">
        {grupos.map((g) => {
          // Com busca, os grupos com resultado abrem sozinhos.
          const aberto = q ? true : abertos.has(g.id)
          return (
            <Card key={g.id}>
              <button
                type="button"
                onClick={() => alternar(g.id)}
                aria-expanded={aberto}
                aria-controls={`grupo-${g.id}`}
                className="w-full flex items-center gap-3 px-4 sm:px-5 py-3.5 min-h-11 text-left rounded-xl hover:bg-gray-700/30 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
              >
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold text-gray-100">{g.titulo}</span>
                  <span className="block text-xs text-gray-500">
                    {g.itens.length} parâmetro{g.itens.length !== 1 ? 's' : ''}
                  </span>
                </span>
                <ChevronDown size={18} className={`text-gray-400 shrink-0 transition-transform ${aberto ? 'rotate-180' : ''}`} />
              </button>
              {aberto && (
                <div id={`grupo-${g.id}`} className="divide-y divide-gray-700 border-t border-gray-700/60">
                  {g.itens.map(linha)}
                </div>
              )}
            </Card>
          )
        })}
      </div>
    </div>
  )
}

// ── Split por Operador ─────────────────────────────────
function SplitPorOperador({ globalAdminPct, qc }) {
  const [overrides, setOverrides] = useState({})
  const [saved, setSaved]         = useState(null)

  const { data, isLoading } = useQuery({
    queryKey: ['operators-split'],
    queryFn:  () => api.getUsers({ user_type: 'operator', limit: 100 }),
  })

  const operators = data?.data || []

  // ── Diagnóstico do cartão ────────────────────────────────────────────────
  // cc_rejected_high_risk é a MESMA mensagem para causas diferentes: cartão do
  // cliente, comportamento suspeito, ou a conta do operador simplesmente sem
  // cartão liberado. PIX é habilitado quase sempre de imediato; cartão exige
  // verificação. Sem perguntar ao Mercado Pago, os casos são indistinguíveis —
  // e a diferença decide se há algo a corrigir no código ou no cadastro.
  const [diagnostico, setDiagnostico] = useState(null)   // { operatorId, dados } | { operatorId, erro }
  const diagMut = useMutation({
    mutationFn: (operatorId) => api.diagnosticarCartao(operatorId),
    onSuccess: (dados, operatorId) => setDiagnostico({ operatorId, dados }),
    onError:   (err, operatorId) => setDiagnostico({ operatorId, erro: err?.message || 'Falhou' }),
  })

  // Isenção de Mercado Pago: usada no "operador da casa", quando a própria
  // plataforma opera e paga os motoristas por fora (aba Repasses).
  const exemptMut = useMutation({
    mutationFn: ({ id, exempt }) => api.updateUser(id, { mp_payout_exempt: exempt }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['operators-split'] }),
    onError:   (err) => alert(err?.message || 'Não foi possível alterar a isenção.'),
  })

  const updateMut = useMutation({
    mutationFn: ({ id, pct }) => api.updateUser(id, { platform_split_pct: pct }),
    onSuccess: (_, { id }) => {
      qc.invalidateQueries({ queryKey: ['operators-split'] })
      setOverrides((prev) => { const n = { ...prev }; delete n[id]; return n })
      setSaved(id)
      setTimeout(() => setSaved(null), 2500)
    },
  })

  function startEdit(op) {
    const current = op.platform_split_pct != null ? String(op.platform_split_pct) : String(globalAdminPct)
    setOverrides((prev) => ({ ...prev, [op.id]: current }))
  }

  function cancelEdit(id) {
    setOverrides((prev) => { const n = { ...prev }; delete n[id]; return n })
  }

  function saveEdit(op) {
    const pct = overrides[op.id]
    updateMut.mutate({ id: op.id, pct: pct === '' ? null : Number(pct) })
  }

  // Lê o diagnóstico para quem não vai abrir o JSON: o que a conta aceita, e a
// conclusão em uma frase. O número de métodos ativos por tipo é a resposta —
// crédito em zero significa habilitação pendente, não código errado.
function DiagnosticoCartao({ resultado }) {
  const { dados, erro } = resultado
  if (erro) {
    return (
      <p className="mt-2 text-[11px] text-red-400 bg-red-950/40 border border-red-900/50 rounded px-2 py-1.5">
        Não foi possível consultar: {erro}
      </p>
    )
  }

  const op  = dados?.operador
  const pl  = dados?.plataforma
  const res = op?.resumo
  const creditoOk = (res?.credito_ativo ?? 0) > 0

  const Linha = ({ rotulo, valor, ok }) => (
    <div className="flex items-center justify-between gap-3">
      <span className="text-gray-500 whitespace-nowrap">{rotulo}</span>
      <span className={`text-right ${ok === undefined ? 'text-gray-300' : ok ? 'text-green-400' : 'text-red-400'}`}>
        {valor}
      </span>
    </div>
  )

  const cfg = dados?.configuracao

  return (
    <div className="mt-2 text-[11px] rounded-lg bg-gray-950 border border-gray-800 p-2.5 space-y-2">
      {/* O que está VALENDO no servidor — não o que a tela mostra marcado.
          Três vezes num dia uma configuração foi alterada e a cobrança saiu
          pelo caminho antigo, sem nada aqui dizendo qual modo estava ativo. */}
      {cfg && (
        <div className="space-y-1 pb-2 border-b border-gray-800">
          <p className="text-gray-600">O servidor está usando agora</p>
          <Linha rotulo="Cartão digitado em" valor={cfg.onde_o_cartao_e_digitado} />
          <Linha rotulo="Quem cobra"         valor={cfg.quem_cobra} />
          <Linha rotulo="Split no ato"       valor={cfg.split_no_ato_ligado ? 'ligado' : 'desligado'}
                 ok={cfg.split_no_ato_ligado} />
        </div>
      )}
      {op?.conta?.erro ? (
        <p className="text-red-400">
          Conta do operador: {op.conta.erro}
          {op.conta.http ? ` (HTTP ${op.conta.http})` : ''}
        </p>
      ) : (
        <div className="space-y-1">
          <Linha rotulo="Conta do operador" valor={`${op?.conta?.apelido || '—'} · ${op?.conta?.id || '—'}`} />
          <Linha rotulo="Ambiente" valor={op?.ambiente || '—'} ok={op?.ambiente === 'production'} />
          {res && (
            <>
              <Linha rotulo="Crédito ativo" valor={res.credito_ativo} ok={creditoOk} />
              <Linha rotulo="Débito ativo"  valor={res.debito_ativo}  ok={res.debito_ativo > 0} />
              <Linha rotulo="PIX ativo"     valor={res.pix_ativo}     ok={res.pix_ativo > 0} />
            </>
          )}
        </div>
      )}

      {pl?.resumo && (
        <div className="pt-2 border-t border-gray-800 space-y-1">
          <p className="text-gray-600">Plataforma, para comparar</p>
          <Linha rotulo="Crédito ativo" valor={pl.resumo.credito_ativo} ok={pl.resumo.credito_ativo > 0} />
          <Linha rotulo="PIX ativo"     valor={pl.resumo.pix_ativo}     ok={pl.resumo.pix_ativo > 0} />
        </div>
      )}

      {dados?.conclusao && (
        <p className={`pt-2 border-t border-gray-800 ${creditoOk ? 'text-gray-400' : 'text-amber-400'}`}>
          {dados.conclusao}
        </p>
      )}
    </div>
  )
}

function clearOverride(op) {
    updateMut.mutate({ id: op.id, pct: null })
  }

  // Resumo da seção recolhida: quantos operadores, quantos com percentual
  // próprio e quantos ainda sem Mercado Pago (esses não aceitam corridas).
  const proprios = operators.filter((op) => op.platform_split_pct != null).length
  const semMP    = operators.filter((op) => !op.mp_user_id && !op.mp_payout_exempt).length
  const resumo = isLoading ? 'Carregando operadores…' : [
    `${operators.length} operador${operators.length === 1 ? '' : 'es'}`,
    `${proprios} com percentual próprio`,
    semMP > 0 && `${semMP} sem Mercado Pago`,
  ].filter(Boolean).join(' · ')

  return (
    <SecaoRecolhivel grupo="pagamentos" id="split-operador" icone={Users} corIcone="text-gray-400"
      titulo="Split por operador" resumo={resumo}>
      <div>
        <p className="text-xs text-gray-500 mb-4">
          Percentual da plataforma por operador. Quando não definido, usa o padrão global ({globalAdminPct}%).
        </p>
        {isLoading ? (
          <p className="text-xs text-gray-600">Carregando operadores…</p>
        ) : operators.length === 0 ? (
          <p className="text-xs text-gray-600">Nenhum operador cadastrado.</p>
        ) : (
          <div className="space-y-2">
            {operators.map((op) => {
              const isEditing    = op.id in overrides
              const hasOverride  = op.platform_split_pct != null
              const isSaved      = saved === op.id
              const adminPct     = hasOverride ? Number(op.platform_split_pct) : globalAdminPct
              const operatorPct  = Math.max(0, 100 - adminPct)

              return (
                <div
                  key={op.id}
                  className="px-3 py-2.5 rounded-lg bg-gray-900 border border-gray-800"
                >
                  {/* Cabeçalho: nome à esquerda, percentuais à direita (no
                      celular, percentuais embaixo do nome — lado a lado o nome
                      virava "Coop Jeri ..." e as etiquetas quebravam letra a
                      letra). O diagnóstico NÃO entra aqui — espremido nesta
                      coluna, no celular ele quebrava uma palavra por linha. */}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
                  {/* Nome */}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-200 truncate">{op.full_name}</p>
                    <p className="text-xs text-gray-600 truncate">{op.email || op.phone || '—'}</p>
                    {/* Sem Mercado Pago o operador não consegue aceitar corridas
                        (a não ser que esteja isento — operação própria). */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
                      {op.mp_payout_exempt ? (
                        <span className="text-[10px] font-semibold text-sky-400 bg-sky-900/30 px-1.5 py-0.5 rounded">
                          isento de MP · repasse manual
                        </span>
                      ) : op.mp_user_id ? (
                        <span className="text-[10px] font-semibold text-green-400 bg-green-900/30 px-1.5 py-0.5 rounded">
                          MP conectado
                        </span>
                      ) : (
                        <span className="text-[10px] font-semibold text-amber-400 bg-amber-900/30 px-1.5 py-0.5 rounded">
                          sem MP · não aceita corridas
                        </span>
                      )}
                      <button
                        onClick={() => exemptMut.mutate({ id: op.id, exempt: !op.mp_payout_exempt })}
                        disabled={exemptMut.isPending}
                        className="text-[10px] text-gray-500 hover:text-gray-300 underline disabled:opacity-50"
                      >
                        {op.mp_payout_exempt ? 'exigir MP' : 'isentar'}
                      </button>
                      {op.mp_user_id && (
                        <button
                          onClick={() => { setDiagnostico(null); diagMut.mutate(op.id) }}
                          disabled={diagMut.isPending}
                          className="text-[10px] text-gray-500 hover:text-gray-300 underline disabled:opacity-50"
                        >
                          {diagMut.isPending && diagMut.variables === op.id ? 'consultando…' : 'testar cartão'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Percentuais */}
                  {isEditing ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={overrides[op.id]}
                          onChange={(e) => setOverrides((prev) => ({ ...prev, [op.id]: e.target.value }))}
                          className="w-16 h-8 px-2 rounded-lg border border-gray-600 bg-gray-800 text-sm text-gray-100 text-center focus:outline-none focus:border-brand"
                        />
                        <span className="text-xs text-gray-500">% admin</span>
                      </div>
                      <Button size="sm" onClick={() => saveEdit(op)} disabled={updateMut.isPending}>
                        <Save size={13} />
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => cancelEdit(op.id)}>
                        <RotateCcw size={13} />
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-3 shrink-0">
                      {isSaved ? (
                        <span className="flex items-center gap-1 text-xs text-green-400">
                          <CheckCircle size={13} /> Salvo!
                        </span>
                      ) : (
                        <div className="sm:text-right">
                          <p className="text-xs text-gray-400">
                            <span className="text-brand font-semibold">{adminPct}%</span>
                            {' '}admin ·{' '}
                            <span className="text-green-400 font-semibold">{operatorPct}%</span>
                            {' '}operador
                          </p>
                          {hasOverride ? (
                            <p className="text-xs text-amber-500">personalizado</p>
                          ) : (
                            <p className="text-xs text-gray-600">padrão global</p>
                          )}
                        </div>
                      )}
                      <button
                        onClick={() => startEdit(op)}
                        className="p-1.5 text-gray-600 hover:text-gray-300 hover:bg-gray-700 rounded-lg transition-colors"
                        title="Editar split"
                      >
                        <Pencil size={13} />
                      </button>
                      {hasOverride && (
                        <button
                          onClick={() => clearOverride(op)}
                          className="p-1.5 text-gray-600 hover:text-amber-400 hover:bg-gray-700 rounded-lg transition-colors"
                          title="Voltar ao padrão global"
                        >
                          <RotateCcw size={13} />
                        </button>
                      )}
                    </div>
                  )}
                  </div>

                  {diagnostico?.operatorId === op.id && (
                    <DiagnosticoCartao resultado={diagnostico} />
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </SecaoRecolhivel>
  )
}

// ── Pagamentos tab ────────────────────────────────────────
// Organizada por assunto e por gateway, cada seção recolhível com um resumo:
// Checkout (formas e quem cobra cada meio) · Gateways (Mercado Pago, Pagar.me)
// · Recebimento e repasse · Outras integrações.
function TabPagamentos({ settings, qc }) {
  // O que está gravado no servidor — base do selo "não salvo" de cada seção.
  const salvo = { ...PAYMENT_DEFAULTS, ...settingsToMap(settings) }
  const [form, setForm] = useState(salvo)
  const [savedSection, setSavedSection] = useState(null)

  // Quando as configurações voltam do servidor (depois de salvar uma seção),
  // só o que NÃO foi editado acompanha o servidor. Antes o formulário inteiro
  // era trocado: salvar uma seção apagava, sem aviso, o que estava digitado em
  // outra — e com as seções recolhidas ninguém veria isso acontecer.
  const salvoAnterior = useRef(salvo)
  useEffect(() => {
    if (!settings.length) return
    const novo = { ...PAYMENT_DEFAULTS, ...settingsToMap(settings) }
    const antes = salvoAnterior.current
    setForm((f) => {
      const r = { ...novo }
      for (const k of Object.keys(f)) if (f[k] !== antes[k]) r[k] = f[k]
      return r
    })
    salvoAnterior.current = novo
  }, [settings])

  // Seção com alteração ainda não salva (selo âmbar no título, visível mesmo
  // com a seção recolhida).
  const naoSalvo = (secao) => CHAVES_PAGAMENTO[secao]
    .some((k) => String(form[k] ?? '') !== String(salvo[k] ?? ''))
  const seloNaoSalvo = (secao) => naoSalvo(secao) && <Selo cor="ambar">Não salvo</Selo>

  // Erro por seção, para a mensagem aparecer ao lado do botão que falhou.
  const [erroSecao, setErroSecao] = useState(null)   // { secao, mensagem }

  const saveMut = useMutation({
    mutationFn: async ({ pairs }) => {
      // `Promise.all` para de dar detalhe na primeira falha. Com allSettled
      // sabemos EXATAMENTE quais chaves não gravaram — que é o que a pessoa
      // precisa saber para não continuar achando que salvou.
      const r = await Promise.allSettled(
        pairs.map(([key, value]) => api.updateSetting(key, { setting_value: value })))
      const falhas = pairs
        .map(([key], i) => (r[i].status === 'rejected' ? { key, erro: r[i].reason } : null))
        .filter(Boolean)
      if (falhas.length) {
        const e = new Error(
          `Não foi possível salvar: ${falhas.map((f) => f.key).join(', ')}. ` +
          (falhas[0].erro?.message || ''))
        e.falhas = falhas
        throw e
      }
      return r
    },
    onSuccess: (_, { secao }) => {
      qc.invalidateQueries({ queryKey: ['settings'] })
      setErroSecao(null)
      setSavedSection(secao)
      setTimeout(() => setSavedSection(null), 2500)
    },
    onError: (err, { secao }) => {
      // Antes o erro era engolido e o "Salvo!" já tinha sido mostrado de forma
      // otimista — a tela afirmava o contrário do que tinha acontecido.
      setSavedSection(null)
      setErroSecao({ secao, mensagem: err?.message || 'Falha ao salvar.' })
    },
  })

  function set(key, value) {
    setForm((f) => ({ ...f, [key]: value }))
  }

  // "Salvo!" só depois que o servidor confirmou. Marcar antes fazia uma falha
  // silenciosa parecer sucesso, e uma configuração de pagamento que não gravou
  // é exatamente o tipo de coisa que não pode mentir.
  function saveSection(secao) {
    setErroSecao(null)
    setSavedSection(null)
    saveMut.mutate({ pairs: CHAVES_PAGAMENTO[secao].map((k) => [k, form[k]]), secao })
  }
  // Botão Salvar de uma seção, com o "Salvo!" e o erro só dela.
  const salvarSecao = (secao) => (
    <SaveRow
      onSave={() => saveSection(secao)}
      pending={saveMut.isPending}
      saved={savedSection === secao}
      erro={erroSecao?.secao === secao ? erroSecao.mensagem : null}
    />
  )

  // MESMA regra da API (acquirersDeCartao): lista vazia cai no adquirente
  // legado — `payment_gateway_card`, ou o padrão. Sem esse espelho, uma
  // instalação que nunca abriu esta tela apareceria com tudo desmarcado
  // enquanto o cartão continuava cobrando normalmente. Caixa desmarcada que
  // não corresponde ao que acontece é o tipo de mentira que já custou caro aqui.
  function cartaoMarcado(valor) {
    const lista = String(form.payment_card_acquirers || '')
      .split(',').map((s) => s.trim()).filter(Boolean)
    if (lista.length) return lista.includes(valor)
    const legado = String(form.payment_gateway_card || '').trim() || form.payment_gateway
    return legado === valor
  }

  // A lista COMO A TELA ESTÁ MOSTRANDO, não como está gravada.
  //
  // Enquanto `payment_card_acquirers` está vazio, as caixas são desenhadas a
  // partir do gateway padrão (o "legado" acima) — o Mercado Pago aparece
  // marcado sem constar da lista. Alternar uma caixa partindo da string
  // gravada fazia a lista nascer com um item só: marcar o Pagar.me APAGAVA o
  // Mercado Pago, que estava marcado na tela e continuava cobrando. O botão
  // dele sumia do checkout sem ninguém ter desmarcado nada.
  //
  // Partir do que está na tela faz o clique significar o que ele aparenta.
  function alternarCartao(valor, marcado) {
    const visivel = ACQUIRERS_CARTAO.filter((a) => cartaoMarcado(a.value)).map((a) => a.value)
    return listaDeCartao(visivel.join(','), valor, marcado)
  }

  const adminPct   = Number(form.payment_split_admin_pct) || 0
  const operatorPct = Math.max(0, 100 - adminPct)

  // ── Resumos das seções recolhidas ─────────────────────────
  const nomeGateway = (v) => {
    const g = GATEWAYS.find((x) => x.value === v)
    return g ? (g.curto || g.label) : (v || '—')
  }
  const gatewayPix = form.payment_gateway_pix || form.payment_gateway
  const cartoes = ACQUIRERS_CARTAO.filter((a) => cartaoMarcado(a.value)).map((a) => a.label)
  const parcelas = Number(form.payment_max_installments) || 1
  const resumoFormas = [
    form.payment_method_pix !== 'false' && 'PIX',
    form.payment_method_credit !== 'false' && (parcelas > 1 ? `Crédito até ${parcelas}x` : 'Crédito à vista'),
    form.payment_method_debit !== 'false' && 'Débito',
  ].filter(Boolean).join(' · ')
  const resumoRoteamento = [
    `PIX: ${nomeGateway(gatewayPix)}`,
    `Cartão: ${cartoes.length ? cartoes.join(' + ') : 'nenhum'}`,
    form.payment_gateway_env === 'production' ? 'Produção' : 'Sandbox (testes)',
  ].join(' · ')
  const resumoMercadoPago = form.payment_card_flow === 'bricks'
    ? 'Cartão digitado dentro do site'
    : [
        'Cartão na página do Mercado Pago',
        form.payment_mp_wallet_only !== 'false' ? 'exige conta' : 'aceita convidado',
        form.payment_card_form_inline !== 'false' && 'formulário no site também',
      ].filter(Boolean).join(' · ')
  const faltaPagarme = [
    !form.payment_pagarme_api_key && 'Secret Key',
    !form.payment_pagarme_public_key && 'chave pública',
    !form.payment_pagarme_platform_recipient_id && 'recebedor da plataforma',
  ].filter(Boolean)
  const resumoPagarme = faltaPagarme.length
    ? `Em branco: ${faltaPagarme.join(', ')}`
    : 'Chaves e recebedor preenchidos'
  const resumoDivisao = `Plataforma ${adminPct}% · operador ${operatorPct}% · split no ato ${
    form.payment_split_single_operator === 'true' ? 'ligado' : 'desligado'}`
  const tipoPix = PIX_TYPES.find((p) => p.value === form.payment_admin_pix_key_type)?.label || 'chave'
  const resumoConta = [
    form.payment_admin_pix_key ? `Chave PIX (${tipoPix}) cadastrada` : 'Sem chave PIX',
    form.payment_admin_bank_name,
  ].filter(Boolean).join(' · ')

  // Para que cada gateway está sendo usado AGORA (pela tela, inclusive o que
  // ainda não foi salvo — o selo "não salvo" do roteamento avisa).
  function selosGateway(valor, cor, secao) {
    const uso = [
      form.payment_gateway === valor && 'Padrão',
      gatewayPix === valor && 'PIX',
      cartaoMarcado(valor) && 'Cartão',
    ].filter(Boolean)
    return (
      <>
        {uso.length ? uso.map((u) => <Selo key={u} cor={cor}>{u}</Selo>) : <Selo>Não usado</Selo>}
        {seloNaoSalvo(secao)}
      </>
    )
  }

  return (
    <div className="space-y-6 max-w-2xl">

      <GrupoPagamento titulo="Checkout">
      {/* Formas de pagamento */}
      <SecaoRecolhivel grupo="pagamentos" id="formas" icone={CreditCard} corIcone="text-gray-400"
        titulo="Formas de pagamento" selos={seloNaoSalvo('formas')} resumo={resumoFormas}>
        <div>
          <p className="text-xs text-gray-500 mb-4">
            O que o cliente vê na hora de pagar. Desmarcar uma forma faz ela sumir
            do checkout na hora — vale para reservas novas e para as que já estão
            aguardando pagamento.
          </p>

          <div className="space-y-2">
            {[
              ['payment_method_pix',    'PIX',                'Aprovação na hora, sem taxa de cartão.'],
              ['payment_method_credit', 'Cartão de crédito',  'Permite parcelar.'],
              // "aprovação na hora" era meia verdade: no débito o emissor pode
              // exigir autenticação (3-D Secure), e aí o cliente confirma no
              // banco antes de aprovar. Dizer isso aqui evita a suspeita de
              // que o pagamento travou.
              ['payment_method_debit',  'Cartão de débito',   'À vista. O banco pode pedir confirmação do cliente.'],
            ].map(([chave, titulo, ajuda]) => {
              const ativo = form[chave] !== 'false'
              // Impede desligar a última: checkout sem forma de pagamento é
              // cliente pronto para pagar e sem como.
              const ultima = ativo && ['payment_method_pix','payment_method_credit','payment_method_debit']
                .filter((k) => form[k] !== 'false').length === 1
              return (
                <label
                  key={chave}
                  className={`flex items-start gap-3 rounded-xl p-3 border transition-colors ${
                    ativo ? 'bg-gray-800 border-gray-700' : 'bg-gray-850 border-gray-800 opacity-60'
                  } ${ultima ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                  title={ultima ? 'Pelo menos uma forma precisa ficar ativa' : undefined}
                >
                  <input
                    type="checkbox"
                    checked={ativo}
                    disabled={ultima}
                    onChange={(e) => set(chave, e.target.checked ? 'true' : 'false')}
                    className="mt-0.5 w-4 h-4 accent-brand"
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-gray-200">{titulo}</span>
                    <span className="block text-[11px] text-gray-500 mt-0.5">
                      {ultima ? 'Única forma ativa — não dá para desligar.' : ajuda}
                    </span>
                  </span>
                </label>
              )
            })}
          </div>

          {form.payment_method_credit !== 'false' && (
            <div className="mt-4">
              <Select
                label="Máximo de parcelas no crédito"
                value={form.payment_max_installments}
                onChange={(e) => set('payment_max_installments', e.target.value)}
              >
                {[1,2,3,4,5,6,7,8,9,10,11,12].map((n) => (
                  <option key={n} value={String(n)}>{n === 1 ? 'À vista (sem parcelar)' : `Até ${n}x`}</option>
                ))}
              </Select>
              <p className="text-[11px] text-gray-500 mt-1.5">
                Quem define juros e repasse é a sua conta no Mercado Pago — aqui você
                escolhe só até quantas vezes o cliente pode dividir.
              </p>
            </div>
          )}

          {salvarSecao('formas')}
        </div>
      </SecaoRecolhivel>

      {/* ── Roteamento: QUEM cobra cada meio ────────────────────────────────
          Esta seção não configura integração nenhuma — ela só decide para onde
          a cobrança vai. As credenciais de cada adquirente moram na seção DELE,
          em Gateways. Antes tudo estava num card só chamado "Gateway de
          Pagamento", com ajuda do Mercado Pago aparecendo sobre campos do Pagar.me. */}
      <SecaoRecolhivel grupo="pagamentos" id="roteamento" icone={Route} corIcone="text-gray-400"
        titulo="Roteamento de cobrança" selos={seloNaoSalvo('roteamento')} resumo={resumoRoteamento}>
          <div className="space-y-4">
            <p className="text-xs text-gray-500 leading-relaxed">
              Decide <b>qual adquirente</b> atende cada meio de pagamento. As chaves de
              cada um ficam na seção dele, em Gateways.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Select
                label="Gateway padrão"
                value={form.payment_gateway}
                onChange={(e) => set('payment_gateway', e.target.value)}
              >
                {GATEWAYS.map((g) => (
                  <option key={g.value} value={g.value}>{g.label}</option>
                ))}
              </Select>
              <Select
                label="Ambiente"
                value={form.payment_gateway_env}
                onChange={(e) => set('payment_gateway_env', e.target.value)}
              >
                {ENVS.map((e) => (
                  <option key={e.value} value={e.value}>{e.label}</option>
                ))}
              </Select>
            </div>

            <Select
              label="PIX"
              value={form.payment_gateway_pix}
              onChange={(e) => set('payment_gateway_pix', e.target.value)}
              className="max-w-xs"
            >
              <option value="">Usar o gateway padrão</option>
              {GATEWAYS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
            </Select>

            {/* ── Cartão: MAIS DE UM adquirente ao mesmo tempo ───────────
                Deixou de ser uma escolha única porque os dois cobrem
                públicos diferentes: o Mercado Pago aprova quem tem conta lá
                e recusa o resto por risco; o Pagar.me atende quem não tem
                conta nenhuma. Marcar os dois mostra as duas opções no
                checkout e o cliente escolhe. */}
            <div className="space-y-2 border-t border-gray-700 pt-4">
              <p className="text-xs font-semibold text-gray-300">Cartão (crédito e débito)</p>
              {ACQUIRERS_CARTAO.map((a) => (
                <label key={a.value} className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cartaoMarcado(a.value)}
                    onChange={(e) => set('payment_card_acquirers',
                      alternarCartao(a.value, e.target.checked))}
                    className="mt-1 w-4 h-4 accent-brand shrink-0"
                  />
                  <div>
                    <p className="text-sm text-gray-200">{a.label}</p>
                    <p className="text-xs text-gray-500 leading-relaxed">{a.nota}</p>
                  </div>
                </label>
              ))}
              {!cartaoMarcado('mercado_pago') && !cartaoMarcado('pagarme') && (
                <p className="text-xs text-amber-500/80 leading-relaxed">
                  Nenhum adquirente marcado: o checkout não vai oferecer cartão nenhum,
                  só PIX.
                </p>
              )}
              {cartaoMarcado('pagarme') && !form.payment_pagarme_api_key && (
                <p className="text-xs text-amber-500/80 leading-relaxed">
                  Pagar.me marcado mas <b>sem API Key</b> na seção do Pagar.me, em Gateways.
                  Enquanto ela faltar, o botão dele <b>não aparece</b> no checkout —
                  melhor sumir do que dar erro depois do clique.
                </p>
              )}
              {form.payment_gateway === 'asaas' || form.payment_gateway_pix === 'asaas' ? (
                <p className="text-xs text-amber-500/80 leading-relaxed">
                  Asaas ainda <b>não tem integração</b>. Escolhê-lo faz o pagamento falhar com
                  aviso — nunca passar silenciosamente como manual.
                </p>
              ) : null}
            </div>

            {/* Toda chave editada NESTA seção precisa estar em
                CHAVES_PAGAMENTO.roteamento: o Salvar manda uma lista explícita,
                e o que ficar de fora é marcado na tela e nunca gravado. */}
            {salvarSecao('roteamento')}
          </div>
      </SecaoRecolhivel>
      </GrupoPagamento>

      {/* ── Gateways: uma seção por gateway, com o uso de cada um no título ── */}
      <GrupoPagamento titulo="Gateways">
      <SecaoRecolhivel grupo="pagamentos" id="mercadopago" icone={CreditCard} corIcone="text-sky-400"
        titulo="Mercado Pago" selos={selosGateway('mercado_pago', 'azul', 'mercadopago')} resumo={resumoMercadoPago}>
          <div className="space-y-4">
            {/* Credenciais do gateway padrão. Elas são genéricas no banco
                (payment_gateway_api_key), mas na prática só valem para o
                gateway escolhido acima — por isso o aviso muda com ele. */}
            <div className="space-y-3">
              <p className="text-xs font-semibold text-gray-300">Credenciais da conta da plataforma</p>
              <p className="text-xs text-gray-500 leading-relaxed">
                No Mercado Pago o servidor usa o Access Token da variável
                <code className="mx-1 text-gray-400">MERCADO_PAGO_ACCESS_TOKEN</code>
                (no Render) — os campos abaixo são <b>reserva</b>. Token que começa com
                <code className="mx-1 text-gray-400">TEST-</code> cobra em sandbox; para
                cobrar de verdade ele precisa começar com
                <code className="mx-1 text-gray-400">APP_USR-</code>.
              </p>
              <MaskedInput
                label="Access Token (reserva)"
                value={form.payment_gateway_api_key}
                onChange={(e) => set('payment_gateway_api_key', e.target.value)}
                placeholder="APP_USR-..."
              />
              <MaskedInput
                label="Webhook Secret (reserva)"
                value={form.payment_gateway_webhook_secret}
                onChange={(e) => set('payment_gateway_webhook_secret', e.target.value)}
                placeholder="Secret para validar callbacks"
              />
              <p className="text-xs text-gray-500 leading-relaxed">
                O Webhook Secret preenchido aqui só é usado se a variável
                <code className="mx-1 text-gray-400">MERCADO_PAGO_WEBHOOK_SECRET</code>
                não estiver definida no servidor — ela tem prioridade. As chaves são
                armazenadas no banco e nunca expostas ao cliente final.
              </p>
            </div>

            {/* ── Onde o cartão é digitado ──────────────────────────────── */}
            <div className="border-t border-gray-700 pt-4">
              <p className="text-xs font-semibold text-gray-300 mb-3">Como o cartão é cobrado</p>
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.payment_card_flow !== 'bricks'}
                  onChange={(e) => set('payment_card_flow', e.target.checked ? 'checkout_pro' : 'bricks')}
                  className="mt-1 w-4 h-4 accent-brand shrink-0"
                />
                <div>
                  <p className="text-sm font-semibold text-gray-200">
                    Cartão na página do Mercado Pago (Checkout Pro)
                  </p>
                  <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">
                    <b className="text-gray-400">Desligado:</b> o cliente digita o cartão dentro do
                    nosso site. Nós tokenizamos e criamos a cobrança.<br />
                    <b className="text-gray-400">Ligado:</b> o cliente vai para a página do Mercado
                    Pago e volta depois de pagar. Se ele tiver conta lá, entra logado, com cartões
                    salvos e histórico — e o antifraude passa a avaliar uma pessoa conhecida, não um
                    cartão anônimo. É o caminho indicado quando há recusa por risco
                    (<code className="text-gray-400">cc_rejected_high_risk</code>).
                  </p>
                  <p className="text-xs text-amber-500/80 mt-2 leading-relaxed">
                    Vem <b>ligado por padrão</b>: o caminho de digitar o cartão dentro do site
                    vinha sendo recusado por risco. Desmarque só se quiser voltar a testá-lo.
                    O PIX não muda — continua sendo pago dentro do app, como hoje. O split e a
                    comissão da plataforma continuam valendo igual.
                  </p>
                </div>
              </label>

              {/* Só faz sentido dentro do Checkout Pro: no formulário dentro do
                  site não existe "estar logado no Mercado Pago". */}
              {form.payment_card_flow !== 'bricks' && (
                <label className="flex items-start gap-3 cursor-pointer mt-4 pl-7">
                  <input
                    type="checkbox"
                    checked={form.payment_mp_wallet_only !== 'false'}
                    onChange={(e) => set('payment_mp_wallet_only', e.target.checked ? 'true' : 'false')}
                    className="mt-1 w-4 h-4 accent-brand shrink-0"
                  />
                  <div>
                    <p className="text-sm font-semibold text-gray-200">
                      Exigir conta no Mercado Pago (sem pagamento como convidado)
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">
                      <b className="text-gray-400">Ligado:</b> só quem tem conta no Mercado Pago e
                      entra logado consegue pagar com cartão. <b className="text-gray-400">Desligado:</b>{' '}
                      qualquer um paga como convidado, sem conta.
                    </p>
                    <p className="text-xs text-amber-500/80 mt-2 leading-relaxed">
                      Vem <b>ligado</b> porque foi o que separou aprovação de recusa nos testes: a
                      mesma reserva, no mesmo dia, aprovou com o comprador <b>logado</b> e foi
                      recusada por risco como <b>convidado</b>. Ligado, quem não tem conta nem chega
                      a ver a recusa — mas também não paga com cartão, e fica só com o PIX (que o
                      checkout oferece na mesma tela, sem cadastro). É solução de ponte até o
                      cartão ter um adquirente próprio.
                    </p>
                  </div>
                </label>
              )}

              {/* Terceira opção de cartão, ao lado dos botões que
                  redirecionam. Só existe no fluxo novo — no modo antigo
                  ('bricks' puro) o formulário já é a tela inteira. */}
              {form.payment_card_flow !== 'bricks' && (
                <label className="flex items-start gap-3 cursor-pointer mt-4 pl-7">
                  <input
                    type="checkbox"
                    checked={form.payment_card_form_inline !== 'false'}
                    onChange={(e) => set('payment_card_form_inline', e.target.checked ? 'true' : 'false')}
                    className="mt-1 w-4 h-4 accent-brand shrink-0"
                  />
                  <div>
                    <p className="text-sm font-semibold text-gray-200">
                      Também oferecer o formulário de cartão dentro do site
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">
                      Acrescenta um botão que abre o formulário do Mercado Pago aqui mesmo,
                      em vez de redirecionar. Não substitui o Checkout Pro — soma a ele.
                      Com o Pagar.me na tela ele se chama
                      {' '}<b className="text-gray-400">Pagar com cartão (Mercado Pago)</b>,
                      porque <b className="text-gray-400">Pagar com cartão</b> passou a ser o
                      botão do Pagar.me.
                    </p>
                    <p className="text-xs text-amber-500/80 mt-2 leading-relaxed">
                      Vem <b>desligado</b>. É justamente este formulário que vinha sendo recusado
                      por risco (<code className="text-gray-400">cc_rejected_high_risk</code>) —
                      a aprovação aqui é pior que a do Checkout Pro. Ele existia porque, com a
                      exigência de conta acima ativa, quem não tem conta no Mercado Pago ficava
                      sem <b>nenhum</b> caminho de cartão; o Pagar.me passou a cobrir esse
                      público. Ligue só se quiser voltar a testá-lo.
                    </p>
                  </div>
                </label>
              )}
            </div>

            {/* O "split no ato" saiu daqui: ele vale para os DOIS gateways e
                agora mora em Recebimento e repasse › Divisão de recebimento. */}
            {salvarSecao('mercadopago')}
          </div>
      </SecaoRecolhivel>

      <SecaoRecolhivel grupo="pagamentos" id="pagarme" icone={CreditCard} corIcone="text-emerald-400"
        titulo="Pagar.me (Stone)" selos={selosGateway('pagarme', 'verde', 'pagarme')} resumo={resumoPagarme}>
          <div className="space-y-4">
            <p className="text-xs font-semibold text-gray-300">Credenciais da conta da plataforma</p>
            {/* A chave do Pagar.me tem campo PRÓPRIO: a do card do Mercado Pago
                é a do gateway padrão. Usar aquela para chamar o Pagar.me
                mandaria o token do MP no Authorization deles. */}
            <MaskedInput
              label="API Key (Secret Key)"
              value={form.payment_pagarme_api_key}
              onChange={(e) => set('payment_pagarme_api_key', e.target.value)}
              placeholder="sk_..."
            />
            <p className="text-xs text-gray-500 leading-relaxed">
              Dashboard do Pagar.me → Configurações → Chaves. Use a <b>Secret Key</b>
              {' '}(<code className="text-gray-400">sk_</code>), não a pública.
              {' '}<code className="text-gray-400">sk_test_</code> cobra em teste. A variável
              {' '}<code className="text-gray-400">PAGARME_API_KEY</code> no servidor tem
              prioridade sobre este campo.
            </p>

            <Input
              label="Chave pública (pk_)"
              value={form.payment_pagarme_public_key}
              onChange={(e) => set('payment_pagarme_public_key', e.target.value)}
              placeholder="pk_..."
            />
            <p className="text-xs text-gray-500 leading-relaxed">
              Dashboard do Pagar.me → Configurações → Chaves → <b>Chave pública</b>
              {' '}(<code className="text-gray-400">pk_</code>). Ela tokeniza o cartão no
              formulário dentro do app — o número do cartão não passa pelo nosso servidor.
              Sem ela, o Pagar.me só aparece pelo checkout hospedado. Pode vir da variável
              {' '}<code className="text-gray-400">PAGARME_PUBLIC_KEY</code> no servidor.
            </p>

            <div className="border-t border-gray-700 pt-4 space-y-3">
              <p className="text-xs font-semibold text-gray-300">Split</p>
              {/* Sem este id o split não fecha 100% e a cobrança é RECUSADA
                  antes de sair (fail-closed em pagarmeSplit.js). O campo
                  existia na allowlist e não tinha lugar na tela: só dava para
                  preencher por SQL. */}
              <Input
                label="Recebedor da plataforma (recipient_id)"
                value={form.payment_pagarme_platform_recipient_id}
                onChange={(e) => set('payment_pagarme_platform_recipient_id', e.target.value)}
                placeholder="re_..."
              />
              <p className="text-xs text-gray-500 leading-relaxed">
                Dashboard do Pagar.me → Recebedores. É a conta da <b>própria plataforma</b>,
                que entra no split como recebedora principal: responde pelo chargeback, paga a
                taxa do gateway e absorve o arredondamento. O operador recebe a fatia dele limpa.
              </p>
              <p className="text-xs text-amber-500/80 leading-relaxed">
                O percentual é o <b>mesmo</b> da Divisão de recebimento, em Recebimento e
                repasse (com os overrides por operador) — não há regra separada aqui. Sem este recebedor,
                ou sem o recebedor do operador cadastrado, a cobrança pelo Pagar.me é
                recusada antes de chegar ao gateway, em vez de entrar inteira numa conta só.
              </p>
            </div>

            <div className="border-t border-gray-700 pt-4">
              <p className="text-xs font-semibold text-gray-300 mb-2">Webhook</p>
              <p className="text-xs text-gray-500 leading-relaxed">
                Cadastrar no painel do Pagar.me:
                {' '}<code className="text-gray-400">/api/payments/webhook/pagarme</code>
                {' '}— eventos <code className="text-gray-400">order.paid</code> e
                {' '}<code className="text-gray-400">order.payment_failed</code>.
              </p>
            </div>

            {salvarSecao('pagarme')}
          </div>
      </SecaoRecolhivel>
      </GrupoPagamento>

      {/* ── Recebimento e repasse: vale para todos os gateways ───────────── */}
      <GrupoPagamento titulo="Recebimento e repasse">
      <SecaoRecolhivel grupo="pagamentos" id="divisao" icone={SplitSquareHorizontal} corIcone="text-gray-400"
        titulo="Divisão de recebimento" selos={seloNaoSalvo('divisao')} resumo={resumoDivisao}>
          <div className="space-y-4">
            <p className="text-xs text-gray-500 leading-relaxed">
              Define como cada pagamento é dividido entre a plataforma e o operador.
              O operador repassa seus motoristas manualmente. Vale para <b>os dois
              adquirentes</b>: é o mesmo percentual que alimenta o split do Mercado
              Pago e o do Pagar.me — não existe regra separada por integração.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Input
                  label="Plataforma (admin) %"
                  type="number"
                  min={0}
                  max={100}
                  value={form.payment_split_admin_pct}
                  onChange={(e) => set('payment_split_admin_pct', e.target.value)}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1.5">
                  Operador % (calculado)
                </label>
                <div className="h-10 flex items-center px-3 rounded-lg bg-gray-800 border border-gray-700 text-sm font-semibold text-brand">
                  {operatorPct}%
                </div>
              </div>
            </div>
            <div className="bg-gray-900 rounded-lg p-3 text-xs text-gray-500 space-y-1">
              <p>Exemplo: reserva de <span className="text-gray-300">R$ 500</span></p>
              <p>→ Plataforma recebe <span className="text-brand">R$ {(500 * adminPct / 100).toFixed(2)}</span></p>
              <p>→ Operador recebe <span className="text-green-400">R$ {(500 * operatorPct / 100).toFixed(2)}</span></p>
            </div>

            {/* ── Split no ato: para onde o dinheiro vai ─────────────────
                Vale para os DOIS gateways — por isso mora aqui, e não dentro
                do Mercado Pago (onde ficava). */}
            <div className="border-t border-gray-700 pt-4">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.payment_split_single_operator === 'true'}
                  onChange={(e) => set('payment_split_single_operator', e.target.checked ? 'true' : 'false')}
                  className="mt-1 w-4 h-4 accent-brand shrink-0"
                />
                <div>
                  <p className="text-sm font-semibold text-gray-200">
                    Dividir a cobrança no ato (split — Mercado Pago e Pagar.me)
                  </p>
                  <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">
                    <b className="text-gray-400">Ligado:</b> o operador recebe a parte dele
                    direto no gateway (Mercado Pago ou Pagar.me), na conta dele, no momento do
                    pagamento. A plataforma fica só com a comissão. Não há repasse a fazer.<br />
                    <b className="text-gray-400">Desligado:</b> a plataforma recebe 100% e você
                    paga cada operador depois, dando baixa na tela de Repasses.
                  </p>
                  <p className="text-xs text-amber-500/80 mt-2 leading-relaxed">
                    Esta chave vale para os DOIS gateways: desligada, nem o Mercado Pago nem o
                    Pagar.me dividem no ato — a plataforma recebe 100% e o repasse é manual.
                    Só divide reserva de UM operador com recebedor cadastrado no gateway e cujo
                    modal não tenha executor fixo. Combo continua sempre manual. Não ligue antes
                    de uma cobrança real ter funcionado do início ao fim.
                  </p>
                </div>
              </label>
            </div>

            {salvarSecao('divisao')}
          </div>
      </SecaoRecolhivel>

      {/* Split por operador */}
      <SplitPorOperador globalAdminPct={adminPct} qc={qc} />

      {/* Serviços não combináveis (ex.: aéreo) */}
      <ServicosStandalone qc={qc} />

      {/* Conta de recebimento da plataforma */}
      <SecaoRecolhivel grupo="pagamentos" id="conta" icone={Landmark} corIcone="text-gray-400"
        titulo="Conta de recebimento da plataforma" selos={seloNaoSalvo('conta')} resumo={resumoConta}>
          <div className="space-y-4">
            <p className="text-xs text-gray-500">
              Dados bancários e PIX da conta que recebe os pagamentos da plataforma.
              Utilizado para transferências manuais e exibido no painel financeiro.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Select
                label="Tipo de chave PIX"
                value={form.payment_admin_pix_key_type}
                onChange={(e) => { set('payment_admin_pix_key_type', e.target.value); set('payment_admin_pix_key', '') }}
              >
                {PIX_TYPES.map((p) => (
                  <option key={p.value} value={p.value}>{p.label}</option>
                ))}
              </Select>
              <div className="col-span-2">
                <MaskedInput
                  label="Chave PIX"
                  value={form.payment_admin_pix_key}
                  onChange={(e) => set('payment_admin_pix_key', e.target.value)}
                  placeholder={
                    PIX_TYPES.find((p) => p.value === form.payment_admin_pix_key_type)?.label || 'Chave'
                  }
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Banco"
                placeholder="Ex: Nubank, Bradesco"
                value={form.payment_admin_bank_name}
                onChange={(e) => set('payment_admin_bank_name', e.target.value)}
              />
              <Input
                label="Agência"
                placeholder="0000"
                value={form.payment_admin_bank_agency}
                onChange={(e) => set('payment_admin_bank_agency', e.target.value)}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <MaskedInput
                label="Número da conta"
                placeholder="00000-0"
                value={form.payment_admin_bank_account}
                onChange={(e) => set('payment_admin_bank_account', e.target.value)}
              />
              <Select
                label="Tipo de conta"
                value={form.payment_admin_bank_account_type}
                onChange={(e) => set('payment_admin_bank_account_type', e.target.value)}
              >
                {ACCOUNT_TYPES.map((a) => (
                  <option key={a.value} value={a.value}>{a.label}</option>
                ))}
              </Select>
            </div>
            <MaskedInput
              label="CPF / CNPJ do titular"
              placeholder="00.000.000/0001-00"
              value={form.payment_admin_bank_document}
              onChange={(e) => set('payment_admin_bank_document', e.target.value)}
              className="max-w-xs"
            />

            {salvarSecao('conta')}
          </div>
      </SecaoRecolhivel>
      </GrupoPagamento>

      {/* WhatsApp não é pagamento: fica à parte, no fim da aba. */}
      <GrupoPagamento titulo="Outras integrações">
        <WhatsappDiag />
      </GrupoPagamento>
    </div>
  )
}

// ── Diagnóstico do WhatsApp (Z-API) ───────────────────────
// Mostra se as 3 credenciais do Z-API estão setadas no servidor e permite
// enviar uma mensagem de teste para um número — tudo pela interface, sem
// precisar chamar a API na mão. Backend: GET /wa-diag, POST /wa-test.
function WhatsappDiag() {
  const [phone, setPhone] = useState('')
  const { data, isLoading } = useQuery({
    queryKey: ['wa-diag'],
    queryFn:  () => api.getWaDiag(),
  })
  const testMut = useMutation({ mutationFn: () => api.sendWaTest(phone.trim()) })
  const locMut  = useMutation({ mutationFn: () => api.sendWaTestLocation(phone.trim()) })

  const enabled = !!data?.enabled
  const r = testMut.data
  const testeOk = r && r.ok !== false && !r.skipped
  const rl = locMut.data
  const locOk = rl && rl.ok !== false && !rl.skipped

  const StatusLinha = ({ ok, children }) => (
    <div className="flex items-center gap-2 text-xs">
      {ok
        ? <CheckCircle size={14} className="text-green-400 shrink-0" />
        : <XCircle size={14} className="text-red-400 shrink-0" />}
      <span className={ok ? 'text-gray-300' : 'text-gray-400'}>{children}</span>
    </div>
  )

  return (
    <SecaoRecolhivel grupo="pagamentos" id="whatsapp" icone={MessageCircle} corIcone="text-gray-400"
      titulo="WhatsApp (Z-API)"
      selos={!isLoading && (enabled ? <Selo cor="verde">Ativo</Selo> : <Selo cor="ambar">Desligado</Selo>)}
      resumo={isLoading ? 'Carregando status…' : enabled
        ? 'Credenciais configuradas no servidor · teste de envio aqui'
        : 'Faltam credenciais no servidor (Render)'}>
        {isLoading ? (
          <p className="text-xs text-gray-500">Carregando status…</p>
        ) : (
          <div className="space-y-4">
            {/* Status geral */}
            <div className={`rounded-lg border p-3 ${enabled ? 'border-green-800 bg-green-900/20' : 'border-amber-800 bg-amber-900/20'}`}>
              <div className="flex items-center gap-2">
                {enabled
                  ? <CheckCircle size={16} className="text-green-400" />
                  : <XCircle size={16} className="text-amber-400" />}
                <span className={`text-sm font-semibold ${enabled ? 'text-green-300' : 'text-amber-300'}`}>
                  {enabled ? 'WhatsApp ativo' : 'WhatsApp desligado'}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-gray-400">
                {enabled
                  ? 'As notificações automáticas por WhatsApp estão habilitadas.'
                  : 'Faltam credenciais. Nenhuma mensagem de WhatsApp será enviada até configurar as 3 variáveis no servidor (Render).'}
              </p>
            </div>

            {/* Checklist das 3 variáveis */}
            <div className="space-y-1.5">
              <StatusLinha ok={data?.has_instance_id}>ZAPI_INSTANCE_ID</StatusLinha>
              <StatusLinha ok={data?.has_instance_token}>ZAPI_INSTANCE_TOKEN</StatusLinha>
              <StatusLinha ok={data?.has_client_token}>ZAPI_CLIENT_TOKEN</StatusLinha>
              <p className="text-[11px] text-gray-500 pt-1">Base: {data?.base_url || '—'}</p>
            </div>

            {/* Enviar mensagem de teste */}
            <div className="border-t border-gray-800 pt-3 space-y-2">
              <Input
                label="Enviar mensagem de teste"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+5588999999999"
              />
              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => testMut.mutate()}
                  disabled={!enabled || phone.trim().length < 8 || testMut.isPending}
                >
                  <Send size={13} /> {testMut.isPending ? 'Enviando…' : 'Enviar teste'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => locMut.mutate()}
                  disabled={!enabled || phone.trim().length < 8 || locMut.isPending}
                >
                  <MapPin size={13} /> {locMut.isPending ? 'Enviando…' : 'Testar pin 📍'}
                </Button>
                {!enabled && <span className="text-[11px] text-gray-500">Ative o WhatsApp para testar.</span>}
              </div>
              <p className="text-[11px] text-gray-500">
                "Enviar teste" manda um texto; "Testar pin" manda um cartão de localização (mesmo mecanismo do embarque e do estacionamento) — toque nele no WhatsApp para abrir no Waze/Maps.
              </p>

              {(testMut.isError || locMut.isError) && (
                <p className="text-[11px] text-red-400">Falha ao chamar a API: {(testMut.error || locMut.error)?.message || 'erro desconhecido'}</p>
              )}
              {r && (
                <div className={`text-[11px] rounded-lg border p-2.5 ${testeOk ? 'border-green-800 bg-green-900/20 text-green-300' : 'border-red-800 bg-red-900/20 text-red-300'}`}>
                  {r.skipped
                    ? `Z-API não configurada (${r.reason || 'sem credenciais'}).`
                    : testeOk
                      ? 'Mensagem enviada! Confira o WhatsApp do número informado.'
                      : `O Z-API recusou (status ${r.status ?? '—'}). Verifique as credenciais e o número.`}
                  <pre className="mt-1.5 whitespace-pre-wrap break-all text-[10px] text-gray-500">{JSON.stringify(r.body ?? r, null, 2).slice(0, 500)}</pre>
                </div>
              )}
              {rl && (
                <div className={`text-[11px] rounded-lg border p-2.5 ${locOk ? 'border-green-800 bg-green-900/20 text-green-300' : 'border-red-800 bg-red-900/20 text-red-300'}`}>
                  {rl.skipped
                    ? `Z-API não configurada (${rl.reason || 'sem credenciais'}).`
                    : locOk
                      ? '📍 Pin de localização enviado! Confira o WhatsApp — deve chegar um cartão de mapa (Jericoacoara) para tocar e abrir no Waze/Maps.'
                      : `O Z-API recusou o pin (status ${rl.status ?? '—'}). A conta pode não suportar send-location — me avise com este retorno.`}
                  <pre className="mt-1.5 whitespace-pre-wrap break-all text-[10px] text-gray-500">{JSON.stringify(rl.body ?? rl, null, 2).slice(0, 500)}</pre>
                </div>
              )}
            </div>
          </div>
        )}
    </SecaoRecolhivel>
  )
}

// ── Diagnóstico "Pronto para o ar?" ───────────────────────
// Lê do servidor (Render) o que está configurado e o que falta para operar ao
// vivo. Vermelho = crítico · amarelo = importante · cinza = opcional.
function GoLiveDiag() {
  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['go-live-diag'],
    queryFn:  () => api.diagnosticoGoLive(),
  })
  const grupos = [
    { id: 'credencial', label: 'Credenciais e configuração' },
    { id: 'migracao',   label: 'Migrações do banco' },
    { id: 'conteudo',   label: 'Conteúdo e operação' },
  ]
  const corPendente = (c) => c.sev === 'critico' ? 'text-red-400' : c.sev === 'importante' ? 'text-amber-400' : 'text-gray-500'
  const pronto      = data?.pronto
  const criticos    = data?.resumo?.criticos_pendentes ?? 0
  const importantes = data?.resumo?.importantes_pendentes ?? 0

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between w-full">
          <div className="flex items-center gap-2">
            <Rocket size={16} className="text-brand" />
            <h2 className="text-sm font-semibold text-gray-200">Pronto para o ar?</h2>
          </div>
          <button type="button" onClick={() => refetch()} disabled={isFetching}
            className="text-[11px] text-gray-400 hover:text-gray-200 flex items-center gap-1 disabled:opacity-50">
            <RotateCcw size={12} className={isFetching ? 'animate-spin' : ''} /> Reverificar
          </button>
        </div>
      </CardHeader>
      <CardBody>
        {isLoading ? (
          <p className="text-xs text-gray-500">Verificando o ambiente…</p>
        ) : (
          <div className="space-y-4">
            {/* Veredito */}
            <div className={`rounded-lg border p-3 ${pronto ? 'border-green-800 bg-green-900/20' : 'border-red-800 bg-red-900/20'}`}>
              <div className="flex items-center gap-2">
                {pronto ? <CheckCircle size={16} className="text-green-400" /> : <XCircle size={16} className="text-red-400" />}
                <span className={`text-sm font-semibold ${pronto ? 'text-green-300' : 'text-red-300'}`}>
                  {pronto ? 'Tudo que é crítico está pronto 🚀' : `${criticos} item(ns) crítico(s) pendente(s)`}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-gray-400">
                Ambiente: <b className="text-gray-300">{data?.ambiente}</b>.{' '}
                {importantes > 0 ? `${importantes} item(ns) importante(s) a resolver. ` : 'Nenhum importante pendente. '}
                🔴 crítico · 🟡 importante · ⚪ opcional.
              </p>
            </div>
            {/* Checagens por grupo */}
            {grupos.map((g) => {
              const itens = (data?.checagens || []).filter((c) => c.grupo === g.id)
              if (!itens.length) return null
              return (
                <div key={g.id} className="space-y-1.5">
                  <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">{g.label}</p>
                  {itens.map((c, i) => (
                    <div key={i} className="flex items-start gap-2 text-xs">
                      {c.ok
                        ? <CheckCircle size={14} className="text-green-400 shrink-0 mt-0.5" />
                        : <XCircle size={14} className={`${corPendente(c)} shrink-0 mt-0.5`} />}
                      <div className="min-w-0 leading-snug">
                        <span className="text-gray-300">{c.item}</span>
                        {!c.ok && c.sev === 'opcional' && <span className="text-gray-500"> (opcional)</span>}
                        {c.detalhe && <span className="text-gray-500"> — {c.detalhe}</span>}
                      </div>
                    </div>
                  ))}
                </div>
              )
            })}
            <p className="text-[11px] text-gray-500">
              Lê direto do servidor, sem expor nenhum valor. Mudou algo no Render/Supabase? Toque em "Reverificar".
            </p>
          </div>
        )}
      </CardBody>
    </Card>
  )
}

function SaveRow({ onSave, pending, saved, erro }) {
  return (
    <div className="pt-1">
      <div className="flex items-center gap-3">
        <Button type="button" onClick={onSave} disabled={pending}>
          {pending ? 'Salvando…' : 'Salvar'}
        </Button>
        {saved && (
          <span className="flex items-center gap-1.5 text-sm text-green-400">
            <CheckCircle size={14} />
            Salvo!
          </span>
        )}
      </div>
      {erro && (
        <p className="mt-2 text-xs text-red-400 bg-red-950/40 border border-red-900/50 rounded px-2 py-1.5 leading-relaxed">
          {erro}
        </p>
      )}
    </div>
  )
}

// ── Quadros "Descubra" da home ────────────────────────────
// Os quatro quadros no rodapé da home do turista. Cada um aceita uma foto de
// fundo; sem foto o app usa um degradê, então nunca fica um buraco na tela.
const DESCUBRA = [
  { chave: 'descubra_restaurantes_image_url', rotulo: 'Restaurantes', degrade: 'from-rose-400 to-orange-300' },
  { chave: 'descubra_eventos_image_url',      rotulo: 'Eventos',      degrade: 'from-violet-500 to-fuchsia-400' },
  { chave: 'descubra_lugares_image_url',      rotulo: 'Lugares',      degrade: 'from-emerald-500 to-teal-300' },
  { chave: 'descubra_dicas_image_url',        rotulo: 'Dicas',        degrade: 'from-amber-400 to-yellow-300' },
]

function QuadroDescubra({ item, url, onChange }) {
  const fileRef = useRef(null)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')

  async function escolher(e) {
    const file = e.target.files?.[0]
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setErro('Use JPEG, PNG ou WebP.'); return
    }
    setErro('')
    setEnviando(true)
    try {
      // Quadro pequeno na home: 800px já cobre telas retina e mantém o
      // arquivo leve — são quatro imagens carregando de uma vez.
      const dataUrl = await fileToResizedDataUrl(file, 800)
      const { url: nova } = await api.uploadSiteImage(dataUrl, `descubra-${item.rotulo}`)
      await onChange(nova)
    } catch (err) {
      setErro(err?.message || 'Falha ao enviar.')
    } finally {
      setEnviando(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className="space-y-2">
      {/* Prévia no mesmo formato do app: foto, véu escuro e legenda embaixo. */}
      <div className="relative rounded-xl overflow-hidden border border-gray-700 aspect-[5/4]">
        <div className={`absolute inset-0 bg-gradient-to-br ${item.degrade}`} />
        {url && <img src={url} alt="" className="absolute inset-0 w-full h-full object-cover" />}
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/25 to-black/5" />
        <span className="absolute bottom-1.5 left-2 text-white text-[11px] font-bold">{item.rotulo}</span>
      </div>

      {erro && <p className="text-[11px] text-red-400">{erro}</p>}

      <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={escolher} />
      <div className="flex gap-1.5">
        <Button type="button" onClick={() => fileRef.current?.click()} disabled={enviando} className="flex-1 !px-2 !text-xs">
          <Upload size={12} /> {enviando ? 'Enviando…' : (url ? 'Trocar' : 'Enviar')}
        </Button>
        {url && (
          <Button type="button" variant="ghost" onClick={() => onChange('')} disabled={enviando} className="!px-2">
            <Trash2 size={12} />
          </Button>
        )}
      </div>
    </div>
  )
}

// ── Aparência tab (banner da home) ────────────────────────
function TabAparencia({ settings, qc }) {
  const fileRef = useRef(null)
  const [bannerUrl, setBannerUrl] = useState('')
  const [title, setTitle]         = useState('')
  const [subtitle, setSubtitle]   = useState('')
  const [uploading, setUploading] = useState(false)
  const [error, setError]         = useState('')
  const [savedText, setSavedText] = useState(false)
  const [descubra, setDescubra]   = useState({})

  useEffect(() => {
    const m = settingsToMap(settings)
    setBannerUrl(m.home_banner_image_url || '')
    setTitle(m.home_banner_title || '')
    setSubtitle(m.home_banner_subtitle || '')
    setDescubra(Object.fromEntries(DESCUBRA.map((d) => [d.chave, m[d.chave] || ''])))
  }, [settings])

  async function salvarDescubra(chave, rotulo, url) {
    await persist(chave, url, `Foto do quadro "${rotulo}" no Descubra da home`)
    qc.invalidateQueries({ queryKey: ['settings'] })
    setDescubra((d) => ({ ...d, [chave]: url }))
  }

  function persist(key, value, description) {
    return api.updateSetting(key, { setting_value: value, value_type: 'string', description })
  }

  async function onPickFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Use uma imagem JPEG, PNG ou WebP.'); return
    }
    setError('')
    setUploading(true)
    try {
      const dataUrl  = await fileToResizedDataUrl(file)
      const { url }  = await api.uploadSiteImage(dataUrl, 'home-banner')
      await persist('home_banner_image_url', url, 'Imagem de fundo do banner da home (turista)')
      qc.invalidateQueries({ queryKey: ['settings'] })
      setBannerUrl(url)
    } catch (err) {
      setError(err?.message || 'Falha ao enviar a imagem.')
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function removeImage() {
    setUploading(true)
    try {
      await persist('home_banner_image_url', '', 'Imagem de fundo do banner da home (turista)')
      qc.invalidateQueries({ queryKey: ['settings'] })
      setBannerUrl('')
    } finally { setUploading(false) }
  }

  function saveTexts() {
    Promise.all([
      persist('home_banner_title',    title,    'Título do banner da home'),
      persist('home_banner_subtitle', subtitle, 'Subtítulo do banner da home'),
    ]).then(() => {
      qc.invalidateQueries({ queryKey: ['settings'] })
      setSavedText(true)
      setTimeout(() => setSavedText(false), 2500)
    })
  }

  return (
    <div className="space-y-5 max-w-2xl">
      <div className="bg-blue-900/20 border border-blue-800/30 rounded-xl p-4 text-sm">
        <p className="font-semibold text-blue-400 mb-1">Banner da Home</p>
        <p className="text-gray-500 text-xs">
          Imagem de fundo e textos do banner principal exibido na tela inicial do app do turista.
        </p>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <ImageIcon size={16} className="text-gray-500" />
            <h2 className="text-sm font-semibold text-gray-200">Imagem de fundo</h2>
          </div>
        </CardHeader>
        <CardBody>
          <div className="space-y-4">
            {/* Preview no mesmo estilo do app */}
            <div className="relative rounded-xl overflow-hidden border border-gray-700 bg-gray-900 aspect-[16/6] flex items-center">
              {bannerUrl
                ? <img src={bannerUrl} alt="Banner da home" className="absolute inset-0 w-full h-full object-cover" />
                : <div className="absolute inset-0 bg-gradient-to-r from-[#FF6A00] via-[#FF8A3D] to-[#1A4D5F]" />}
              <div className="absolute inset-0 bg-gradient-to-r from-black/55 to-transparent" />
              <div className="relative px-6">
                <p className="text-white font-extrabold text-xl drop-shadow">{title || 'Descubra Jericoacoara'}</p>
                <p className="text-white/85 text-xs mt-1 drop-shadow max-w-xs">{subtitle || 'Passeios, transfers e experiências únicas você encontra aqui.'}</p>
              </div>
            </div>

            {error && <p className="text-xs text-red-400">{error}</p>}

            <div className="flex flex-wrap items-center gap-3">
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={onPickFile} />
              <Button type="button" onClick={() => fileRef.current?.click()} disabled={uploading}>
                <Upload size={14} /> {uploading ? 'Enviando…' : (bannerUrl ? 'Trocar imagem' : 'Enviar imagem')}
              </Button>
              {bannerUrl && (
                <Button type="button" variant="ghost" onClick={removeImage} disabled={uploading}>
                  <Trash2 size={14} /> Remover
                </Button>
              )}
            </div>
            <p className="text-xs text-gray-600">
              Recomendado: imagem ampla (paisagem), mín. 1600px de largura. A imagem é comprimida automaticamente.
            </p>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <h2 className="text-sm font-semibold text-gray-200">Textos do banner</h2>
        </CardHeader>
        <CardBody>
          <div className="space-y-4">
            <Input label="Título" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Descubra Jericoacoara" />
            <Input label="Subtítulo" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder="Passeios, transfers e experiências únicas…" />
            <SaveRow onSave={saveTexts} pending={false} saved={savedText} />
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <ImageIcon size={16} className="text-gray-500" />
            <h2 className="text-sm font-semibold text-gray-200">Quadros “Descubra”</h2>
          </div>
        </CardHeader>
        <CardBody>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {DESCUBRA.map((item) => (
              <QuadroDescubra
                key={item.chave}
                item={item}
                url={descubra[item.chave] || ''}
                onChange={(url) => salvarDescubra(item.chave, item.rotulo, url)}
              />
            ))}
          </div>
          <p className="text-xs text-gray-600 mt-4">
            Fotos de fundo dos quatro quadros no rodapé da home do turista. Cada
            uma é salva assim que você envia. Sem foto, o quadro fica com o degradê
            colorido — a tela nunca quebra por falta de imagem. Prefira fotos com o
            assunto no centro: o quadro é pequeno e corta as bordas.
          </p>
        </CardBody>
      </Card>
    </div>
  )
}

// ── Main component ────────────────────────────────────────
// ── Serviços não combináveis (ex.: aéreo) ──────────────────
// Marca modais que NÃO entram em combo: cada serviço vira solicitação/cobrança
// própria. Isolado, o aéreo (executor único) divide no cartão plataforma+executor.
function ServicosStandalone({ qc }) {
  const [err, setErr]     = useState(null)
  const [saved, setSaved] = useState(false)
  const [local, setLocal] = useState(null)   // { [id]: bool } — edição antes de salvar
  const { data: modais, isLoading } = useQuery({
    queryKey: ['service-modals'],
    queryFn:  () => api.getServiceModals(),
  })
  const lista = Array.isArray(modais) ? modais : []

  // Carrega os valores do servidor no estado local (e reaplica após salvar,
  // quando o refetch traz os novos valores).
  useEffect(() => {
    if (lista.length) setLocal(Object.fromEntries(lista.map((m) => [m.id, m.is_standalone])))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modais])

  const saveMut = useMutation({
    // Salva só o que mudou (um PUT por modal alterado).
    mutationFn: async () => {
      const changed = lista.filter((m) => !!local[m.id] !== !!m.is_standalone)
      for (const m of changed) await api.setModalStandalone(m.id, !!local[m.id])
      return changed.length
    },
    onSuccess: () => { setErr(null); setSaved(true); setTimeout(() => setSaved(false), 3000); qc.invalidateQueries({ queryKey: ['service-modals'] }) },
    onError:   (e) => setErr(e?.message || 'Não foi possível salvar.'),
  })

  if (isLoading || !lista.length || !local) return null
  const dirty = lista.some((m) => !!local[m.id] !== !!m.is_standalone)
  // Resumo da seção recolhida: o que está GRAVADO (não o que foi marcado).
  const isolados = lista.filter((m) => m.is_standalone).map((m) => m.name || m.slug)

  return (
    <SecaoRecolhivel grupo="pagamentos" id="separados" icone={SplitSquareHorizontal} corIcone="text-gray-400"
      titulo="Serviços solicitados separadamente"
      selos={dirty && <Selo cor="ambar">Não salvo</Selo>}
      resumo={isolados.length ? `Cobrados à parte: ${isolados.join(', ')}` : 'Todos os modais entram em combo'}>
      <div>
        <p className="text-xs text-gray-400 mb-3 leading-relaxed">
          Marque os modais que <b>não entram em combo</b> — cada serviço vira uma solicitação/cobrança
          própria. Ideal para o aéreo (valor alto, executor único): isolado, o cartão divide direto
          plataforma + executor.
        </p>
        <div className="space-y-2">
          {lista.map((m) => (
            <label key={m.id} className="flex items-center justify-between gap-3 bg-gray-800/40 rounded-lg px-3 py-2 cursor-pointer">
              <span className="text-sm text-gray-200">
                {m.name || m.slug}
                {m.has_fixed_executor && <span className="ml-2 text-[11px] text-amber-400">executor fixo</span>}
              </span>
              <input
                type="checkbox"
                checked={!!local[m.id]}
                onChange={(e) => setLocal((l) => ({ ...l, [m.id]: e.target.checked }))}
                className="w-4 h-4 accent-brand"
              />
            </label>
          ))}
        </div>
        <div className="flex items-center gap-3 mt-4">
          <Button type="button" onClick={() => saveMut.mutate()} disabled={!dirty || saveMut.isPending}>
            {saveMut.isPending ? 'Salvando…' : 'Salvar'}
          </Button>
          {saved && (
            <span className="flex items-center gap-1.5 text-sm text-green-500">
              <CheckCircle size={15} /> Salvo
            </span>
          )}
        </div>
        {err && <p className="text-sm text-red-400 mt-2">{err}</p>}
      </div>
    </SecaoRecolhivel>
  )
}

const TABS = [
  // "Parâmetros" (e não "Sistema"): a aba da área já se chama Sistema e o
  // nome repetido nos dois níveis confundia.
  { id: 'sistema',    label: 'Parâmetros', icon: Settings },
  { id: 'aparencia',  label: 'Aparência',  icon: ImageIcon },
  { id: 'pagamentos', label: 'Pagamentos', icon: CreditCard },
]

export default function Configuracoes() {
  const [tab, setTab] = useState('sistema')
  const qc = useQueryClient()

  const { data: settings = [], isLoading } = useQuery({
    queryKey: ['settings'],
    queryFn:  () => api.getSettings(),
  })

  if (isLoading) return <PageSpinner />

  return (
    <div className="space-y-5">
      {/* Tab nav — no celular ocupa a largura toda, sem os ícones (com eles
          a barra passava da borda da tela e "Pagamentos" ficava cortado). */}
      <div className="flex gap-1 bg-gray-800 rounded-xl p-1 w-full sm:w-fit overflow-x-auto scrollbar-hide">
        {TABS.map((t) => {
          const Icon = t.icon
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              aria-pressed={tab === t.id}
              className={`flex-1 sm:flex-none flex items-center justify-center gap-2 whitespace-nowrap px-2.5 sm:px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                tab === t.id
                  ? 'bg-gray-700 text-gray-100'
                  : 'text-gray-500 hover:text-gray-300'
              }`}
            >
              <Icon size={15} className="hidden sm:block shrink-0" />
              {t.label}
            </button>
          )
        })}
      </div>

      {tab === 'sistema'    && <TabSistema    settings={settings} qc={qc} />}
      {tab === 'aparencia'  && <TabAparencia  settings={settings} qc={qc} />}
      {tab === 'pagamentos' && <TabPagamentos settings={settings} qc={qc} />}
    </div>
  )
}
