// Receita das reservas pagas por SINAL, no formato das linhas do financial_ledger.
//
// O cliente paga o sinal pelo app (15%, ou o que a loja da agência pede no plano
// Completo) e o resto no embarque. Essa confirmação não
// passa por `payments`/`financial_ledger`, e por isso o painel do admin e o
// Financeiro do operador ficavam em R$ 0,00 mesmo com reservas pagas. Aqui a conta
// é LIDA dos registros do próprio sinal: vale para trás, e uma reserva cancelada
// sai sozinha, sem precisar de estorno no razão.
//
//   turiva_pix_sinal            Pix do sinal confirmado pelo Mercado Pago
//   turiva_sinais_externos      sinal conferido pelo admin (WhatsApp)
//   turiva_fechamentos_whatsapp cotação fechada pelo WhatsApp
//
// Cada reserva vira dois blocos: o sinal (dinheiro que entrou na Turiva, ou foi dividido
// na hora com a agência: `direto`) e o saldo (`presencial`, pago direto a quem atende).
import { supabase } from '../supabase.js'
import { modalDaReserva } from './payouts.js'
import { vendasSemComissao } from './lojaPedidos.js'
import { isPrivateOperatorFixture, RESERVA_TESTE_000025 } from './homologationBookings.js'

export const GW_LABELS = { mercado_pago: 'Mercado Pago', pagarme: 'Pagar.me', manual: 'Manual', whatsapp: 'WhatsApp', embarque: 'No embarque', mensalidade: 'Mensalidades', outros: 'Outros' }
export const chaveDoAviso = (bookingId) => `sinal-confirmado:${bookingId}`

export const NOTA_DIRETO = 'Recebido direto no Mercado Pago'

const LOTE = 100
const FORA = ['cancelled', 'refunded', 'expired']
const ausente = (e) => ['42P01', 'PGRST205', '42703', 'PGRST204'].includes(e?.code)
const diaJeri = (iso) => new Date(new Date(iso).getTime() - 3 * 3600e3).toISOString().slice(0, 10)

export async function paginas(montar) {
  const linhas = []
  for (let de = 0; ; de += 1000) {
    const { data, error } = await montar().range(de, de + 999)
    if (error) throw error
    linhas.push(...(data || []))
    if ((data || []).length < 1000) return linhas
  }
}
export async function porIds(ids, montar) {
  const lotes = []
  for (let i = 0; i < ids.length; i += LOTE) lotes.push(ids.slice(i, i + LOTE))
  const partes = await Promise.all(lotes.map(async (l) => {
    const { data, error } = await montar(l)
    if (error) throw error
    return data || []
  }))
  return partes.flat()
}
const opcional = (p) => p.catch((e) => { if (ausente(e)) return []; throw e })

async function confirmacoes(db, desde) {
  const corte = (q, col) => (desde ? q.gte(col, desde) : q).order('booking_id')
  const doPix = (colunas) => paginas(() => corte(db.from('turiva_pix_sinal').select(colunas)
    .not('aprovado', 'is', null).eq('teste', false).eq('revisao', false), 'aprovado'))
  const [pix, externos, fechados] = await Promise.all([
    // Sem o SQL da divisão na hora, todo sinal entrou na conta da Turiva.
    opcional(doPix('booking_id, aprovado, recebedor_mp, parte_turiva, parte_pct, liquido').catch((e) => { if (['42703', 'PGRST204'].includes(e?.code)) return doPix('booking_id, aprovado'); throw e })),
    opcional(paginas(() => corte(db.from('turiva_sinais_externos').select('booking_id, confirmado_em')
      .not('confirmado_em', 'is', null), 'confirmado_em'))),
    opcional(paginas(() => corte(db.from('turiva_fechamentos_whatsapp')
      .select('booking_id, total_centavos, pago_centavos, registrado_em, saldo_recebido_em'), 'registrado_em'))),
  ])
  const porReserva = new Map()
  for (const x of pix) porReserva.set(x.booking_id, { origem: 'pix', em: x.aprovado,
    ...(x.recebedor_mp ? { direto: { turiva: Number(x.parte_turiva || 0), pct: Number(x.parte_pct || 0), liquido: x.liquido == null ? null : Number(x.liquido) } } : {}) })
  for (const x of externos) porReserva.set(x.booking_id, { origem: 'externo', em: x.confirmado_em })
  for (const x of fechados) porReserva.set(x.booking_id, { origem: 'whatsapp', em: x.registrado_em,
    total: Number(x.total_centavos), sinal: Number(x.pago_centavos), saldoEm: x.saldo_recebido_em || null })
  return porReserva
}

