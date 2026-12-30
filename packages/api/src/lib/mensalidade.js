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
    controlada: true, plano: linha.plano, pacote: linha.pacote || null, valor: linha.valor == null ? null : Number(linha.valor),
    vence_em, dias, bloqueada: dias !== null && dias < 0,
    avisou_pagamento_em: linha.avisou_pagamento_em || null,
  };
}

// ── Planos ─────────────────────────────────────────────
// Essencial: só valores fixos, com a comissão de sempre. Completo: tem cotação e
// zero comissão no que a agência vende na própria loja. Sem plano: como sempre foi.
export const PACOTES = { essencial: 'Essencial', completo: 'Completo' };
// O valor combinado com a agência vale para o plano dela; o outro sai pela tabela.
export function precoDoPacote(linha, ajustes, pacote) {
  if (linha?.valor != null && (linha.pacote || null) === pacote) return Number(linha.valor);
  return Number(pacote ? ajustes?.[`valor_${pacote}`] : ajustes?.valor_padrao) || null;
}
// ── Mensal ou anual ─────────────────────────────────────
// O anual é o preço de 12 meses com o desconto que o admin escolheu em "Pix e
// valor". Nunca mexeu lá = 20%; deixou em branco = não oferece o anual.
export const MES = 30, ANO = 365;
export const PERIODOS = { mensal: MES, anual: ANO };
const doAjuste = (v, padrao) => (v === undefined ? padrao : v === null || v === '' || !(Number(v) >= 0) ? null : Number(v));
export const descontoAnual = (ajustes) => doAjuste(ajustes?.desconto_anual, 20);
export const precoAnual = (mensal, desconto) => (!mensal || desconto === null ? null : Math.round(Math.round(mensal * 100) * 12 * (100 - desconto) / 100) / 100);
// Dias grátis do Completo para a agência que se cadastra pelo link. 0 = sem oferta.
export const diasGratis = (ajustes) => doAjuste(ajustes?.dias_gratis, MES) || 0;

// "1 mês", "2 meses" ou "15 dias".
export const emMeses = (d) => (d > 0 && d % MES === 0 ? `${d / MES} ${d === MES ? 'mês' : 'meses'}` : `${d} dia${d === 1 ? '' : 's'}`);

// Dias que restam ao trocar de plano (mesma conta de turiva_converter_dias).
export function converterDias(resta, diaAntes, diaNovo) {
  if (!(resta > 0)) return 0;
  if (!(diaAntes > 0) || !(diaNovo > 0)) return resta;
  return Math.ceil(Math.round(resta * diaAntes / diaNovo * 1e4) / 1e4);
}
// Como fica o vencimento pagando `valor` pelo período, no plano escolhido.
export function vencimentoAoPagar(linha, pacote, valor, ultimo, hoje = hojeFortaleza(), periodo = 30) {
  const s = situacao(linha, hoje), resta = Math.max(s.dias || 0, 0);
  const troca = !!pacote && pacote !== s.pacote;
  const dia = ultimo ? Number(ultimo.valor) / ultimo.dias : Number(linha?.valor) / 30;
  const dias = troca && s.plano === 'mensal' ? converterDias(resta, dia, valor / periodo) : resta;
  return { vence_em: somarDias(hoje, dias + periodo), dias_antes: resta, dias_depois: dias };
}

// ── Vencida: o que ainda pode ──────────────────────────
// O bloqueio vale para o que é NOVO (aceitar, cotar, vender, publicar, mexer na
// loja). Tudo que já foi assumido continua até o fim: despachar, iniciar,
// concluir, OS, conversar com o cliente, receber e pagar repasse.
// Lista do que é permitido: rota nova nasce bloqueada.
const ID = '[^/]+';
const CONCLUIR = [
  `POST /api/operator/bookings/${ID}/(start|confirm|complete)`,
  `PATCH /api/operator/driver-payouts/${ID}`,
  `PATCH /api/operator/external-bookings/${ID}`,
  `POST /api/admin/operational/${ID}/(assign|os-link|fleet-dispatch)`,
  `POST /api/operator/aluguel/reservas/${ID}/(entregar|devolver)`,
  `PATCH /api/bookings/${ID}/status`,
  `POST /api/bookings/${ID}/controle-sinal`,
  `PATCH /api/operator/pdv/movimentos/${ID}`,
  `POST /api/operator/pdv/movimentos/${ID}/repasse-pago`,
  `POST /api/operator/pdv/caixa/(abrir|fechar)`,
  `POST /api/operator/pdv/caixas/${ID}/(contagem|conferir)`,
  `POST /api/operator/pdv/movimentos/${ID}/manter`,
  // Equipe: bloquear, remover e acertar comissão. Cadastrar vendedor novo, não.
  `(PATCH|DELETE) /api/operator/vendedores/${ID}`,
  `POST /api/operator/vendedores/${ID}/comissoes`,
  `DELETE /api/operator/vendedores/${ID}/comissoes/${ID}`,
  `POST /api/operator/vendedores/reservas/${ID}`,
  'POST /api/operator/pdv/despesas',
  'POST /api/operator/mensalidade/(ja-paguei|pix)',
].map((r) => new RegExp(`^${r}/?$`));
const SOLICITACOES = /^\/api\/(transfers\/quotes|tour-quotes)\/pending\/?$/;

