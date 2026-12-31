import { isValidCNPJ } from './document.js'

// A identificação pública da empresa não deve revelar CPF, RG, passaporte
// ou outros dados privados, mesmo se houver um cadastro legado inconsistente.
export function cnpjPublico(empresa) {
  if (empresa?.document_type !== 'cnpj') return null
  const valor = String(empresa.document_number || '').trim()
  if (!/^[0-9.\/\-]+$/.test(valor) || !isValidCNPJ(valor)) return null
  return valor.replace(/\D/g, '').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
}
