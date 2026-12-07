import { canMarkSharedTourAgendaOnly, evaluateSharedTourAgendaOperator, readSharedTourAgendaCatalog, validDeparture } from './sharedTourAgenda.js'

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i
const readTime = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value)) return NaN
  const n = Date.parse(value)
  return Number.isFinite(n) && new Date(n).toISOString() === value.replace(/Z$/, '.000Z') ? n : NaN
}

export function readScopedSharedTourAgenda(env = process.env, now = Date.now()) {
  if (env.SHARED_TOUR_AGENDA_ENABLED !== 'true') return null
  try {
    const scope = JSON.parse(env.SHARED_TOUR_AGENDA_SCOPE || 'null')
    if (!scope || !uuid.test(scope.operatorId || '') || !validDeparture(scope.departure)) return null
    const opens = readTime(scope.opensAt), expires = readTime(scope.expiresAt)
    return Number.isFinite(opens) && Number.isFinite(expires) && expires > opens
      && expires - opens <= 30 * 60 * 1000 && now >= opens && now < expires ? scope : null
  } catch { return null }
}

export async function getScopedAgendaOperator(db, booking, operatorId, { includePhone = false } = {}) {
  if (!operatorId || operatorId !== booking.shared_tour_agenda_operator_id) return null
  try {
    const [u,m] = await Promise.all([
      db.from('users').select('id,is_active,user_type,operator_segment,region_ids' + (includePhone ? ',phone' : '')).eq('id',operatorId).maybeSingle(),
      db.from('service_modals').select('id').eq('slug','terrestre').maybeSingle(),
    ])
    if (u.error || m.error || !m.data?.id || u.data?.user_type !== 'operator'
      || u.data.operator_segment === 'parking' || !Array.isArray(u.data.region_ids)) return null
    const preferences = await db.from('operator_service_preferences').select('is_active')
      .eq('operator_id',operatorId).eq('entity_type','modal').eq('entity_id',m.data.id)
    if (preferences.error || !Array.isArray(preferences.data)) return null
    const decision = evaluateSharedTourAgendaOperator(booking,{
      active:u.data.is_active,regionIds:new Set(u.data.region_ids),
      servesRoad:!preferences.data.some(p=>p.is_active !== true),
    })
    return decision === 'eligible' ? {id:u.data.id,...(includePhone ? {phone:u.data.phone} : {})} : null
  } catch { return null }
}

// Only the normal single-request entry point calls this; all existing
// authentication, cutoff, pricing and payment controls are left in place.
export async function planScopedSharedTourAgendaInsert(db, booking, vehicles, {env=process.env, now=Date.now()}={}) {
  const scope = readScopedSharedTourAgenda(env,now)
  if (!scope || booking.service_type !== 'tour' || booking.booking_mode !== 'shared'
    || booking.status_commercial !== 'awaiting_acceptance') return {}
  const actual = validDeparture({tourId:booking.service_id,regionId:booking.region_id,date:booking.service_date,time:booking.service_time})
  const expected = validDeparture(scope.departure)
  if (!actual || !expected || !actual.every((v,i)=>v===expected[i])) return {}
  const unavailable = () => Object.assign(new Error('Confira o horário e a disponibilidade de atendimento deste passeio.'),{status:409})
  const catalog = await readSharedTourAgendaCatalog(db,scope.departure)
  if (!canMarkSharedTourAgendaOnly({enabled:true,scope:scope.departure,booking:{...booking,vehicles},catalog})) throw unavailable()
  const fields = {shared_tour_agenda_only:true,shared_tour_agenda_operator_id:scope.operatorId}
  if (!(await getScopedAgendaOperator(db,{...booking,...fields},scope.operatorId))) throw unavailable()
  return fields
}

// The feature may be off while existing marked records still need the scoped
// route. Only a confirmed missing migration is a legacy fallback.
export async function scopedAgendaRows(db, ids) {
  const known = new Map()
  const unique = [...new Set(ids.filter(Boolean))]
  for (let i=0;i<unique.length;i+=100) {
    const batch = unique.slice(i,i+100)
    const {data,error} = await db.from('bookings')
      .select('id,service_type,booking_mode,region_id,order_group_id,shared_tour_agenda_only,shared_tour_agenda_operator_id')
      .in('id',batch)
    if (error?.code === '42703' && /shared_tour_agenda_only|shared_tour_agenda_operator_id/.test(error.message || '')) return known
    if (error || !Array.isArray(data)) throw new Error('agenda_scope_unverified')
    for (const row of data) if (row.shared_tour_agenda_only === true) known.set(row.id,row)
  }
  return known
}
