// Aluguel de veículos: regras puras de valor, horário e disponibilidade. O site, os painéis
// e o servidor usam este mesmo arquivo; quem decide o valor cobrado é o servidor. `v` é o
// modelo do catálogo da Turiva: o valor é um só, seja qual for a agência que atende.
// Horas sempre no fuso de Fortaleza (UTC−3, sem horário de verão).
const HORA = 3600_000, DIA = 24 * HORA;

export const TIPOS_ALUGUEL = { carro: 'Carro', buggy: 'Buggy', quadriciclo: 'Quadriciclo', utv: 'UTV', moto: 'Moto', bicicleta: 'Bicicleta', outro: 'Outro' };
export const CNHS = { nenhuma: 'Não precisa', A: 'Categoria A', B: 'Categoria B', C: 'Categoria C', D: 'Categoria D' };
export const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const MAX_DIAS = 60, MAX_HORAS = 14, DIAS_A_FRENTE = 180, PASSO_MIN = 30;

export const TERMO_PADRAO = `1. Quem aluga é quem dirige. Só pode dirigir quem apresentou os documentos na entrega, com CNH válida e na categoria pedida para o veículo.
2. O veículo é entregue nas condições anotadas na entrega e deve voltar nas mesmas condições, no dia, na hora e no local combinados.
3. Durante o aluguel, multas, danos, perda de chave ou de acessórios e uso indevido são de responsabilidade de quem alugou.
4. É proibido dirigir depois de beber, emprestar ou sublocar o veículo, levar mais pessoas do que o permitido e circular em área proibida.
5. Atraso na devolução pode ser cobrado conforme o valor da hora ou da diária.
6. A caução, quando houver, é combinada na entrega e devolvida depois da conferência do veículo.
7. Em caso de acidente, pane ou furto, avise a agência na hora e registre a ocorrência.`;

