// PostgREST limita a quantidade de linhas por consulta; regiões nacionais
// precisam de ordenação determinística e paginação, inclusive nas permissões.
export async function lerRegioes(consulta) {
  const resultado=[];
  const tamanho=1000;
  for(let inicio=0;;inicio+=tamanho){
    const q=consulta().order('id');
    // Adaptadores de teste e implementações sem limite não precisam de range.
    const paginado=typeof q.range==='function';
    const {data,error}=await (paginado?q.range(inicio,inicio+tamanho-1):q);
    if(error)throw error;
    resultado.push(...(data||[]));
    if(!paginado||(data||[]).length<tamanho)return resultado;
  }
}

// Busca de digitação: o mesmo catálogo serve a todas as contas; a seleção
// continua sendo autorizada/revalidada pelo banco em cada gravação.
let cacheBusca=null;
export function listarLocaisParaBusca(consulta){
  if(cacheBusca&&Date.now()-cacheBusca.em<30_000)return cacheBusca.promessa;
  const promessa=lerRegioes(consulta);cacheBusca={em:Date.now(),promessa};
  promessa.catch(()=>{if(cacheBusca?.promessa===promessa)cacheBusca=null});return promessa;
}
export const invalidarBuscaRegioes=()=>{cacheBusca=null};
