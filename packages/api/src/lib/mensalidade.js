// Regras da mensalidade da agência (funções puras).
const DIA = 86_400_000;
export const hojeFortaleza = (agora = Date.now()) => new Date(agora - 3 * 3600e3).toISOString().slice(0, 10);
export const somarDias = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * DIA).toISOString().slice(0, 10);

// Sem linha = sem cobrança. No dia do vencimento a agência ainda trabalha;
// o bloqueio começa no dia seguinte.
export function situacao(linha, hoje = hojeFortaleza()) {
  if (!linha) return { controlada: false, bloqueada: false };
  const vence_em = linha.vence_em ? String(linha.vence_em).slice(0, 10) : null;
  const dias = vence_em ? Math.round((Date.parse(vence_em) - Date.parse(hoje)) / DIA) : null;
  return {
    controlada: true, plano: linha.plano, valor: linha.valor == null ? null : Number(linha.valor),
    vence_em, dias, bloqueada: dias !== null && dias < 0,
    avisou_pagamento_em: linha.avisou_pagamento_em || null,
  };
}

// Lembretes: 7, 3 e 1 dia antes, no dia, e quando bloqueia. Se o servidor ficou
// fora do ar num deles, o próximo tick manda o que vale agora.
export function lembrete(s) {
  if (!s.controlada || s.dias === null || s.dias > 7) return null;
  const nome = s.plano === 'teste' ? 'Seu período de teste' : 'Sua mensalidade';
  if (s.dias < 0) return { marco: 'venceu', title: 'Painel bloqueado', body: `${nome} venceu. Faça o pagamento para liberar o painel e a sua loja.` };
  if (s.dias === 0) return { marco: '0', title: `${nome} vence hoje`, body: 'Pague hoje para o painel e a sua loja não serem bloqueados amanhã.' };
  const marco = s.dias === 1 ? '1' : s.dias <= 3 ? '3' : '7';
  return { marco, title: `${nome} vence em ${s.dias} dia${s.dias > 1 ? 's' : ''}`, body: 'Pagando antes, os dias que restam não são perdidos.' };
}
