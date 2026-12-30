// Cotação só existe onde alguém possa responder: agência ativa, em dia e num
// plano que atende cotação. Sem ela, a cidade segue só com os valores fixos.
import { supabase } from '../supabase.js';
import { agenciasParadas } from './catalogoAgencia.js';
import { agenciasSemCotacao } from './mensalidade.js';
import { donosDosServicos } from './escolhas.js';
import { agenciasQueFazem, exigirQuemFaca, modaisDasCotacoes } from './modalidades.js';
import { exigirAgencia, temAgencia } from './regionScope.js';

export const naoRespondem = async () => (await Promise.all([agenciasParadas(), agenciasSemCotacao()])).flat();
export const SEM_QUEM_COTE = 'Ainda não há agência respondendo cotações nesta cidade. Escolha outra cidade ou um serviço com valor fixo.';
export const exigirQuemCote = (cidade) => exigirAgencia(supabase, cidade, naoRespondem, SEM_QUEM_COTE);
/** O meio pedido (voo, buggy…) precisa ter quem faça na cidade e responda cotação. */
export async function exigirQuemFacaCotacao(cidade, servico) {
  const meios = await modaisDasCotacoes([{ ...servico, id: 'pedido' }], supabase).then((m) => m.get('pedido'), () => new Set());
  // Serviço criado por agência vai para quem criou: não depende das outras.
  const dono = servico?.service_id ? await donosDosServicos([servico]).catch(() => new Map([[1, 1]])) : new Map();
  await exigirQuemFaca([{ cidade, meios, servico: dono.size ? null : servico }], naoRespondem);
}
/** Quem responderia, na cidade, a cotação deste serviço da Turiva: [id]. */
export const quemCota = (cidade, servico, meio) => agenciasQueFazem(cidade, [meio].filter(Boolean), servico, naoRespondem);

/** Tira da vitrine da cidade o serviço sob cotação que ninguém responderia. */
export async function semCotacaoOrfa(linhas, cidade) {
  if (!cidade || !(linhas || []).some((l) => l.quote_only)) return linhas;
  const ok = await temAgencia(supabase, cidade, naoRespondem).catch((e) => { console.error('[cotacao] agência na cidade:', e.message); return true; });
  return ok ? linhas : linhas.filter((l) => !l.quote_only);
}
