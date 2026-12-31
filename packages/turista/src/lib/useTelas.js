import { useTranslation } from 'react-i18next'
import { useRegion } from '../contexts/RegionContext'
import { CAMINHO_DA_TELA, telasDaqui, lojaAberta } from './lojaAberta'

/**
 * Quais telas de serviço existem aqui. No site oficial, todas (o aluguel, quando há veículo
 * na cidade). Na loja da agência, só as do que ela presta; `inicio` é a primeira delas.
 */
export function useTelas() {
  const { region } = useRegion(), { t } = useTranslation(), lista = telasDaqui(region?.id)
  const tem = (k) => !lista || lista.includes(k), duas = tem('passeios') && tem('transfers')
  return {
    daLoja: !!lista, passeios: tem('passeios'), transfers: tem('transfers'), aluguel: lista ? tem('aluguel') : null, vagas: !lista,
    inicio: lista ? CAMINHO_DA_TELA[lista[0]] : '/passeios',
    // A linha abaixo da marca, nos cabeçalhos.
    linha: lojaAberta()?.tag || (duas ? 'Passeios & Transfers' : lista.length === 1 && lista[0] === 'aluguel' ? t('aluguelPg.titulo')
      : lista.map((k) => t({ passeios: 'nav.tours', transfers: 'nav.transfers', aluguel: 'aluguelPg.aba' }[k])).join(' & ')),
  }
}
