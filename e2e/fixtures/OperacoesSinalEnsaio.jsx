import {useState} from 'react'

/** Painel de homologação, não importado pelo aplicativo em produção. */
export default function OperacoesSinalEnsaio({inicial, executar}) {
  const [reserva,setReserva] = useState(inicial)
  const [ocupado,setOcupado] = useState(false)
  const [mensagem,setMensagem] = useState('')
  async function acao(tipo) {
    if (ocupado) return
    setOcupado(true)
    try {
      const r = await executar(tipo,reserva.versao)
      if (r.simulacao !== true || !r.reserva) throw Error('Simulação indisponível')
      setReserva(r.reserva)
      setMensagem(r.bloqueada ? 'A reserva mudou ou não está elegível. Confira o estado atualizado.' : {
        despachada:'Despacho simulado. Nenhum motorista foi chamado.',
        aguarda_comprovacao:'Cancelamento de teste registrado. Aguardando confirmação do estorno simulado.',
        cancelada_estornada:'Estorno confirmado na simulação. Nenhum dinheiro foi movimentado.',
      }[r.reserva.estado] ?? 'Consulta concluída.')
    } catch {
      setMensagem('A simulação não respondeu. Nenhuma conclusão foi registrada nesta tela.')
    } finally { setOcupado(false) }
  }
  const dinheiro = n => new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(n/100)
  return <main style={{maxWidth:480,margin:'auto',padding:16,display:'grid',gap:12}}>
    <h1>Operações: reserva de teste</h1>
    <p>Simulação privada. Não cobra, estorna ou despacha de verdade.</p>
    <dl><dt>Sinal online confirmado</dt><dd>{dinheiro(reserva.sinal)}</dd>
      <dt>Saldo presencial demonstrativo</dt><dd>{dinheiro(reserva.saldo)}</dd>
      <dt>Reembolso simulado</dt><dd>{dinheiro(reserva.estornado)}</dd></dl>
    <button disabled={ocupado||reserva.estado!=='aberta'} onClick={()=>acao('despachar')}>Simular despacho</button>
    <button disabled={ocupado||reserva.estado!=='aberta'} onClick={()=>acao('cancelar')}>Simular cancelamento</button>
    <button disabled={ocupado||reserva.estado!=='aguarda_comprovacao'} onClick={()=>acao('conciliar')}>Conferir estorno simulado</button>
    <p role="status">{mensagem}</p>
  </main>
}
