import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { corpoSinalExterno, pctDoTotal, temDivisaoExterna } from '../lib/sinalExterno'

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const label = { pix_externo: 'Pix externo', cartao_externo_1x: 'Cartão externo à vista (1x)' }
const estados = {
  elegivel: 'Disponível para preparo', disponivel: 'Disponível para preparo', pendente: 'Aguardando pagamento externo',
  confirmado: 'Sinal externo confirmado', indisponivel: 'Indisponível',
  bloqueado: 'Bloqueado', revisao: 'Em revisão',
}

const pessoaVazia = () => ({ nome: '', cpf: '' })
const centavos = valor => /^\d{1,12}(?:[,.]\d{1,2})?$/.test(valor) ? Math.round(Number(valor.replace(',','.')) * 100) : null
const completa = p => p.nome.trim().split(/\s+/).length > 1 && /^\d{11}$/.test(p.cpf.replace(/\D/g,''))
function PessoaOrdem({ titulo, pessoa, atualizar, ocupado }) {
  return <fieldset className="grid gap-2 rounded-lg border p-2 sm:grid-cols-2">
    <legend className="px-1 font-semibold">{titulo}</legend>
    <label>Nome completo ({titulo})<input required autoComplete="off" className="block w-full rounded border p-2"
      value={pessoa.nome} maxLength={160} onChange={e=>atualizar({...pessoa,nome:e.target.value})} disabled={ocupado}/></label>
    <label>CPF ({titulo})<input required inputMode="numeric" autoComplete="off" className="block w-full rounded border p-2"
      value={pessoa.cpf} maxLength={14} onChange={e=>atualizar({...pessoa,cpf:e.target.value.replace(/[^0-9.-]/g,'')})} disabled={ocupado}/></label>
  </fieldset>
}

function Registro({ row, versao, ocupado, registrar }) {
  const [meio, setMeio] = useState('')
  const [referencia, setReferencia] = useState('')
  const [atestado, setAtestado] = useState(false)
  const elegivel = ['elegivel','disponivel'].includes(row.estado)
  const pendente = row.estado === 'pendente'
  const exigeOrdem = pendente && row.exige_dados_ordem === true
  const quantidade = row.quantidade_passageiros
  const quantidadeValida = Number.isInteger(quantidade) && quantidade >= 1 && quantidade <= 100
  const [total, setTotal] = useState('')
  const [pago, setPago] = useState('')
  const [viaja, setViaja] = useState(true)
  const [responsavel, setResponsavel] = useState(pessoaVazia)
  const [lista, setLista] = useState([])
  const passageiros = quantidadeValida ? Array.from({length: quantidade - Number(viaja)}, (_, i) => lista[i] || pessoaVazia()) : []
  const base = corpoSinalExterno(row, { meio, referencia, atestado })
  const dadosValidos = quantidadeValida && centavos(total) === row.total && centavos(pago) === row.sinal &&
    completa(responsavel) && passageiros.every(completa)
  const corpo = !exigeOrdem ? base : base && dadosValidos && {
    ...base, valor_centavos: centavos(pago),
    dados_ordem: { total_centavos: centavos(total), responsavel, responsavel_viaja: viaja, passageiros },
  }
  const divisao = temDivisaoExterna(row)
  function enviar(e) {
    e.preventDefault()
    if (!corpo || ocupado) return
    registrar(row.id, corpo, versao)
  }
  return <article className="space-y-1 border-t py-3 text-sm">
    <h3 className="font-bold">{row.codigo}</h3>
    <p>{estados[row.estado] || 'Situação a conferir'}</p>
    {divisao ? <p>Total {moeda.format(row.total/100)} · Sinal ({pctDoTotal(row.sinal, row.total)}) <strong>{moeda.format(row.sinal/100)}</strong> · Saldo direto ao prestador ({pctDoTotal(row.saldo, row.total)}) <strong>{moeda.format(row.saldo/100)}</strong></p>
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
      {exigeOrdem && <fieldset className="space-y-2 rounded-lg border p-3" disabled={ocupado}>
        <legend className="px-1 font-bold">Dados da ordem de serviço</legend>
        <p>Informe os valores combinados e os dados de quem vai viajar.</p>
        {!quantidadeValida && <p role="alert">Confira a quantidade de passageiros na cotação antes de dar baixa.</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          <label>Valor total cobrado (R$)<input required inputMode="decimal" maxLength={15} className="block w-full rounded border p-2"
            value={total} onChange={e=>setTotal(e.target.value)}/></label>
          <label>Sinal recebido (R$)<input required inputMode="decimal" maxLength={15} className="block w-full rounded border p-2"
            value={pago} onChange={e=>setPago(e.target.value)}/></label>
        </div>
        {(total && centavos(total) !== row.total || pago && centavos(pago) !== row.sinal) &&
          <p role="alert">O total e o sinal precisam bater com os valores desta cotação.</p>}
        <PessoaOrdem titulo="Responsável" pessoa={responsavel} atualizar={setResponsavel} ocupado={ocupado}/>
        <label className="flex gap-2"><input type="checkbox" checked={viaja} onChange={e=>setViaja(e.target.checked)}/>
          O responsável também é passageiro
        </label>
        {passageiros.map((p,i)=><PessoaOrdem key={i} titulo={`Passageiro ${i + (viaja ? 2 : 1)}`} pessoa={p}
          ocupado={ocupado} atualizar={novo=>setLista(anterior=>Object.assign([...anterior],{[i]:novo}))}/>)}
      </fieldset>}
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1" checked={atestado} onChange={e=>setAtestado(e.target.checked)} disabled={ocupado}/>
        <span>{elegivel ? 'Confirmei no WhatsApp que o cliente concordou com o valor do sinal, o saldo presencial e este meio de pagamento.'
          : 'Conferi no banco o crédito do Pix ou no processador a aprovação à vista do cartão, com valor e reserva correspondentes. Print ou mensagem do cliente não bastam.'}</span>
      </label>
      <button type="submit" disabled={!corpo || ocupado} className="rounded-xl border px-3 py-2 font-semibold disabled:opacity-50">
        {elegivel ? 'Preparar registro do sinal' : exigeOrdem ? 'Confirmar sinal e salvar dados da OS' : 'Confirmar recebimento do sinal'}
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
    } catch (erro) {
      const texto = [400,409].includes(erro?.status) && typeof erro.message === 'string' ? erro.message : 'Não foi possível confirmar o resultado. Confira a lista antes de repetir.'
      setMensagem({ erro: true, texto })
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