/** 'livre' | 'vazio' (lista de solicitações novas) | 'bloqueado' */
export function acessoVencida(metodo, url) {
  const caminho = String(url || '').split('?')[0];
  if (metodo === 'GET' || metodo === 'HEAD') return SOLICITACOES.test(caminho) ? 'vazio' : 'livre';
  return CONCLUIR.some((r) => r.test(`${metodo} ${caminho}`)) ? 'livre' : 'bloqueado';
}

// Venda do Caixa que ainda pede atenção: serviço de hoje em diante, valor a
// receber ou repasse a pagar.
export function vendaEmAberto(m, hoje = hojeFortaleza()) {
  if (m.status === 'cancelled' || m.kind === 'despesa') return false;
  const itens = Array.isArray(m.items) ? m.items : [];
  const datas = [m.service_date, m.detalhes?.data_hora, ...itens.map((i) => i?.data_hora || i?.service_date)].filter(Boolean).map((d) => String(d).slice(0, 10));
  return m.status === 'pending' || datas.some((d) => d >= hoje)
    || m.detalhes?.repasse?.pago === false || itens.some((i) => i?.repasse?.pago === false);
}

// O que a agência pode pagar para continuar, em texto: quem está no período
// grátis vê os dois planos; quem já tem plano, só o dela.
const reais = (v) => 'R$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function opcoesDeRenovacao(linha, ajustes) {
  const desconto = descontoAnual(ajustes), texto = (valor, pacote) => {
    const ano = pacote ? precoAnual(valor, desconto) : null;
    return `${reais(valor)} por mês${ano ? ` ou ${reais(ano)} por ano${desconto > 0 ? ` (${desconto}% de desconto)` : ''}` : ''}`;
  };
  return (linha?.plano === 'teste' ? Object.keys(PACOTES) : [linha?.pacote || null])
    .map((p) => ({ nome: PACOTES[p] || null, valor: precoDoPacote(linha, ajustes, p), pacote: p })).filter((x) => x.valor)
    .map((x) => ({ nome: x.nome, texto: texto(x.valor, x.pacote) }));
}

// Lembretes: 7, 5, 3 e 1 dia antes, no dia, e quando bloqueia. Se o servidor ficou
// fora do ar num deles, o próximo tick manda o que vale agora. O de 5 dias vai
// também por WhatsApp (`zap`), menos para quem já avisou que pagou.
export function lembrete(s) {
  if (!s.controlada || s.dias === null || s.dias > 7) return null;
  const nome = s.plano === 'teste' ? 'Seu período de teste' : 'Sua mensalidade';
  if (s.dias < 0) return { marco: 'venceu', title: 'Novos pedidos bloqueados', body: `${nome} venceu. Conclua os serviços em aberto. Para receber novos pedidos e religar a loja, faça o pagamento.` };
  if (s.dias === 0) return { marco: '0', title: `${nome} vence hoje`, body: 'Pague hoje para continuar recebendo pedidos e manter a loja no ar.' };
  const marco = s.dias === 1 ? '1' : s.dias <= 3 ? '3' : s.dias <= 5 ? '5' : '7';
  return { marco, ...(marco === '5' && !s.avisou_pagamento_em ? { zap: true } : {}), title: `${nome} vence em ${s.dias} dia${s.dias > 1 ? 's' : ''}`, body: 'Pagando antes, os dias que restam não são perdidos.' };
}
