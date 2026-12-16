export function normalizarCpf(valor) {
 if (typeof valor !== 'string' || !/^(?:\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/.test(valor.trim())) return null
 const cpf = valor.trim().replace(/\D/g, '')
 if (/^(\d)\1{10}$/.test(cpf)) return null
 for (const pos of [9, 10]) {
  const soma = [...cpf.slice(0, pos)].reduce((acc, n, i) => acc + Number(n) * (pos + 1 - i), 0)
  if ((soma * 10 % 11) % 10 !== Number(cpf[pos])) return null
 }
 return cpf
}

export function dadosDaOrdem(body, sinal) {
 if (!body || typeof body !== 'object') return null
 const { total_centavos, responsavel, responsavel_viaja, passageiros } = body
 if (!Number.isSafeInteger(total_centavos) || total_centavos <= sinal ||
     typeof responsavel_viaja !== 'boolean' || !Array.isArray(passageiros) || passageiros.length > 100) return null
 const pessoas = [responsavel, ...passageiros].map(p => {
  if (!p || typeof p.nome !== 'string') return null
  const nome = p.nome.trim().replace(/\s+/gu, ' ')
  const cpf = normalizarCpf(p.cpf)
  return nome.length <= 160 && /\p{L}[^\s]* +\p{L}/u.test(nome) && !/[<>\p{Cc}]/u.test(nome) && cpf ? { nome, cpf } : null
 })
 if (pessoas.some(p => !p) || new Set(pessoas.map(p => p.cpf)).size !== pessoas.length) return null
 return { total_centavos, responsavel: pessoas[0], responsavel_viaja, passageiros: pessoas.slice(1) }
}
