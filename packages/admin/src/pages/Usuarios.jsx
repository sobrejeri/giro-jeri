import { useState, useEffect, useRef, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Search, Pencil, ChevronLeft, ChevronRight, UserPlus, Landmark, CheckCircle2, AlertCircle,
  Ban, Trash2,
  KeyRound, Copy, UserCheck, Settings2, ToggleRight, ToggleLeft, Car, Users,
  Send, Link2,
} from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { api } from '../lib/api'
import Badge from '../components/ui/Badge'
import UserIdentity from '../components/UserIdentity'
import MenuAcoes from '../components/ui/MenuAcoes'
import { PageSpinner } from '../components/ui/Spinner'
import Button from '../components/ui/Button'
import Modal from '../components/ui/Modal'
import Input, { Select } from '../components/ui/Input'
import Card from '../components/ui/Card'
import MunicipiosSelector from '../components/MunicipiosSelector'
import ServicosLiberados from '../components/ServicosLiberados'
import { AcessoLiberado, CamposAcesso, corpoDoAcesso, documentoDaConta, documentoLegivel, faltaNoAcesso, foneLegivel, situacaoDoAcesso } from '../components/AcessoPainel'
import { formatDoc } from '../../../operador/src/lib/documento.js'
import { fleetCopy } from '../copy/fleet'
import { useAuth } from '../contexts/AuthContext'
import { AREA_EMPRESA } from '../../../api/src/lib/areaEmpresa.js'

// 'agency' saiu da lista: era uma função que não abria o painel. Quem ficou nela
// aparece junto das agências, com o aviso para acertar.
const COOPERATIVA = { driver: 'Cooperativa de motoristas', guide: 'Cooperativa de guias', outro: 'Cooperativa com outra categoria' }
const USER_TYPES = ['tourist', 'operator', 'admin', 'finance', 'affiliate', 'company']
// Com a área da empresa em pausa, não se cria empresa nem se vincula operador
// novo. Quem já é empresa ou já está vinculado continua podendo ser editado.
// Vendedor é criado e gerido pela agência dele: aqui só aparece, sem trocar a função.
const funcoes = (atual) => atual === 'seller' ? ['seller'] : USER_TYPES.filter((t) => AREA_EMPRESA || t !== 'company' || t === atual)

// Só os que existem de verdade na operação. Os outros papéis do enum
// (finance, affiliate) continuam válidos no cadastro, mas dar uma aba a
// cada um encheria a barra de abas vazias.
const ABAS = [
  { id: '',         label: 'Todos'      },
  { id: 'operator', label: 'Agências'   },
  { id: 'tourist',  label: 'Turistas'   },
  { id: 'admin',    label: 'Admins'     },
  { id: 'seller',   label: 'Vendedores' },
]

const VEHICLE_TYPE_LABEL = {
  buggy:      'Buggy',
  jardineira: 'Jardineira',
  hilux_4x4:  'Hilux 4x4',
  boat:       'Barco',
  van:        'Van',
  sedan:      'Sedan',
  suv:        'SUV',
  other:      'Outro',
}

const USER_TYPE_LABELS = {
  tourist:   'Turista',
  operator:  'Agência',
  agency:    'Agência',
  admin:     'Administrador',
  finance:   'Financeiro',
  affiliate: 'Afiliado',
  company:   'Empresa',
  seller:    'Vendedor',
}

const CREATE_EMPTY = { full_name: '', email: '', phone: '', cnpj: '', password: '', user_type: 'tourist', region_ids: [], company_id: '' }
const IMPORT_EMPTY = { full_name: '', user_type: 'tourist', cnpj: '' }

function genPassword(len = 10) {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789ABCDEFGHJKMNPQRSTUVWXYZ'
  return Array.from({ length: len }, () => chars[Math.floor(Math.random() * chars.length)]).join('')
}

