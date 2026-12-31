import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AtSign, BadgeCheck, Cake, Camera, Check, ChevronRight, CreditCard, FileText, KeyRound, Loader2, Lock, LogOut, Mail, MapPin, MessageCircle, QrCode, Store, Wallet } from 'lucide-react'
import { api } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import { PageSpinner } from '../components/ui/Spinner'
import VerifiedBadge, { seloDe } from '../../../turista/src/components/VerifiedBadge.jsx'
import RegioesAtendimento from '../components/RegioesAtendimento'
import CadastroPagarme from '../components/perfil/CadastroPagarme'
import EditarDado, { EditarPix, TrocarSenha } from '../components/perfil/EditarDado'
import MercadoPago, { useMercadoPago } from '../components/perfil/MercadoPago'
import { Modal } from '../components/pdv/comum'
import { useMensalidade } from '../components/Mensalidade'
import { dataBR as diaBR, temPlanos } from '../lib/mensalidade'
import { documento, resumoRegioes, rotuloPix, verPix } from '../lib/perfil'
import { dataBR, telefoneBR } from '../lib/textos'

// Pausa temporária no perfil; não altera o gateway nem recebimentos existentes.
const PAGARME_PROFILE_ENABLED = false

const lerFoto = (arquivo) => new Promise((ok, erro) => { const l = new FileReader(); l.onload = () => ok(l.result); l.onerror = () => erro(new Error('Não foi possível ler a foto.')); l.readAsDataURL(arquivo) })