// Meio (terra, água, ar) do serviço: só muda se o cadastro mudar.
const modais = new Map()
async function modalDoServico(b) {
  const k = `${b.service_type}:${b.service_id}`, g = modais.get(k)
  if (g && Date.now() - g.em < 600_000) return g.slug
  const slug = await modalDaReserva(b).catch(() => null)
  modais.set(k, { slug, em: Date.now() })
  return slug
}

// Mesma ordem de `pctDaPlataforma`, mas para muitas reservas de uma vez. A taxa do
// dia da venda (guardada no aviso do pagamento) vale mais que o cadastro de hoje.
export async function percentuais(db, reservas) {
  const operadores = [...new Set(reservas.map((b) => b.operator_id).filter(Boolean))]
  const [avisos, ops, meios, geral] = await Promise.all([
    opcional(porIds(reservas.map((b) => chaveDoAviso(b.id)), (l) =>
      db.from('payment_events').select('gateway_event_id, event_payload_json').in('gateway_event_id', l))),
    opcional(porIds(operadores, (l) => db.from('users').select('id, platform_split_pct').in('id', l))),
    opcional(paginas(() => db.from('service_modals').select('slug, platform_commission_pct').order('slug'))),
    db.from('system_settings').select('setting_value').eq('setting_key', 'payment_split_admin_pct').maybeSingle(),
  ])
  const numero = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
  const daVenda = new Map(avisos.map((a) => [a.gateway_event_id, numero(a.event_payload_json?.pct)]))
  const doOperador = new Map(ops.map((u) => [u.id, numero(u.platform_split_pct)]))
  const doMeio = new Map(meios.map((m) => [m.slug, numero(m.platform_commission_pct)]))
  if (geral.error) throw geral.error
  const padrao = numero(geral.data?.setting_value) ?? 0
  const out = new Map()
  await Promise.all(reservas.map(async (b) => {
    const guardada = daVenda.get(chaveDoAviso(b.id)) ?? null
    out.set(b.id, { guardada: guardada != null, pct: guardada ?? doOperador.get(b.operator_id)
      ?? doMeio.get(await modalDoServico(b)) ?? padrao })
  }))
  return out
}

/**
 * Reservas confirmadas por sinal, com os valores em centavos.
 * `ate` fica de fora do intervalo. `canceladas` troca o conjunto: só as reservas
 * canceladas depois de pagar o sinal. `aoFalhar` avisa quem precisa da conta inteira.
 * @param {{ desde?: string, ate?: string, operadorId?: string, regiaoId?: string, canceladas?: boolean, aoFalhar?: Function, db?: object }} f
 */
