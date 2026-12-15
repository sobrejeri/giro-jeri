// Visão de leitura do piloto. Nenhum documento fiscal, cobrança ou despacho.
const estados=['aguardando_emissao','em_revisao','pix_privado_gerado','sinal_real_confirmado'];
export function montarResumoFinanceiroPilotoSinal(estado,papel){
  const sinal=estado?.sinalCentavos,saldo=estado?.saldoPresencialCentavos;
  if(!estados.includes(estado?.estado)||!Number.isSafeInteger(sinal)||!Number.isSafeInteger(saldo)||
    sinal<=0||saldo<=0||!Number.isSafeInteger(sinal+saldo)||!['admin','tourist'].includes(papel))return null;
  const confirmou=estado.estado==='sinal_real_confirmado';
  return {
    tipo:papel==='admin'?'previa_ordem_servico':'comprovante_piloto',
    ambiente:'piloto_privado', moeda:'BRL',
    totalCentavos:estado.sinalCentavos+estado.saldoPresencialCentavos,
    sinal:{centavos:estado.sinalCentavos,recebedor:'Turiva',estado:confirmou?'confirmado':'nao_confirmado'},
    saldo:{centavos:estado.saldoPresencialCentavos,recebedor:'Executador',momento:'no embarque',estado:'demonstrativo_nao_cobrar'},
  };
}
