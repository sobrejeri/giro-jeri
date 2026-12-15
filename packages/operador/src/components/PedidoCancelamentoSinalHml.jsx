import React from 'react'
export default function PedidoCancelamentoSinalHml({pedido}) {
  const emRevisao=pedido?.estado==='em_revisao'
  return <section aria-label="Pedido de cancelamento">
    <h2>Pedido de cancelamento</h2>
    {emRevisao ? <div role="status">
      <strong>Em revisão</strong>
      <p>Pedido registrado. A reserva não foi cancelada por este pedido e o estorno ainda não foi confirmado.</p>
    </div> : pedido?.estado==='sem_pedido' ? <p role="status">Nenhum pedido registrado.</p>
      : <p role="status">Consulta indisponível.</p>}
  </section>
}
