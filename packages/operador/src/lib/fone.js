// Telefone para ler na OS: '5588977772222' → '+55 88 97777-2222'. Fora do padrão
// brasileiro devolve o que veio. (Mesma regra de api/src/lib/phone.js.)
export function foneLegivel(raw) {
  const d = String(raw || '').replace(/\D/g, '')
  const n = d.length === 12 || d.length === 13 ? (d.startsWith('55') ? d.slice(2) : '') : d.length === 10 || d.length === 11 ? d : ''
  return n ? `+55 ${n.slice(0, 2)} ${n.slice(2, -4)}-${n.slice(-4)}` : String(raw || '')
}
