// Preparação da baixa de um piloto que expirou sem Pix localizado.
// Não é chamada por rota, webhook ou job. Nunca emite cobrança.
const NUM=/^[0-9]{1,32}$/;
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function criarVerificadorEncerramentoPixPrivado({buscarControleReal,buscarReferencia,encerrar,recebedorId,
  controleId,now=Date.now,pausaMs=5000,aguardar=(ms)=>new Promise(r=>setTimeout(r,ms))}){
  const estado=e=>({estado:e});
  return async ({reservaId,tentativaId,venceMs})=>{
    if(!UUID.test(reservaId??'')||!UUID.test(tentativaId??'')||
      !NUM.test(String(recebedorId??''))||!NUM.test(String(controleId??''))||!Number.isSafeInteger(venceMs))
      return estado('invalido');
    if(now()<venceMs+5*60_000)return estado('aguardar_vencimento_e_folga');
    const ref='sinal-piloto-real:'+tentativaId;
    try{
      const c=await buscarControleReal(String(controleId));
      if(c?.live_mode!==true||String(c.id)!==String(controleId)||String(c.collector_id)!==String(recebedorId)||c.currency_id!=='BRL')
        return estado('conta_real_nao_verificada');
      for(let i=0;i<2;i++){
        if(i)await aguardar(pausaMs);
        const resultado=await buscarReferencia(ref);
        if(!Array.isArray(resultado?.results))return estado('consulta_inconclusiva');
        if(resultado.results.length>0)return estado('revisar_cobranca_localizada');
        if(resultado.paging?.total!==0)return estado('consulta_inconclusiva');
      }
      const ok=await encerrar({reservaId,tentativaId,verificadoEm:new Date(now()).toISOString()});
      return estado(ok===true?'encerrada_sem_cobranca':'encerramento_inconclusivo');
    }catch{return estado('consulta_inconclusiva');}
  };
}
