// Campo de dinheiro: digitar só números e o valor vai se formando em R$ 0,00
// (igual ao caixa do operador). Num campo numérico comum, "1.500" vira 1,5.
export const mascaraDinheiro = (v) => {
  const d = String(v ?? '').replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 11)
  if (!d || Number(d) === 0) return ''
  const n = d.padStart(3, '0')
  return 'R$ ' + Number(n.slice(0, -2)).toLocaleString('pt-BR') + ',' + n.slice(-2)
}
export const valorDaMascara = (v) => Number(String(v ?? '').replace(/\D/g, '') || 0) / 100
