import { identidadeOs, limparCnpj, NOME_TURIVA } from '../../../operador/src/lib/identidadeOs.js'

// Só identidade do prestador, nunca documento pessoal do cliente/motorista.
// A agência pode ter perfil CPF; só o CNPJ cadastrado sai integral.
export const COLUNAS_PRESTADOR_OS = 'id, full_name, document_type, document_number, phone, profile_photo_url, user_type, address, cep'
export function dadosPublicosPrestadorOs(op) {
  if (!op) return null
  const admin = op.user_type === 'admin'
  const nome = admin ? NOME_TURIVA : op.full_name
  const cnpj = limparCnpj(op.document_number)
  const tipo = cnpj ? 'cnpj' : identidadeOs(op).pessoaFisica ? 'cpf' : null
  return {
    id: op.id, name: nome, full_name: nome, user_type: op.user_type, cnpj,
    document_type: tipo, phone: op.phone || null,
    profile_photo_url: admin ? null : op.profile_photo_url,
    address: cnpj ? op.address : null, cep: cnpj ? op.cep : null,
  }
}
export async function buscarPrestadorOs(db, operatorId) {
  if (!operatorId) return null
  const { data, error } = await db.from('users').select(COLUNAS_PRESTADOR_OS).eq('id', operatorId).maybeSingle()
  if (error) throw error
  return dadosPublicosPrestadorOs(data)
}
