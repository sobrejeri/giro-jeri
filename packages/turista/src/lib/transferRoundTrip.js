import { draftFromRoute } from './cartDraft.js'
import { ehSobCotacao } from './sobCotacao.js'

const pontual = s => String(s || '').trim().toLowerCase().normalize('NFC')
const comparavel = r => r?.id && r.transfer_id && r.is_active !== false && !ehSobCotacao(r)
const inversa = (ida, volta) => comparavel(ida) && comparavel(volta) && ida.id !== volta.id &&
  ida.transfer_id === volta.transfer_id &&
  !!pontual(ida.origin_name) && !!pontual(ida.destination_name) &&
  pontual(ida.origin_name) !== pontual(ida.destination_name) &&
  pontual(ida.origin_name) === pontual(volta.destination_name) &&
  pontual(ida.destination_name) === pontual(volta.origin_name)

// Nunca inventa trecho inverso nem cruza categorias. Se houver ambiguidade,
// mantém só ida, sem escolher silenciosamente um produto de retorno diferente.
export function voltaDoTransfer(ida, rotas) {
  const candidatas = [...new Map((rotas || []).filter(r => inversa(ida,r)).map(r => [r.id,r])).values()]
  return candidatas.length === 1 ? candidatas[0] : null
}

export function rascunhosIdaEVolta(ida, volta, opts) {
  if (!inversa(ida,volta)) return []
  const round_trip_key = ida.id + ':' + volta.id
  return [
    {...draftFromRoute(ida,opts), round_trip_key, round_trip_leg:'outbound'},
    {...draftFromRoute(volta,opts), round_trip_key, round_trip_leg:'return'},
  ]
}

export function ordemIdaEVoltaValida(items) {
  const idaPorChave = new Map(items.filter(i=>i.kind==='transfer'&&i.round_trip_key&&i.round_trip_leg==='outbound')
    .map(i=>[i.round_trip_key,i]))
  return items.every(volta=>{
    if(volta.kind!=='transfer'||volta.round_trip_leg!=='return')return true
    const ida=idaPorChave.get(volta.round_trip_key)
    if(!ida?.dateIso||!ida.time||!volta.dateIso||!volta.time)return true
    return (volta.dateIso+'T'+volta.time.slice(0,5))>(ida.dateIso+'T'+ida.time.slice(0,5))
  })
}

export function juntarRascunhosDeIdaEVolta(prev, rascunhos) {
  if(rascunhos.length!==2)return prev
  const ids=new Set(rascunhos.map(i=>i.id))
  const desvincular=new Set(prev.filter(i=>ids.has(i.id)&&i.round_trip_key).map(i=>i.round_trip_key))
  const existentes=new Map(prev.map(i=>[i.id,i]))
  const restantes=prev.filter(i=>!ids.has(i.id)).map(i=>{
    if(!desvincular.has(i.round_trip_key))return i
    const {round_trip_key,round_trip_leg,...avulso}=i
    return avulso
  })
  return [...restantes,...rascunhos.map(novo=>({...novo,...existentes.get(novo.id),
    round_trip_key:novo.round_trip_key,round_trip_leg:novo.round_trip_leg,savedAt:Date.now()}))]
}
