import React, {useState} from 'react'

const motivos={
  conferir_pagamento:'Conferir o pagamento',
  conferir_execucao:'Conferir a execução do serviço',
  conferir_politica:'Conferir a política da reserva',
}

export default function PedidoCancelamentoSinalHml({pedido,encaminhar,atualizar}) {
  const [motivo,setMotivo]=useState('')
  const [gravando,setGravando]=useState(false)
  const [resultado,setResultado]=useState(null)
  const [erro,setErro]=useState(false)
  const emRevisao=pedido?.estado==='em_revisao'
  const registrado=pedido?.encaminhamento??resultado
  async function registrar(event){
    event.preventDefault()
    if(!motivos[motivo]||gravando||registrado||!encaminhar)return
    setGravando(true);setErro(false)
    try{
      const r=await encaminhar(motivo)
      if(r?.estado!=='encaminhado'||r.motivo!==motivo||r.cancelamentoConfirmado!==false||r.estornoConfirmado!==false)
        throw Error()
      setResultado(r)
    }catch{
      setErro(true)
      await atualizar?.()
    }finally{setGravando(false)}
  }
  return <section aria-label="Pedido de cancelamento">
    <h2>Pedido de cancelamento</h2>
    {emRevisao ? <>
      <div role="status">
        <strong>{registrado?'Encaminhado para análise':'Em revisão'}</strong>
        {registrado&&<p>{motivos[registrado.motivo]}</p>}
        <p>Pedido registrado. A reserva não foi cancelada por este pedido e o estorno ainda não foi confirmado.</p>
      </div>
      {!registrado&&encaminhar&&<form onSubmit={registrar}>
        <label>Motivo da análise <select value={motivo} onChange={e=>setMotivo(e.target.value)} disabled={gravando}>
          <option value="">Selecione o motivo</option>
          {Object.entries(motivos).map(([id,texto])=><option key={id} value={id}>{texto}</option>)}
        </select></label>
        <button type="submit" disabled={gravando||!motivo}>Registrar encaminhamento</button>
        {erro&&<p role="alert">Não foi possível confirmar o encaminhamento. Confira o resultado antes de tentar novamente.</p>}
      </form>}
    </> : pedido?.estado==='sem_pedido' ? <p role="status">Nenhum pedido registrado.</p>
      : <p role="status">Consulta indisponível.</p>}
  </section>
}
