const instant = valor => typeof valor === 'string' &&
 /^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(valor)
 ? Date.parse(valor) : NaN;
const inteiroPositivo = n => Number.isSafeInteger(n) && n > 0;
const revisao = motivo => ({estado:'revisao_manual',motivo,estornoAutorizado:false});

// Avalia SOMENTE dados internos da reserva, do pagamento conciliado e da política
// aceita no fechamento. Uma decisão desta função nunca autoriza movimentar dinheiro.
export function avaliarCancelamentoSinal(dados, { ambiente } = {}) {
 // Fora do ensaio, a versão inicial não aplica prazo nem decide a devolução.
 if(ambiente!=='ensaio_descartavel')return revisao('revisao_manual_inicial');
 const { reserva, pedido, prova, politica } = dados ?? {};
 if(!reserva?.id || pedido?.reservaId!==reserva.id || prova?.reservaId!==reserva.id)
   return revisao('vinculo_nao_confirmado');
 if(reserva.statusExecucao!=='aguardando_inicio'||reserva.iniciadoEm!=null||reserva.saldoPresencialRegistrado!==false)
   return revisao('conferir_execucao');
 const inicio=instant(reserva.inicioEm),pedidoEm=instant(pedido.solicitadoEm),contratado=instant(reserva.contratadoEm);
 if(![inicio,pedidoEm,contratado].every(Number.isFinite)||pedidoEm<contratado||inicio<=pedidoEm)
   return revisao('conferir_horarios');
 if(!politica?.versao || politica.versao!==reserva.politicaAceita
    || !inteiroPositivo(politica.antecedenciaMinutos)||politica.antecedenciaMinutos>525600)
   return revisao('conferir_politica');
 const publicada=instant(politica.publicadaEm);
 if(!Number.isFinite(publicada)||publicada>contratado)
   return revisao('conferir_politica');
 if(!inteiroPositivo(reserva.sinalCentavos)||prova.estado!=='confirmado'||prova.moeda!=='BRL'||
    prova.valorCentavos!==reserva.sinalCentavos||prova.estornadoCentavos!==0)
   return revisao('conferir_pagamento');
 if(inicio-pedidoEm<politica.antecedenciaMinutos*60000)
   return revisao('fora_do_prazo_configurado');
 return {estado:'elegivel_sinal_integral',valorCentavos:reserva.sinalCentavos,versao:politica.versao,
    incluiSaldoPresencial:false,estornoAutorizado:false};
}
