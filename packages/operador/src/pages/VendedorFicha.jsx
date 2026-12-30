import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Ban, Car, ChevronRight, Loader2, MessageCircle, Pencil, Play, Send, Trash2, UserX } from 'lucide-react'
import { api } from '../lib/api'
import { brl, campo, dinheiroDe, mascaraDinheiro, Modal, paraNumero, ReciboModal, ROTULO_FORMA, zapDe } from '../components/pdv/comum'
import Turno from '../components/pdv/Turno'
import FiltroPeriodo, { usePeriodo } from '../components/FiltroPeriodo'
import FormVendedor, { AcessoEnviado } from '../components/vendedores/FormVendedor'
import { CaixaDeHoje, CartaoVendas, ComoPagaram, ListaVendas, VendasPorDia } from '../components/vendedores/ResumoVendas'
import { Avatar, Cartao, Linha, Selo } from '../components/vendedores/pecas'
import { ListaCidades } from '../components/vendedores/Cidades'
import { nomesDaEquipe } from '../lib/cooperativa'
import { categoriaDe } from '../../../api/src/lib/filaCooperativa.js'
import { useAuth } from '../contexts/AuthContext'
import { mostraCidades, avisoDeAcesso, dataCurta, hojeCaixa, pct, primeiroNome, servicos } from '../lib/vendedores'

