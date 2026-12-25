// Quanto o cliente já pagou e quanto falta receber no embarque, por reserva.
// A OS e os avisos do despacho mostravam só o valor total (e "pagamento
// confirmado") mesmo quando tinha entrado apenas o sinal: quem executa não
// sabia quanto cobrar. Só leitura e best-effort — sem os dados, a OS sai como antes.
import { fechamentosWhatsapp, saldoPublicoWhatsapp } from './fechamentoWhatsappOs.js'

export async function saldosDasReservas(db, ids) {
  const mapa = new Map()
  const lista = [...new Set((ids || []).filter(Boolean))]
  if (!lista.length) return mapa
  try {
    for (const [id, row] of await fechamentosWhatsapp(db, lista, 'saldo')) mapa.set(id, saldoPublicoWhatsapp(row))
  } catch { /* fechamento pelo WhatsApp indisponível */ }
  try {
    for (let i = 0; i < lista.length; i += 100) {
      const parte = lista.slice(i, i + 100).filter((id) => !mapa.has(id))
      if (!parte.length) continue
      const { data: planos, error } = await db.from('booking_sinal_plans')
        .select('booking_id, total_centavos, sinal_centavos, saldo_centavos').in('booking_id', parte)
      if (error || !planos?.length) continue
      // Precisa da migração 20261231100000 (leitura só destas duas colunas).
      const { data: rec, error: semLeitura } = await db.from('turiva_revisao_sinal')
        .select('booking_id, recebido_em').in('booking_id', planos.map((p) => p.booking_id))
      if (semLeitura) console.error('[saldo] recebimento não lido:', semLeitura.code)
      const recebidos = new Set((rec || []).filter((r) => r.recebido_em).map((r) => r.booking_id))
      for (const p of planos) {
        mapa.set(p.booking_id, {
          total_centavos: Number(p.total_centavos), sinal_centavos: Number(p.sinal_centavos),
          saldo_centavos: Number(p.saldo_centavos), saldo_recebido: recebidos.has(p.booking_id),
        })
      }
    }
  } catch { /* reserva sem plano de sinal */ }
  return mapa
}
