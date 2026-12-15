// Ensaio local: sem API, fila externa, gateway ou mutação de reserva real.
const Sim = 'turiva-sinal-simulacao';
const centavos = n => Number.isSafeInteger(n) && n > 0;
const instante = n => Number.isSafeInteger(n) && n >= 0;
export function abrirEnsaio({total, sinal, pago, agendaAte, embarqueEm}, simular) {
  if (simular !== true || !centavos(total) || !centavos(sinal) || sinal >= total ||
      (pago !== null && pago !== sinal) || !instante(agendaAte) || !instante(embarqueEm) || agendaAte > embarqueEm) {
    throw new Error('Ensaio indisponível');
  }
  return Object.freeze({tipo: Sim, versao: 0, total, sinal, saldoPresencial: total-sinal, pago,
    agendaAte, embarqueEm, situacao:'aberta', refundAttempt:null, estornado:0});
}
export function aplicarEnsaio(s, cmd) {
  const resposta = (codigo, estado=s) => ({codigo, estado, simulacao:true});
  const nova = (codigo, delta) => resposta(codigo, Object.freeze({...s,...delta,versao:s.versao+1}));
  if (s?.tipo !== Sim || cmd?.versao !== s.versao || !instante(cmd?.agora)) return resposta('reler_estado');
  switch (cmd.tipo) {
    case 'despachar':
      if (s.situacao !== 'aberta' || s.pago !== s.sinal || cmd.agora >= s.agendaAte || cmd.agendaConferida !== true) return resposta('despacho_bloqueado');
      return nova('despacho_simulado',{situacao:'despachada'});
    case 'cancelar':
      if (s.situacao !== 'aberta') return resposta('revisao_humana');
      if (s.pago === null) {
        if (cmd.gateway !== 'encerrado_sem_pagamento') return resposta('pagamento_inconclusivo');
        return nova('cancelamento_simulado',{situacao:'cancelada_sem_pagamento'});
      }
      if (cmd.politicaDefinida !== true || !instante(cmd.antecedenciaMs) ||
          cmd.agora >= s.embarqueEm || s.embarqueEm-cmd.agora < cmd.antecedenciaMs) return resposta('revisao_humana');
      if (typeof cmd.tentativa !== 'string' || !cmd.tentativa) return resposta('tentativa_necessaria');
      return nova('estorno_simulado_pendente',{situacao:'aguarda_comprovacao',refundAttempt:cmd.tentativa});
    case 'conciliar_estorno':
      if (s.situacao !== 'aguarda_comprovacao' || cmd.tentativa !== s.refundAttempt ||
          cmd.gateway !== 'confirmado' || cmd.valor !== s.sinal) return resposta('estorno_nao_comprovado');
      return nova('estorno_simulado_confirmado',{situacao:'cancelada_estornada',estornado:s.sinal});
    default:
      return resposta('acao_desconhecida');
  }
}
