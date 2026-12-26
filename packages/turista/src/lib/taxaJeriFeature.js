export const TAXA_JERI_HML = import.meta.env.VITE_TAXA_JERI_HOMOLOGACAO === 'true'
export const THIRD_SERVICE = TAXA_JERI_HML ? '/taxa-turismo' : '/estacionamento'
export const TAXA_DRAFT_KEY = 'turiva-taxa-hml-draft'
export const TAXA_DRAFT_TTL = 30*60*1000
export function limparRascunhoTaxaExpirado(now=Date.now()){
  try{
    const raw=sessionStorage.getItem(TAXA_DRAFT_KEY)
    if(!raw)return
    const {at}=JSON.parse(raw)
    if(!Number.isFinite(at)||now-at>=TAXA_DRAFT_TTL||!TAXA_JERI_HML)sessionStorage.removeItem(TAXA_DRAFT_KEY)
  }catch{try{sessionStorage.removeItem(TAXA_DRAFT_KEY)}catch{}}
}