function Grupo({ titulo, children }) {
  return <section aria-label={titulo}><h2 className="mb-2 px-1 text-[15px] font-bold text-gray-900">{titulo}</h2>
    <div className="divide-y divide-gray-100 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-gray-100">{children}</div></section>
}
// Linha do perfil: já mostra o dado; tocar abre só ele. Sem `onClick`, é só leitura.
function Linha({ icone: Ic, rot, val, vazio = 'Não informado', falta, trava, vermelho, onClick }) {
  const dentro = <>
    <span className={'grid h-10 w-10 shrink-0 place-items-center rounded-xl ' + (vermelho ? 'bg-red-50 text-red-600' : 'bg-gray-100 text-gray-700')}><Ic size={18} aria-hidden="true"/></span>
    <span className="min-w-0 flex-1">{val === undefined ? <span className={'block text-[15px] font-semibold ' + (vermelho ? 'text-red-600' : 'text-gray-900')}>{rot}</span> : <>
      <span className="block text-[13px] leading-tight text-gray-500">{rot}</span><span className={'mt-0.5 block truncate text-[15px] font-semibold ' + (val ? 'text-gray-900' : 'text-gray-400')}>{val || vazio}</span></>}</span>
    {falta && <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-[12px] font-bold text-amber-900">{falta}</span>}
    {trava ? <Lock size={16} className="shrink-0 text-gray-300" aria-label="Só a Turiva altera"/> : !vermelho && <ChevronRight size={18} className="shrink-0 text-gray-300" aria-hidden="true"/>}
  </>
  const classe = 'flex min-h-[64px] w-full items-center gap-3 px-4 py-2.5 text-left'
  return onClick ? <button type="button" onClick={onClick} className={classe + ' active:bg-gray-50 lg:hover:bg-gray-50'}>{dentro}</button> : <div className={classe}>{dentro}</div>
}
const Quadro = ({ to, icone: Ic, rot, val, sub, ponto }) => <Link to={to} className="min-w-0 rounded-2xl bg-white/[0.07] p-3.5 active:bg-white/15">
  <span className="flex items-center gap-1.5 text-[12px] text-white/60"><Ic size={14} aria-hidden="true"/>{rot}</span>
  <span className="mt-1 flex items-center gap-1.5 text-[16px] font-bold leading-tight">{ponto && <span className={'h-2 w-2 shrink-0 rounded-full ' + ponto} aria-hidden="true"/>}<span className="truncate">{val}</span></span>
  {sub && <span className="mt-0.5 block truncate text-[12px] text-white/60">{sub}</span>}
</Link>

export default function Perfil() {
  const { user, logout } = useAuth(), qc = useQueryClient(), arquivo = useRef(null)
  const [aberto, setAberto] = useState(null), [aviso, setAviso] = useState(null), [erroFoto, setErroFoto] = useState(null), [previa, setPrevia] = useState(null)
  const regioesSujas = useRef(false)
  const { data: perfil, isLoading, isError, refetch } = useQuery({ queryKey: ['operator-profile'], queryFn: () => api.getProfile() })

  const agencia = user?.user_type === 'operator' && user?.operator_segment !== 'parking', admin = perfil?.user_type === 'admin'
  const proprio = !!perfil && !perfil.company_id
  const mp = useMercadoPago(proprio), mensalidade = useMensalidade().data
  const loja = useQuery({ queryKey: ['minha-loja'], queryFn: () => api.getStore(), enabled: agencia }).data
  const regioes = useQuery({ queryKey: ['minhas-regioes'], queryFn: () => api.getMyRegions(), enabled: agencia })
  const pagarme = useQuery({ queryKey: ['pagarme-recipient-status'], queryFn: () => api.getRecipientStatus(), enabled: PAGARME_PROFILE_ENABLED }).data

  useEffect(() => { if (!aviso) return; const t = setTimeout(() => setAviso(null), 3500); return () => clearTimeout(t) }, [aviso])
  // Volta do Mercado Pago (?mp=connected | ?mp=erro): avisa e limpa o endereço.
  useEffect(() => {
    const url = new URL(window.location.href), volta = url.searchParams.get('mp'); if (!volta) return
    setAviso(volta === 'connected' ? { texto: 'Mercado Pago conectado' } : { texto: url.searchParams.get('motivo') === 'pix_aberto' ? 'Um cliente está com o Pix aberto na conta atual. Troque a conta daqui a pouco.' : 'Não foi possível conectar o Mercado Pago. Tente de novo.', erro: true })
    qc.invalidateQueries({ queryKey: ['mp-status'] })
    url.searchParams.delete('mp'); url.searchParams.delete('motivo'); window.history.replaceState({}, '', url.toString())
  }, [qc])

  const chaveFoto = ['profile-avatar', user?.id]
  const salvo = (novo, texto) => {
    const { recipient_kyc: _kyc, ...dados } = novo || {}
    qc.setQueryData(['operator-profile'], (antes) => ({ ...antes, ...dados }))
    for (const queryKey of [['operator-profile'], chaveFoto, ['minha-loja']]) qc.invalidateQueries({ queryKey })
    setAberto(null); setAviso({ texto })
  }
  const foto = useMutation({
    mutationFn: async (f) => {
      if (!/^image\/(jpeg|png|webp)$/.test(f.type)) throw new Error('Use uma foto JPG, PNG ou WebP.')
      if (f.size > 2 * 1024 * 1024) throw new Error('A foto precisa ter até 2 MB.')
      const dados = await lerFoto(f); setPrevia(dados); return api.uploadPhoto(dados)
    },
    onMutate: () => setErroFoto(null), onError: (e) => { setPrevia(null); setErroFoto(e.message || 'Não foi possível enviar a foto.') },
    onSuccess: (r) => {
      if (r?.url) { setPrevia(r.url); qc.setQueryData(chaveFoto, (a) => (a?.user ? { ...a, user: { ...a.user, profile_photo_url: r.url } } : a ? { ...a, profile_photo_url: r.url } : a)) }
      for (const queryKey of [chaveFoto, ['operator-profile'], ['minha-loja']]) qc.invalidateQueries({ queryKey }); setAviso({ texto: 'Foto atualizada' })
    },
  })

  if (isLoading) return <PageSpinner/>
  if (isError || !perfil) return <div className="py-16 text-center"><p className="font-semibold text-gray-900">Não foi possível carregar o seu perfil.</p><button type="button" onClick={() => refetch()} className="mt-4 h-11 rounded-xl bg-gray-900 px-5 font-bold text-white">Tentar de novo</button></div>

  const imagem = previa || perfil.profile_photo_url, doc = documento(perfil)
  const plano = agencia && mensalidade?.controlada && temPlanos(mensalidade) ? mensalidade : null
  const temLoja = agencia && loja?.available, conectado = !!mp.data?.connected
  const nomeDe = agencia ? 'Nome da agência' : user?.operator_segment === 'parking' ? 'Nome do estacionamento' : 'Nome'
  const abre = (campo, rotulo, dado, dica) => () => setAberto({ campo, rotulo, aviso: dado, dica })
  const semChave = proprio && !admin && !perfil.pix_key && mp.isSuccess && !conectado
  const fecharRegioes = () => { if (!regioesSujas.current || window.confirm('Sair sem salvar a seleção de regiões?')) { regioesSujas.current = false; setAberto(null) } }

  return <div className="mx-auto max-w-xl space-y-6 lg:grid lg:max-w-none lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-start lg:gap-6 lg:space-y-0">
    <div className="space-y-6">
      <section className="rounded-3xl bg-[#121214] p-4 text-white" aria-label="Sua conta">
        <div className="flex items-center gap-4 p-1">
          <button type="button" onClick={() => arquivo.current?.click()} disabled={foto.isPending} aria-label={imagem ? 'Trocar foto' : 'Colocar foto'} className="relative h-[76px] w-[76px] shrink-0">
            <span className={'grid h-full w-full place-items-center overflow-hidden rounded-2xl ' + (imagem ? (admin ? 'bg-white' : 'bg-transparent') : admin ? 'bg-black ring-1 ring-white/20' : 'bg-white/10')}>
              {imagem ? <img src={imagem} alt="" className="h-full w-full object-contain"/> : <span className={'text-[30px] font-bold ' + (admin ? 'font-giro' : '')}>{admin ? 'T' : (perfil.full_name || 'A').trim()[0].toUpperCase()}</span>}</span>
            <span className="absolute -bottom-1.5 -right-1.5 grid h-8 w-8 place-items-center rounded-full bg-brand ring-[3px] ring-[#121214]">{foto.isPending ? <Loader2 size={15} className="animate-spin" aria-hidden="true"/> : <Camera size={15} aria-hidden="true"/>}</span>
          </button>
          <input ref={arquivo} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-label="Foto do perfil" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) foto.mutate(f) }}/>
          <div className="min-w-0 flex-1">
            <p className="text-[19px] font-bold leading-tight"><span className="line-clamp-2 break-words">{perfil.full_name}</span></p>
            <p className="mt-1 flex items-center gap-1.5 text-[14px] text-white/60"><span className="truncate">{perfil.username ? '@' + perfil.username : perfil.email}</span><VerifiedBadge tipo={seloDe(perfil.user_type)} size={16}/></p>
            {admin && <p className="mt-0.5 text-[13px] font-semibold text-amber-300">Administrador</p>}
          </div>
        </div>
        {erroFoto && <p role="alert" className="mt-3 rounded-xl bg-red-500/15 p-3 text-[14px] font-semibold text-red-300">{erroFoto}</p>}
        {(plano || temLoja) && <div className={'mt-4 grid gap-2 ' + (plano && temLoja ? 'grid-cols-2' : '')}>
          {plano && <Quadro to="/plano" icone={BadgeCheck} rot="Meu plano" val={plano.pacote_nome || (plano.plano === 'teste' ? 'Teste grátis' : plano.plano === 'cortesia' ? 'Acesso liberado' : 'Ainda sem plano')} sub={plano.vence_em ? `Até ${diaBR(plano.vence_em)}` : null}/>}
          {temLoja && <Quadro to="/loja" icone={Store} rot="Minha loja" val={loja.store?.active ? 'No ar' : 'Desligada'} ponto={loja.store?.active ? 'bg-emerald-400' : 'bg-white/30'} sub={loja.slug ? `/loja/${loja.slug}` : null}/>}
        </div>}
      </section>

      {semChave && <section className="flex items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4" aria-label="Falta a chave Pix">
        <p className="min-w-0 flex-1 text-[14px] leading-snug text-amber-950"><strong className="block text-[15px]">Falta a sua chave Pix</strong>Sem ela, a Turiva não consegue enviar os seus repasses.</p>
        <button type="button" onClick={() => setAberto('pix')} className="h-11 shrink-0 rounded-xl bg-gray-900 px-4 text-[14px] font-bold text-white">Cadastrar</button></section>}

      <Grupo titulo="Recebimento">
        {/* Vinculado a uma empresa, quem recebe é ela: sem Pix nem conta própria aqui. */}
        {profileDaEmpresa(perfil) || <>
          <Linha icone={QrCode} rot={perfil.pix_key ? `Chave Pix · ${rotuloPix(perfil.pix_key_type)}` : 'Chave Pix'} val={verPix(perfil.pix_key_type, perfil.pix_key)} vazio="Não informada" onClick={() => setAberto('pix')}/>
          <Linha icone={Wallet} rot="Mercado Pago" val={mp.isLoading ? 'Consultando…' : mp.isError ? 'Não foi possível consultar' : conectado ? (mp.data?.valida === false ? 'Conecte a conta de novo' : 'Conta conectada') : mp.data?.configured === false ? 'Ainda não liberado' : 'Não conectado'} onClick={() => setAberto('mp')}/>
          {PAGARME_PROFILE_ENABLED && pagarme?.configured && <Linha icone={CreditCard} rot="Cartão (Pagar.me)" val={pagarme.registered ? 'Cadastro enviado' : 'Não cadastrado'} onClick={() => setAberto('pagarme')}/>}</>}
      </Grupo>
    </div>

    <div className="space-y-6">
      <Grupo titulo={agencia ? 'Dados da agência' : 'Seus dados'}>
        <Linha icone={Store} rot={nomeDe} val={perfil.full_name} onClick={abre('full_name', nomeDe, 'Nome atualizado', 'É o nome que os clientes veem nas reservas e nas mensagens.')}/>
        <Linha icone={AtSign} rot="Nome de usuário" val={perfil.username ? '@' + perfil.username : ''} onClick={abre('username', 'Nome de usuário', 'Nome de usuário atualizado')}/>
        <Linha icone={MessageCircle} rot="WhatsApp" val={telefoneBR(perfil.phone)} vazio="Falta" falta={perfil.phone ? null : 'Cadastrar'} onClick={abre('phone', 'WhatsApp', 'WhatsApp atualizado', 'É neste número que chegam os pedidos novos e o código para entrar.' + (temLoja ? ' O WhatsApp que o cliente vê na loja fica em Minha loja.' : ''))}/>
        <Linha icone={Mail} rot="E-mail" val={perfil.email} onClick={abre('email', 'E-mail', 'E-mail atualizado')}/>
        <Linha icone={Cake} rot="Data de nascimento" val={dataBR(perfil.birth_date)} vazio="Não informada" onClick={abre('birth_date', 'Data de nascimento', 'Data atualizada')}/>
        {doc && <Linha icone={FileText} rot={doc.login && !admin ? `${doc.rotulo} · é o seu login` : doc.rotulo} val={doc.valor} trava/>}
      </Grupo>

      {agencia && <Grupo titulo="Atendimento">
        <Linha icone={MapPin} rot="Regiões de atendimento" val={regioes.isLoading ? 'Carregando…' : regioes.isError ? 'Não foi possível carregar' : resumoRegioes(regioes.data) || 'Nenhuma região'} falta={regioes.isSuccess && !resumoRegioes(regioes.data) ? 'Escolher' : null} onClick={() => setAberto('regioes')}/>
      </Grupo>}

      <Grupo titulo="Acesso">
        {!admin && perfil.phone && <Linha icone={KeyRound} rot="Trocar senha" onClick={() => setAberto('senha')}/>}
        <Linha icone={LogOut} rot="Sair" vermelho onClick={logout}/>
      </Grupo>
    </div>

    {aberto?.campo && <EditarDado item={aberto} perfil={perfil} temLoja={temLoja} onClose={() => setAberto(null)} onSalvo={salvo}/>}
    {aberto === 'pix' && <EditarPix perfil={perfil} onClose={() => setAberto(null)} onSalvo={salvo}/>}
    {aberto === 'mp' && <MercadoPago onClose={() => setAberto(null)} onDesconectado={() => { setAberto(null); setAviso({ texto: 'Mercado Pago desconectado' }) }}/>}
    {aberto === 'senha' && <TrocarSenha identificador={doc?.login || perfil.email} destino={telefoneBR(perfil.phone)} onClose={() => setAberto(null)}/>}
    {aberto === 'regioes' && <Modal titulo="Regiões de atendimento" largo onClose={fecharRegioes}><RegioesAtendimento onSujo={(v) => { regioesSujas.current = v }} onSalvo={() => { regioesSujas.current = false; setAberto(null); setAviso({ texto: 'Regiões atualizadas' }) }}/></Modal>}
    {aberto === 'pagarme' && <Modal titulo="Recebimento no cartão" largo onClose={() => setAberto(null)}><CadastroPagarme perfil={perfil}/></Modal>}

    {/* Fica à esquerda da bolinha do chat e some quando outra janela abre. */}
    {aviso && !aberto && <p role="status" className={'fixed bottom-[max(1.75rem,env(safe-area-inset-bottom))] left-4 right-24 z-40 mx-auto flex w-fit items-center gap-2 rounded-2xl px-4 py-3 text-[14px] font-semibold text-white shadow-lg ' + (aviso.erro ? 'bg-red-600' : 'bg-gray-900')}>{!aviso.erro && <Check size={17} className="shrink-0 text-emerald-400" aria-hidden="true"/>}{aviso.texto}</p>}
  </div>
}

const profileDaEmpresa = (profile) => profile?.company_id ? (
  <p className="p-4 text-[14px] leading-relaxed text-gray-700">{profile.receiving_company || 'A empresa vinculada'} administra os dados de recebimento.</p>
) : null
