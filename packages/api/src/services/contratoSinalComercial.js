// Contrato puro entre uma tentativa comercial persistida e a conciliação.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const referenciaSinalComercial=/^turiva-sinal:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function cents(n){return Number.isSafeInteger(n)&&n>0;}
function time(n){return typeof n==='string'&&/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(n)?Date.parse(n):NaN;}
export function prepararSinalComercial({plano,tentativa}={}){
 if(!UUID.test(plano?.reserva??'')||tentativa?.reserva!==plano.reserva||!UUID.test(tentativa.id??'')
   || plano.gateway!=='mercado_pago'||plano.moeda!=='BRL'||plano.maxParcelas!==1||plano.taxaBps!==1500
   || ![plano.totalCentavos,plano.sinalCentavos,plano.saldoCentavos].every(cents)
   || plano.totalCentavos-plano.sinalCentavos!==plano.saldoCentavos
   || (BigInt(plano.totalCentavos)*1500n+5000n)/10000n!==BigInt(plano.sinalCentavos)
   || tentativa.valorCentavos!==plano.sinalCentavos||tentativa.moeda!=='BRL'
   || !/^[1-9][0-9]{0,19}$/.test(tentativa.recebedorMp??'')
   || typeof tentativa.liveMode!=='boolean'
   || !['pix','credito_1x'].includes(tentativa.metodo)||tentativa.parcelas!==(tentativa.metodo==='pix'?0:1))
   throw Error('Tentativa comercial incompatível com o plano');
 const ocorrido=time(tentativa.criadoEm), limite=time(tentativa.limitePgtoEm);
 if(!Number.isFinite(ocorrido)||!Number.isFinite(limite)||limite<=ocorrido)throw Error('Janela do sinal inválida');
 const referencia='turiva-sinal:'+tentativa.id;
 return {
   chaveIdempotencia:tentativa.id,
   dadosGateway:{transaction_amount:plano.sinalCentavos/100,external_reference:referencia,
     ...(tentativa.metodo==='pix'?{payment_method_id:'pix'}:{installments:1})},
   vinculo:{reserva:plano.reserva,referencia,recebedor_mp:String(tentativa.recebedorMp),valor_centavos:plano.sinalCentavos,
      live_mode:tentativa.liveMode,metodo:tentativa.metodo,criado_em:tentativa.criadoEm,limite_pgto_em:tentativa.limitePgtoEm}
 };
}
