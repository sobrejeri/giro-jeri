// Modalidade é a fonte da separação. "Exclusivo" é um selo comercial, não o
// meio de transporte. Um helicóptero não exclusivo continua sendo aéreo.
const limpar = (valor) => String(valor || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
export function modalDaRota(rota) {
  const modal = limpar(rota?.transfers?.modal || rota?.modal)
  return modal || (rota?.transfers?.is_exclusive ? 'outros' : 'terrestre')
}
export const terrestre = (r) => modalDaRota(r) === 'terrestre'
export const aerea = (r) => modalDaRota(r) === 'aereo'
export const tituloModal = (modal) => ({ terrestre: 'Translados terrestres', aereo: 'Translados aéreos', aquatico: 'Translados aquáticos' }[modal] || 'Outros translados')
export const chaveModal = (modal) => ({ terrestre: 'transfersPg.landRoutes', aereo: 'transfersPg.airRoutes', aquatico: 'transfersPg.waterRoutes' }[modal] || 'transfersPg.otherRoutes')
export function gruposDeRotas(rotas = []) {
  const grupos = new Map()
  for(const r of rotas) {
    const modal = modalDaRota(r)
    // Modal legado/desconhecido não vira voo por acidente.
    if(!grupos.has(modal)) grupos.set(modal, { id: modal, modal, rotas: [] })
    grupos.get(modal).rotas.push(r)
  }
  const ordem = (x) => ({ terrestre: 0, aereo: 1, aquatico: 2 }[x] ?? 3)
  return [...grupos.values()].sort((a,b)=>ordem(a.modal)-ordem(b.modal))
}
export const buscaRota = (r, busca) => limpar(`${r.origin_name||''} ${r.destination_name||''} ${r.transfers?.name||''} ${tituloModal(modalDaRota(r))} ${(r.tags||[]).join(' ')}`).includes(limpar(busca))
