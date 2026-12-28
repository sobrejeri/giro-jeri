// Cidade que identifica a agência nas publicações e no perfil: a que ela escreveu
// em Minha loja; sem isso, a que ela atende, quando é uma só. Com várias e sem
// escolha, não há uma cidade certa para mostrar: fica vazio.
import { lerLoja } from '../lib/lojaAgencia.js';

/** Map(id da agência → cidade). Só entra quem tem uma cidade conhecida. */
export async function cidadesDasAgencias(ids, db) {
  const cidades = new Map(), lista = [...new Set((ids || []).filter(Boolean))];
  if (!lista.length) return cidades;
  const { data, error } = await db.from('users').select('id, region_ids, store_settings').in('id', lista);
  if (error) throw error;
  const unicas = new Map();
  for (const u of data || []) {
    const escrita = lerLoja(u.store_settings).city;
    if (escrita) cidades.set(u.id, escrita);
    else if (u.region_ids?.length === 1) unicas.set(u.id, u.region_ids[0]);
  }
  if (unicas.size) {
    const { data: regioes, error: e } = await db.from('regions').select('id, name').in('id', [...new Set(unicas.values())]);
    if (e) throw e;
    const nome = new Map((regioes || []).map((r) => [r.id, r.name]));
    for (const [id, regiao] of unicas) if (nome.get(regiao)) cidades.set(id, nome.get(regiao));
  }
  return cidades;
}
