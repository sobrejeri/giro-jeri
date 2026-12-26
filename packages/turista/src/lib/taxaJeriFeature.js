export const TAXA_JERI_HML = import.meta.env.VITE_TAXA_JERI_HOMOLOGACAO === 'true'
export const THIRD_SERVICE = TAXA_JERI_HML ? '/taxa-turismo' : '/estacionamento'
