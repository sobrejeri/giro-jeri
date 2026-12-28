// Cotação só existe onde alguém possa responder: agência ativa, em dia e num
// plano que atende cotação. Sem ela, a cidade segue só com os valores fixos.
import { supabase } from '../supabase.js';
import { agenciasParadas } from './catalogoAgencia.js';
import { agenciasSemCotacao } from './mensalidade.js';
import { exigirQuemFaca, modaisDasCotacoes } from './modalidades.js';
import { exigirAgencia, temAgencia } from './regionScope.js';

const naoRespondem = async () => (await Promise.all([agenciasParadas(), agenciasSemCotacao()])).flat();
export const SEM_QUEM_COTE = 'Ainda não há agência respondendo cotações nesta cidade. Escolha outra cidade ou um serviço com valor fixo.';
export const exigirQuemCote = (cidade) => exigirAgencia(supabase, cidade, naoRespondem, SEM_QUEM_COTE);
/** O meio pedido (voo, buggy…) precisa ter quem faça na cidade e responda cotação. */
export async function exigirQuemFacaCotacao(cidade, servico) {
  const meios = await modaisDasCotacoes([{ ...servico, id: 'pedido' }], supabase).then((m) => m.get('pedido'), () => new Set());
  await exigirQuemFaca([{ cidade, meios }], naoRespondem);
}

/** Tira da vitrine da cidade o serviço sob cotação que ninguém responderia. */
export async function semCotacaoOrfa(linhas, cidade) {
  if (!cidade || !(linhas || []).some((l) => l.quote_only)) return linhas;
  const ok = await temAgencia(supabase, cidade, naoRespondem).catch((e) => { console.error('[cotacao] agência na cidade:', e.message); return true; });
  return ok ? linhas : linhas.filter((l) => !l.quote_only);
}
