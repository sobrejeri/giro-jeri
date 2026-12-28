const legLabels = { ida: 'Ida', volta: 'Volta' }

export function transferGroupLeg(q) {
  if (q?._kind !== 'transfer' || typeof q.group_id !== 'string' || !q.group_id.trim()) return null
  if (q.group_leg !== 'ida' && q.group_leg !== 'volta') return null
  return q.group_leg
}

export function transferLegLabel(q) { return legLabels[transferGroupLeg(q)] || null }

// This controls presentation only. No action may use the group identifier.
export function operatorQuoteRows(quotes) {
  const groups = new Map()
  const rows = []
  for (const q of quotes) {
    const leg = transferGroupLeg(q)
    if (!leg) {
      rows.push({ key: `quote-${q._kind}-${q.id}`, quotes: [q] })
      continue
    }
    let row = groups.get(q.group_id)
    if (!row) {
      row = { key: `transfer-group-${q.group_id}`, groupId: q.group_id, quotes: [] }
      groups.set(q.group_id, row)
      rows.push(row)
    }
    if (!row.quotes.some((item) => item.id === q.id)) row.quotes.push(q)
  }
  for (const group of groups.values()) {
    group.quotes.sort((a, b) => (a.group_leg === 'volta') - (b.group_leg === 'volta'))
  }
  return rows
}


export function completeTransferGroup(row) {
  return !!row?.groupId && row.quotes?.length === 2 &&
    row.quotes[0].group_leg === 'ida' && row.quotes[1].group_leg === 'volta' &&
    row.quotes.every(q => q.group_id === row.groupId && q._kind === 'transfer')
}
