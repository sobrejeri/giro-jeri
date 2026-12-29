// Atualização parcial: uma alteração de visibilidade nunca passa pelo formulário
// de edição, preços, exclusão, aprovação ou recriação do serviço.
export const CHAVES_STATUS = {
  passeio: ['admin-tours'],
  categoria: ['admin-categories', 'admin-tours'],
  transfer: ['admin-transfers', 'admin-routes'],
  rota: ['admin-routes'],
  modal: ['admin-modals', 'vehicles', 'admin-categories', 'admin-transfers'],
  veiculo: ['vehicles', 'pricing-rules', 'pricing-rules-transfer'],
  parada: ['tour-stops-admin'],
}

export async function alterarStatusCatalogo(api, { tipo, id, ativo }) {
  if (typeof ativo !== 'boolean' || !id) throw new Error('Estado ou item inválido.')
  const metodo = {
    passeio: 'updateTour', categoria: 'updateCategory', transfer: 'updateTransfer',
    rota: 'updateTransferRoute', modal: 'updateModal', veiculo: 'updateVehicle',
    parada: 'updateTourStop',
  }[tipo]
  if (!metodo) throw new Error('Tipo de serviço inválido.')
  const salvo = await api[metodo](id, { is_active: ativo })
  if (salvo?.is_active !== ativo) throw new Error('O servidor não confirmou o novo status. Atualize a lista e tente novamente.')
  return salvo
}
