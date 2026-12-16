// Snapshot único para o painel e para a OS assinada. O CPF vai completo no
// painel (com login) e no link da OS até o dia seguinte ao serviço.
const tabela = 'turiva_fechamentos_whatsapp'
const ausente = e => ['42P01', 'PGRST205'].includes(e?.code)
const cpfMascarado = cpf => '***.***.***-' + String(cpf).slice(-2)
// CPF completo e formatado: o motorista apresenta a lista de passageiros se
// for parado pela fiscalização (pedido do dono, 16/12/2026).
const cpfCompleto = cpf => {
  const d = String(cpf || '').replace(/\D/g, '')
  return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : cpfMascarado(d)
}
const pessoaCom = completo => p => ({ nome: String(p.nome), cpf: completo ? cpfCompleto(p.cpf) : cpfMascarado(p.cpf) })

// Link público da OS: CPF completo só até o dia seguinte ao serviço (é quando
// o motorista precisa). Depois disso, volta a ser mascarado.
export function cpfCompletoNaOs(serviceDate, agora = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(serviceDate || ''))) return false
  const limite = new Date(serviceDate + 'T23:59:59-03:00')
  limite.setUTCDate(limite.getUTCDate() + 1)
  return agora <= limite
}

export function saldoPublicoWhatsapp(row) {
  if (!row) return null
  return {
    total_centavos: Number(row.total_centavos),
    sinal_centavos: Number(row.pago_centavos),
    saldo_centavos: Number(row.saldo_centavos),
    saldo_recebido: !!row.saldo_recebido_em,
  }
}

export function resumoOsWhatsapp(row, { cpfCompleto: completo = false } = {}) {
  if (!row) return null
  const [responsavel, ...passageiros] = (row.passageiros || []).map(pessoaCom(completo))
  if (!responsavel) return null
  return { ...saldoPublicoWhatsapp(row), responsavel, responsavel_viaja: true, passageiros }
}

export async function fechamentosWhatsapp(db, ids, modo = false) {
  const rows = new Map()
  const financeiro = 'booking_id,total_centavos,pago_centavos,saldo_centavos,saldo_recebido_em'
  const colunas = modo === true ? financeiro + ',passageiros'
    : modo === 'saldo' ? financeiro : 'booking_id'
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db.from(tabela).select(colunas).in('booking_id', ids.slice(i, i + 100))
    if (ausente(error)) return new Map()
    if (error) throw error
    for (const row of data || []) rows.set(row.booking_id, row)
  }
  return rows
}

// A tela aceita DDD + número; o provedor exige o código de país.
export function foneDespachoWhatsapp(value) {
  if (typeof value !== 'string') return null
  const digits = value.replace(/\D/g, '')
  if (/^[1-9]\d{9,10}$/.test(digits)) return '55' + digits
  return /^55[1-9]\d{9,10}$/.test(digits) ? digits : null
}
