// O que cada agência pode fazer, por tipo de serviço. Quem escolhe é a Turiva, no Admin:
// uma agência que só aluga veículos fica sem passeios e translados, e a que não aluga
// fica sem o aluguel. Guardado em users.store_settings.servicos_bloqueados.
export const TIPOS_LIBERAVEIS = { tour: 'Passeios', transfer: 'Translados', rental: 'Aluguel de veículos' };
/** Só os tipos que existem, sem repetir e sempre na mesma ordem. */
export const lerBloqueados = (v) => (Array.isArray(v) ? Object.keys(TIPOS_LIBERAVEIS).filter((t) => v.includes(t)) : []);
export const TIPO_BLOQUEADO = 'Este tipo de serviço não está liberado para a sua agência. Fale com a Turiva.';

/**
 * As telas que a loja mostra: { passeios, transfers, aluguel }. Cada uma é a lista de cidades
 * em que há o que mostrar (vazia = a tela não aparece) ou `true`, em qualquer cidade.
 * `passeios` e `rotas` são os serviços dela; null = não deu para ler, ou a loja ainda está
 * sendo montada. Com tudo desligado, fica a primeira tela que ela pode ter.
 */
export function telasDaLoja({ cidades = [], passeios, rotas, alugueis, bloqueados }) {
  const sem = bloqueados || [];
  const onde = (tipo, lista) => {
    if (sem.includes(tipo)) return [];
    if (!lista || !cidades.length) return !lista || lista.length ? true : [];
    return cidades.filter((c) => lista.some((x) => {
      if(Array.isArray(x?.regioes_exibicao))return x.regioes_exibicao.includes(c);
      const r = [x?.region_id, ...(Array.isArray(x?.region_ids) ? x.region_ids : [])].filter(Boolean);
      return !r.length || r.includes(c);
    }));
  };
  const telas = { passeios: onde('tour', passeios), transfers: onde('transfer', rotas), aluguel: alugueis?.length ? true : [] };
  if (Object.values(telas).every((t) => t !== true && !t.length)) telas[!sem.includes('tour') ? 'passeios' : !sem.includes('transfer') ? 'transfers' : 'aluguel'] = true;
  return telas;
}