export const reais = (v) => `R$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const centavos = (v) => Math.round(Number(v) * 100);
const hhmm = (h) => String(h || '').slice(0, 5);
const minutos = (h) => Number(hhmm(h).slice(0, 2)) * 60 + Number(hhmm(h).slice(3, 5));
export const horaDe = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const local = (ms) => new Date(ms - 3 * HORA).toISOString();
export const diaLocal = (d) => local(new Date(d).getTime()).slice(0, 10);
export const horaLocal = (d) => local(new Date(d).getTime()).slice(11, 16);
export const somarDias = (dia, n) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * DIA).toISOString().slice(0, 10);
export const semanaDe = (dia) => new Date(`${dia}T12:00:00Z`).getUTCDay();
export const diaBR = (dia) => String(dia || '').slice(0, 10).split('-').reverse().join('/');
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
export const duracao = (unidade, n) => (unidade === 'hora' ? plural(n, 'hora', 'horas') : plural(n, 'diária', 'diárias'));

/** Começo e fim. A diária vale 24 horas: pegou às 9h, devolve às 9h. */
export function periodoAluguel({ unidade, dia, hora, quantidade }) {
  const inicio = Date.parse(`${dia}T${hhmm(hora)}:00-03:00`), n = Number(quantidade);
  if (Number.isNaN(inicio) || !Number.isInteger(n) || n < 1 || !['hora', 'dia'].includes(unidade)) return null;
  return { inicio: new Date(inicio).toISOString(), fim: new Date(inicio + n * (unidade === 'hora' ? HORA : DIA)).toISOString() };
}

const valeNoDia = (e, dia) => (!e.de || dia >= e.de) && (!e.ate || dia <= e.ate) && (!e.dias_semana?.length || e.dias_semana.includes(semanaDe(dia)));
// Período com data (réveillon, feriado) ganha de regra de dia da semana.
export function especialDoDia(v, dia, unidade) {
  const campo = unidade === 'hora' ? 'preco_hora' : 'preco_dia';
  const servem = (v.especiais || []).filter((e) => Number(e[campo]) > 0 && valeNoDia(e, dia));
  return servem.find((e) => e.de || e.ate) || servem[0] || null;
}
export const faixaDaQuantidade = (v, n) => [...(v.faixas || [])].filter((f) => n >= Number(f.dias)).sort((a, b) => b.dias - a.dias)[0] || null;

/**
 * Quanto custa. Devolve { total, conta: [{ texto, qtd, valor }], dica } ou null quando o
 * veículo não é alugado nessa unidade. A faixa ("a partir de 3 diárias") vale para os dias
 * comuns; dia com valor especial cobra o especial.
 */
export function calcularAluguel(v, { unidade, dia, quantidade }) {
  const n = Number(quantidade), base = Number(unidade === 'hora' ? v?.preco_hora : v?.preco_dia);
  if (!(base > 0) || !Number.isInteger(n) || n < 1 || !/^\d{4}-\d{2}-\d{2}$/.test(dia || '')) return null;
  const grupos = new Map();
  const somar = (texto, valor, qtd) => { const g = grupos.get(texto + valor) || { texto, valor, qtd: 0 }; g.qtd += qtd; grupos.set(texto + valor, g); };
  if (unidade === 'hora') {
    const e = especialDoDia(v, dia, 'hora');
    somar(e ? e.nome || 'Valor especial' : '', Number(e ? e.preco_hora : base), n);
  } else {
    const faixa = faixaDaQuantidade(v, n);
    for (let i = 0; i < n; i += 1) {
      const e = especialDoDia(v, somarDias(dia, i), 'dia');
      somar(e ? e.nome || 'Valor especial' : faixa ? `A partir de ${faixa.dias} diárias` : '', Number(e ? e.preco_dia : faixa ? faixa.preco : base), 1);
    }
  }
  const conta = [...grupos.values()], total = conta.reduce((s, g) => s + centavos(g.valor) * g.qtd, 0) / 100;
  // Muitas horas podem sair mais caras que a diária: a pessoa escolhe, a tela só avisa.
  const diaria = unidade === 'hora' ? calcularAluguel(v, { unidade: 'dia', dia, quantidade: 1 }) : null;
  return { total, conta, dica: diaria && diaria.total <= total ? diaria.total : null };
}

/** O menor valor de cada unidade, para o cartão "a partir de". */
export function menoresValores(v) {
  const menor = (l) => { const x = l.map(Number).filter((n) => n > 0); return x.length ? Math.min(...x) : null; };
  return { hora: Number(v.preco_hora) > 0 ? Number(v.preco_hora) : null, dia: Number(v.preco_dia) > 0 ? menor([v.preco_dia, ...(v.faixas || []).map((f) => f.preco)]) : null };
}

const regras = (g) => ({ abre: minutos(g?.abre || '08:00'), fecha: minutos(g?.fecha || '18:00'), antes: Math.max(60, Number(g?.antecedencia_min ?? 60)), folga: Number(g?.intervalo_min ?? 30) });
const textoAntes = (min) => (min % 60 ? `${min} minutos` : plural(min / 60, 'hora', 'horas'));

/** Por que este período não pode, ou null. Não olha a vaga: isso é com `livresNoPeriodo`. */
export function problemaDoPeriodo(v, g, { unidade, dia, hora, quantidade }, agora = Date.now()) {
  const p = periodoAluguel({ unidade, dia, hora, quantidade }), n = Number(quantidade), { abre, fecha, antes } = regras(g);
  if (!p) return 'Escolha a data, a hora e o período.';
  if (!(Number(unidade === 'hora' ? v.preco_hora : v.preco_dia) > 0)) return unidade === 'hora' ? 'Este veículo é alugado só por diária.' : 'Este veículo é alugado só por hora.';
  if (unidade === 'hora' && n < (v.min_horas || 1)) return `O aluguel por hora começa em ${plural(v.min_horas, 'hora', 'horas')}.`;
  if (unidade === 'dia' && n > MAX_DIAS) return `O período máximo é de ${MAX_DIAS} diárias.`;
  const m = minutos(hora);
  if (m < abre || m > fecha) return `A retirada é entre ${horaDe(abre)} e ${horaDe(fecha)}.`;
  if (unidade === 'hora' && m + n * 60 > fecha) return `A devolução precisa ser até ${horaDe(fecha)}. Escolha menos horas ou alugue por diária.`;
  if (Date.parse(p.inicio) < agora + antes * 60_000) return `A reserva é feita com pelo menos ${textoAntes(antes)} de antecedência.`;
  if (Date.parse(p.inicio) > agora + DIAS_A_FRENTE * DIA) return 'Esta data ainda não está aberta para reservas.';
  return null;
}

/** Unidades livres do começo ao fim: a quantidade menos o maior número na rua ao mesmo tempo. */
export function livresNoPeriodo(quantidade, usos, inicio, fim, folgaMin = 30) {
  const de = Date.parse(inicio), ate = Date.parse(fim), folga = folgaMin * 60_000;
  const perto = (usos || []).map((u) => ({ i: Date.parse(u.inicio), f: Date.parse(u.fim) + folga, n: Number(u.unidades || 1) })).filter((u) => u.i < ate + folga && u.f > de);
  const pontos = [de, ...perto.map((u) => u.i).filter((i) => i > de)];
  const pico = Math.max(0, ...pontos.map((p) => perto.reduce((s, u) => s + (u.i <= p && u.f > p ? u.n : 0), 0)));
  return Math.max(0, Number(quantidade) - pico);
}

/** Por que esta agência não entrega neste começo, ou null. `f`: { quantidade, regras, usos, fechados }. */
export const problemaNaAgencia = (v, f, pedido, agora) => (f.fechados?.includes(pedido.dia) ? 'A agência não abre neste dia. Escolha outro.' : problemaDoPeriodo(v, f.regras, pedido, agora));

/**
 * Quantos de um modelo dá para pedir. Cada camada é { frotas, esperando }: soma o que está
 * livre nas agências que entregam nessa hora e tira os pedidos ainda sem resposta. No site
 * oficial há uma camada (a cidade); na loja, duas (a agência e a cidade): vale a menor.
 */
export function livresDoModelo(v, camadas, pedido, agora = Date.now()) {
  const p = periodoAluguel(pedido);
  if (!p) return 0;
  return Math.min(...camadas.map(({ frotas, esperando }) => {
    const soma = frotas.reduce((s, f) => s + (problemaNaAgencia(v, f, pedido, agora) ? 0 : livresNoPeriodo(f.quantidade, f.usos, p.inicio, p.fim, regras(f.regras).folga)), 0);
    return soma && livresNoPeriodo(soma, esperando, p.inicio, p.fim, 0);
  }));
}
/** De meia em meia hora, da primeira agência que abre à última que fecha. */
function horasDasAgencias(frotas) {
  const r = frotas.map((f) => regras(f.regras)), fim = Math.max(...r.map((x) => x.fecha)), saida = [];
  if (r.length) for (let m = Math.ceil(Math.min(...r.map((x) => x.abre)) / PASSO_MIN) * PASSO_MIN; m <= fim; m += PASSO_MIN) saida.push(horaDe(m));
  return saida;
}
/** Os horários de retirada livres de um dia, com quantos há em cada um. */
export function horariosDoDia(v, camadas, { unidade, dia, quantidade }, agora = Date.now()) {
  return horasDasAgencias(camadas[0].frotas).map((hora) => ({ hora, livres: livresDoModelo(v, camadas, { unidade, dia, hora, quantidade }, agora) })).filter((h) => h.livres > 0);
}
/** Os próximos dias, dizendo em quais há pelo menos um horário livre. */
export function diasLivres(v, camadas, { unidade, quantidade, dias = 60 }, agora = Date.now()) {
  const hoje = diaLocal(agora), horas = horasDasAgencias(camadas[0].frotas);
  return Array.from({ length: dias }, (_, i) => {
    const dia = somarDias(hoje, i);
    return { dia, livre: horas.some((hora) => livresDoModelo(v, camadas, { unidade, dia, hora, quantidade }, agora) > 0), especial: especialDoDia(v, dia, unidade)?.nome || null };
  });
}

// ── Prazos ──
// Sem resposta em 24 horas, ou até meia hora antes da retirada, o pedido se encerra.
export const prazoDoAceite = (inicio, agora = Date.now()) => new Date(Math.max(agora + 20 * 60_000, Math.min(agora + 24 * HORA, Date.parse(inicio) - 30 * 60_000))).toISOString();
/** Aceito, são 2 horas para pagar. O que venceria de noite fica para as 9h; perto da retirada, o prazo encurta. */
export function prazoDoPagamento(inicio, agora = Date.now()) {
  let ate = agora + 2 * HORA;
  const h = Number(horaLocal(ate).slice(0, 2));
  if (h >= 22 || h < 9) ate = Date.parse(`${h >= 22 ? somarDias(diaLocal(ate), 1) : diaLocal(ate)}T09:00:00-03:00`);
  return new Date(Math.max(agora + 20 * 60_000, Math.min(ate, Date.parse(inicio) - 30 * 60_000))).toISOString();
}

/** Em que pé está, para o cliente e para a agência. */
export function situacaoAluguel(r, b, agora = Date.now()) {
  if (r?.devolvido_em || b?.status_operational === 'completed') return 'devolvido';
  if (['cancelled', 'expired', 'refunded', 'partially_refunded'].includes(b?.status_commercial) || b?.status_operational === 'cancelled') return 'cancelado';
  if (b?.status_commercial === 'awaiting_acceptance') return 'aguardando_aceite';
  if (b?.status_commercial !== 'paid') return 'aguardando_pagamento';
  if (r?.entregue_em) return Date.parse(r.fim) < agora ? 'atrasado' : 'com_cliente';
  return Date.parse(r?.fim) < agora ? 'nao_retirado' : 'reservado';
}

/** O que falta nos documentos de quem vai dirigir, ou null. */
export function problemaDoCondutor(c, { cnh = 'B', fim } = {}) {
  if (!c || String(c.nome || '').trim().length < 3) return 'Informe o nome de quem vai dirigir.';
  if (cnh === 'nenhuma') return String(c.documento || '').trim().length < 5 ? 'Informe o número do documento com foto.' : null;
  if (!/^\d{9,11}$/.test(String(c.documento || '').replace(/\D/g, ''))) return 'Informe o número de registro da CNH, com 9 a 11 números.';
  if (!String(c.categoria || '').toUpperCase().includes(cnh)) return `A CNH precisa ter a categoria ${cnh}.`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.validade || '')) return 'Informe a validade da CNH.';
  return c.validade < diaLocal(fim || Date.now()) ? 'A CNH vence antes do fim do aluguel.' : null;
}
