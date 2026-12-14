const brl=n=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(n/100);
const momentos={embarque:'no embarque',entrada:'na entrada',saida:'na saída',inicio:'no início'};
// Mesmo descritivo para a futura prévia do voucher e da ordem de serviço.
// `conciliacao` é resultado interno do servidor; não receber do navegador.
export function descreverSinalEmTeste({plano,conciliacao,tentativaId,nomePrestador}) {
  if(plano?.modelo!=='sinal_online_saldo_presencial' ||
    ![plano.totalCentavos,plano.sinalOnlineCentavos,plano.saldoPresencialCentavos].every(Number.isSafeInteger) ||
    plano.sinalOnlineCentavos<1 || plano.saldoPresencialCentavos<1 ||
    plano.totalCentavos-plano.sinalOnlineCentavos!==plano.saldoPresencialCentavos ||
    !Object.hasOwn(momentos,plano.momento)) return null;
  const pago=conciliacao?.estado==='sinal_pago_em_teste' && Boolean(tentativaId) &&
    conciliacao.tentativaId===tentativaId && conciliacao.valorCentavos===plano.sinalOnlineCentavos && conciliacao.moeda==='BRL';
  const prestador=typeof nomePrestador==='string' && nomePrestador.trim() ? nomePrestador.trim() : 'prestador do serviço';
  return {simulacao:true,total:brl(plano.totalCentavos),sinalAoTuriva:brl(plano.sinalOnlineCentavos),
    situacaoSinal:pago?'Sinal confirmado em teste':'Sinal ainda não confirmado',
    saldoPresencial:brl(plano.saldoPresencialCentavos),pagarPara:prestador,quando:momentos[plano.momento],
    situacaoSaldo:'A pagar diretamente ao prestador'};
}
