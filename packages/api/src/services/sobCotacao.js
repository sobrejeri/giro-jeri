import { supabase } from '../supabase.js'
import { fixadoPorEla, precosDaLoja } from './precosAgencia.js'

// Passeio/rota SOB COTAÇÃO (migration 128) não tem valor fixo: a rota guarda
// um default_price que não vale (pode ser zero) e o passeio pode ter regras
// antigas no Motor de Preços. Reservar pelo fluxo normal cobraria esse valor;
// o pedido tem de ir pela cotação. Validado no SERVIDOR — a tela já leva para
// a cotação, mas regra só na tela é contornável chamando a API.
// Reserva vinda de cotação aceita aponta para a COTAÇÃO (service_id = id da
// cotação), não para o passeio/rota, e por isso nunca cai aqui.
// `agencia`: a dona da loja em que a compra acontece. Com valor definido por ela, o
// serviço tem preço fixo ali. No site oficial (MERCADO), basta uma agência da cidade
// (`regiao`) ter definido o valor.
export async function checkQuoteOnly({ service_type, service_id, agencia = null, regiao = null }) {
  if (!service_id) return null
  const tabela = service_type === 'tour' ? 'tours'
    : service_type === 'transfer' ? 'transfer_routes' : null
  if (!tabela) return null
  const { data, error } = await supabase.from(tabela).select('quote_only').eq('id', service_id).maybeSingle()
  if (error) return null   // migration 128 pendente: nada é sob cotação ainda
  if (!data?.quote_only) return null
  if (agencia && fixadoPorEla((await precosDaLoja(service_type, [service_id], { agencia, regiao })).get(service_id))) return null
  return 'Este serviço é sob cotação: peça o valor pela tela de cotação do app.'
}
