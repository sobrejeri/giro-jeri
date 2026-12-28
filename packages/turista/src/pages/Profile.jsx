import { logoDaMarca, nomeDaMarca, trocarMarca } from '../lib/lojaAberta'
import GradePublicacoes from '../components/GradePublicacoes'
import { useState, useRef, useEffect } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../contexts/AuthContext'
import PhoneInput from '../components/PhoneInput'
import { api } from '../lib/api'
import { versionLabel } from '../lib/version'
import { setLang, LANGS } from '../i18n/index.js'
import { validateBrDoc } from '../lib/document'
import ProfileDesktop from './ProfileDesktop'
import VerifiedBadge, { seloDe } from '../components/VerifiedBadge'
import { postsDaTuriva } from '../lib/publicacao'
import Stories from '../components/Stories'
import LiveAvatarStories from '../components/LiveAvatarStories'
import ProfilePostsFeed from '../components/ProfilePostsFeed'
import './ToursVisual2026.css'
import {
  User, Mail, LogOut, ChevronLeft, ChevronRight, CalendarCheck, Megaphone,
  Camera, Pencil, Check, X, Heart, Star,
  Phone, Flag, AlertCircle, Globe, Loader2, Calendar, CreditCard, Play, Map, Gift, BadgeCheck,
} from 'lucide-react'

const MAX_DESTAQUES = 5

// "10 mil", "1,2 mi" — número compacto (pt-BR), para a contagem de curtidas.
const fmtCompacto = (n) =>
  new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(Number(n) || 0)

function Field({ label, value, children }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide">{label}</span>
      {children || (
        <span className="text-[14px] text-gray-700">
          {value || <span className="text-gray-300 italic">—</span>}
        </span>
      )}
    </div>
  )
}

// Linha de dado pessoal com ícone (só aparece quando o campo está preenchido —
// nada de traços "—" espalhados pela tela).
function InfoRow({ icon: Icon, label, value, children }) {
  return (
    <div className="flex items-center gap-3">
      <div className="w-9 h-9 rounded-xl bg-brand/10 flex items-center justify-center shrink-0">
        <Icon size={15} className="text-brand" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider leading-none">{label}</p>
        <p className="text-[14px] font-semibold text-gray-800 mt-1 leading-tight break-words">{value}</p>
      </div>
      {children}
    </div>
  )
}

