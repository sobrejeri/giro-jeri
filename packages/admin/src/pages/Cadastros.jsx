import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Building2, Check, Copy, MessageCircle, Pencil, Send, X } from 'lucide-react'
import { api } from '../lib/api'
import Modal from '../components/ui/Modal'
import { Escolha, EscolhaPlano, nomeDoPlano } from '../components/Mensalidade'
import { EscolhaDosTipos } from '../components/ServicosLiberados'
import { diasGratis, emMeses, hojeFortaleza, somarDias } from '../../../api/src/lib/mensalidade.js'

// Cadastros de agências feitos pelo link. A conta do painel só nasce quando o
// admin aprova; pedir correção devolve o formulário preenchido para a agência.
const SITE = (import.meta.env.VITE_TURISTA_URL || 'https://turivabrasil.com').replace(/\/$/, '')
const LINK = SITE + '/operador/cadastro'
const ABAS = [['pendente', 'Aguardando'], ['correcao', 'Em correção'], ['aprovado', 'Aprovados'], ['recusado', 'Recusados']]
const VAZIO = { pendente: 'Nenhum cadastro aguardando.', correcao: 'Nenhum cadastro em correção.', aprovado: 'Nenhum cadastro aprovado ainda.', recusado: 'Nenhum cadastro recusado.' }
const doc = v => String(v || '').length === 11 ? v.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : String(v || '').replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')
const fone = v => { const d = String(v || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''); return /^\d{10,11}$/.test(d) ? `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}` : v }
const quando = iso => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(', ', ' às ')
const dataBR = iso => iso.split('-').reverse().join('/')
const borda = 'inline-flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-gray-700 px-2 text-sm font-bold text-gray-200 disabled:opacity-50'

function Copiar({ texto, rotulo = 'Copiar link', className = '' }) {
  const [ok, setOk] = useState(false)
  return <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(texto); setOk(true); setTimeout(() => setOk(false), 2000) } catch { window.prompt('Copie o link:', texto) } }} className={borda + ' ' + className}>{ok ? <Check size={16} className="text-emerald-400" aria-hidden="true"/> : <Copy size={16} aria-hidden="true"/>}{ok ? 'Copiado' : rotulo}</button>
}
// Garantia: o admin manda o mesmo link do próprio WhatsApp, com o texto pronto.
const PeloMeuWhatsApp = ({ c, link }) => <a href={`https://wa.me/${c.phone_e164.replace(/\D/g, '')}?text=${encodeURIComponent(`Olá! O cadastro da ${c.agencia} na Turiva foi aprovado. 🎉\n\nCrie a sua senha por este link:\n${link}`)}`}
  target="_blank" rel="noreferrer" className={borda + ' w-full'}><MessageCircle size={16} aria-hidden="true"/>Enviar pelo meu WhatsApp</a>
const Linha = ({ nome, children }) => children ? <div className="flex gap-3 py-1.5"><dt className="w-24 shrink-0 text-gray-400">{nome}</dt><dd className="min-w-0 flex-1 break-words text-gray-200">{children}</dd></div> : null
const Avisos = ({ lista }) => lista?.length ? <ul className="space-y-1 rounded-xl bg-amber-900/30 p-3 text-sm text-amber-200">{lista.map(a => <li key={a}>{a}</li>)}</ul> : null

