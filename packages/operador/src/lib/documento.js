// Máscara de documento: até 11 números é CPF; do 12º em diante vira CNPJ, sem a
// pessoa precisar escolher o tipo.
export function formatDoc(v) {
  const d = String(v || '').replace(/\D/g, '').slice(0, 14)
  if (d.length <= 11) {
    return d
      .replace(/^(\d{3})(\d)/, '$1.$2')
      .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d)/, '.$1-$2')
  }
  return d
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2')
}
// (88) 98888-7777 enquanto digita. Com + na frente é número de fora do Brasil.
export function mascaraFone(v) {
  const t = String(v || '')
  if (t.trim().startsWith('+')) return '+' + t.replace(/\D/g, '').slice(0, 15)
  let d = t.replace(/\D/g, '')
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2)
  d = d.slice(0, 11)
  if (d.length <= 2) return d && '(' + d
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  const corte = d.length === 11 ? 7 : 6
  return `(${d.slice(0, 2)}) ${d.slice(2, corte)}-${d.slice(corte)}`
}
// Sugestão de @ a partir do nome da agência: só letras e números, sem espaço.
export const arrobaDe = (nome) => String(nome || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 30)
