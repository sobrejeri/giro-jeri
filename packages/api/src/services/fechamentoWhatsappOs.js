// Snapshot único para o painel e para a OS assinada. CPF integral fica na baixa.
const tabela = 'turiva_fechamentos_whatsapp'
const ausente = e => ['42P01', 'PGRST205'].includes(e?.code)
const pessoa = p => ({ nome: String(p.nome), cpf: '***.***.***-' + String(p.cpf).slice(-2) })

export function saldoPublicoWhatsapp(row) {
  if (!row) return null
  return {
    total_centavos: Number(row.total_centavos),
    sinal_centavos: Number(row.pago_centavos),
    saldo_centavos: Number(row.saldo_centavos),
    saldo_recebido: !!row.saldo_recebido_em,
  }
}

export function resumoOsWhatsapp(row) {
  if (!row) return null
  const [responsavel, ...passageiros] = (row.passageiros || []).map(pessoa)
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