function Aprovar({ c, onClose, aoMudar, escolheServicos }) {
  const [bloqueados, setBloqueados] = useState([])
  const mens = useQuery({ queryKey: ['mensalidades'], queryFn: () => api.getMensalidades() })
  const planos = !!mens.data?.planos_prontos, temMensalidade = mens.data?.available
  const [como, setComo] = useState('teste')
  // A página de cadastro anuncia dias grátis do Completo: é o que já vem marcado.
  const oferta = mens.data?.anual ? diasGratis(mens.data.ajustes) : 0
  const [diasEscolhidos, setDias] = useState(null), dias = diasEscolhidos ?? String(oferta || 15)
  const [pacoteEscolhido, setPacote] = useState(null), pacote = pacoteEscolhido ?? (oferta ? 'completo' : c.pacote || 'completo')
  const opcoes = [...new Set([7, 15, 30, 60, ...(oferta ? [oferta] : [])])].sort((a, b) => a - b).map(d => [String(d), `${d} dias`])
  const n = Number(dias), valido = como === 'depois' || !temMensalidade || (n >= 1 && n <= 366)
  const acao = useMutation({ mutationFn: () => api.aprovarCadastro(c.id, { teste: como === 'teste' && temMensalidade ? { dias: n, pacote: planos ? pacote : null } : null, ...(bloqueados.length ? { bloqueados } : {}) }), onSuccess: aoMudar })
  if (acao.data) return <Modal open onClose={onClose} title="Agência aprovada"><div className="space-y-4">
    <p className="text-[15px] text-gray-200">A conta da <strong className="text-white">{c.agencia}</strong> está pronta.{!acao.data.avisos.some(a => /WhatsApp não saiu/.test(a)) && ` Enviamos o link para criar a senha no WhatsApp ${fone(c.phone_e164)}.`}</p>
    <Avisos lista={acao.data.avisos}/>
    <p className="text-sm text-gray-400">O link de acesso é só dela, vale 7 dias e funciona uma vez. Se ela disser que não chegou, envie você.</p>
    <PeloMeuWhatsApp c={c} link={acao.data.link}/>
    <div className="grid grid-cols-2 gap-2"><Copiar texto={acao.data.link} rotulo="Copiar acesso"/><button type="button" onClick={onClose} className="h-11 rounded-xl bg-emerald-600 font-bold text-white">Concluir</button></div></div></Modal>
  return <Modal open onClose={onClose} title={'Aprovar ' + c.agencia}><form className="space-y-5" onSubmit={e => { e.preventDefault(); acao.mutate() }}>
    <p className="text-[15px] leading-relaxed text-gray-300">A agência passa a entrar no painel e a receber os pedidos de <strong className="text-white">{c.regioes.join(', ') || 'suas cidades'}</strong>, inclusive os do site oficial.</p>
    {escolheServicos && <div><p className="mb-1.5 text-sm font-semibold text-gray-300">Serviços que ela pode fazer</p><EscolhaDosTipos valor={bloqueados} onMudar={setBloqueados}/>
      <p className="mt-1.5 text-xs text-gray-400">Toque para bloquear o que ela não faz. Dá para mudar depois, em Mensalidade, taxas e lojas.</p></div>}
    {mens.isLoading ? <p className="text-sm text-gray-500">Carregando planos…</p> : temMensalidade && <>
      <Escolha rotulo="Mensalidade" itens={[['teste', 'Teste grátis'], ['depois', 'Sem cobrança agora']]} valor={como} onChange={setComo}/>
      {como === 'teste' ? <><Escolha rotulo="Duração do teste" itens={opcoes} valor={dias} onChange={setDias}/>
        {planos && <EscolhaPlano valor={pacote} onChange={setPacote} ajustes={mens.data?.ajustes}/>}
        {c.pacote && planos && <p className="text-sm text-gray-400">{oferta ? 'Depois do período grátis, a agência se interessou' : 'A agência se interessou'} pelo {nomeDoPlano(c)}.</p>}
        <p className="rounded-xl bg-gray-900 p-3 text-sm text-gray-300">Teste até <strong className="text-white">{dataBR(somarDias(hojeFortaleza(), n || 0))}</strong>. Depois disso, sem pagamento, ela só conclui o que já estiver em aberto.</p></>
        : <p className="text-sm text-gray-400">O painel fica liberado sem prazo. Você inicia a cobrança quando quiser, em Mensalidade, taxas e lojas.</p>}
      {oferta > 0 && !(como === 'teste' && n >= oferta && pacote === 'completo') && <p className="rounded-xl bg-amber-900/30 p-3 text-sm text-amber-200">A página de cadastro prometeu {emMeses(oferta)} grátis no Completo.</p>}</>}
    {acao.isError && <p role="alert" className="text-sm font-semibold text-red-400">{acao.error.message}</p>}
    <button type="submit" disabled={acao.isPending || mens.isLoading || !valido} className="h-12 w-full rounded-xl bg-emerald-600 font-bold text-white disabled:opacity-50">{acao.isPending ? 'Criando a conta…' : 'Aprovar e enviar acesso'}</button></form></Modal>
}