export async function reservasDeSinal({ desde = null, ate = null, operadorId = null, regiaoId = null, canceladas = false, aoFalhar = null, db = supabase } = {}) {
  try {
    const conf = await confirmacoes(db, desde), fim = ate ? Date.parse(ate) : Infinity
    // O fim é conferido depois de juntar as confirmações: uma reserva que passou de
    // um registro para outro conta uma vez só, na data do que está valendo.
    const ids = [...conf.keys()].filter((id) => id !== RESERVA_TESTE_000025 && !isPrivateOperatorFixture(id) && Date.parse(conf.get(id).em) < fim)
    if (!ids.length) return []
    const [bs, planos, taxa] = await Promise.all([
      porIds(ids, (l) => {
        let q = db.from('bookings').select('id, booking_code, operator_id, user_id, region_id, service_type, service_id, service_date, service_time, people_count, status_commercial, status_operational, payment_status, total_amount, created_at').in('id', l)
        if (operadorId) q = q.eq('operator_id', operadorId)
        if (regiaoId) q = q.eq('region_id', regiaoId)
        return q
      }),
      porIds(ids.filter((id) => conf.get(id).total == null), (l) =>
        db.from('booking_sinal_plans').select('booking_id, total_centavos, sinal_centavos').in('booking_id', l)),
      db.from('system_settings').select('setting_value').eq('setting_key', 'gateway_fee_pct_pix').maybeSingle(),
    ])
    const plano = new Map(planos.map((p) => [p.booking_id, p]))
    const validas = bs.filter((b) => canceladas ? FORA.includes(b.status_commercial) : b.payment_status === 'approved' && !FORA.includes(b.status_commercial))
    const [pct, sem] = await Promise.all([percentuais(db, validas), vendasSemComissao(validas, db)])
    const pctPix = fracaoDoPix(taxa.data?.setting_value)
    return validas.flatMap((b) => {
      const c = conf.get(b.id), p = plano.get(b.id)
      const total = c.total ?? Number(p?.total_centavos), sinal = c.sinal ?? Number(p?.sinal_centavos)
      if (!(total > 0) || !(sinal > 0) || sinal > total) return []
      const taxaDaVenda = pct.get(b.id)
      const linha = { booking: b, origem: c.origem, em: c.em, total, sinal, saldo: total - sinal, saldoEm: c.saldoEm || null,
        semComissao: sem.has(b.id), comissao: sem.has(b.id) ? 0 : Math.round(total * taxaDaVenda.pct / 100),
        pct: sem.has(b.id) ? 0 : taxaDaVenda.pct, taxaGuardada: taxaDaVenda.guardada,
        taxa: c.origem === 'pix' ? Math.round(sinal * pctPix) : 0 }
      // Dividido na hora: valem a comissão descontada e o valor que caiu na conta da agência.
      if (c.direto) Object.assign(linha, { direto: true, comissao: c.direto.turiva, pct: c.direto.pct, taxaGuardada: true,
        ...(c.direto.liquido != null ? { taxa: Math.max(0, sinal - c.direto.turiva - c.direto.liquido) } : {}) })
      return [linha]
    })
  } catch (e) {
    // O Financeiro continua abrindo com o restante; o motivo fica no log.
    console.error('[razao-sinal] leitura falhou:', e?.code || '', e?.message)
    aoFalhar?.(e)
    return []
  }
}

/**
 * Antes de mudar uma taxa: grava em cada venda já confirmada a taxa que valeu nela.
 * Sem isto, as vendas antigas (de antes de a taxa ser guardada no pagamento) mudariam
 * de valor no Financeiro junto com o cadastro. Se falhar, sobe o erro e quem chamou
 * não muda a taxa. As pagas há menos de um dia ficam para o próprio aviso do
 * pagamento, que usa a mesma chave: não basta ignorá-las e mudar a taxa, pois
 * o aviso faria a venda antiga usar a nova taxa. Aguarde a confirmação do aviso.
 */
export async function guardarTaxasDasVendas({ operadorId = null, db = supabase, agora = Date.now() } = {}) {
  const vendas = (await reservasDeSinal({ operadorId, db, aoFalhar: (e) => { throw e } })).filter((r) => !r.taxaGuardada)
  if (vendas.some((r) => r.origem !== 'whatsapp' && agora - Date.parse(r.em) <= 24 * 3600e3)) {
    const erro = new Error('Ainda há pagamento recente com a taxa em conferência. Aguarde e tente novamente para preservar o valor de cada venda.');
    erro.code = 'TAXA_PENDENTE';
    throw erro;
  }
  const linhas = vendas.map((r) => ({
    gateway_event_id: chaveDoAviso(r.booking.id), event_name: 'sinal.taxa_guardada',
    event_payload_json: { booking_id: r.booking.id, origem: r.origem, pct: r.pct },
    processing_status: 'processed', processed_at: new Date(agora).toISOString(),
  }))
  // A UNIQUE desta coluna é parcial, e o upsert não a enxerga: insere em lotes e, se
  // alguém gravou uma destas no meio do caminho, repete uma por uma pulando a repetida.
  for (let i = 0; i < linhas.length; i += LOTE) {
    const lote = linhas.slice(i, i + LOTE), { error } = await db.from('payment_events').insert(lote)
    if (!error) continue
    if (error.code !== '23505') throw error
    for (const l of lote) {
      const { error: e } = await db.from('payment_events').insert(l)
      if (e && e.code !== '23505') throw e
    }
  }
  return vendas.length
}

