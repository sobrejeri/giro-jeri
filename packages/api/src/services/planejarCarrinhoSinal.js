// Ensaio puro com itens autorizados pelo servidor. Não cria cobranças.
export function planejarCarrinhoSinal(itens) {
 if(!Array.isArray(itens)||!itens.length||itens.length>100)throw Error('Itens inválidos');
 const ids=new Set(), grupos=new Map(), separados=[];
 for(const i of itens){
   if(typeof i?.id!=='string'||!i.id||ids.has(i.id)||!Number.isSafeInteger(i.totalCentavos)||i.totalCentavos<4)
    throw Error('Preço ou item inválido');
   ids.add(i.id);
   if(i.tipo==='parking'){
     if(i.grupo!=null)throw Error('Estacionamento não integra combo');
     separados.push([i]);continue;
   }
   if(!['tour','transfer'].includes(i.tipo)||i.aceito!==true)
     throw Error('Serviço sem aceite');
   if(i.grupo==null){separados.push([i]);continue;}
   if(typeof i.grupo!=='string'||!i.grupo.trim())throw Error('Grupo inválido');
   if(!grupos.has(i.grupo))grupos.set(i.grupo,[]);
   grupos.get(i.grupo).push(i);
 }
 return [...separados,...grupos.values()].map(itens=>{
   const linhas=itens.map(i=>({id:i.id,total:BigInt(i.totalCentavos),sinal:BigInt(i.totalCentavos)*1500n/10000n,
     resto:BigInt(i.totalCentavos)*1500n%10000n}));
   const total=linhas.reduce((v,i)=>v+i.total,0n);
   if(total>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Total fora do limite');
   const sinal=(total*1500n+5000n)/10000n;
   const faltam=Number(sinal-linhas.reduce((v,i)=>v+i.sinal,0n));
   const ordem=[...linhas].sort((a,b)=>a.resto===b.resto?(a.id<b.id?-1:1):a.resto>b.resto?-1:1);
   ordem.slice(0,faltam).forEach(i=>i.sinal++);
   return {tipo:itens[0].tipo==='parking'?'estacionamento':itens[0].grupo!=null?'combo_turismo':'avulso',
     sinalCentavos:Number(sinal),saldoCentavos:Number(total-sinal),cobrancaHabilitada:false,
     itens:linhas.map(i=>({id:i.id,sinalCentavos:Number(i.sinal),saldoCentavos:Number(i.total-i.sinal)}))};
 });
}