function Devolver({ c, tipo, onClose, aoMudar }) {
  const corrigir = tipo === 'correcao', [motivo, setMotivo] = useState('')
  const acao = useMutation({ mutationFn: () => api.devolverCadastro(c.id, tipo === 'correcao' ? 'correcao' : 'recusar', motivo.trim()), onSuccess: r => { aoMudar(); if (!r.avisos.length) onClose() } })
  return <Modal open onClose={onClose} title={corrigir ? 'Pedir correção' : 'Recusar cadastro'}><form className="space-y-4" onSubmit={e => { e.preventDefault(); acao.mutate() }}>
    <p className="text-[15px] text-gray-300">{corrigir ? 'A agência recebe sua mensagem no WhatsApp e reabre o cadastro já preenchido.' : `A ${c.agencia} recebe a resposta no WhatsApp e não consegue reenviar. Você ainda pode mudar de ideia depois.`}</p>
    <label className="block text-sm font-semibold text-gray-300">{corrigir ? 'O que precisa corrigir' : 'Motivo (opcional, a agência vai ver)'}
      <textarea autoFocus rows={4} maxLength={500} value={motivo} onChange={e => setMotivo(e.target.value)} placeholder={corrigir ? 'Ex.: envie o CNPJ da agência no lugar do CPF' : ''} className="mt-1.5 block w-full rounded-xl border border-gray-700 bg-gray-900 px-3 py-2.5 text-[16px] text-gray-100"/></label>
    {acao.isError && <p role="alert" className="text-sm font-semibold text-red-400">{acao.error.message}</p>}<Avisos lista={acao.data?.avisos}/>
    {acao.data ? <button type="button" onClick={onClose} className="h-12 w-full rounded-xl bg-gray-700 font-bold text-white">Fechar</button>
      : <button type="submit" disabled={acao.isPending || (corrigir && motivo.trim().length < 5)} className={'h-12 w-full rounded-xl font-bold text-white disabled:opacity-50 ' + (corrigir ? 'bg-brand' : 'bg-red-600')}>{acao.isPending ? 'Enviando…' : corrigir ? 'Enviar para a agência' : 'Recusar cadastro'}</button>}</form></Modal>
}

function Reenviar({ c }) {
  const acao = useMutation({ mutationFn: () => api.linkCadastro(c.id) })
  if (acao.data) return <div className="mt-3 space-y-2"><p role="status" className="text-sm font-semibold text-emerald-400">{acao.data.avisos.length ? acao.data.avisos[0] : 'Link novo enviado no WhatsApp.'}</p><PeloMeuWhatsApp c={c} link={acao.data.link}/><Copiar texto={acao.data.link} rotulo="Copiar acesso" className="w-full"/></div>
  return <><button type="button" disabled={acao.isPending} onClick={() => acao.mutate()} className={borda + ' mt-3 w-full'}><Send size={16} aria-hidden="true"/>{acao.isPending ? 'Enviando…' : 'Enviar link de senha de novo'}</button>{acao.isError && <p role="alert" className="mt-2 text-sm font-semibold text-red-400">{acao.error.message}</p>}</>
}