// Formata CPF/CNPJ para leitura (só exibição — o banco guarda dígitos).
function formatDoc(type, num) {
  const d = String(num || '').replace(/\D/g, '')
  if (type === 'cpf'  && d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
  if (type === 'cnpj' && d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')
  return num
}

// Status do WhatsApp do telefone cadastrado (a plataforma envia avisos
// automáticos por lá). Checa sob demanda via Z-API, sem enviar mensagem.
// Exportado para reuso no ProfileDesktop (mesmo padrão do PlaceInput).
export function WhatsappCheck() {
  const { t } = useTranslation()
  const [status, setStatus]     = useState(undefined) // undefined=carregando · null=nunca checado · true/false
  const [checking, setChecking] = useState(false)
  const [err, setErr]           = useState(null)

  useEffect(() => {
    api.whatsappStatus()
      .then((s) => setStatus(s?.whatsapp_valid ?? null))
      .catch(() => setStatus(null))
  }, [])

  async function verify() {
    if (checking) return
    setChecking(true); setErr(null)
    try {
      const r = await api.verifyWhatsapp()
      setStatus(r?.whatsapp_valid ?? null)
    } catch (e) {
      setErr(e?.message || 'Não foi possível verificar agora.')
    } finally {
      setChecking(false)
    }
  }

  if (status === undefined) return null
  return (
    <div className="flex items-center justify-between gap-2 bg-gray-50 rounded-xl px-3 py-2">
      <div className="flex items-center gap-1.5 min-w-0">
        {status === true  && <span className="text-[12px] font-semibold text-emerald-600">✓ {t('profile.whatsapp.verified')}</span>}
        {status === false && <span className="text-[12px] font-semibold text-red-500">⚠️ {t('profile.whatsapp.noWhatsapp')}</span>}
        {status === null  && <span className="text-[12px] text-gray-500">{t('profile.whatsappUnverified')}</span>}
      </div>
      <button
        onClick={verify}
        disabled={checking}
        className="shrink-0 text-[11px] font-bold text-brand border border-brand/30 rounded-lg px-2.5 py-1 active:scale-95 transition-transform disabled:opacity-50"
      >
        {checking ? t('profile.whatsapp.checking') : status === null ? t('profile.verify') : t('profile.whatsapp.recheck')}
      </button>
      {err && <p className="w-full text-[10px] text-red-500">{err}</p>}
    </div>
  )
}

// Cartão de pontos de fidelidade (item 9). Ganha 1 ponto por R$ 1 pago.
function PontosCard({ token }) {
  const [data, setData] = useState(null)
  useEffect(() => {
    if (!token) return
    let vivo = true
    api.getLoyalty().then((d) => { if (vivo) setData(d) }).catch(() => {})
    return () => { vivo = false }
  }, [token])
  const saldo = data?.saldo || 0
  // Pontos Turiva (19/12/2026): seção plana, sem cartão, com o saldo em
  // destaque e as últimas movimentações embaixo.
  return (
    <section className="px-4 py-4">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-orange-50 text-brand"><Star size={20} className="fill-brand" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-semibold text-gray-500">{trocarMarca('Pontos Turiva')}</p>
          <p className="text-[24px] font-extrabold leading-none text-gray-900 mt-0.5">{saldo.toLocaleString('pt-BR')} <span className="text-[13px] font-semibold text-gray-400">pontos</span></p>
        </div>
        <Gift size={22} className="shrink-0 text-brand" />
      </div>
      <p className="mt-2 text-[12px] text-gray-500">Ganhe 1 ponto a cada R$ 1 em reservas pagas.</p>
      {data?.itens?.length > 0 && (
        <ul className="mt-3 divide-y divide-gray-100 border-t border-gray-100">
          {data.itens.slice(0, 3).map((i) => (
            <li key={i.id} className="flex items-center justify-between py-2 text-[13px]">
              <span className="truncate pr-3 text-gray-700">{i.description || (i.points >= 0 ? 'Pontos ganhos' : 'Resgate')}</span>
              <span className={`shrink-0 font-bold ${i.points >= 0 ? 'text-emerald-600' : 'text-gray-500'}`}>{i.points >= 0 ? '+' : ''}{i.points}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

// Lojinha do operador (no próprio perfil). Aqui o operador ESCOLHE até 5
// serviços para destacar como "mais buscados" — é o que ganha realce no perfil
// público que o cliente visita. Tocar na estrela marca/desmarca; passado o
// limite de 5, a API recusa e avisamos.
function MinhaLojinha({ meId }) {
  const [data, setData] = useState(null)
  const [featured, setFeatured] = useState(() => new Set()) // ids destacados
  const [saving, setSaving] = useState(null)                // id em gravação
  const [aviso, setAviso] = useState('')

  useEffect(() => {
    if (!meId) return
    let vivo = true
    api.getOperatorPublic(meId)
      .then((d) => {
        if (!vivo) return
        setData(d)
        setFeatured(new Set((d?.services || []).filter((s) => s.featured).map((s) => s.id)))
      })
      .catch(() => { if (vivo) setData({ services: [] }) })
    return () => { vivo = false }
  }, [meId])

  const servicos = data?.services || []

  async function toggleDestaque(s) {
    if (saving) return
    setAviso('')
    const marcar = !featured.has(s.id)
    if (marcar && featured.size >= MAX_DESTAQUES) {
      setAviso(`Você pode destacar no máximo ${MAX_DESTAQUES} serviços.`)
      return
    }
    // Otimista: reflete já e reverte se a API recusar.
    const prev = new Set(featured)
    const next = new Set(featured)
    marcar ? next.add(s.id) : next.delete(s.id)
    setFeatured(next); setSaving(s.id)
    try {
      await api.setFeaturedService('tour', s.id, marcar)
    } catch (e) {
      setFeatured(prev)
      setAviso(e?.message || 'Não foi possível salvar o destaque.')
    } finally {
      setSaving(null)
    }
  }

  return (
    <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-50">
        <span className="font-semibold text-gray-800 text-[14px]">🏪 Minha lojinha</span>
        <span className="text-[12px] font-bold text-gray-400">{servicos.length} serviços</span>
      </div>
      {data === null ? (
        <p className="text-center text-[13px] text-gray-400 py-8">Carregando…</p>
      ) : servicos.length === 0 ? (
        <p className="text-center text-[12.5px] text-gray-500 py-8 px-6">
          Você ainda não habilitou serviços. Ative os passeios que você atende na aba Passeios.
        </p>
      ) : (
        <div className="p-3 space-y-2">
          <div className="flex items-center justify-between px-1">
            <p className="text-[11.5px] text-gray-400 pr-2">
              Escolha até {MAX_DESTAQUES} serviços para destacar como <b className="text-amber-600">mais buscados</b> no seu perfil.
            </p>
            <span className="shrink-0 text-[11px] font-bold text-amber-600">{featured.size}/{MAX_DESTAQUES}</span>
          </div>
          {aviso && <p className="text-[11.5px] text-red-500 px-1">{aviso}</p>}
          {servicos.map((s) => {
            const on = featured.has(s.id)
            const bloqueado = !on && featured.size >= MAX_DESTAQUES
            return (
              <div key={s.id} className={`flex items-center gap-3 rounded-xl p-2 ${on ? 'bg-amber-50 ring-1 ring-amber-200' : 'bg-gray-50'}`}>
                <div className="w-12 h-12 rounded-lg overflow-hidden bg-gray-200 shrink-0">
                  {s.cover_image_url && <img src={s.cover_image_url} alt={s.name} className="w-full h-full object-cover" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-semibold text-gray-800 leading-tight line-clamp-2">{s.name}</p>
                  {s.price_from && <span className="text-[11.5px] text-gray-500">R$ {Number(s.price_from).toLocaleString('pt-BR')}</span>}
                </div>
                <button
                  onClick={() => toggleDestaque(s)}
                  disabled={saving === s.id || bloqueado}
                  aria-label={on ? 'Remover destaque' : 'Destacar como mais buscado'}
                  className={`shrink-0 w-9 h-9 rounded-full flex items-center justify-center active:scale-90 transition ${
                    on ? 'bg-amber-400 text-white' : bloqueado ? 'bg-gray-100 text-gray-300' : 'bg-white text-gray-400 ring-1 ring-gray-200'
                  }`}
                >
                  {saving === s.id
                    ? <Loader2 size={16} className="animate-spin" />
                    : <Star size={17} className={on ? 'fill-white' : ''} />}
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// Grade de publicações estilo Instagram — só no perfil do admin, que é quem
// publica na "Descubra". Assim o cliente que visita o perfil vê tudo
// organizado numa grade de miniaturas; tocar leva ao feed.
function PostsGrid({ posts, onOpen }) {
  return <GradePublicacoes posts={posts} onOpen={onOpen} dicaVazio="O que você publicar na Descubra aparece aqui." />
}

export default function Profile() {
  const { user, token, logout, updateUser } = useAuth()
  const navigate = useNavigate()
  const { t, i18n } = useTranslation()
  const fileRef  = useRef(null)
  const coverRef = useRef(null)

  const avatarKey = `giro_avatar_${user?.id || 'guest'}`
  // Prioridade: URL do banco → fallback localStorage (offline/cache)
  const [avatarUrl,      setAvatarUrl]      = useState(() => user?.profile_photo_url || localStorage.getItem(avatarKey) || null)
  const [uploadingPhoto, setUploadingPhoto] = useState(false)
  const [photoError,     setPhotoError]     = useState('')

  const [coverUrl,       setCoverUrl]       = useState(() => user?.cover_photo_url || null)
  const [uploadingCover, setUploadingCover] = useState(false)
  const [coverError,     setCoverError]     = useState('')

  // Hidrata foto e capa a partir do servidor (ex.: primeiro acesso em outro device)
  useEffect(() => {
    if (!token) return
    api.me().then((d) => { if (d?.user) updateUser(d.user) }).catch(() => {})
  }, [token]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setCoverUrl(user?.cover_photo_url || null) }, [user?.cover_photo_url])

  // Perfil do admin no estilo Instagram: busca as publicações uma vez e
  // reaproveita a contagem no cabeçalho e na grade.
  const isAdmin = user?.user_type === 'admin'
  const isOperator = user?.user_type === 'operator'
  // "Criador": tem perfil social estilo Instagram (foto + publicações + grade).
  // Admin vê as da Turiva; operador vê SÓ as publicações dele.
  const isCreator = isAdmin || isOperator
  const [meusPosts, setMeusPosts] = useState(null)
  useEffect(() => {
    if (!isCreator) return
    let vivo = true
    api.getFeed()
      .then((d) => {
        const arr = Array.isArray(d) ? d : (d?.data || [])
        if (vivo) setMeusPosts(isAdmin ? postsDaTuriva(arr) : arr.filter((p) => p.created_by_user_id === user.id))
      })
      .catch(() => { if (vivo) setMeusPosts([]) })
    return () => { vivo = false }
  }, [isCreator, isAdmin, user?.id])
  const postCount = (meusPosts || []).filter((p) => p.image_url || p.video_url).length
  // Curtidas somadas das publicações (o feed já traz like_count por post).
  const totalCurtidas = (meusPosts || []).reduce((s, p) => s + (Number(p.like_count) || 0), 0)

  // Contagem de destaques (highlights) para exibir ao lado de publicações.
  const [highlightCount, setHighlightCount] = useState(null)
  useEffect(() => {
    if (!isCreator) return
    let vivo = true
    // Admin: destaques globais (Turiva). Operador: só os dele (owner).
    api.getStories(isOperator ? user.id : undefined)
      .then((d) => { if (vivo) setHighlightCount(Array.isArray(d) ? d.filter((h) => isOperator || h.da_turiva !== false).length : 0) })
      .catch(() => { if (vivo) setHighlightCount(0) })
    return () => { vivo = false }
  }, [isCreator, isOperator, user?.id])

  const [editing,   setEditing]   = useState(false)
  const [saving,    setSaving]    = useState(false)
  const [saveError, setSaveError] = useState(null)
  const [form,      setForm]      = useState({})
  const [emgCheck,    setEmgCheck]    = useState(null)  // WhatsApp do contato de emergência
  const [emgChecking, setEmgChecking] = useState(false)
  const [postoAberto, setPostoAberto] = useState(null)  // id do post tocado (abre o feed no perfil)

  const MENU = [
    { icon: CalendarCheck, label: t('profile.menu.bookings'), to: '/minhas-reservas' },
    { icon: Heart,         label: t('profile.menu.favorites'), to: '/favoritos' },
    { icon: Megaphone,     label: 'Divulgou, Ganhou · Afiliado', to: '/afiliado' },
  ]

  const DOC_TYPES = [
    { value: 'cpf',      label: t('profile.docTypes.cpf') },
    { value: 'cnpj',     label: t('profile.docTypes.cnpj') },
    { value: 'passport', label: t('profile.docTypes.passport') },
    { value: 'rg',       label: t('profile.docTypes.rg') },
    { value: 'cnh',      label: t('profile.docTypes.cnh') },
    { value: 'other',    label: t('profile.docTypes.other') },
  ]

  const GENDERS = [
    { value: 'male',              label: t('profile.genders.male') },
    { value: 'female',            label: t('profile.genders.female') },
    { value: 'non_binary',        label: t('profile.genders.non_binary') },
    { value: 'prefer_not_to_say', label: t('profile.genders.prefer_not_to_say') },
  ]

  function startEdit() {
    setForm({
      full_name:               user?.full_name               || '',
      username:                user?.username                || '',
      phone:                   user?.phone                   || '',
      birth_date:              user?.birth_date              || '',
      document_type:           user?.document_type           || '',
      document_number:         user?.document_number         || '',
      nationality:             user?.nationality              || '',
      gender:                  user?.gender                  || '',
      emergency_contact_name:  user?.emergency_contact_name  || '',
      emergency_contact_phone: user?.emergency_contact_phone || '',
      emergency_contact_email: user?.emergency_contact_email || '',
    })
    setEditing(true)
  }

  async function checkEmergencyWhatsapp() {
    if (emgChecking) return
    setEmgChecking(true); setEmgCheck(null)
    try {
      const r = await api.checkWhatsapp(form.emergency_contact_phone)
      setEmgCheck(!!r?.exists)
    } catch { setEmgCheck(null) }
    finally { setEmgChecking(false) }
  }

  async function saveEdit() {
    // CPF/CNPJ: valida os dígitos verificadores ANTES de enviar (o servidor
    // também valida — dupla camada contra documento falso/digitado errado).
    const docErr = validateBrDoc(form.document_type, form.document_number)
    if (docErr) { setSaveError(docErr); return }
    setSaving(true)
    setSaveError(null)
    try {
      const payload = { ...form }
      Object.keys(payload).forEach((k) => { if (payload[k] === '') payload[k] = null })
      // Só envia username se REALMENTE mudou — evita mandar username:null em
      // todo save (que quebraria o perfil em banco sem a migration 061).
      if ((form.username || '') === (user?.username || '')) delete payload.username
      const data = await api.updateProfile(payload)
      if (data?.user) updateUser(data.user)
      setEditing(false)
    } catch (err) {
      setSaveError(err.message || t('profile.saveError'))
    } finally {
      setSaving(false)
    }
  }

  function handlePhotoChange(e) {
    const file = e.target.files?.[0]
    if (!file) return

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setPhotoError('Use uma imagem JPEG, PNG ou WebP.')
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      setPhotoError('Imagem muito grande. Máximo 2 MB.')
      return
    }

    setPhotoError('')
    const reader = new FileReader()
    reader.onload = (ev) => {
      const img = new Image()
      img.onload = async () => {
        const MAX = 400
        const scale = Math.min(1, MAX / img.width, MAX / img.height)
        const canvas = document.createElement('canvas')
        canvas.width  = Math.round(img.width  * scale)
        canvas.height = Math.round(img.height * scale)
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85)

        setAvatarUrl(dataUrl)
        setUploadingPhoto(true)
        try {
          const data = await api.uploadPhoto(dataUrl)
          if (data?.url) {
            updateUser({ profile_photo_url: data.url })
            localStorage.removeItem(avatarKey)
          }
        } catch (err) {
          setPhotoError(err?.message || 'Erro ao salvar foto no servidor.')
        } finally {
          setUploadingPhoto(false)
        }
      }
      img.src = ev.target.result
    }
    reader.readAsDataURL(file)
  }

  function handleCoverChange(e) {
    const file = e.target.files?.[0]
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setCoverError('Use uma imagem JPEG, PNG ou WebP.'); return
    }
    if (file.size > 8 * 1024 * 1024) {
      setCoverError('Imagem muito grande. Máximo 8 MB.'); return
    }
    setCoverError('')
    const reader = new FileReader()
    reader.onload = (ev) => {
      const img = new Image()
      img.onload = async () => {
        const MAX = 1600
        const scale = Math.min(1, MAX / img.width)
        const canvas = document.createElement('canvas')
        canvas.width  = Math.round(img.width * scale)
        canvas.height = Math.round(img.height * scale)
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82)
        setCoverUrl(dataUrl)
        setUploadingCover(true)
        try {
          const data = await api.uploadCover(dataUrl)
          if (data?.url) { updateUser({ cover_photo_url: data.url }); setCoverUrl(data.url) }
        } catch (err) {
          setCoverError(err?.message || 'Erro ao salvar a capa.')
          setCoverUrl(user?.cover_photo_url || null)
        } finally { setUploadingCover(false) }
      }
      img.src = ev.target.result
    }
    reader.readAsDataURL(file)
  }

  async function handleLogout() {
    await api.logout().catch(() => {})
    logout()
    navigate('/')
  }

  const initials = user?.full_name
    ?.split(' ').slice(0, 2).map((n) => n[0]?.toUpperCase()).join('') || 'U'

  const docLabel    = DOC_TYPES.find((d) => d.value === user?.document_type)?.label
  const genderLabel = GENDERS.find((g) => g.value === user?.gender)?.label

  // Blocos usados nos dois visuais (turista e criador).
  // Só existe com alguém logado (lê os dados do usuário).
  const dadosConteudo = !user ? null : (
    <>
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-50">
                <span className="font-semibold text-gray-800 text-[14px]">{t('profile.personalData')}</span>
                {!editing ? (
                  <button onClick={startEdit} className="flex items-center gap-1 text-brand text-[13px] font-medium active:opacity-70">
                    <Pencil size={13} /> {t('profile.edit')}
                  </button>
                ) : (
                  <div className="flex items-center gap-3">
                    <button onClick={() => { setEditing(false); setSaveError(null) }} className="text-gray-400 active:opacity-70"><X size={18} /></button>
                    <button
                      onClick={saveEdit}
                      disabled={saving}
                      className="flex items-center gap-1 text-brand text-[13px] font-bold active:opacity-70 disabled:opacity-50"
                    >
                      <Check size={14} /> {saving ? t('profile.saving') : t('profile.save')}
                    </button>
                  </div>
                )}
              </div>

              <div className="px-5 py-4 space-y-4">
                {editing ? (
                  <>
                    {saveError && (
                      <p className="text-[11px] text-red-500 bg-red-50 rounded-xl px-3 py-2 text-center">{saveError}</p>
                    )}
                    <div>
                      <label className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-1 block">{t('profile.fullName')}</label>
                      <input className="w-full border border-gray-200 rounded-xl px-3 py-2 text-[14px] text-gray-800 focus:outline-none focus:border-brand" value={form.full_name} onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))} />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-1 block">Nome de usuário</label>
                      <div className="flex items-center border border-gray-200 rounded-xl px-3 focus-within:border-brand">
                        <span className="text-[14px] text-gray-400">@</span>
                        <input
                          className="flex-1 py-2 pl-1 text-[14px] text-gray-800 focus:outline-none lowercase"
                          value={form.username}
                          onChange={(e) => setForm((f) => ({ ...f, username: e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, '') }))}
                          placeholder="seu_usuario"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          maxLength={30}
                        />
                      </div>
                      <p className="text-[10px] text-gray-400 mt-1">Aparece nos seus comentários e serve para entrar sem o e-mail. Até 2 trocas a cada 15 dias e não pode repetir outro usuário.</p>
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-1 block">{t('profile.phone')}</label>
                      <PhoneInput
                        value={form.phone}
                        onChange={(v) => setForm((f) => ({ ...f, phone: v }))}
                        placeholder={t('profile.phonePlaceholder')}
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-1 block">{t('profile.birthDate')}</label>
                      <input type="date" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-[14px] text-gray-800 focus:outline-none focus:border-brand" value={form.birth_date} onChange={(e) => setForm((f) => ({ ...f, birth_date: e.target.value }))} />
                    </div>
                    <div className="flex gap-2">
                      <div className="flex-shrink-0 w-[120px]">
                        <label className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-1 block">{t('profile.docType')}</label>
                        <select className="w-full border border-gray-200 rounded-xl px-3 py-2 text-[14px] text-gray-800 focus:outline-none focus:border-brand bg-white" value={form.document_type} onChange={(e) => setForm((f) => ({ ...f, document_type: e.target.value }))}>
                          <option value="">—</option>
                          {DOC_TYPES.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                        </select>
                      </div>
                      <div className="flex-1">
                        <label className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-1 block">{t('profile.docNumber')}</label>
                        <input placeholder={
                          form.document_type === 'cpf'      ? '000.000.000-00'
                          : form.document_type === 'cnpj'   ? '00.000.000/0000-00'
                          : form.document_type === 'passport' ? 'AB123456'
                          : t('profile.docNumberPlaceholder')
                        } className="w-full border border-gray-200 rounded-xl px-3 py-2 text-[14px] text-gray-800 focus:outline-none focus:border-brand" value={form.document_number} onChange={(e) => setForm((f) => ({ ...f, document_number: e.target.value }))} />
                        {(() => {
                          const val = String(form.document_number || '')
                          const digits = val.replace(/\D/g, '')
                          if (form.document_type === 'cpf'  && digits.length < 11) return null
                          if (form.document_type === 'cnpj' && digits.length < 14) return null
                          if (form.document_type === 'passport' && val.trim().length < 5) return null
                          if (!['cpf', 'cnpj', 'passport'].includes(form.document_type)) return null
                          const err = validateBrDoc(form.document_type, val)
                          const label = form.document_type === 'passport' ? 'Passaporte' : form.document_type.toUpperCase()
                          return err
                            ? <p className="text-[11px] text-red-500 mt-1">⚠️ {err}</p>
                            : <p className="text-[11px] text-emerald-600 mt-1">✓ {label} válido</p>
                        })()}
                      </div>
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-1 block">{t('profile.nationality')}</label>
                      <input placeholder={t('profile.nationalityPlaceholder')} maxLength={2} className="w-full border border-gray-200 rounded-xl px-3 py-2 text-[14px] text-gray-800 focus:outline-none focus:border-brand uppercase" value={form.nationality} onChange={(e) => setForm((f) => ({ ...f, nationality: e.target.value.toUpperCase() }))} />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-1 block">{t('profile.gender')}</label>
                      <select className="w-full border border-gray-200 rounded-xl px-3 py-2 text-[14px] text-gray-800 focus:outline-none focus:border-brand bg-white" value={form.gender} onChange={(e) => setForm((f) => ({ ...f, gender: e.target.value }))}>
                        <option value="">—</option>
                        {GENDERS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
                      </select>
                    </div>
                    <div className="pt-1 border-t border-gray-50">
                      <p className="flex items-center gap-1.5 text-[11px] font-bold text-orange-500 mb-2"><AlertCircle size={12} /> {t('profile.emergency')}</p>
                      <div className="space-y-2">
                        <input placeholder={t('profile.emergencyName')} className="w-full border border-gray-200 rounded-xl px-3 py-2 text-[14px] text-gray-800 focus:outline-none focus:border-brand" value={form.emergency_contact_name} onChange={(e) => setForm((f) => ({ ...f, emergency_contact_name: e.target.value }))} />
                        <div>
                          <input type="tel" placeholder={t('profile.emergencyPhone')} className="w-full border border-gray-200 rounded-xl px-3 py-2 text-[14px] text-gray-800 focus:outline-none focus:border-brand" value={form.emergency_contact_phone} onChange={(e) => { setEmgCheck(null); setForm((f) => ({ ...f, emergency_contact_phone: e.target.value })) }} />
                          {String(form.emergency_contact_phone || '').replace(/\D/g, '').length >= 10 && (
                            <button type="button" onClick={checkEmergencyWhatsapp} disabled={emgChecking}
                              className="mt-1.5 text-[11px] font-bold text-brand disabled:opacity-50">
                              {emgChecking ? 'Verificando…' : 'Verificar WhatsApp deste contato'}
                            </button>
                          )}
                          {emgCheck === true  && <p className="text-[11px] text-emerald-600 mt-1">✓ Este número tem WhatsApp</p>}
                          {emgCheck === false && <p className="text-[11px] text-red-500 mt-1">⚠️ Este número não tem WhatsApp</p>}
                        </div>
                        <input type="email" placeholder="E-mail do contato (opcional)" className="w-full border border-gray-200 rounded-xl px-3 py-2 text-[14px] text-gray-800 focus:outline-none focus:border-brand" value={form.emergency_contact_email} onChange={(e) => setForm((f) => ({ ...f, emergency_contact_email: e.target.value }))} />
                      </div>
                    </div>
                  </>
                ) : (() => {
                  // Só mostra o que está preenchido; o que falta vira a barra
                  // de completude (CTA de editar), não um "—" perdido na tela.
                  const filled = [
                    user.phone, user.birth_date, user.document_number,
                    user.nationality, user.gender,
                  ].filter(Boolean).length
                  const pct = Math.round((filled / 5) * 100)
                  const hasAny = filled > 0

                  return (
                    <>
                      {pct < 100 && (
                        <button onClick={startEdit} className="w-full text-left bg-orange-50 rounded-xl px-3.5 py-3 active:scale-[0.99] transition-transform">
                          <div className="flex items-center justify-between mb-1.5">
                            <span className="text-[12px] font-bold text-gray-800">Perfil {pct}% completo</span>
                            <span className="text-[11px] font-bold text-brand">Completar →</span>
                          </div>
                          <div className="h-1.5 bg-orange-100 rounded-full overflow-hidden">
                            <div className="h-full bg-brand rounded-full transition-all" style={{ width: `${Math.max(pct, 6)}%` }} />
                          </div>
                          <p className="text-[10.5px] text-gray-500 mt-1.5">
                            Perfil completo agiliza suas reservas e o contato do operador.
                          </p>
                        </button>
                      )}

                      {!hasAny && pct >= 100 ? null : (
                        <div className="space-y-3.5">
                          {user.phone && (
                            <InfoRow icon={Phone} label={t('profile.phone')} value={user.phone} />
                          )}
                          {user.phone && <WhatsappCheck />}
                          {user.birth_date && (
                            <InfoRow icon={Calendar} label={t('profile.birthDate')} value={new Date(user.birth_date + 'T12:00:00').toLocaleDateString()} />
                          )}
                          {user.document_number && (
                            <InfoRow icon={CreditCard} label={docLabel || t('profile.docType')} value={formatDoc(user.document_type, user.document_number)} />
                          )}
                          {user.nationality && (
                            <InfoRow icon={Flag} label={t('profile.nationality')} value={user.nationality} />
                          )}
                          {genderLabel && (
                            <InfoRow icon={User} label={t('profile.gender')} value={genderLabel} />
                          )}
                        </div>
                      )}

                      {(user.emergency_contact_name || user.emergency_contact_phone || user.emergency_contact_email) && (
                        <div className="mt-1 bg-orange-50/60 rounded-xl px-3.5 py-3 space-y-1">
                          <p className="flex items-center gap-1.5 text-[11px] font-bold text-orange-500"><AlertCircle size={12} /> {t('profile.emergency')}</p>
                          <p className="text-[13px] font-semibold text-gray-800">
                            {[user.emergency_contact_name, user.emergency_contact_phone, user.emergency_contact_email].filter(Boolean).join(' · ')}
                          </p>
                        </div>
                      )}
                    </>
                  )
                })()}
              </div>
    </>
  )
  const idiomaConteudo = (
    <>
          <div className="px-5 py-3.5 border-b border-gray-50 flex items-center gap-2">
            <Globe size={15} className="text-brand" />
            <span className="font-semibold text-gray-800 text-[14px]">{t('profile.language')}</span>
          </div>
          <div className="flex">
            {LANGS.map((lang, i) => {
              const active = i18n.language === lang.code
              return (
                <button
                  key={lang.code}
                  onClick={() => setLang(lang.code)}
                  className={`flex-1 flex flex-col items-center gap-1 py-3 text-[12px] font-semibold transition-colors ${i > 0 ? 'border-l border-gray-50' : ''} ${active ? 'bg-orange-50 text-brand' : 'text-gray-500 active:bg-gray-50'}`}
                >
                  <span className="text-[22px]">{lang.flag}</span>
                  {lang.label}
                </button>
              )
            })}
          </div>
    </>
  )

  // Perfil do turista no celular (19/12/2026): fundo branco, sem cartões de
  // cantos redondos; capa, foto e nome no topo, atalhos e seções separadas por
  // faixas finas (como os apps de banco). Admin e operador seguem o visual
  // de criador mais abaixo.
  const faixa = <div className="h-2 bg-gray-100/80" />
  const editarPerfil = () => { startEdit(); setTimeout(() => document.getElementById('perfil-dados')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50) }
  if (!isCreator) return (
    <>
    <div className="lg:hidden min-h-[calc(100dvh-68px)] bg-white pb-6">
      <header className="sticky top-0 z-40 flex items-center justify-center bg-white px-4 h-14 border-b border-gray-100">
        <button onClick={() => navigate(-1)} className="absolute left-3 w-9 h-9 rounded-full flex items-center justify-center active:bg-gray-100" aria-label="Voltar">
          <ChevronLeft size={22} className="text-gray-800" />
        </button>
        <h1 className="flex min-w-0 items-center gap-1.5 px-10 text-[17px] font-bold text-gray-900"><span className="truncate">{user?.username ? `@${user.username}` : t('profile.title')}</span>{user?.username && <VerifiedBadge tipo={seloDe(user.user_type)} size={17} />}</h1>
      </header>

      {token && user ? (
        <>
          {/* Foto e nome lado a lado (sem capa: o perfil do turista não é público) */}
          <div className="px-4 pt-5">
            <div className="flex items-center gap-4">
            <div className="relative shrink-0">
              <div className="w-[76px] h-[76px] rounded-full bg-orange-50 flex items-center justify-center overflow-hidden">
                {avatarUrl ? <img src={avatarUrl} alt="Foto de perfil" className="w-full h-full object-cover" />
                  : <span className="text-brand font-bold text-[26px] leading-none select-none">{initials}</span>}
              </div>
              <button onClick={() => !uploadingPhoto && fileRef.current?.click()} aria-label="Trocar foto"
                className="absolute -bottom-0.5 -right-0.5 w-7 h-7 bg-brand rounded-full flex items-center justify-center ring-2 ring-white active:scale-95">
                {uploadingPhoto ? <Loader2 size={13} className="text-white animate-spin" /> : <Camera size={13} className="text-white" />}
              </button>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handlePhotoChange} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="text-[18px] font-extrabold leading-tight text-gray-900 break-words">{user.full_name}</p>
                {user.whatsapp_valid === true && <BadgeCheck size={18} className="shrink-0 text-emerald-500" aria-label="WhatsApp verificado" />}
              </div>
              <p className="text-[13px] text-gray-500 break-all">{user.email}</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-gray-100 text-gray-700">{user.affiliate_code ? 'Turista · Afiliado' : 'Turista'}</span>
                {user.whatsapp_valid === true && <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700">WhatsApp verificado</span>}
              </div>
            </div>
            </div>
            {(photoError || coverError) && <p className="mt-2 text-[12px] text-red-500">{photoError || coverError}</p>}
            <button onClick={editarPerfil} className="mt-4 w-full h-9 rounded-lg bg-gray-100 text-[14px] font-semibold text-gray-900 active:bg-gray-200">Editar perfil</button>
          </div>

          {/* Atalhos */}
          <nav className="mt-4 grid grid-cols-3 border-t border-gray-100" aria-label="Atalhos">
            {MENU.map(({ icon: Icon, label, to }) => (
              <button key={label} onClick={() => navigate(to)} className="flex flex-col items-center gap-1.5 py-3.5 active:bg-gray-50">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-orange-50 text-brand"><Icon size={19} /></span>
                <span className="px-1 text-center text-[11.5px] font-semibold leading-tight text-gray-700">{label.includes('Afiliado') ? 'Afiliado' : label}</span>
              </button>
            ))}
          </nav>

          {faixa}
          <PontosCard token={token} />
          {faixa}
          <section id="perfil-dados" className="scroll-mt-16">{dadosConteudo}</section>
          {faixa}
          <section>{idiomaConteudo}</section>
          {faixa}
          <button onClick={handleLogout} className="w-full flex items-center gap-3 px-5 py-4 text-red-500 font-semibold text-[14px] active:bg-red-50">
            <LogOut size={18} /> {t('profile.logout')}
          </button>
          {faixa}
        </>
      ) : (
        <>
          {/* Visitante: convite para entrar, com o que a conta oferece de fato */}
          <div className="px-5 pt-8 pb-6">
            <img src={logoDaMarca()} alt={nomeDaMarca()} className="h-14 w-14 rounded-2xl object-cover" />
            <h2 className="mt-4 text-[24px] font-extrabold leading-tight text-gray-900">Sua viagem a Jeri<br />num só lugar</h2>
            <p className="mt-1.5 text-[14px] text-gray-500">Entre ou crie sua conta grátis para reservar e acompanhar tudo pelo app.</p>
            <ul className="mt-5 space-y-3.5">
              {[
                { Icon: CalendarCheck, titulo: 'Suas reservas', texto: 'Passeios e transfers com data, horário e status.' },
                { Icon: Star, titulo: trocarMarca('Pontos Turiva'), texto: 'Ganhe 1 ponto a cada R$ 1 em reservas pagas.' },
                { Icon: Heart, titulo: 'Favoritos', texto: 'Guarde os passeios que você quer fazer.' },
              ].map(({ Icon, titulo, texto }) => (
                <li key={titulo} className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-orange-50 text-brand"><Icon size={18} /></span>
                  <span className="min-w-0 pt-0.5">
                    <span className="block text-[14px] font-bold text-gray-900">{titulo}</span>
                    <span className="block text-[13px] text-gray-500">{texto}</span>
                  </span>
                </li>
              ))}
            </ul>
            <button onClick={() => navigate('/login')} className="mt-6 w-full h-12 bg-brand text-white rounded-xl font-bold text-[15px] active:opacity-90">{t('profile.loginBtn')}</button>
            <button onClick={() => navigate('/cadastro', { state: { tab: 'register' } })} className="mt-2 w-full h-12 border border-gray-300 text-gray-900 rounded-xl font-bold text-[15px] active:bg-gray-50">Criar conta grátis</button>
          </div>
          {faixa}
          <section>{idiomaConteudo}</section>
          {faixa}
        </>
      )}

      <p className="pt-5 text-center text-[11px] text-gray-500">
        <Link to="/termos" className="hover:text-brand">Termos de Uso</Link>{' · '}<Link to="/privacidade" className="hover:text-brand">Privacidade</Link>
      </p>
      <p className="pt-1 text-center text-[11px] text-gray-400">{versionLabel()}</p>
    </div>
    <div className="hidden lg:block">
      <ProfileDesktop />
    </div>
    </>
  )

  return (
    <>
    <div className="lg:hidden min-h-full pb-4 turiva-tours-visual2026 t2026-profile">
      {/* `turiva-tours-visual2026 t2026-profile`: visual novo da Lojinha (celular). */}

      <header className="t2026-profile-header bg-white px-4 pt-5 pb-3 sticky top-0 lg:top-[57px] z-40 shadow-[0_1px_3px_rgba(0,0,0,0.04)] lg:max-w-lg lg:mx-auto">
        <div className="relative flex items-center justify-center min-h-[32px]">
          <button
            onClick={() => navigate(-1)}
            className="absolute left-0 w-8 h-8 rounded-full bg-gray-50 flex items-center justify-center active:scale-95 transition-transform"
            aria-label="Voltar"
          >
            <ChevronLeft size={20} className="text-gray-700" />
          </button>
          <h1 className="font-giro font-semibold text-[22px] text-gray-900 tracking-wide">{t('profile.title')}</h1>
        </div>
      </header>

      <main className="t2026-profile-main px-4 pt-4 space-y-3 max-w-lg mx-auto">

        {token && user ? (
          <>
            {/* Identity card */}
            <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
              {/* Capa editável — some nos perfis de criador (admin/operador), para
                  o visual limpo estilo Instagram. */}
              {!isCreator && (
              <div className="relative h-24">
                {coverUrl
                  ? <img src={coverUrl} alt="Capa do perfil" className="absolute inset-0 w-full h-full object-cover" />
                  : <div className="absolute inset-0 bg-gradient-to-r from-[#FF6A00] via-[#FF8A3D] to-[#1A4D5F]" />}
                <div className="absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-transparent" />
                <button
                  onClick={() => !uploadingCover && coverRef.current?.click()}
                  className="absolute top-2 right-2 inline-flex items-center gap-1 bg-black/40 text-white text-[11px] font-semibold px-2.5 py-1 rounded-lg backdrop-blur-sm active:scale-95 transition-transform"
                >
                  {uploadingCover ? <Loader2 size={12} className="animate-spin" /> : <Camera size={12} />}
                  {uploadingCover ? 'Enviando…' : 'Capa'}
                </button>
                <input ref={coverRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleCoverChange} />
              </div>
              )}

              {isCreator ? (
                /* Cabeçalho estilo Instagram: avatar à esquerda + stats, nome com
                   selo/etiqueta abaixo. Vale para admin E operador. */
                <div className="px-5 py-5">
                  <div className="flex items-center gap-5">
                    {/* Admin e operador: avatar com anel de story (24h) e "+"
                        para adicionar/gerenciar o PRÓPRIO story (é o dono). */}
                    <LiveAvatarStories
                      avatarUrl={avatarUrl}
                      initials={initials}
                      isAdmin={isCreator}
                      uploadingPhoto={uploadingPhoto}
                      onPickPhoto={() => fileRef.current?.click()}
                    />
                    <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handlePhotoChange} />
                    <div className="flex-1 flex justify-around text-center pl-4">
                      <div>
                        <p className="text-[20px] font-extrabold text-gray-900 leading-none">{postCount}</p>
                        <p className="text-[12px] text-gray-500 mt-0.5">publicações</p>
                      </div>
                      <div>
                        <p className="text-[20px] font-extrabold text-gray-900 leading-none">{highlightCount ?? '—'}</p>
                        <p className="text-[12px] text-gray-500 mt-0.5">destaques</p>
                      </div>
                      <div>
                        <p className="text-[20px] font-extrabold text-gray-900 leading-none">{fmtCompacto(totalCurtidas)}</p>
                        <p className="text-[12px] text-gray-500 mt-0.5">curtidas</p>
                      </div>
                    </div>
                  </div>
                  {photoError && (
                    <p className="text-[11px] text-red-500 bg-red-50 rounded-lg px-3 py-1.5 mt-2 text-center">{photoError}</p>
                  )}
                  <div className="mt-3">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <p className="font-bold text-gray-900 text-[15px] leading-tight break-words">{user.full_name}</p>
                      <VerifiedBadge tipo={seloDe(user.user_type)} size={16} />
                      {!isAdmin && <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-orange-50 text-brand">Operador</span>}
                    </div>
                    <p className="text-[12.5px] text-gray-400 break-all mt-0.5">{user.email}</p>
                  </div>
                </div>
              ) : (
              <div className="px-6 pb-6 -mt-10 flex flex-col items-center text-center">
                <div className="relative mb-4">
                  <div className="w-[88px] h-[88px] rounded-full bg-brand/10 flex items-center justify-center overflow-hidden ring-4 ring-white shadow-md">
                    {avatarUrl ? (
                      <img src={avatarUrl} alt="Foto de perfil" className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-brand font-bold text-[28px] leading-none select-none">{initials}</span>
                    )}
                  </div>
                  <button
                    onClick={() => !uploadingPhoto && fileRef.current?.click()}
                    className="absolute bottom-0 right-0 w-8 h-8 bg-brand rounded-full flex items-center justify-center shadow-md active:scale-95 transition-transform"
                  >
                    {uploadingPhoto
                      ? <Loader2 size={14} className="text-white animate-spin" />
                      : <Camera size={14} className="text-white" />
                    }
                  </button>
                  <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handlePhotoChange} />
                </div>
                {(photoError || coverError) && (
                  <p className="text-[11px] text-red-500 bg-red-50 rounded-lg px-3 py-1.5 mb-2 w-full text-center">{photoError || coverError}</p>
                )}
                <p className="font-extrabold text-gray-900 text-[18px] leading-tight break-words w-full">{user.full_name}<VerifiedBadge tipo={seloDe(user.user_type)} size={17} className="ml-1.5 -mt-0.5" /></p>
                <div className="flex items-center gap-1.5 mt-1.5 text-gray-400">
                  <Mail size={12} />
                  <span className="text-[13px] break-all">{user.email}</span>
                </div>
                <div className="flex items-center gap-2 mt-3">
                  <span className="text-[10px] font-bold uppercase tracking-wider px-3 py-1 rounded-full bg-orange-50 text-brand">
                    {user.user_type === 'operator' ? 'Operador'
                      : user.affiliate_code ? 'Turista · Afiliado' : 'Turista'}
                  </span>
                  {user.whatsapp_valid === true && (
                    <span className="text-[10px] font-bold uppercase tracking-wider px-3 py-1 rounded-full bg-emerald-50 text-emerald-600">
                      ✓ WhatsApp
                    </span>
                  )}
                </div>
              </div>
              )}
            </div>

            {/* Destaques (stories) — admin (Turiva) e operador (os próprios) */}
            {isCreator && (
              <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
                <Stories owner={isOperator ? user.id : undefined} soTuriva={isAdmin} canManage />
              </div>
            )}

            {/* Lojinha do operador — os serviços que ele oferece (o que o
                cliente vê no perfil público). */}
            {isOperator && <MinhaLojinha meId={user.id} />}

            {/* Grade de publicações (estilo Instagram) — admin e operador */}
            {isCreator && <PostsGrid posts={meusPosts} onOpen={setPostoAberto} />}

            {/* Dados pessoais — ocultos no perfil do admin (visual limpo) */}
            {user.user_type !== 'admin' && (
            <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
              {dadosConteudo}
            </div>
            )}
          </>
        ) : (
          /* Guest card */
          <div className="bg-white rounded-2xl p-6 shadow-sm flex flex-col items-center text-center">
            <div className="w-20 h-20 rounded-full bg-gray-100 flex items-center justify-center mb-4">
              <User size={32} className="text-gray-300" />
            </div>
            <p className="font-bold text-gray-800 mb-1">{t('profile.guestTitle')}</p>
            <p className="text-[12px] text-gray-400 mb-5">{t('profile.guestSub')}</p>
            <button onClick={() => navigate('/login')} className="w-full h-11 bg-brand text-white rounded-xl font-bold text-sm active:scale-95 transition-transform mb-2">
              {t('profile.loginBtn')}
            </button>
            <button onClick={() => navigate('/cadastro', { state: { tab: 'register' } })} className="w-full h-11 border border-brand text-brand rounded-xl font-bold text-sm active:scale-95 transition-transform">
              {t('profile.registerBtn')}
            </button>
          </div>
        )}

        {/* Language picker — oculto no perfil do admin */}
        {!isAdmin && (
        <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
          {idiomaConteudo}
        </div>
        )}

        {/* Menu — oculto no perfil do admin (Minhas Reservas / Afiliado) */}
        {!isAdmin && (
        <div className="bg-white rounded-2xl shadow-sm overflow-hidden">
          {MENU.map(({ icon: Icon, label, to }, i) => (
            <button
              key={label}
              onClick={() => to ? navigate(to) : null}
              className={`w-full flex items-center gap-3 px-5 py-3.5 active:bg-gray-50 transition-colors ${i > 0 ? 'border-t border-gray-50' : ''}`}
            >
              <div className="w-8 h-8 rounded-lg bg-orange-50 flex items-center justify-center shrink-0">
                <Icon size={15} className="text-brand" />
              </div>
              <span className="flex-1 text-[14px] font-medium text-gray-800 text-left">{label}</span>
              <ChevronRight size={15} className="text-gray-300" />
            </button>
          ))}
        </div>
        )}

        {/* Explorar Turiva (mapa) — atalho SÓ do admin (o menu comum fica oculto
            pro admin, então entra aqui como item próprio). */}
        {isAdmin && (
          <button
            onClick={() => navigate('/explorar')}
            className="w-full bg-white rounded-2xl shadow-sm overflow-hidden flex items-center gap-3 px-5 py-3.5 active:bg-gray-50 transition-colors"
          >
            <div className="w-8 h-8 rounded-lg bg-orange-50 flex items-center justify-center shrink-0">
              <Map size={15} className="text-brand" />
            </div>
            <span className="flex-1 text-[14px] font-medium text-gray-800 text-left">Explorar o mapa (beta)</span>
            <ChevronRight size={15} className="text-gray-300" />
          </button>
        )}

        {/* Logout */}
        {token && (
          <button
            onClick={handleLogout}
            className="w-full bg-white rounded-2xl p-4 shadow-sm flex items-center justify-center gap-2 text-red-500 font-semibold text-[14px] active:bg-red-50 transition-colors"
          >
            <LogOut size={16} /> {t('profile.logout')}
          </button>
        )}

        {/* Um tom mais escuro que antes: são links sobre o fundo de areia, e no
            cinza anterior ficavam quase apagados. */}
        <p className="text-center text-[11px] text-gray-500 pb-1">
          <Link to="/termos" className="hover:text-brand">Termos de Uso</Link>
          {' · '}
          <Link to="/privacidade" className="hover:text-brand">Privacidade</Link>
        </p>
        <p className="text-center text-[11px] text-gray-400 pb-2">{versionLabel()}</p>
      </main>
    </div>

    {/* Feed do perfil (abre ao tocar numa publicação da grade). */}
    {postoAberto && (
      <ProfilePostsFeed
        posts={(meusPosts || []).filter((p) => p.image_url || p.video_url)}
        startId={postoAberto}
        onClose={() => setPostoAberto(null)}
        user={user}
        title={isAdmin ? 'Turiva' : user.full_name}
      />
    )}

    <div className="hidden lg:block">
      <ProfileDesktop />
    </div>
    </>
  )
}
