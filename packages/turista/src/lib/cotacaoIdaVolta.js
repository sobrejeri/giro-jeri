export function prepararCotacaoIdaVolta(ida, volta, chaves, criarChave = () => globalThis.crypto.randomUUID()) {
  if (!volta) return ida
  const data = /^\d{4}-\d{2}-\d{2}$/
  const hora = /^(?:[01]\d|2[0-3]):[0-5]\d$/
  if (!ida.route_id || !data.test(ida.service_date) || !data.test(volta.data)
    || !hora.test(ida.service_time) || !hora.test(volta.hora)
    || `${volta.data}T${volta.hora}` <= `${ida.service_date}T${ida.service_time}`) {
    throw new Error('Confira a data e o horário da volta.')
  }
  const campos = { ...ida, volta_data: volta.data, volta_hora: volta.hora }
  const assinatura = JSON.stringify(campos)
  if (!chaves.has(assinatura)) chaves.set(assinatura, criarChave())
  return { ...campos, chave_grupo: chaves.get(assinatura) }
}

export function conferirCotacaoIdaVolta(pedido, resposta) {
  if (pedido.chave_grupo && (!resposta?.group_id || !resposta.ida || !resposta.volta)) {
    throw new Error('Não foi possível confirmar o envio dos dois trechos. Tente novamente sem alterar os dados.')
  }
}