export default function Cadastros() {
  const qc = useQueryClient()
  const [aba, setAba] = useState('pendente')
  const [janela, setJanela] = useState(null)
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['cadastros', aba], queryFn: () => api.getCadastros(aba), refetchInterval: 60_000 })
  const aoMudar = () => { for (const k of ['cadastros', 'mensalidades', 'agency-stores', 'admin-users']) qc.invalidateQueries({ queryKey: [k] }) }
  const abrir = useMutation({ mutationFn: v => api.abrirCadastros(v), onSuccess: () => qc.invalidateQueries({ queryKey: ['cadastros'] }) })
  const mens = useQuery({ queryKey: ['mensalidades'], queryFn: api.getMensalidades })
  const semPreco = mens.data?.planos_prontos && !(mens.data.ajustes?.valor_essencial && mens.data.ajustes?.valor_completo)
  const aberto = data?.aberto !== false
  const convite = `Olá! Para a sua agência entrar na Turiva, faça o cadastro por aqui: ${LINK}`

  return <div className="mx-auto max-w-5xl">
    <h1 className="text-xl font-bold text-gray-100">Cadastros de agências</h1>
    <p className="text-sm text-gray-500">A agência confirma o WhatsApp, preenche os dados e espera a sua análise. A conta só é criada quando você aprova.</p>
    {data?.available === false ? <p className="mt-4 rounded-xl bg-amber-900/30 p-3 text-sm text-amber-200">O cadastro por link ainda não foi liberado no banco. Falta rodar o comando no Supabase.</p> : <>
      <section aria-label="Link de cadastro" className="mt-4 rounded-2xl border border-gray-800 bg-gray-900 p-4">
        <div className="flex items-start gap-3"><div className="min-w-0 flex-1"><h2 className="font-bold text-gray-100">Link para enviar às agências</h2><p className="mt-0.5 break-all text-sm text-gray-400">{LINK.replace(/^https?:\/\//, '')}</p></div>
          <button type="button" role="switch" aria-checked={aberto} aria-label="Receber cadastros" disabled={abrir.isPending || !data} onClick={() => abrir.mutate(!aberto)} className="flex shrink-0 flex-col items-center gap-1 disabled:opacity-50">
            <span aria-hidden="true" className={'relative h-7 w-12 rounded-full transition-colors ' + (aberto ? 'bg-emerald-600' : 'bg-gray-700')}><span className={'absolute left-0 top-1 h-5 w-5 rounded-full bg-white transition-transform ' + (aberto ? 'translate-x-6' : 'translate-x-1')}/></span><span className="text-xs text-gray-400">{aberto ? 'Aberto' : 'Fechado'}</span></button></div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:flex"><Copiar texto={LINK}/><a href={'https://wa.me/?text=' + encodeURIComponent(convite)} target="_blank" rel="noreferrer" className={borda}><MessageCircle size={16} aria-hidden="true"/>Convidar</a></div>
        {!aberto && <p className="mt-3 text-sm text-amber-300">Fechado: ninguém novo consegue se cadastrar. Quem já enviou continua acompanhando.</p>}
        {semPreco && <p className="mt-3 rounded-xl bg-amber-900/30 p-3 text-sm text-amber-200">Falta o preço dos planos: a página de cadastro mostra a comparação sem valores. <Link to="/lojas" className="font-bold underline">Preencher em Pix e valor</Link></p>}
        {abrir.isError && <p role="alert" className="mt-3 text-sm font-semibold text-red-400">{abrir.error.message}</p>}
      </section>
      <div role="group" aria-label="Situação" className="-mx-4 mt-5 flex gap-2 overflow-x-auto px-4 scrollbar-hide">{ABAS.map(([k, r]) => <button key={k} type="button" aria-pressed={aba === k} onClick={() => setAba(k)}
        className={'h-10 shrink-0 rounded-full px-4 text-sm font-bold ' + (aba === k ? 'bg-gray-100 text-gray-900' : 'bg-gray-800 text-gray-300')}>{r}{data?.total?.[k] ? ' ' + data.total[k] : ''}</button>)}</div>
      {isLoading ? <p className="mt-6 text-sm text-gray-500">Carregando…</p>
        : isError ? <div className="mt-6 text-sm text-gray-400">Não foi possível carregar os cadastros. <button type="button" onClick={() => refetch()} className="font-bold text-brand">Tentar de novo</button></div>
        : !data.itens.length ? <div className="mt-12 text-center text-gray-500"><Building2 className="mx-auto mb-2 text-gray-600" size={36} aria-hidden="true"/>{VAZIO[aba]}</div>
        : <ul className="mt-4 grid items-start gap-3 lg:grid-cols-2">{data.itens.map(c => <li key={c.id} className="min-w-0 rounded-2xl border border-gray-800 bg-gray-900 p-4">
          <div className="flex items-start gap-3"><div className="min-w-0 flex-1"><h3 className="break-words text-[17px] font-bold text-gray-100">{c.agencia}</h3><p className="text-sm text-gray-500">Enviado em {quando(c.enviado_em)}</p></div>
            {c.status === 'aprovado' && <span className={'shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ' + (c.conta === 'ativa' ? 'bg-emerald-900/50 text-emerald-300' : 'bg-amber-900/40 text-amber-200')}>{{ ativa: 'Já tem acesso', sem_senha: 'Falta criar a senha', apagada: 'Conta removida' }[c.conta]}</span>}</div>
          <dl className="mt-3 border-t border-gray-800 pt-2 text-[15px]">
            <Linha nome={c.document_type === 'cpf' ? 'CPF' : 'CNPJ'}>{doc(c.document_number)}</Linha><Linha nome="Responsável">{c.responsavel}</Linha>
            <Linha nome="WhatsApp"><a href={'https://wa.me/' + c.phone_e164.replace(/\D/g, '')} target="_blank" rel="noreferrer" className="font-semibold text-emerald-400"><span className="whitespace-nowrap">{fone(c.phone_e164)}</span></a> <span className="inline-flex items-center gap-1 whitespace-nowrap text-sm text-gray-400"><Check size={14} aria-hidden="true"/>confirmado</span></Linha>
            <Linha nome="E-mail">{c.email}</Linha><Linha nome="@ da loja">@{c.username}</Linha><Linha nome="Atende">{c.regioes.join(', ')}</Linha><Linha nome="Plano">{nomeDoPlano(c)}</Linha><Linha nome="Trabalha como">{{ driver: 'Cooperativa de motoristas', guide: 'Cooperativa de guias', outro: 'Cooperativa, outra categoria' }[c.cooperativa]}</Linha><Linha nome="Cadastur">{c.cadastur}</Linha>
            <Linha nome="Instagram">{c.instagram && <a href={'https://instagram.com/' + c.instagram} target="_blank" rel="noreferrer" className="font-semibold text-gray-100 underline">@{c.instagram}</a>}</Linha><Linha nome="Mensagem">{c.mensagem}</Linha></dl>
          {c.motivo && ['correcao', 'recusado'].includes(c.status) && <p className="mt-2 whitespace-pre-line rounded-xl bg-gray-800 p-3 text-sm text-gray-300"><strong className="block text-gray-100">{c.status === 'correcao' ? 'Você pediu' : 'Motivo'}</strong>{c.motivo}</p>}
          {c.status === 'aprovado' ? c.conta === 'sem_senha' && <Reenviar c={c}/> : <div className="mt-3 border-t border-gray-800 pt-3">
            {c.numero_em_uso && <p className="mb-3 rounded-xl bg-amber-900/30 p-3 text-sm text-amber-200">Este WhatsApp já é da conta {c.numero_em_uso.tipo === 'cliente' ? 'de cliente' : 'do painel'} <strong>{c.numero_em_uso.nome}</strong>. Recuse e peça um cadastro com o WhatsApp da agência.</p>}
            <button type="button" disabled={!!c.numero_em_uso} onClick={() => setJanela({ c, tipo: 'aprovar' })} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 font-bold text-white disabled:opacity-40"><Check size={18} aria-hidden="true"/>Aprovar</button>
            <div className={'mt-2 grid gap-2 ' + (c.status === 'pendente' ? 'grid-cols-2' : '')}>{c.status !== 'correcao' && <button type="button" onClick={() => setJanela({ c, tipo: 'correcao' })} className={borda}><Pencil size={15} aria-hidden="true"/>Pedir correção</button>}
              {c.status !== 'recusado' && <button type="button" onClick={() => setJanela({ c, tipo: 'recusado' })} className={borda}><X size={16} aria-hidden="true"/>Recusar</button>}</div></div>}
        </li>)}</ul>}
    </>}
    {janela?.tipo === 'aprovar' && <Aprovar c={janela.c} escolheServicos={!!data?.escolhe_servicos} onClose={() => setJanela(null)} aoMudar={aoMudar}/>}
    {janela && janela.tipo !== 'aprovar' && <Devolver c={janela.c} tipo={janela.tipo} onClose={() => setJanela(null)} aoMudar={aoMudar}/>}
  </div>
}