export default function Usuarios() {
  // Para desabilitar o botão de apagar na própria linha — a API também recusa,
  // mas deixar o botão clicável para depois dar erro é uma armadilha à toa.
  const { user: eu } = useAuth()
  const meuId = eu?.id
  const [page, setPage]           = useState(1)
  const [search, setSearch]       = useState('')
  const [typeFilter, setType]     = useState('')
  const [activeFilter, setActive] = useState('')
  const [modal, setModal]         = useState(null)   // null | { mode: 'edit', user } | { mode: 'create' } | { mode: 'reset', user }
  const [form, setForm]           = useState({})
  const [createForm, setCreateForm] = useState(CREATE_EMPTY)
  const [resetPwd, setResetPwd]     = useState('')
  const [resetCopied, setResetCopied] = useState(false)
  const [linkCopied, setLinkCopied]   = useState(false)
  const [importForm, setImportForm]   = useState(IMPORT_EMPTY)
  const qc                            = useQueryClient()

  // A busca esperava o servidor a cada TECLA: digitar "Denilson" disparava oito
  // requisições, e a resposta de uma podia chegar depois da outra e repintar a
  // lista com o resultado errado. 350ms é o suficiente para uma pausa de
  // digitação sem parecer travado.
  const [buscaAplicada, setBuscaAplicada] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setBuscaAplicada(search.trim()), 350)
    return () => clearTimeout(t)
  }, [search])

  const { data, isLoading } = useQuery({
    queryKey: ['users', page, buscaAplicada, typeFilter, activeFilter],
    queryFn:  () => api.getUsers({
      page,
      limit: 30,
      ...(buscaAplicada ? { search: buscaAplicada } : {}),
      ...(typeFilter  ? { user_type: typeFilter } : {}),
      antigas: 1,
      ...(activeFilter !== '' ? { is_active: activeFilter } : {}),
    }),
    keepPreviousData: true,
  })

  const companySelectorOpen = (AREA_EMPRESA && modal?.mode === 'create' && createForm.user_type === 'operator')
    || (modal?.mode === 'edit' && form.user_type === 'operator' && (AREA_EMPRESA || !!modal.user?.company_id))
  const { data: companies = [], isPending: companiesPending, isError: companiesError } = useQuery({
    queryKey: ['users', 'active-companies'],
    enabled: companySelectorOpen,
    queryFn: async () => {
      const first = await api.getUsers({ user_type: 'company', is_active: true, page: 1, limit: 100 })
      const pages = Math.ceil(first.total / 100)
      const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) =>
        api.getUsers({ user_type: 'company', is_active: true, page: i + 2, limit: 100 })))
      return [first, ...rest].flatMap(result => result.data || [])
    },
  })

  function companySelect(value, onChange) {
    return <Select label="Empresa vinculada" value={value} onChange={onChange} disabled={companiesPending || companiesError}>
      <option value="">{companiesError ? 'Erro ao carregar empresas' : companiesPending ? 'Carregando empresas…' : 'Sem empresa'}</option>
      {value && !companies.some(company => company.id === value) && <option value={value}>Empresa vinculada atual</option>}
      {companies.map(company => <option key={company.id} value={company.id}>{company.full_name}</option>)}
    </Select>
  }

  // Agência ativada: diz se o WhatsApp saiu, para o admin saber se precisa avisar.
  const contarAviso = (r) => {
    const texto = { enviado: 'A agência foi avisada no WhatsApp.', falhou: 'O WhatsApp não saiu. Avise a agência.', sem_numero: 'Conta reativada. O cadastro está sem WhatsApp: avise a agência.' }[r?.whatsapp]
    if (texto) alert(texto)
  }
  const updateMut = useMutation({
    mutationFn: ({ id, ...body }) => api.updateUser(id, body),
    onSuccess:  (r, enviado) => {
      qc.invalidateQueries({ queryKey: ['users'] })
      if (r?.acesso) return setModal({ mode: 'acesso', user: r })
      if (enviado.document_number && documentoDaConta(r) !== enviado.document_number) alert('O CNPJ/CPF não foi gravado: o servidor ainda está na versão antiga. Atualize a API no Render e salve de novo.')
      contarAviso(r)
      setModal(null)
    },
  })

  const createMut = useMutation({
    mutationFn: (body) => api.createUser(body),
    onSuccess:  (r) => {
      contarAviso(r)
      qc.invalidateQueries({ queryKey: ['users'] })
      setModal(null)
      setCreateForm(CREATE_EMPTY)
    },
  })

  // Desativar/reativar reusa o PATCH que já existe — `is_active` sempre esteve
  // na lista de campos permitidos da API; faltava só o botão.
  const ativarMut = useMutation({
    mutationFn: ({ id, is_active }) => api.updateUser(id, { is_active }),
    onSuccess:  (r) => { contarAviso(r); qc.invalidateQueries({ queryKey: ['users'] }) },
    onError:    (e) => alert(e?.message || 'Não foi possível alterar o status.'),
  })

  const apagarMut = useMutation({
    mutationFn: (id) => api.deleteUser(id),
    onSuccess:  (r) => {
      qc.invalidateQueries({ queryKey: ['users'] })
      alert(`Conta de ${r?.apagado || 'usuário'} apagada.`)
    },
    // A API recusa conta com histórico e explica o motivo com a contagem. A
    // mensagem dela é melhor que qualquer texto genérico daqui.
    onError: (e) => alert(e?.message || 'Não foi possível apagar.'),
  })

  function alternarAtivo(u) {
    const acao = u.is_active ? 'Desativar' : 'Reativar'
    const aviso = u.is_active
      ? `\n\nO acesso é bloqueado imediatamente. O histórico continua intacto e dá para reativar depois.`
      : u.user_type === 'operator' ? '\n\nA agência recebe um aviso no WhatsApp do cadastro.' : ''
    if (!confirm(`${acao} a conta de ${u.full_name || 'usuário'}?${aviso}`)) return
    ativarMut.mutate({ id: u.id, is_active: !u.is_active })
  }

  function apagar(u) {
    // Dois avisos porque a ação não tem volta: o perfil some, o login some, e
    // as tabelas em cascata (endereços, favoritos, preferências) vão junto.
    if (!confirm(
      `Apagar DEFINITIVAMENTE a conta de ${u.full_name || 'usuário'}?\n\n`
      + 'Isso remove o perfil e o login. Não tem como desfazer.\n\n'
      + 'Se a conta tem histórico, prefira DESATIVAR — bloqueia o acesso do mesmo jeito.'
    )) return
    apagarMut.mutate(u.id)
  }

  const resetMut = useMutation({
    mutationFn: ({ id, new_password }) => api.resetUserPassword(id, new_password),
    onSuccess: () => {
      // Mantém o modal aberto para mostrar a senha; admin fecha manualmente
    },
  })

  // Gera um link de redefinição de uso único e tenta enviá-lo por WhatsApp.
  // Resposta: { ok, whatsapp_sent, has_phone, link }. Quando o WhatsApp não
  // sai (Z-API desligada ou sem telefone), o admin copia o link do resultado.
  const sendLinkMut = useMutation({
    mutationFn: (id) => api.sendUserResetLink(id),
  })

  const recipientMut = useMutation({
    mutationFn: (id) => api.registerRecipient(id),
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ['users'] })
      // Update snapshot in modal so badge updates immediately
      if (modal?.mode === 'edit') {
        setModal((m) => ({ ...m, user: { ...m.user, gateway_recipient_id: result?.recipient_id } }))
      }
    },
  })

  // Resumo da frota liberada — só busca quando o modal de edição está aberto
  // para um operador (a mesma queryKey é reaproveitada pelo modal nível 2).
  const fleetOperatorId = modal?.mode === 'edit' && modal.user.user_type === 'operator' ? modal.user.id : null
  const {
    data: fleetSummary = [],
    isLoading: fleetSummaryLoading,
    isError: fleetSummaryError,
  } = useQuery({
    queryKey: ['admin-operator-vehicles', fleetOperatorId],
    queryFn:  () => api.getOperatorVehicles(fleetOperatorId),
    enabled:  !!fleetOperatorId,
  })

  const { data: integrity } = useQuery({
    queryKey: ['auth-orphans'],
    queryFn:  () => api.getAuthOrphans(),
  })
  const orphans  = integrity?.orphans  ?? (Array.isArray(integrity) ? integrity : [])
  const unlinked = integrity?.unlinked ?? []

  const importMut = useMutation({
    mutationFn: (body) => api.importAuthUser(body),
    onSuccess:  () => {
      qc.invalidateQueries({ queryKey: ['users'] })
      qc.invalidateQueries({ queryKey: ['auth-orphans'] })
      setModal(null)
      setImportForm(IMPORT_EMPTY)
    },
  })

  function openImport(orphan) {
    setModal({ mode: 'import', orphan })
    setImportForm({ full_name: orphan.email?.split('@')[0] || '', user_type: 'tourist', cnpj: '' })
  }

  function handleImport(e) {
    e.preventDefault()
    importMut.mutate({
      auth_id:   modal.orphan.auth_id,
      full_name: importForm.full_name,
      user_type: importForm.user_type,
      ...(importForm.user_type === 'operator' ? { cnpj: importForm.cnpj } : {}),
    })
  }

  function openEdit(u) {
    setModal({ mode: 'edit', user: u })
    updateMut.reset()
    setForm({ user_type: u.user_type === 'agency' ? 'operator' : u.user_type, documento: formatDoc(documentoDaConta(u)), phone: foneLegivel(u.phone), is_active: u.is_active, region_ids: u.region_ids || [], operator_segment: u.operator_segment || 'tours_transfers', company_id: u.company_id || '' })
  }

  function openFleet(u) {
    setModal({ mode: 'fleet', user: u })
  }

  function openCreate() {
    setModal({ mode: 'create' })
    setCreateForm(CREATE_EMPTY)
  }

  function openReset(u) {
    setModal({ mode: 'reset', user: u })
    setResetPwd(genPassword())
    setResetCopied(false)
    setLinkCopied(false)
    resetMut.reset()
    sendLinkMut.reset()
  }

  function copyResetLink() {
    const link = sendLinkMut.data?.link
    if (!link) return
    navigator.clipboard?.writeText(link)
    setLinkCopied(true)
    setTimeout(() => setLinkCopied(false), 1500)
  }

  function handleResetSubmit(e) {
    e.preventDefault()
    if (!resetPwd || resetPwd.length < 6) return
    resetMut.mutate({ id: modal.user.id, new_password: resetPwd })
  }

  function copyPwd() {
    navigator.clipboard?.writeText(resetPwd)
    setResetCopied(true)
    setTimeout(() => setResetCopied(false), 1500)
  }

  function handleSubmit(e) {
    e.preventDefault()
    const { company_id, documento: _d, phone: _p, ...profile } = form
    if (modal.user.user_type === 'seller') delete profile.user_type // a função dele não muda por aqui
    const link = company_id !== (modal.user.company_id || '') || (modal.user.company_id && form.user_type !== 'operator')
      ? { company_id: form.user_type === 'operator' ? company_id || null : null }
      : {}
    updateMut.mutate({ id: modal.user.id, ...profile, ...corpoDoAcesso(modal.user, form), ...link, is_active: form.is_active === 'true' || form.is_active === true })
  }

  function handleCreate(e) {
    e.preventDefault()
    const isOp = createForm.user_type === 'operator'
    const body = {
      full_name: createForm.full_name,
      password:  createForm.password,
      user_type: createForm.user_type,
      ...(isOp && createForm.company_id ? { company_id: createForm.company_id } : {}),
      ...(isOp
        ? { cnpj: createForm.cnpj, ...(createForm.email ? { email: createForm.email } : {}), ...(createForm.phone.trim() ? { phone: createForm.phone.trim() } : {}) }
        : {
            ...(createForm.email ? { email: createForm.email } : {}),
            ...(createForm.phone ? { phone: createForm.phone } : {}),
          }),
      // Municípios de atuação (só operador/agência) — define o filtro de solicitações.
      ...(isOp ? { region_ids: createForm.region_ids || [] } : {}),
    }
    createMut.mutate(body)
  }

  const users  = data?.data || []
  const total  = data?.total || 0
  const counts = data?.counts || {}
  const pages  = Math.ceil(total / 30)

  if (isLoading) return <PageSpinner />

  return (
    <div className="space-y-4">
      {/* Filtros */}
      <Card className="p-4">
        {/* Abas por tipo. Substituem o seletor "Todos os tipos", que passava
            despercebido: aqui a divisão fica visível e cada aba já mostra
            quantos existem — sem precisar filtrar para descobrir. */}
        <div className="flex gap-1 mb-3 bg-gray-900/60 p-1 rounded-xl w-fit max-w-full overflow-x-auto scrollbar-hide">
          {ABAS.map(({ id, label }) => {
            const n = id === '' ? counts.todos : counts[id]
            const ativa = typeFilter === id
            return (
              <button
                key={id || 'todos'}
                onClick={() => { setType(id); setPage(1) }}
                className={`shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg text-sm font-medium transition-colors flex items-center gap-2 ${
                  ativa ? 'bg-gray-700 text-gray-100' : 'text-gray-500 hover:text-gray-300'
                }`}
              >
                {label}
                <span className={`text-[11px] tabular-nums px-1.5 py-px rounded ${
                  ativa ? 'bg-gray-900 text-gray-300' : 'bg-gray-800 text-gray-600'
                }`}>
                  {n ?? '—'}
                </span>
              </button>
            )
          })}
        </div>

        <div className="flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-48">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1) }}
              placeholder="Buscar por nome, e-mail, telefone ou CNPJ/CPF…"
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-gray-700 bg-gray-900 text-sm text-gray-100 placeholder-gray-600 focus:outline-none focus:border-brand"
            />
          </div>
          <select
            value={activeFilter}
            onChange={(e) => { setActive(e.target.value); setPage(1) }}
            className="h-9 pl-3 pr-8 rounded-lg border border-gray-700 bg-gray-900 text-sm text-gray-300 focus:outline-none focus:border-brand"
          >
            <option value="">Todos</option>
            <option value="true">Ativos</option>
            <option value="false">Inativos</option>
          </select>
          <span className="text-sm text-gray-500">{total} usuários</span>
          <Button size="sm" onClick={openCreate} className="ml-auto gap-1.5">
            <UserPlus size={14} />
            Novo Usuário
          </Button>
        </div>
      </Card>

      {/* Lista */}
      <Card>
        {/* Lista em cards (mesma organização das demais telas): avatar + nome
            (selo quando é admin), tipo e data embaixo, e à direita status +
            ações. Mobile e desktop usam o mesmo card. */}
        <div className="divide-y divide-gray-700">
          {users.map((u) => (
            <div key={u.id} className="flex items-center gap-3 px-3 sm:px-4 py-2.5 hover:bg-gray-800/30 transition-colors">
              <div className="flex-1 min-w-0">
                <UserIdentity
                  name={u.full_name} userType={u.user_type} photo={u.profile_photo_url}
                  size={38} nameClass="text-gray-200" showLabel={false}
                  subtitle={(u.user_type === 'operator' && documentoLegivel(u)) || u.email || u.phone || '—'}
                />
                <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                  <Badge value={u.user_type} />
                  {u.cooperativa && <span className="rounded-full bg-gray-700 px-2 py-0.5 text-[11px] font-semibold text-gray-200">{COOPERATIVA[u.cooperativa]}</span>}
                  {u.user_type === 'operator' && (
                    u.gateway_recipient_id
                      ? <CheckCircle2 size={12} className="text-green-400" title="Recebimento ativo" />
                      : <AlertCircle size={12} className="text-amber-400" title="Recebimento não configurado" />
                  )}
                  {faltaNoAcesso(u) && <button type="button" onClick={() => openEdit(u)} className="min-h-[28px] rounded-full bg-amber-900/30 px-2.5 text-xs font-semibold text-amber-300 underline underline-offset-2">{faltaNoAcesso(u)}</button>}
                  {u.created_at && <span className="text-[11px] text-gray-600">· Desde {format(parseISO(u.created_at), 'dd/MM/yyyy')}</span>}
                </div>
              </div>
              <Badge value={String(u.is_active)} />
              <MenuAcoes
                onEdit={() => openEdit(u)}
                extras={[{ label: u.is_active ? 'Desativar' : 'Reativar', onClick: () => alternarAtivo(u), icon: u.is_active ? <Ban size={13} /> : <CheckCircle2 size={13} /> }]}
                onDelete={u.id === meuId ? undefined : () => apagar(u)}
                deleteLabel="Apagar"
              />
            </div>
          ))}
          {users.length === 0 && <p className="text-center text-gray-600 text-sm py-10">Nenhum resultado</p>}
        </div>

        {/* Pagination */}
        {pages > 1 && (
          <div className="flex items-center justify-between px-5 py-3 border-t border-gray-700">
            <Button variant="ghost" size="sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1}>
              <ChevronLeft size={15} /> Anterior
            </Button>
            <span className="text-sm text-gray-500">Pág. {page} / {pages}</span>
            <Button variant="ghost" size="sm" onClick={() => setPage((p) => Math.min(pages, p + 1))} disabled={page === pages}>
              Próxima <ChevronRight size={15} />
            </Button>
          </div>
        )}
      </Card>

      {/* Usuários Auth sem perfil */}
      {orphans.length > 0 && (
        <Card className="border-amber-900/40">
          <div className="px-5 py-3 border-b border-gray-700 flex items-center gap-2">
            <AlertCircle size={16} className="text-amber-400 shrink-0" />
            <h3 className="text-sm font-semibold text-amber-300">
              {orphans.length} usuário{orphans.length > 1 ? 's' : ''} no Auth sem perfil
            </h3>
            <span className="text-xs text-gray-500 ml-1">
              Criados via Supabase Dashboard — clique em "Importar" para vincular
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-700">
                  <th className="px-5 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">E-mail / Telefone</th>
                  <th className="px-5 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Criado em</th>
                  <th className="px-5 py-2 w-24" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-700">
                {orphans.map((o) => (
                  <tr key={o.auth_id} className="hover:bg-gray-750 transition-colors">
                    <td className="px-5 py-2 text-gray-300">{o.email || o.phone || '—'}</td>
                    <td className="px-5 py-2 text-xs text-gray-500">
                      {o.created_at ? format(parseISO(o.created_at), 'dd/MM/yyyy') : '—'}
                    </td>
                    <td className="px-5 py-2">
                      <button
                        onClick={() => openImport(o)}
                        className="flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg bg-amber-900/30 text-amber-300 hover:bg-amber-900/50 transition-colors"
                      >
                        <UserCheck size={12} /> Importar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Perfis sem Auth válido */}
      {unlinked.length > 0 && (
        <Card className="border-red-900/40">
          <div className="px-5 py-3 border-b border-gray-700 flex items-center gap-2">
            <AlertCircle size={16} className="text-red-400 shrink-0" />
            <h3 className="text-sm font-semibold text-red-300">
              {unlinked.length} perfil{unlinked.length > 1 ? 's' : ''} sem autenticação válida
            </h3>
            <span className="text-xs text-gray-500 ml-1">
              auth_id ausente ou não existe no Supabase Auth — login impossível
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-700">
                  <th className="px-5 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Nome</th>
                  <th className="px-5 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">E-mail</th>
                  <th className="px-5 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Tipo</th>
                  <th className="px-5 py-2 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">Problema</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-700">
                {unlinked.map((u) => (
                  <tr key={u.id} className="hover:bg-gray-750 transition-colors">
                    <td className="px-5 py-2 text-gray-300">{u.full_name || '—'}</td>
                    <td className="px-5 py-2 text-gray-400 text-xs">{u.email || '—'}</td>
                    <td className="px-5 py-2"><Badge value={u.user_type} /></td>
                    <td className="px-5 py-2 text-xs text-red-400">{u.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Todos ok */}
      {orphans.length === 0 && unlinked.length === 0 && integrity && (
        <Card className="border-green-900/40">
          <div className="px-5 py-3 flex items-center gap-2">
            <CheckCircle2 size={16} className="text-green-400 shrink-0" />
            <p className="text-sm text-green-300">
              Todos os usuários estão corretamente vinculados entre Auth e perfil.
            </p>
          </div>
        </Card>
      )}

      {/* Modal importar usuário Auth */}
      <Modal
        open={modal?.mode === 'import'}
        onClose={() => setModal(null)}
        title="Importar Usuário do Auth"
        size="sm"
      >
        {modal?.mode === 'import' && (
          <form onSubmit={handleImport} className="space-y-4">
            <div className="bg-gray-900 rounded-lg p-3 text-sm">
              <p className="text-gray-400">Auth e-mail:</p>
              <p className="font-medium text-gray-200">{modal.orphan.email || modal.orphan.phone || '—'}</p>
            </div>
            <Input
              label="Nome completo"
              value={importForm.full_name}
              onChange={(e) => setImportForm({ ...importForm, full_name: e.target.value })}
              required
            />
            <Select
              label="Função na plataforma"
              value={importForm.user_type}
              onChange={(e) => setImportForm({ ...importForm, user_type: e.target.value, cnpj: '' })}
            >
              {funcoes().map((t) => (
                <option key={t} value={t}>{USER_TYPE_LABELS[t]}</option>
              ))}
            </Select>
            {importForm.user_type === 'operator' && (
              <Input
                label="CNPJ ou CPF"
                value={importForm.cnpj}
                onChange={(e) => setImportForm({ ...importForm, cnpj: e.target.value })}
                placeholder="É com ele que a agência entra no painel"
                inputMode="numeric"
                required
              />
            )}
            {importMut.isError && (
              <p className="text-sm text-red-400">{importMut.error?.message || 'Erro ao importar'}</p>
            )}
            <Button type="submit" className="w-full" disabled={importMut.isPending}>
              {importMut.isPending ? 'Importando…' : 'Criar Perfil e Vincular'}
            </Button>
          </form>
        )}
      </Modal>

      {/* Modal criar usuário */}
      <Modal
        open={modal?.mode === 'create'}
        onClose={() => setModal(null)}
        title="Novo Usuário"
        size="sm"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <Select
            label="Função na plataforma"
            value={createForm.user_type}
            onChange={(e) => setCreateForm({ ...createForm, user_type: e.target.value, email: '', phone: '', cnpj: '' })}
          >
            {funcoes().map((t) => (
              <option key={t} value={t}>{USER_TYPE_LABELS[t]}</option>
            ))}
          </Select>
          {createForm.user_type === 'company' && <p className="text-sm text-amber-300">O cadastro já pode ser criado. O acesso da empresa e a gestão da equipe ainda não estão disponíveis.</p>}
          <Input
            label={createForm.user_type === 'company' ? 'Nome da empresa' : 'Nome completo'}
            value={createForm.full_name}
            onChange={(e) => setCreateForm({ ...createForm, full_name: e.target.value })}
            required
          />
          {createForm.user_type === 'operator' ? (
            <>
              <Input
                label="CNPJ ou CPF"
                value={createForm.cnpj}
                onChange={(e) => setCreateForm({ ...createForm, cnpj: e.target.value })}
                placeholder="É com ele que a agência entra no painel"
                inputMode="numeric"
                required
              />
              <Input
                label="E-mail da agência"
                type="email"
                value={createForm.email}
                onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                placeholder="Para contato: o login é o CNPJ/CPF"
                required
              />
              <Input
                label="WhatsApp da agência"
                type="tel"
                value={createForm.phone}
                onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
                placeholder="(88) 99999-9999"
              />
              <p className="-mt-2 text-sm text-gray-400">Com o WhatsApp, a agência recebe a confirmação e o link para criar a própria senha.</p>
            </>
          ) : (
            <>
              <Input
                label="E-mail"
                type="email"
                value={createForm.email}
                onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                placeholder={createForm.user_type === 'company' ? 'Obrigatório para a empresa' : 'Obrigatório se não informar telefone'}
                required={createForm.user_type === 'company'}
              />
              <Input
                label="Telefone / WhatsApp"
                value={createForm.phone}
                onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
                placeholder="+55 88 99999-9999"
              />
            </>
          )}
          <Input
            label="Senha inicial"
            type="password"
            value={createForm.password}
            onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
            required
            minLength={6}
            placeholder="Mínimo 6 caracteres"
          />
          {AREA_EMPRESA && createForm.user_type === 'operator' && companySelect(createForm.company_id, e => setCreateForm({ ...createForm, company_id: e.target.value }))}
          {createForm.user_type === 'operator' && (
            <MunicipiosSelector
              value={createForm.region_ids}
              onChange={(next) => setCreateForm({ ...createForm, region_ids: next })}
            />
          )}
          {createMut.isError && (
            <p className="text-sm text-red-400">{createMut.error?.message || 'Erro ao criar usuário'}</p>
          )}
          <Button type="submit" className="w-full" disabled={createMut.isPending}>
            {createMut.isPending ? 'Criando…' : 'Criar Usuário'}
          </Button>
        </form>
      </Modal>

      {/* Modal editar */}
      <Modal
        open={modal?.mode === 'edit'}
        onClose={() => setModal(null)}
        title="Editar Usuário"
        size="sm"
      >
        {modal?.mode === 'edit' && (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="bg-gray-900 rounded-lg p-3 text-sm">
              <p className="font-medium text-gray-200">{modal.user.full_name}</p>
              <p className="text-gray-500">{modal.user.email || modal.user.phone}</p>
            </div>
            <Select
              label="Função na plataforma"
              value={form.user_type}
              onChange={(e) => setForm({ ...form, user_type: e.target.value })}
            >
              {funcoes(modal?.user?.user_type).map((t) => (
                <option key={t} value={t}>{USER_TYPE_LABELS[t]}</option>
              ))}
            </Select>
            <CamposAcesso key={form.user_type} user={modal.user} form={form} onChange={(v) => setForm((f) => ({ ...f, ...v }))} />
            <Select
              label="Status"
              value={String(form.is_active)}
              onChange={(e) => setForm({ ...form, is_active: e.target.value })}
            >
              <option value="true">Ativo</option>
              <option value="false">Inativo</option>
            </Select>
            {form.user_type === 'operator' && (AREA_EMPRESA || modal?.user?.company_id) && companySelect(form.company_id, e => setForm({ ...form, company_id: e.target.value }))}
            {/* Segmento do operador — define o menu do painel (exclusivo) */}
            {form.user_type === 'operator' && (
              <Select
                label="A agência trabalha com"
                value={form.operator_segment || 'tours_transfers'}
                onChange={(e) => setForm({ ...form, operator_segment: e.target.value })}
              >
                <option value="tours_transfers">Passeios, translados e aluguel</option>
                <option value="parking">Estacionamento</option>
              </Select>
            )}
            {/* Municípios de atuação — filtro de solicitações (operador/agência) */}
            {form.user_type === 'operator' && (
              <MunicipiosSelector
                label="Cidades que a agência atende"
                help="Só recebe pedidos destas cidades. Vazio = nenhum."
                value={form.region_ids}
                onChange={(next) => setForm({ ...form, region_ids: next })}
              />
            )}
            {modal?.mode === 'edit' && modal.user.user_type === 'operator' && form.user_type === 'operator' && form.operator_segment !== 'parking' && <><Cooperativa user={modal.user} /><ServicosLiberados id={modal.user.id} /></>}
            {/* Recebimento — só para operadores */}
            {modal?.mode === 'edit' && modal.user.user_type === 'operator' && (
              <div className="border border-gray-700 rounded-xl p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <Landmark size={14} className="text-gray-500" />
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Recebimento no gateway</p>
                </div>

                {modal.user.gateway_recipient_id ? (
                  <div className="flex items-center gap-2">
                    <CheckCircle2 size={14} className="text-green-400 shrink-0" />
                    <div>
                      <p className="text-xs font-semibold text-green-400">Ativo</p>
                      <p className="text-[10px] text-gray-600 font-mono break-all">{modal.user.gateway_recipient_id}</p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {modal.user.pix_key ? (
                      <>
                        <div className="flex items-center gap-1.5 text-xs text-gray-400">
                          <AlertCircle size={12} className="text-amber-400 shrink-0" />
                          Operador não registrada no gateway
                        </div>
                        <p className="text-[11px] text-gray-600">
                          Chave PIX: <span className="text-gray-300 font-mono">{modal.user.pix_key}</span>
                        </p>
                        {recipientMut.isError && (
                          <p className="text-xs text-red-400">{recipientMut.error?.message}</p>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          className="w-full"
                          disabled={recipientMut.isPending}
                          onClick={() => recipientMut.mutate(modal.user.id)}
                        >
                          {recipientMut.isPending ? 'Registrando…' : 'Registrar no gateway'}
                        </Button>
                      </>
                    ) : (
                      <p className="text-xs text-gray-600">
                        Operador ainda não cadastrou sua chave PIX no perfil.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Frota liberada — só para operadores */}
            {modal?.mode === 'edit' && modal.user.user_type === 'operator' && (
              <div className="border border-gray-700 rounded-xl p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <Settings2 size={14} className="text-gray-500" />
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">{fleetCopy.sectionTitle}</p>
                </div>

                {fleetSummaryLoading ? (
                  <p className="text-xs text-gray-500">{fleetCopy.loading}</p>
                ) : fleetSummaryError ? (
                  <p className="text-xs text-red-400">{fleetCopy.loadError}</p>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-gray-400">
                      {fleetCopy.summary(
                        fleetSummary.filter((v) => v.is_active !== false).length,
                        fleetSummary.length,
                      )}
                    </p>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="gap-1.5 shrink-0"
                      onClick={() => openFleet(modal.user)}
                    >
                      <Settings2 size={13} /> {fleetCopy.manage}
                    </Button>
                  </div>
                )}
              </div>
            )}

            {updateMut.isError && (
              <p className="text-sm text-red-400">{updateMut.error?.message || 'Erro ao salvar'}</p>
            )}
            <Button type="submit" className="w-full" disabled={updateMut.isPending}>
              {updateMut.isPending ? 'Salvando…' : situacaoDoAcesso(modal.user, form).mudou && !(modal.user.user_type === 'operator' && documentoDaConta(modal.user)) ? 'Salvar e liberar o acesso' : 'Salvar Alterações'}
            </Button>

            <button
              type="button"
              onClick={() => openReset(modal.user)}
              className="flex items-center justify-center gap-1.5 w-full text-xs text-gray-400 hover:text-amber-400 py-2"
            >
              <KeyRound size={13} />
              Redefinir senha
            </button>
          </form>
        )}
      </Modal>

      {/* Login do painel liberado ou trocado */}
      <Modal open={modal?.mode === 'acesso'} onClose={() => setModal(null)} title={modal?.user?.acesso === 'trocado' ? 'Login atualizado' : 'Acesso liberado'} size="sm">
        {modal?.mode === 'acesso' && <AcessoLiberado conta={modal.user} onFechar={() => setModal(null)} />}
      </Modal>

      {/* Modal redefinir senha */}
      <Modal
        open={modal?.mode === 'reset'}
        onClose={() => setModal(null)}
        title="Redefinir Senha"
        size="sm"
      >
        {modal?.mode === 'reset' && (
          <div className="space-y-4">
            <div className="bg-gray-900 rounded-lg p-3 text-sm">
              <p className="font-medium text-gray-200">{modal.user.full_name}</p>
              <p className="text-gray-500 text-xs">
                {modal.user.user_type === 'operator' && modal.user.document_number
                  ? documentoLegivel(modal.user)
                  : modal.user.email || modal.user.phone}
              </p>
            </div>

            {/* Opção 1 — link de uso único por WhatsApp (o usuário define a própria senha) */}
            <div className="border border-gray-700 rounded-xl p-3 space-y-2">
              <div className="flex items-center gap-2">
                <Send size={13} className="text-gray-500" />
                <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Enviar link por WhatsApp</p>
              </div>
              <p className="text-[11px] text-gray-500">
                Gera um link de uso único (vale 30 min) para o próprio usuário criar a senha — enviado por WhatsApp quando há telefone cadastrado.
              </p>

              <Button
                type="button"
                variant="secondary"
                className="w-full gap-1.5"
                onClick={() => sendLinkMut.mutate(modal.user.id)}
                disabled={sendLinkMut.isPending}
              >
                <Send size={13} /> {sendLinkMut.isPending ? 'Gerando…' : 'Gerar e enviar link'}
              </Button>

              {sendLinkMut.isError && (
                <p className="text-sm text-red-400">{sendLinkMut.error?.message || 'Erro ao gerar link'}</p>
              )}
              {sendLinkMut.isSuccess && (
                <div className="space-y-2">
                  <p className="text-sm text-green-400 bg-green-900/20 px-3 py-2 rounded-lg">
                    {sendLinkMut.data?.whatsapp_sent
                      ? 'Link enviado por WhatsApp.'
                      : sendLinkMut.data?.has_phone
                        ? 'WhatsApp indisponível — copie e envie o link manualmente.'
                        : 'Usuário sem telefone — copie e envie o link manualmente.'}
                  </p>
                  {sendLinkMut.data?.link && (
                    <div className="flex gap-2">
                      <input
                        readOnly
                        value={sendLinkMut.data.link}
                        onFocus={(e) => e.target.select()}
                        className="flex-1 h-9 px-3 rounded-lg border border-gray-700 bg-gray-900 text-xs text-gray-300 font-mono focus:outline-none focus:border-brand"
                      />
                      <button
                        type="button"
                        onClick={copyResetLink}
                        title="Copiar link"
                        className="px-3 rounded-lg border border-gray-700 bg-gray-900 text-gray-400 hover:text-brand"
                      >
                        {linkCopied ? <CheckCircle2 size={14} className="text-green-400" /> : <Link2 size={14} />}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* divisor */}
            <div className="flex items-center gap-3">
              <div className="flex-1 h-px bg-gray-700" />
              <span className="text-[10px] uppercase tracking-wide text-gray-600">ou defina agora</span>
              <div className="flex-1 h-px bg-gray-700" />
            </div>

            {/* Opção 2 — admin define a senha na hora */}
            <form onSubmit={handleResetSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1.5">Nova senha</label>
                <div className="flex gap-2">
                  <input
                    value={resetPwd}
                    onChange={(e) => setResetPwd(e.target.value)}
                    className="flex-1 h-9 px-3 rounded-lg border border-gray-700 bg-gray-900 text-sm text-gray-100 font-mono focus:outline-none focus:border-brand"
                    minLength={6}
                    required
                  />
                  <button
                    type="button"
                    onClick={copyPwd}
                    title="Copiar"
                    className="px-3 rounded-lg border border-gray-700 bg-gray-900 text-gray-400 hover:text-brand"
                  >
                    {resetCopied ? <CheckCircle2 size={14} className="text-green-400" /> : <Copy size={14} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setResetPwd(genPassword())}
                    className="px-3 rounded-lg border border-gray-700 bg-gray-900 text-xs text-gray-400 hover:text-brand"
                  >
                    Gerar
                  </button>
                </div>
                <p className="text-[10px] text-gray-500 mt-1">Mínimo 6 caracteres. Copie e envie ao usuário por canal seguro.</p>
              </div>

              {resetMut.isError && (
                <p className="text-sm text-red-400">{resetMut.error?.message || 'Erro ao redefinir'}</p>
              )}
              {resetMut.isSuccess && (
                <p className="text-sm text-green-400 bg-green-900/20 px-3 py-2 rounded-lg">
                  Senha atualizada. Envie a nova senha ao usuário.
                </p>
              )}

              <Button type="submit" className="w-full" disabled={resetMut.isPending}>
                {resetMut.isPending ? 'Atualizando…' : 'Confirmar Nova Senha'}
              </Button>
            </form>
          </div>
        )}
      </Modal>

      {/* Modal nível 2: gerenciar frota liberada do operador */}
      <FleetManagerModal
        open={modal?.mode === 'fleet'}
        operatorId={modal?.mode === 'fleet' ? modal.user.id : null}
        operatorName={modal?.mode === 'fleet' ? (modal.user.full_name || '—') : ''}
        onClose={() => setModal(null)}
      />
    </div>
  )
}

// ── Modal nível 2: gerencia a frota liberada de um operador ───────────
// Auto-save por linha (otimista): cada toggle dispara sua própria mutation;
// erro reverte o cache e mostra mensagem na linha; sucesso mostra micro-texto
// que some em ~1.5s. O contador do rodapé reflete o cache ao vivo.
// Cooperativa: os pedidos passam por uma fila única da equipe. Salva na hora.
function Cooperativa({ user }) {
  const qc = useQueryClient(), [papel, setPapel] = useState(user.cooperativa || '')
  const m = useMutation({ mutationFn: (novo) => api.setOperatorCoop(user.id, novo || null), onSuccess: (r) => { setPapel(r.cooperativa || ''); qc.invalidateQueries({ queryKey: ['admin-users'] }) } })
  return <div>
    <Select label="Como a equipe trabalha" value={papel} disabled={m.isPending} onChange={(e) => { const novo = e.target.value; if (!papel || novo || window.confirm('Desligar a fila? Os pedidos voltam a chegar para todos ao mesmo tempo. O cadastro da equipe continua guardado.')) m.mutate(novo) }}>
      <option value="">Agência comum, com vendedores</option>
      {Object.entries(COOPERATIVA).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
    </Select>
    <p className="mt-1 text-xs text-gray-500">{papel ? 'Os pedidos seguem a ordem da fila, uma para cada veículo ou serviço. A equipe é cadastrada no painel da cooperativa.' : 'Na cooperativa, a equipe executa os serviços e cada pedido segue a ordem da fila.'}</p>
    {m.isError && <p role="alert" className="mt-1 text-xs text-red-400">{m.error.message}</p>}
    {m.isSuccess && <p role="status" className="mt-1 text-xs text-green-400">Salvo.</p>}
  </div>
}

function FleetManagerModal({ open, operatorId, operatorName, onClose }) {
  const qc = useQueryClient()
  const [search, setSearch]   = useState('')
  const [savedId, setSavedId] = useState(null)
  // A escolha do dia a dia é por CATEGORIA (migration 076). O veículo a veículo
  // vira ajuste fino e nasce recolhido: com a frota crescendo era uma lista
  // longa de chaves competindo com o controle que realmente importa.
  const [mostrarVeiculos, setMostrarVeiculos] = useState(false)
  const [errorRow, setErrorRow] = useState(null) // { id, message }
  const savedTimer = useRef(null)

  const queryKey = ['admin-operator-vehicles', operatorId]

  const { data: vehicles = [], isLoading, isError, refetch } = useQuery({
    queryKey,
    queryFn:  () => api.getOperatorVehicles(operatorId),
    enabled:  open && !!operatorId,
  })

  // MODAIS operados — o corte grosso. Fica ACIMA da lista de veículos porque é
  // por aqui que a escolha começa: "este operador faz terrestre" resolve
  // numa chave o que antes eram dezenas.
  const modalsKey = ['admin-operator-modals', operatorId]
  const { data: modais = [] } = useQuery({
    queryKey: modalsKey,
    queryFn:  () => api.getOperatorModals(operatorId),
    enabled:  open && !!operatorId,
  })

  // Perfil de COMBO (077). Vem junto na lista de modais.
  const aceitaCombo = modais.length > 0 ? modais[0].accepts_combos !== false : true
  const meiosOperados = modais.filter((m) => m.is_active !== false).length

  const comboMut = useMutation({
    mutationFn: (accepts_combos) => api.setOperatorCombos(operatorId, { accepts_combos }),
    onMutate: async (accepts_combos) => {
      setErrorRow(null)
      await qc.cancelQueries({ queryKey: modalsKey })
      const previous = qc.getQueryData(modalsKey)
      qc.setQueryData(modalsKey, (old = []) => old.map((m) => ({ ...m, accepts_combos })))
      return { previous }
    },
    onError: (err, _v, context) => {
      if (context?.previous) qc.setQueryData(modalsKey, context.previous)
      setErrorRow({ id: 'combo', message: err.message || fleetCopy.saveError })
    },
  })

  const modalToggleMut = useMutation({
    mutationFn: ({ modalId, is_active }) => api.setOperatorModal(operatorId, modalId, { is_active }),
    onMutate: async ({ modalId, is_active }) => {
      setErrorRow(null)
      await qc.cancelQueries({ queryKey: modalsKey })
      const previous = qc.getQueryData(modalsKey)
      qc.setQueryData(modalsKey, (old = []) =>
        old.map((m) => (m.modal_id === modalId ? { ...m, is_active } : m)))
      return { previous }
    },
    onError: (err, variables, context) => {
      if (context?.previous) qc.setQueryData(modalsKey, context.previous)
      setErrorRow({ id: variables.modalId, message: err.message || fleetCopy.saveError })
    },
    onSuccess: (_d, variables) => {
      setSavedId(variables.modalId)
      clearTimeout(savedTimer.current)
      savedTimer.current = setTimeout(() => setSavedId(null), 1500)
    },
  })

  const toggleMut = useMutation({
    mutationFn: ({ vehicleId, is_active }) => api.setOperatorVehicle(operatorId, vehicleId, { is_active }),
    onMutate: async ({ vehicleId, is_active }) => {
      setErrorRow(null)
      await qc.cancelQueries({ queryKey })
      const previous = qc.getQueryData(queryKey)
      qc.setQueryData(queryKey, (old = []) =>
        old.map((v) => (v.vehicle_id === vehicleId ? { ...v, is_active } : v)))
      return { previous }
    },
    onError: (err, variables, context) => {
      if (context?.previous) qc.setQueryData(queryKey, context.previous)
      setErrorRow({ id: variables.vehicleId, message: err.message || fleetCopy.saveError })
    },
    onSuccess: (_data, variables) => {
      setSavedId(variables.vehicleId)
      clearTimeout(savedTimer.current)
      savedTimer.current = setTimeout(() => setSavedId(null), 1500)
    },
  })

  useEffect(() => {
    if (!open) { setSearch(''); setSavedId(null); setErrorRow(null) }
  }, [open])
  useEffect(() => () => clearTimeout(savedTimer.current), [])

  const filtered = search
    ? vehicles.filter((v) => v.name?.toLowerCase().includes(search.toLowerCase()))
    : vehicles
  const releasedCount = vehicles.filter((v) => v.is_active !== false).length

  // Veículo RESTRITO (066) não segue a regra do meio: mesmo com "Opera"
  // marcado, o roteamento só entrega a quem tem liberação explícita. Aqui
  // agrupamos por meio os que ainda barram, para avisar na linha certa.
  const restritosBloqueados = useMemo(() => {
    const porModal = new Map()
    for (const v of vehicles) {
      if (!v.requires_opt_in || v.is_active) continue
      const m = modais.find((x) => x.slug === v.modal || x.modal_id === v.modal_id)
      const chave = m?.modal_id
      if (!chave) continue
      if (!porModal.has(chave)) porModal.set(chave, [])
      porModal.get(chave).push(v.name)
    }
    return porModal
  }, [vehicles, modais])

  return (
    <Modal open={open} onClose={onClose} title={fleetCopy.modalTitle(operatorName)} size="md">
      <div className="space-y-3">
        <p className="text-xs text-gray-500">{fleetCopy.modalHint}</p>

        {/* Modais operados. Some se a migration 075 ainda não rodou (a API
            devolve lista vazia), e aí a tela fica como era antes. */}
        {modais.length > 0 && (
          <div className="rounded-xl border border-gray-700 bg-gray-900/40 p-3">
            <p className="text-xs font-semibold text-gray-300">Em que meios este operador opera</p>
            <p className="text-[11px] text-gray-500 mt-0.5 mb-2">
              Desmarcar um meio já tira o operador de todas as solicitações dele —
              sem precisar mexer veículo por veículo abaixo.
            </p>
            <div className="space-y-1.5">
              {modais.map((m) => {
                const ligado  = m.is_active !== false
                const salvando = modalToggleMut.isPending && modalToggleMut.variables?.modalId === m.modal_id
                return (
                  <div key={m.modal_id} className="flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-gray-200">{m.name}</p>
                      <p className="text-[11px] text-gray-500">
                        {m.vehicle_count} veículo{m.vehicle_count === 1 ? '' : 's'}
                        {m.description ? ` · ${m.description}` : ''}
                      </p>
                      {errorRow?.id === m.modal_id && (
                        <p className="text-[11px] text-red-400 mt-0.5">{errorRow.message}</p>
                      )}
                      {savedId === m.modal_id && !errorRow && (
                        <p className="text-[11px] text-emerald-400 mt-0.5">{fleetCopy.saved}</p>
                      )}
                      {/* Marcar o meio como "Opera" NÃO basta quando ele tem
                          veículo restrito: o roteamento exige liberação
                          explícita por veículo. Sem este aviso, o admin marca
                          Aéreo, vê tudo certo, e o voo nunca chega ao operador
                          — sem erro em lugar nenhum. */}
                      {ligado && (restritosBloqueados.get(m.modal_id)?.length > 0) && (
                        <p className="text-[11px] text-amber-400 mt-1 leading-snug">
                          Falta liberar {restritosBloqueados.get(m.modal_id).join(', ')} no ajuste fino
                          abaixo — {restritosBloqueados.get(m.modal_id).length === 1 ? 'é veículo restrito e' : 'são veículos restritos e'} só
                          opera quem for liberado. Sem isso este operador não recebe estes serviços.
                        </p>
                      )}
                    </div>
                    <button
                      onClick={() => modalToggleMut.mutate({ modalId: m.modal_id, is_active: !ligado })}
                      disabled={salvando}
                      className={`shrink-0 text-[11.5px] font-bold px-3 py-1.5 rounded-lg border transition-colors disabled:opacity-50 ${
                        ligado
                          ? 'bg-brand/15 border-brand/60 text-brand'
                          : 'border-gray-700 text-gray-500 hover:text-gray-300'
                      }`}
                    >
                      {ligado ? 'Opera' : 'Não opera'}
                    </button>
                  </div>
                )
              })}
            </div>

            {/* Perfil de COMBO — pedido que junta meios diferentes (buggy +
                barco). Ele vai INTEIRO para um operador só, então só faz
                sentido para quem opera mais de um meio. */}
            <div className="mt-3 pt-3 border-t border-gray-800">
              <div className="flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-gray-200">Aceita pedidos combinados</p>
                  <p className="text-[11px] text-gray-500">
                    {meiosOperados > 1
                      ? 'Pedido que junta meios diferentes (ex.: buggy + barco) vai inteiro para este operador.'
                      : 'Só vale para quem opera mais de um meio — marque os meios acima primeiro.'}
                  </p>
                  {errorRow?.id === 'combo' && (
                    <p className="text-[11px] text-red-400 mt-0.5">{errorRow.message}</p>
                  )}
                </div>
                <button
                  onClick={() => comboMut.mutate(!aceitaCombo)}
                  disabled={comboMut.isPending}
                  className={`shrink-0 text-[11.5px] font-bold px-3 py-1.5 rounded-lg border transition-colors disabled:opacity-50 ${
                    aceitaCombo
                      ? 'bg-brand/15 border-brand/60 text-brand'
                      : 'border-gray-700 text-gray-500 hover:text-gray-300'
                  }`}
                >
                  {aceitaCombo ? 'Aceita' : 'Não aceita'}
                </button>
              </div>
              <p className="text-[11px] text-gray-500 mt-2">
                {meiosOperados > 1 && aceitaCombo
                  ? 'Perfil: universal — recebe os serviços de cada meio e os combos entre eles.'
                  : meiosOperados <= 1
                    ? 'Perfil: categoria única — recebe só os serviços do meio que opera.'
                    : 'Perfil: recebe os serviços de cada meio, mas não os combos.'}
              </p>
            </div>
          </div>
        )}

        {/* Ajuste fino DENTRO do meio já liberado: a coop que faz terrestre mas
            não tem jardineira. Quem opera só por categoria nunca precisa abrir. */}
        <button
          type="button"
          onClick={() => setMostrarVeiculos((v) => !v)}
          className="w-full flex items-center justify-between text-left px-3 py-2 rounded-xl border border-gray-700 text-gray-400 hover:text-gray-200 transition-colors"
        >
          <span className="text-xs font-semibold">
            Ajuste fino por veículo (opcional) · {releasedCount} de {vehicles.length} liberados
          </span>
          <span className="text-xs">{mostrarVeiculos ? 'Ocultar' : 'Mostrar'}</span>
        </button>

        {mostrarVeiculos && vehicles.length > 8 && (
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={fleetCopy.search}
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-gray-700 bg-gray-900 text-sm text-gray-100 placeholder-gray-600 focus:outline-none focus:border-brand"
            />
          </div>
        )}

        {mostrarVeiculos && (isLoading ? (
          <p className="text-sm text-gray-500 py-8 text-center">{fleetCopy.loading}</p>
        ) : isError ? (
          <div className="text-center py-8">
            <AlertCircle size={20} className="mx-auto text-red-400 mb-2" />
            <p className="text-sm text-red-400">{fleetCopy.loadError}</p>
            <button onClick={() => refetch()} className="mt-2 text-xs font-semibold text-brand hover:underline">
              {fleetCopy.retry}
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <p className="text-sm text-gray-500 py-8 text-center">{fleetCopy.empty}</p>
        ) : (
          <div className="max-h-[60vh] overflow-y-auto divide-y divide-gray-700">
            {filtered.map((v) => {
              const pending    = toggleMut.isPending && toggleMut.variables?.vehicleId === v.vehicle_id
              const isReleased = v.is_active !== false
              return (
                <div key={v.vehicle_id} className="flex items-center gap-3 py-3">
                  <div className="w-10 h-10 rounded-xl bg-gray-900 flex items-center justify-center overflow-hidden shrink-0">
                    {v.image_url
                      ? <img src={v.image_url} alt={v.name} className="w-full h-full object-cover" />
                      : <Car size={18} className="text-gray-600" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-200 truncate">{v.name}</p>
                    <div className="flex items-center gap-1.5 text-xs text-gray-500">
                      <span>{VEHICLE_TYPE_LABEL[v.vehicle_type] || v.vehicle_type}</span>
                      <span>·</span>
                      <Users size={10} />
                      <span>{v.seat_capacity} pax</span>
                    </div>
                    {String(v.notes || '').startsWith('__agencia') && (
                      <p className="text-[11px] text-amber-400 mt-0.5">Desligado pela própria agência</p>
                    )}
                    {errorRow?.id === v.vehicle_id && (
                      <p className="text-[11px] text-red-400 mt-0.5">{errorRow.message}</p>
                    )}
                    {savedId === v.vehicle_id && (
                      <p className="text-[11px] text-green-400 mt-0.5">{fleetCopy.saved}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-pressed={isReleased}
                    disabled={pending}
                    onClick={() => toggleMut.mutate({ vehicleId: v.vehicle_id, is_active: !isReleased })}
                    title={isReleased ? fleetCopy.notRelease : fleetCopy.release}
                    className="shrink-0 disabled:opacity-50"
                  >
                    {isReleased
                      ? <ToggleRight size={26} className="text-brand" />
                      : <ToggleLeft size={26} className="text-gray-600" />}
                  </button>
                </div>
              )
            })}
          </div>
        ))}

        {/* Rodapé — contador vivo */}
        {!isLoading && !isError && vehicles.length > 0 && (
          <div className="pt-2 border-t border-gray-700 text-xs text-gray-500 text-center">
            {fleetCopy.summary(releasedCount, vehicles.length)}
          </div>
        )}
      </div>
    </Modal>
  )
}
