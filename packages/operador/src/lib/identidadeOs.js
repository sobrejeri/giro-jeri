// A identidade da OS é a do prestador da reserva, nunca a de quem baixou o PDF.
// Pessoa física e CNPJ faltante não viram CNPJ fictício.
export const NOME_TURIVA = 'Turiva Passeios & Transfers'
export const limparCnpj = (v) => {
  const d = String(v || '').replace(/\D/g, '')
  return d.length === 14 && !/^(\d)\1+$/.test(d) ? d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5') : null
}
export function identidadeOs(prestador) {
  const turiva = prestador?.user_type === 'admin' || prestador?.turiva === true ||
    (!prestador?.user_type && prestador?.name === NOME_TURIVA)
  const nome = turiva ? NOME_TURIVA : String(prestador?.legal_name || prestador?.full_name || prestador?.name || '').trim() || 'Prestador não identificado'
  const documento = prestador?.cnpj || prestador?.document_number
  const cnpj = limparCnpj(documento)
  const pessoaFisica = !cnpj && (prestador?.document_type === 'cpf' || String(documento || '').replace(/\D/g, '').length === 11)
  const identificado = !!prestador && nome !== 'Prestador não identificado'
  return {
    turiva, nome, cnpj, pessoaFisica, identificado,
    documento: cnpj ? 'CNPJ: ' + cnpj : pessoaFisica ? 'Prestador pessoa física · CNPJ não aplicável' : 'CNPJ não cadastrado',
    // Endereço de PF não é dado de empresa. Nada de município presumido.
    endereco: cnpj ? [prestador?.address, prestador?.cep && 'CEP: ' + prestador.cep].filter(Boolean).join(' · ') : '',
    telefone: prestador?.phone || null,
    foto: turiva ? null : prestador?.profile_photo_url || null,
    cor: turiva ? [255,106,0] : [31,41,55],
  }
}
