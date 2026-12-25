// ── services/idaVolta.js ────────────────────────────────
// Ida e volta: cada trecho é uma reserva própria, com a sua OS, motorista e
// valor. Aqui só se descobre que uma reserva faz par com outra, para a OS dizer
// "Ida" ou "Volta" e citar o outro trecho.
//
// O par vem de um destes lugares:
//  1. grupo de cotações (pedido feito no site);
//  2. pedido na loja de uma agência: as duas cotações entram no mesmo instante e
//     cada uma cita a outra nas observações;
//  3. carrinho: dois translados do mesmo pedido com o trajeto invertido.
const COTACAO = 'id, user_id, booking_id, status, expires_at, created_at, origin_place_name, destination_place_name, service_date, service_time, special_notes'
const RESERVA = 'id, booking_code, user_id, order_group_id, service_type, origin_text, destination_text, service_date, service_time, status_commercial, status_operational'
const NOTA = { ida: /Também pediu a volta: /, volta: /Volta do translado de / }
const OUTRO = { ida: 'volta', volta: 'ida' }

const hojeNoCeara = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Fortaleza' })
const quando = (r) => `${r.service_date}T${String(r.service_time || '').slice(0, 5)}`

// Trecho que não vai acontecer (cancelado, recusado, vencido) não é citado: para
// quem lê a OS, o serviço é só de um trecho.
function situacao(reserva, cotacao, hoje) {
  const alvo = reserva || cotacao
  if (reserva) {
    if (reserva.status_commercial === 'cancelled' || reserva.status_operational === 'cancelled') return null
    if (reserva.status_operational === 'completed') return 'finalizada'
    if (reserva.status_commercial === 'paid') return 'confirmada'
  } else {
    if (!['pending_quote', 'quoted', 'accepted'].includes(cotacao.status)) return null
    if (cotacao.expires_at && new Date(cotacao.expires_at) < new Date()) return null
  }
  return String(alvo.service_date) < hoje ? null : 'pendente'
}

const resumo = (direcao, reserva, cotacao, hoje) => {
  const s = situacao(reserva, cotacao, hoje)
  if (!s) return null
  const alvo = reserva || cotacao
  return { direcao, situacao: s, codigo: s === 'pendente' ? null : reserva.booking_code,
    origem: cotacao?.origin_place_name || alvo.origin_text || null, destino: cotacao?.destination_place_name || alvo.destination_text || null,
    data: alvo.service_date, hora: alvo.service_time ? String(alvo.service_time).slice(0, 5) : null }
}

const ler = async (consulta) => { const { data, error } = await consulta; if (error) throw error; return data || [] }

async function pelasCotacoes(db, ids) {
  const minhas = await ler(db.from('transfer_quotes').select(COTACAO).in('booking_id', ids))
  if (!minhas.length) return []
  const pares = []
  let pernas = []
  try {
    const da = await ler(db.from('turiva_transfer_quote_group_legs').select('quote_id, group_id, direction').in('quote_id', minhas.map((q) => q.id)))
    if (da.length) pernas = await ler(db.from('turiva_transfer_quote_group_legs').select('quote_id, group_id, direction').in('group_id', da.map((p) => p.group_id)))
  } catch { /* banco sem os grupos de cotação */ }
  const doGrupo = new Map(pernas.map((p) => [p.quote_id, p]))
  const parceiros = new Map()
  const idsParceiros = pernas.map((p) => p.quote_id)
  if (idsParceiros.length) for (const q of await ler(db.from('transfer_quotes').select(COTACAO).in('id', idsParceiros))) parceiros.set(q.id, q)

  const daLoja = []
  for (const q of minhas) {
    const p = doGrupo.get(q.id)
    if (p) {
      const outra = parceiros.get(pernas.find((x) => x.group_id === p.group_id && x.quote_id !== q.id)?.quote_id)
      if (outra) pares.push([q, p.direction, outra])
    } else {
      const direcao = ['ida', 'volta'].find((d) => NOTA[d].test(q.special_notes || ''))
      if (direcao) daLoja.push([q, direcao])
    }
  }
  if (daLoja.length) {
    const candidatas = await ler(db.from('transfer_quotes').select(COTACAO)
      .in('user_id', [...new Set(daLoja.map(([q]) => q.user_id))]).in('created_at', [...new Set(daLoja.map(([q]) => q.created_at))]))
    for (const [q, direcao] of daLoja) {
      const outra = candidatas.find((c) => c.id !== q.id && c.user_id === q.user_id && c.created_at === q.created_at
        && c.origin_place_name === q.destination_place_name && c.destination_place_name === q.origin_place_name && NOTA[OUTRO[direcao]].test(c.special_notes || ''))
      if (outra) pares.push([q, direcao, outra])
    }
  }
  const comReserva = pares.map(([, , o]) => o.booking_id).filter(Boolean)
  const reservas = new Map(comReserva.length ? (await ler(db.from('bookings').select(RESERVA).in('id', comReserva))).map((b) => [b.id, b]) : [])
  return pares.map(([q, direcao, outra]) => [q.booking_id, direcao, reservas.get(outra.booking_id) || null, outra])
}

async function peloCarrinho(db, ids) {
  const minhas = (await ler(db.from('bookings').select(RESERVA).in('id', ids))).filter((b) => b.service_type === 'transfer' && b.order_group_id)
  if (!minhas.length) return []
  const pedido = await ler(db.from('bookings').select(RESERVA).in('order_group_id', [...new Set(minhas.map((b) => b.order_group_id))]))
  const pares = []
  for (const b of minhas) {
    const volta = pedido.filter((o) => o.id !== b.id && o.order_group_id === b.order_group_id && o.user_id === b.user_id && o.service_type === 'transfer'
      && b.origin_text && b.destination_text && o.origin_text === b.destination_text && o.destination_text === b.origin_text)
    // Mais de um trajeto invertido no mesmo pedido: não dá para saber o par.
    if (volta.length === 1 && quando(volta[0]) !== quando(b)) pares.push([b.id, quando(b) < quando(volta[0]) ? 'ida' : 'volta', volta[0], null])
  }
  return pares
}

/** Map(booking_id → { direcao: 'ida'|'volta', outro: {...} }). Nunca derruba a OS. */
export async function trechosDasReservas(db, ids, hoje = hojeNoCeara()) {
  const mapa = new Map()
  const lista = [...new Set((ids || []).filter(Boolean))]
  for (let i = 0; i < lista.length; i += 100) {
    const parte = lista.slice(i, i + 100)
    for (const buscar of [pelasCotacoes, peloCarrinho]) {
      try {
        const faltam = parte.filter((id) => !mapa.has(id))
        if (!faltam.length) continue
        for (const [id, direcao, reserva, cotacao] of await buscar(db, faltam)) {
          const outro = resumo(OUTRO[direcao], reserva, cotacao, hoje)
          if (outro) mapa.set(id, { direcao, outro })
        }
      } catch (e) { console.error('[ida-volta] par não lido:', e?.code || e?.message) }
    }
  }
  return mapa
}