// Taxa do Pix no Mercado Pago (parte do valor, ex.: 0.0099).
export const fracaoDoPix = (v) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : 0.0099)

/**
 * Parte do sinal que a Turiva passa para a agência, em centavos: o que sobra da
 * comissão, que é % do valor TOTAL. Na venda da loja própria (plano Completo) não há
 * comissão, e a taxa do Mercado Pago sai da parte da agência. Também sai dela quando o
 * sinal é dividido na hora (`direto`): a cobrança é da conta da agência.
 */
export const taxaDaAgencia = (r) => (r.semComissao || r.direto ? r.taxa : 0)
export const repasseDoSinal = (r) => Math.max(0, r.sinal - Math.min(r.comissao, r.sinal) - taxaDaAgencia(r))

/** As mesmas reservas como linhas do razão, prontas para somar com as antigas. */
export async function razaoSinal(filtro = {}) {
  return (await reservasDeSinal(filtro)).flatMap(linhasDaReserva)
}

export function linhasDaReserva(r) {
  const b = r.booking, reais = (c) => Math.round(c) / 100
  // A comissão sai do sinal; se for maior que ele, o resto fica no saldo.
  const comSinal = Math.min(r.comissao, r.sinal), comSaldo = Math.min(r.comissao - comSinal, r.saldo)
  const base = (gateway_name, payment_method, presencial) => ({
    booking_id: b.id, region_id: b.region_id, financial_status: 'pending', leg_id: null, presencial, do_sinal: true, ...(r.semComissao ? { sem_comissao: true } : {}), ...(r.direto ? { direto: true } : {}),
    effective_date: diaJeri(r.em), created_at: new Date(r.em).toISOString(),
    payments: { gateway_name, payment_method, paid_at: r.em },
    bookings: { booking_code: b.booking_code, operator_id: b.operator_id, service_type: b.service_type, service_id: b.service_id, created_at: b.created_at },
  })
  const bloco = (b0, bruto, taxa, comissao) => [
    ['booking_gross', bruto, 'inflow'], [taxaDaAgencia(r) ? 'taxa_agencia' : 'gateway_fee', taxa, 'outflow'], ['booking_net', bruto - taxa, 'inflow'],
    ['commission_platform', comissao, 'outflow'], ['payout_operator', bruto - comissao - (taxaDaAgencia(r) ? taxa : 0), 'outflow'],
  ].filter(([, v]) => v > 0).map(([entry_type, v, direction]) => ({ ...b0, entry_type, amount: reais(v), direction }))
  return [
    ...bloco(base(r.origem === 'pix' ? 'mercado_pago' : 'whatsapp', r.origem === 'pix' ? 'pix' : 'externo', false), r.sinal, r.taxa, comSinal),
    ...bloco(base('embarque', 'embarque', true), r.saldo, 0, comSaldo),
  ]
}

/**
 * Reservas da fila de repasses sem pagamento integral: anexa o sinal como o
 * pagamento recebido. Sem isto, uma reserva paga por sinal e já concluída
 * aparecia como "aguardando pagamento".
 */
export async function comPagamentoDoSinal(linhas, db = supabase) {
  const lista = linhas || []
  if (!lista.some((b) => !(b.payments || []).some((p) => p.status === 'approved'))) return lista
  const porId = new Map((await reservasDeSinal({ db })).map((r) => [r.booking.id, r]))
  return lista.map((b) => {
    const r = porId.get(b.id)
    if (!r || (b.payments || []).some((p) => p.status === 'approved')) return b
    return { ...b,
      sinal: { total: r.total / 100, saldo: r.saldo / 100, comissao: r.comissao / 100, ...(r.semComissao || r.direto ? { taxa: r.taxa / 100 } : {}), ...(r.semComissao ? { sem_comissao: true } : {}), ...(r.direto ? { direto: true } : {}) },
      payments: [{ status: 'approved', gateway_name: r.origem === 'pix' ? 'mercado_pago' : 'whatsapp',
        amount_gross: r.sinal / 100, paid_at: r.em, split_operator_id: null }] }
  })
}
