// Uso exclusivo do servidor de homologação. Nenhum dado vem do navegador.
export function criarRepositorioVinculoSinalHml({db}){
  async function inserir(tabela,linha){
    const {error}=await db.from(tabela).insert(linha);
    if(error) throw error;
  }
  async function ler(tabela,coluna,id){
    const {data,error}=await db.from(tabela).select(coluna).eq('tentativa_id',id).maybeSingle();
    if(error) throw error;
    return data;
  }
  return {
    registrarJanela:({tentativaId,iniciadoEmMs,aprovadoAteMs})=>
      inserir('booking_sinal_janelas_hml',{tentativa_id:tentativaId,
        iniciado_em:new Date(iniciadoEmMs).toISOString(),aprovar_ate:new Date(aprovadoAteMs).toISOString()}),
    vincularReferencia:({tentativaId,idExterno})=>
      inserir('booking_sinal_referencias_hml',{tentativa_id:tentativaId,referencia_mp:idExterno}),
    async lerVinculo(tentativaId){
      const [janela,referencia]=await Promise.all([
        ler('booking_sinal_janelas_hml','aprovar_ate',tentativaId),
        ler('booking_sinal_referencias_hml','referencia_mp',tentativaId),
      ]);
      if(!janela||!referencia)return null;
      return {idExterno:referencia.referencia_mp,aprovadoAteMs:janela.aprovar_ate instanceof Date ? janela.aprovar_ate.getTime() : janela.aprovar_ate instanceof Date ? janela.aprovar_ate.getTime() : Date.parse(janela.aprovar_ate)};
    },
  };
}