// Ficha de um vendedor: desempenho no período, caixas, comissão e acesso.
export default function VendedorFicha() {
  const { id } = useParams(), f = usePeriodo(), nav = useNavigate(), qc = useQueryClient(), N = nomesDaEquipe(useAuth().user?.cooperativa)
  const [modal, setModal] = useState(null)
  const { data: r, isLoading, isError, error, refetch, isPlaceholderData } = useQuery({
    queryKey: ['vendedores', 'ficha', id, f.de, f.ate], queryFn: () => api.vendedor(id, { de: f.de, ate: f.ate }), enabled: !f.erro, placeholderData: keepPreviousData, refetchInterval: 60_000,
  })
  const voltar = '/vendedores' + f.busca, recarregar = () => { qc.invalidateQueries({ queryKey: ['vendedores'] }); qc.invalidateQueries({ queryKey: ['operator-bookings'] }) }
  if (!r) return <div className="py-6"><Voltar para={voltar} nome={N.menu}/>{isLoading ? <div className="grid place-items-center py-20"><Loader2 className="animate-spin text-gray-400" aria-label="Carregando"/></div>
    : isError && <div className="py-16 text-center"><p className="text-gray-700">{error.message}</p><button type="button" onClick={() => refetch()} className="mt-4 h-11 rounded-xl bg-gray-900 px-5 font-bold text-white">Tentar de novo</button></div>}</div>
  const v = r.vendedor, s = r.resumo, abertos = r.em_aberto + r.vendas_em_aberto.length, saldo = s.comissao_saldo || {}, fora = v.acesso === 'removido'
  const coop = r.cooperativa ? { papel: r.cooperativa, frota: r.frota || [], categorias: r.categorias || [] } : null, casa = coop ? 'cooperativa' : 'agência'
  return <div className={'pb-24 transition-opacity ' + (isPlaceholderData ? 'opacity-70' : '')}>
    <Voltar para={voltar} nome={N.menu}/>
    <header className="mt-2 flex items-center gap-3">
      <Avatar pessoa={v} tam="h-14 w-14 text-lg"/>
      <div className="min-w-0 flex-1"><h1 className="break-words text-xl font-bold leading-tight text-gray-900">{v.nome}</h1><p className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-gray-600"><Selo acesso={v.acesso}/>{coop ? categoriaDe(v, coop).nome : `Comissão de ${pct(v.comissao_pct)}`}</p></div>
      {!fora && zapDe(v.telefone) && <a href={zapDe(v.telefone)} target="_blank" rel="noreferrer" aria-label={`Conversar com ${primeiroNome(v.nome)} no WhatsApp`} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white text-[#1fa855] ring-1 ring-gray-200"><MessageCircle size={20}/></a>}
      {!fora && <button type="button" onClick={() => setModal({ editar: true })} aria-label={`Editar ${coop ? 'cadastro' : 'vendedor'}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white text-gray-700 ring-1 ring-gray-200"><Pencil size={18}/></button>}
    </header>
    {v.acesso !== 'ativo' && <p className="mt-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-950 ring-1 ring-amber-200">{({ desativado: `${primeiroNome(v.nome)} só consegue consultar e fechar o próprio caixa.`, bloqueado: `${primeiroNome(v.nome)} não consegue entrar.`, removido: `${primeiroNome(v.nome)} saiu da equipe. O histórico continua aqui.` })[v.acesso]} A agência é responsável por concluir os serviços pendentes.</p>}
    <div className="mt-4"><FiltroPeriodo periodo={f}/></div>
    <div className="mt-3 grid gap-3 lg:grid-cols-2 lg:items-start">
      <div className="space-y-3">
        <CartaoVendas r={s} periodo={f} hoje={hojeCaixa()} meta={v.meta_mensal} vendidoNoMes={r.vendido_no_mes}/>
        <CaixaDeHoje caixa={s.caixa_aberto} vazio={fora ? 'Sem acesso ao caixa.' : `${primeiroNome(v.nome)} não está com o caixa aberto agora.`}/>
        {coop && <Link to={`/financeiro?aba=repasses&pessoa=${v.id}`} className="flex min-h-14 items-center justify-between gap-3 rounded-2xl bg-white px-4 text-[15px] font-bold text-gray-900 shadow-sm ring-1 ring-gray-100">Repasses de {primeiroNome(v.nome)}<ChevronRight size={18} className="text-gray-400" aria-hidden="true"/></Link>}
        {coop && !fora && <NaFila v={v} frota={coop.frota} onAlterar={() => setModal({ editar: true })} onMudou={recarregar}/>}
        {!fora && mostraCidades(r.regioes, v) && <Cartao titulo="Cidades que atende" lado={<button type="button" onClick={() => setModal({ editar: true })} className="h-9 rounded-lg px-2 text-sm font-bold text-brand-600">Alterar</button>}>
          {!v.cidades ? <p className="py-1 text-sm text-gray-700">Todas as cidades da {casa}</p> : v.cidades.length ? <ListaCidades regioes={r.regioes.filter((x) => v.cidades.includes(x.id))}/>
            : <p className="py-1 text-sm font-semibold text-amber-700">A {casa} deixou de atender as cidades de {primeiroNome(v.nome)}. Escolha outras para os pedidos voltarem a chegar.</p>}
        </Cartao>}
        <Comissao coop={!!coop} v={v} saldo={saldo} prevista={s.comissao_prevista} pagamentos={r.pagamentos} onPagar={() => setModal({ pagar: true })} onMudou={recarregar}/>
        <ComoPagaram r={s}/>
      </div>
      <div className="space-y-3">
        {abertos > 0 && <Cartao titulo={v.acesso === 'ativo' ? `Pendentes com ${primeiroNome(v.nome)}` : `Pendentes para a ${casa} concluir`} lado={r.em_aberto > 0 && <Link to="/dashboard" className="text-sm font-bold text-brand-600">Ver em Operações</Link>}>
          {r.em_aberto > 0 && <Linha rot="Reservas em atendimento" val={servicos(r.em_aberto)}/>}
          {r.vendas_em_aberto.map((x) => <button key={x.id} type="button" onClick={() => setModal({ recibo: x.id })} className="flex w-full items-start justify-between gap-3 border-b border-gray-100 py-2.5 text-left text-sm last:border-0"><span className="min-w-0"><span className="line-clamp-1 font-semibold text-gray-900">{x.servico}</span><span className="block text-[13px] text-gray-500">{[x.data && dataCurta(x.data), x.cliente, x.a_receber && 'a receber'].filter(Boolean).join(' · ')}</span></span><span className="shrink-0 font-semibold tabular-nums">{brl(x.valor)}</span></button>)}
        </Cartao>}
        <ListaVendas vendas={r.vendas} total={r.vendas_total} onAbrir={(x) => setModal({ recibo: x })}/>
        <VendasPorDia dias={s.dias}/>
        <Cartao titulo="Caixas do período">
          {s.caixas.diferenca !== 0 && <p className={'pb-2 text-sm font-semibold ' + (s.caixas.diferenca < 0 ? 'text-red-600' : 'text-sky-700')}>{s.caixas.diferenca < 0 ? `Faltou ${brl(-s.caixas.diferenca)}` : `Sobrou ${brl(s.caixas.diferenca)}`} no total</p>}
          {r.caixas.length ? <ul className="-mx-4 divide-y divide-gray-100 border-t border-gray-100">{r.caixas.map((c) => <Turno key={c.id} c={c} onRecibo={(x) => setModal({ recibo: x })} onConferir={(x) => setModal({ conferir: x })}/>)}</ul> : <p className="py-1 text-sm text-gray-500">Nenhum caixa fechado neste período.</p>}
        </Cartao>
        {!fora && <Acesso v={v} onAcao={(acao) => setModal({ acao })} onLink={(d) => setModal({ link: d })}/>}
      </div>
    </div>
    {modal?.editar && <FormVendedor coop={coop} vendedor={v} regioes={r.regioes} onClose={() => setModal(null)}/>}
    {modal?.recibo && <ReciboModal consulta movimentoId={modal.recibo} onClose={() => setModal(null)}/>}
    {modal?.pagar && <PagarComissao v={v} saldo={saldo.saldo} onClose={() => setModal(null)} onFeito={recarregar}/>}
    {modal?.conferir && <Conferir c={modal.conferir} nome={v.nome} onClose={() => setModal(null)} onFeito={() => { recarregar(); qc.invalidateQueries({ queryKey: ['pdv'] }) }}/>}
    {modal?.link && <Modal titulo="Novo link de acesso" onClose={() => setModal(null)}><AcessoEnviado nome={v.nome} {...modal.link} onClose={() => setModal(null)}/></Modal>}
    {modal?.acao && <MudarAcesso casa={casa} v={v} acao={modal.acao} abertos={abertos} onClose={() => setModal(null)} onFeito={(saiu) => { recarregar(); qc.invalidateQueries({ queryKey: ['pdv'] }); if (saiu) nav(voltar, { replace: true }) }}/>}
  </div>
}
const Voltar = ({ para, nome }) => <Link to={para} replace className="-ml-2 inline-flex h-10 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-gray-600"><ArrowLeft size={18} aria-hidden="true"/>{nome}</Link>
const Erro = ({ m }) => (m.isError ? <p role="alert" className="mt-3 text-sm font-semibold text-red-600">{m.error.message}</p> : null)

// Cooperativa: as filas em que a pessoa está e se ela pode ser chamada agora.
function NaFila({ v, frota, onAlterar, onMudou }) {
  const qc = useQueryClient(), nome = primeiroNome(v.nome), livre = v.disponivel !== false
  const m = useMutation({ mutationFn: () => api.coopDisponivel(v.id, !livre), onSuccess: () => { onMudou(); qc.invalidateQueries({ queryKey: ['fila'] }) } })
  return <Cartao titulo="Na fila" lado={<button type="button" onClick={onAlterar} className="h-9 rounded-lg px-2 text-sm font-bold text-brand-600">Alterar</button>}>
    {v.veiculos?.length ? <ul className="divide-y divide-gray-100">{v.veiculos.map((x) => <li key={x.id} className="flex items-center gap-2.5 py-2.5 text-sm"><Car size={16} className="shrink-0 text-gray-400" aria-hidden="true"/><span className="min-w-0 flex-1 font-semibold text-gray-900">{frota.find((y) => y.id === x.id)?.nome || 'Desligado em Serviços'}</span>{x.texto && <span className="min-w-0 truncate text-gray-600">{x.texto}</span>}</li>)}</ul>
      : <p className="py-1 text-sm font-semibold text-amber-700">{nome} está fora da fila. Escolha o que essa pessoa faz.</p>}
    {v.acesso === 'ativo' && <div className="flex items-center justify-between gap-3 border-t border-gray-100 pt-3"><p className={'text-sm ' + (livre ? 'text-gray-700' : 'font-semibold text-amber-700')}>{livre ? 'Disponível para receber pedidos' : 'Indisponível, com o lugar guardado'}</p>
      <button type="button" disabled={m.isPending} onClick={() => m.mutate()} className="h-10 shrink-0 rounded-xl border border-gray-200 px-4 text-sm font-bold text-gray-900 disabled:opacity-60">{livre ? 'Pausar' : 'Liberar'}</button></div>}
    <Erro m={m}/>
  </Cartao>
}

function Comissao({ coop, v, saldo, prevista, pagamentos, onPagar, onMudou }) {
  const desfazer = useMutation({ mutationFn: (p) => api.desfazerComissao(v.id, p), onSuccess: onMudou })
  // Na cooperativa, quem não vende no balcão não tem comissão.
  if (coop && !v.comissao_pct && !saldo.ganha && !saldo.paga && !prevista) return null
  return <Cartao titulo={`Comissão a pagar: ${brl(Math.max(0, saldo.saldo || 0))}`} lado={saldo.saldo > 0 && <button type="button" onClick={onPagar} className="h-10 rounded-full bg-gray-900 px-5 text-sm font-bold text-white">Pagar</button>}>
    <Linha rot="Ganha até hoje" val={brl(saldo.ganha)}/><Linha rot="Já paga" val={brl(saldo.paga)}/>
    {prevista > 0 && <Linha rot="Prevista no período" val={brl(prevista)} cor="text-amber-700"/>}
    {saldo.saldo < 0 && <p className="pt-2 text-[13px] text-amber-800">Uma venda já comissionada foi cancelada: {brl(-saldo.saldo)} descontam das próximas comissões.</p>}
    {pagamentos.length > 0 && <details className="mt-2 text-sm"><summary className="cursor-pointer py-2 font-bold text-gray-700">Pagamentos feitos ({pagamentos.length})</summary>
      <ul className="divide-y divide-gray-100">{pagamentos.map((p) => <li key={p.id} className="flex items-center gap-3 py-2"><span className="min-w-0 flex-1"><strong className="tabular-nums">{brl(p.valor)}</strong><span className="block text-[13px] text-gray-500">{[new Date(p.created_at).toLocaleDateString('pt-BR'), ROTULO_FORMA[p.forma], p.nota].filter(Boolean).join(' · ')}</span></span>
        <button type="button" disabled={desfazer.isPending} onClick={() => { if (window.confirm(`Desfazer o pagamento de ${brl(p.valor)}?`)) desfazer.mutate(p.id) }} className="h-10 rounded-lg px-3 text-[13px] font-semibold text-gray-600 underline underline-offset-2">Desfazer</button></li>)}</ul></details>}
    <Erro m={desfazer}/>
  </Cartao>
}

function PagarComissao({ v, saldo, onClose, onFeito }) {
  const [valor, setValor] = useState(dinheiroDe(saldo)), [forma, setForma] = useState('pix'), [nota, setNota] = useState('')
  const n = paraNumero(valor), m = useMutation({ mutationFn: () => api.pagarComissao(v.id, { valor: n, forma, ...(nota.trim() ? { nota: nota.trim() } : {}) }), onSuccess: () => { onFeito(); onClose() } })
  return <Modal titulo={`Pagar comissão de ${primeiroNome(v.nome)}`} onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); if (!m.isPending) m.mutate() }}>
    <p className="mb-3 text-sm text-gray-600">Faça o pagamento e registre aqui, para o saldo ficar certo dos dois lados.</p>
    <label className="block text-[13px] font-semibold text-gray-600">Valor<input value={valor} onChange={(e) => setValor(mascaraDinheiro(e.target.value))} inputMode="numeric" className={campo}/></label>
    <div className="mt-3 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Forma de pagamento">{[['pix', 'Pix'], ['dinheiro', 'Dinheiro'], ['outro', 'Outro']].map(([k, rot]) => <button key={k} type="button" role="radio" aria-checked={forma === k} onClick={() => setForma(k)} className={'h-11 rounded-xl border text-sm font-semibold ' + (forma === k ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-200 text-gray-700')}>{rot}</button>)}</div>
    <label className="mt-3 block text-[13px] font-semibold text-gray-600">Observação<input value={nota} onChange={(e) => setNota(e.target.value)} maxLength={200} placeholder="Opcional" className={campo}/></label>
    <Erro m={m}/>
    <button type="submit" disabled={!(n > 0) || n > saldo + 0.001 || m.isPending} className="mt-4 h-12 w-full rounded-xl bg-gray-900 font-bold text-white disabled:opacity-50">Registrar pagamento</button>
    {n > saldo + 0.001 && <p className="mt-2 text-center text-[13px] text-red-600">O saldo é de {brl(saldo)}.</p>}
  </form></Modal>
}

// Acerto do caixa: a agência diz quanto recebeu da gaveta do vendedor.
function Conferir({ c, nome, onClose, onFeito }) {
  const [valor, setValor] = useState(dinheiroDe(c.conferido_valor ?? c.counted_amount ?? '')), [nota, setNota] = useState(c.conferido_nota || '')
  const dif = valor === '' ? null : Math.round((paraNumero(valor) - Number(c.expected_amount)) * 100) / 100
  const m = useMutation({ mutationFn: () => api.pdvConferirCaixa(c.id, { valor: paraNumero(valor), nota: nota.trim() || null }), onSuccess: () => { onFeito(); onClose() } })
  return <Modal titulo="Conferir caixa" onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); if (!m.isPending) m.mutate() }}>
    <Linha rot="Deve ter na gaveta" val={brl(c.expected_amount)} forte/><Linha rot={`${primeiroNome(nome)} contou`} val={c.counted_amount == null ? 'não contou' : brl(c.counted_amount)}/>
    <label className="mt-3 block text-[13px] font-semibold text-gray-600">Dinheiro recebido<input autoFocus required value={valor} onChange={(e) => setValor(mascaraDinheiro(e.target.value))} inputMode="numeric" placeholder="R$ 0,00" className={campo}/></label>
    {dif !== null && <p role="status" className={'mt-2 text-sm font-semibold ' + (dif === 0 ? 'text-emerald-700' : dif > 0 ? 'text-sky-700' : 'text-red-600')}>{dif === 0 ? 'Bateu' : dif > 0 ? `Sobrou ${brl(dif)}` : `Faltou ${brl(-dif)}`}</p>}
    <label className="mt-3 block text-[13px] font-semibold text-gray-600">Observação<input value={nota} onChange={(e) => setNota(e.target.value)} maxLength={300} placeholder="Opcional" className={campo}/></label>
    <Erro m={m}/><button type="submit" disabled={valor === '' || m.isPending} className="mt-4 h-12 w-full rounded-xl bg-gray-900 font-bold text-white disabled:opacity-50">Confirmar recebimento</button>
  </form></Modal>
}

function Acesso({ v, onAcao, onLink }) {
  const enviar = useMutation({ mutationFn: () => api.acessoVendedor(v.id), onSuccess: onLink })
  const item = (Ic, titulo, texto, acao, cor = 'text-gray-900') => <button key={titulo} type="button" onClick={acao} disabled={enviar.isPending} className="flex w-full items-center gap-3 border-b border-gray-100 py-3 text-left last:border-0 disabled:opacity-60"><Ic size={18} className={'shrink-0 ' + cor} aria-hidden="true"/><span className="min-w-0"><span className={'block text-sm font-semibold ' + cor}>{titulo}</span><span className="block text-[13px] text-gray-500">{texto}</span></span></button>
  return <Cartao titulo="Acesso">
    <p className="pb-1 text-[13px] text-gray-500">{v.ultimo_acesso ? `Último acesso em ${new Date(v.ultimo_acesso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : 'Ainda não entrou'}</p>
    {v.acesso !== 'ativo' && item(Play, 'Ativar', 'Volta a vender e a receber pedidos', () => onAcao('ativo'), 'text-emerald-700')}
    {v.acesso !== 'bloqueado' && item(Send, 'Enviar novo link de acesso', 'Para criar ou trocar a senha', () => enviar.mutate())}
    {v.acesso === 'ativo' && item(UserX, 'Desativar', 'Só consulta e fecha o próprio caixa', () => onAcao('desativado'))}
    {v.acesso !== 'bloqueado' && item(Ban, 'Bloquear', 'Não consegue mais entrar', () => onAcao('bloqueado'), 'text-red-600')}
    {item(Trash2, 'Excluir', 'Sai da equipe; o histórico fica', () => onAcao('removido'), 'text-red-600')}
    <Erro m={enviar}/>
  </Cartao>
}

function MudarAcesso({ casa, v, acao, abertos, onClose, onFeito }) {
  const t = avisoDeAcesso(acao, v.nome, abertos, casa)
  const m = useMutation({ mutationFn: () => (acao === 'removido' ? api.excluirVendedor(v.id) : api.editarVendedor(v.id, { acesso: acao })), onSuccess: () => { onFeito(acao === 'removido'); onClose() } })
  return <Modal titulo={t.titulo} onClose={onClose}>
    <div className="space-y-2 text-sm text-gray-700">{t.texto.map((x) => <p key={x}>{x}</p>)}</div><Erro m={m}/>
    <div className="mt-5 grid grid-cols-2 gap-2"><button type="button" onClick={onClose} className="h-12 rounded-xl border border-gray-200 font-bold text-gray-900">Voltar</button>
      <button type="button" disabled={m.isPending} onClick={() => m.mutate()} className={'h-12 rounded-xl font-bold text-white disabled:opacity-60 ' + (t.perigo ? 'bg-red-600' : 'bg-gray-900')}>{t.botao}</button></div>
  </Modal>
}
