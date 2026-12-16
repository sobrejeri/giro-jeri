import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { corpoSinalExterno, temDivisaoExterna } from '../lib/sinalExterno'

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const label = { pix_externo: 'Pix externo', cartao_externo_1x: 'Cartão externo à vista (1x)' }
const estados = {
  elegivel: 'Disponível para preparo', disponivel: 'Disponível para preparo', pendente: 'Aguardando pagamento externo',
  confirmado: 'Sinal externo confirmado', indisponivel: 'Indisponível',
  bloqueado: 'Bloqueado', revisao: 'Em revisão',
}

function Registro({ row, versao, ocupado, registrar }) {
  const [meio, setMeio] = useState('')
  const [referencia, setReferencia] = useState('')
  const [atestado, setAtestado] = useState(false)
  const elegivel = ['elegivel','disponivel'].includes(row.estado)
  const pendente = row.estado === 'pendente'
  const corpo = corpoSinalExterno(row, { meio, referencia, atestado })
  const divisao = temDivisaoExterna(row)
  function enviar(e) {
    e.preventDefault()
    if (!corpo || ocupado) return
    setAtestado(false)
    setReferencia('')
    registrar(row.id, corpo, versao)
  }
  return <article className="space-y-1 border-t py-3 text-sm">
    <h3 className="font-bold">{row.codigo}</h3>
    <p>{estados[row.estado] || 'Situação a conferir'}</p>
    {divisao ? <p>Total {moeda.format(row.total/100)} · Sinal (15%) <strong>{moeda.format(row.sinal/100)}</strong> · Saldo direto ao prestador (85%) <strong>{moeda.format(row.saldo/100)}</strong></p>
      : <p className="text-red-700">A divisão do valor não pôde ser conferida. Nenhuma ação está disponível.</p>}
    {divisao && (elegivel || pendente) && <form className="mt-2 space-y-2" onSubmit={enviar}>
      {elegivel ? <label className="block">Meio combinado no WhatsApp
        <select className="mt-1 block w-full rounded-lg border p-2" value={meio}
          onChange={e=>{setMeio(e.target.value);setAtestado(false)}} disabled={ocupado}>
          <option value="">Selecione o meio</option>
          {Object.entries(label).map(([valor, texto])=><option key={valor} value={valor}>{texto}</option>)}
        </select>
      </label> : <div>
        <p>Meio preparado: {label[row.meio] || 'Não identificado'}</p>
        <label className="block">Referência da transação ou aprovação
          <input className="mt-1 block w-full rounded-lg border p-2" value={referencia} maxLength={32} placeholder={row.meio === 'pix_externo' ? 'EndToEndId (E…; 32 caracteres)' : 'NSU do pagamento (6 a 12 dígitos)'}
            onChange={e=>{setReferencia(e.target.value);setAtestado(false)}} disabled={ocupado} autoComplete="off"/>
        </label>
        <p className="text-xs">No Pix, informe o EndToEndId exibido no banco. No cartão, informe só o NSU da aprovação do pagamento à vista. Não informe número de cartão, chave Pix, CPF, URL ou imagem de comprovante.</p>
      </div>}
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1" checked={atestado} onChange={e=>setAtestado(e.target.checked)} disabled={ocupado}/>
        <span>{elegivel ? 'Confirmei no WhatsApp que o cliente concordou com o valor do sinal, o saldo presencial e este meio de pagamento.'
          : 'Conferi no banco o crédito do Pix ou no processador a aprovação à vista do cartão, com valor e reserva correspondentes. Print ou mensagem do cliente não bastam.'}</span>
      </label>
      <button type="submit" disabled={!corpo || ocupado} className="rounded-xl border px-3 py-2 font-semibold disabled:opacity-50">
        {elegivel ? 'Preparar registro do sinal' : 'Confirmar recebimento do sinal'}
      </button>
    </form>}
  </article>
}

export default function ControleSinaisExternos({ adminId }) {
  const [aberto, setAberto] = useState(false)
  const [mensagem, setMensagem] = useState(null)
  const [filtro, setFiltro] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const trava = useRef(false)
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['sinais-externos-admin', adminId], queryFn: api.sinaisExternosAdmin,
    enabled: aberto && Boolean(adminId), retry: false, gcTime: 0 })
  const lista = Array.isArray(q.data?.lista) ? q.data.lista : []
  async function registrar(id, corpo, versao) {
    if (trava.current || q.isFetching || q.isError || versao !== q.dataUpdatedAt) return
    trava.current = true
    setOcupado(true)
    setMensagem(null)
    try {
      const resposta = await api.registrarSinalExterno(id, corpo)
      if (resposta?.estado === 'confirmado') setMensagem({ texto: 'Sinal externo confirmado.' })
      else if (resposta?.estado === 'pendente') setMensagem({ texto: 'Registro preparado. Aguarde e confira o recebimento antes de confirmar.' })
      else setMensagem({ erro: true, texto: 'Situação a conferir. Consulte a lista antes de repetir.' })
    } catch {
      setMensagem({ erro: true, texto: 'Não foi possível confirmar o resultado. Confira a lista antes de repetir.' })
    } finally {
      try {
        await Promise.all([q.refetch(), qc.invalidateQueries({ queryKey: ['sinais-admin', adminId] })])
      } finally {
        trava.current = false
        setOcupado(false)
      }
    }
  }
  return <details className="rounded-xl border bg-white p-3" onToggle={e=>setAberto(e.currentTarget.open)}>
    <summary className="cursor-pointer font-bold">Sinal externo combinado no WhatsApp</summary>
    {aberto && <div className="mt-2 space-y-2">
      <p className="text-sm">O painel registra o sinal, não gera cobrança nem link. Se os avisos estiverem habilitados, o cliente é avisado após a primeira confirmação. Não cobre de novo se houver dúvida sobre um pagamento anterior.</p>
      <input aria-label="Código da reserva com sinal externo" className="w-full rounded-lg border p-2"
        placeholder="Buscar código da reserva" value={filtro} onChange={e=>setFiltro(e.target.value)}/>
      <button type="button" className="text-sm font-bold disabled:opacity-50" disabled={ocupado || q.isFetching}
        onClick={()=>q.refetch()}>Atualizar lista</button>
      {mensagem && <p role={mensagem.erro ? 'alert' : 'status'}>{mensagem.texto}</p>}
      {q.isPending ? <p>Consultando…</p> : q.isError ? <p role="alert">Lista indisponível. Atualize antes de registrar.</p>
        : !lista.length ? <p>Nenhuma reserva disponível nesta fila.</p> : null}
      <div className="max-h-96 overflow-auto">{lista
        .filter(row=>String(row.codigo).toLowerCase().includes(filtro.trim().toLowerCase()))
        .map(row=><Registro key={row.id + ':' + row.estado + ':' + row.meio} row={row} versao={q.dataUpdatedAt}
          ocupado={ocupado || q.isFetching || q.isError} registrar={registrar}/>)}</div>
    </div>}
  </details>
}
