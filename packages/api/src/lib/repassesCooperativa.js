// Repasses da cooperativa: regras puras. Banco em services/repassesCooperativa.js.
//
// O valor do serviço tem três partes: a taxa da Turiva, a da cooperativa e a de quem
// fez. Nenhuma é fixa. A de quem fez é a que a cooperativa definir ou, no padrão, o que
// sobra do sinal (partePadrao). A taxa da Turiva é a da venda, e o que resta é da
// cooperativa. Com sinal de 15%: 5%, 10% e 85%.
//
// No embarque o cliente paga o saldo a quem executa, então essa pessoa já fica com
// quase tudo. O repasse é só a diferença: o que falta a cooperativa passar para ela
// (positivo) ou o que ficou com ela e é da cooperativa (negativo).

import { SINAL_PADRAO, pctDaAgencia } from './taxas.js';

export const PARTE_PADRAO = 100 - SINAL_PADRAO;
/**
 * A parte de quem fez quando a cooperativa não definiu outra: o que sobra do sinal. Sinal
 * maior que o de costume (50%, 100%) é adiantamento, não aumenta a parte da cooperativa.
 */
export const partePadrao = (sinal, daCasa = SINAL_PADRAO) => Math.round((100 - Math.min(sinal ?? daCasa, Math.max(daCasa, SINAL_PADRAO))) * 100) / 100;
/** As três partes, em % do valor. `propria`: a cooperativa mudou o padrão. */
export function partes(turiva, pessoa = null, padrao = PARTE_PADRAO) {
  const p = pessoa ?? padrao;
  return { propria: pessoa !== null, turiva, casa: pctDaAgencia(turiva, 100 - p), pessoa: p };
}

export const cent = (v) => Math.round(Number(v || 0) * 100);
export const reais = (c) => Math.round(c) / 100;
const SOBRA = 5; // até 5 centavos é arredondamento, não dívida

/** Quanto cada unidade pesa no pedido: pelo preço do veículo dela; sem preço, partes iguais. */
export function pesos(precos) {
  const n = precos.length, soma = precos.reduce((t, p) => t + (Number(p) || 0), 0);
  return precos.every((p) => Number(p) > 0) ? precos.map((p) => Number(p) / soma) : precos.map(() => 1 / n);
}

/**
 * A conta de uma pessoa num serviço, em centavos. `conta`: { total, comissao, saldo } do
 * pedido inteiro. `pct`: quanto do valor é de quem fez.
 */
export function parteDaPessoa(conta, peso = 1, pct = PARTE_PADRAO) {
  const bruto = Math.round(conta.total * peso), turiva = Math.round(conta.comissao * peso), embarque = Math.round(conta.saldo * peso);
  const dela = Math.round(bruto * Number(pct) / 100), v = dela - embarque;
  return { bruto, turiva, embarque, casa: bruto - turiva - dela, valor: Math.abs(v) <= SOBRA ? 0 : v };
}

/**
 * Situação do repasse de um serviço:
 *   agendado   ainda não foi feito
 *   aberto     feito, com valor a acertar
 *   embarque   a pessoa já recebeu do cliente: nada a passar
 *   quitado    a cooperativa marcou que não há nada a passar
 *   pago       acertado
 */
export function situacaoDoRepasse({ concluido, pago, valor, embarque }) {
  if (pago) return 'pago';
  if (!concluido) return 'agendado';
  return !valor ? (embarque > 0 ? 'embarque' : 'quitado') : 'aberto';
}

/** Totais de uma pessoa (valores em reais). `servicos`: linhas com valores em reais. */
export function resumoDaPessoa(servicos, { de, ate, inicio, fim }) {
  const r = { feitos: 0, valor_servicos: 0, embarque: 0, a_receber: 0, abertos: 0, agendados: 0, a_concluir: 0, pago: 0, pagamentos: 0 }, acertos = new Set();
  for (const s of servicos) {
    if (s.situacao === 'agendado') { r.agendados += 1; if (s.atrasado) r.a_concluir += 1; continue; }
    if (s.situacao === 'aberto') { r.abertos += 1; r.a_receber += cent(s.valor); }
    if (s.data >= de && s.data <= ate) { r.feitos += 1; r.valor_servicos += cent(s.bruto); r.embarque += cent(s.embarque); }
    if (s.situacao === 'pago' && s.pago_em >= inicio && s.pago_em < fim) { r.pago += cent(s.valor); acertos.add(s.acerto); }
  }
  for (const k of ['valor_servicos', 'embarque', 'a_receber', 'pago']) r[k] = reais(r[k]);
  return { ...r, pagamentos: acertos.size };
}
const SOMAM = ['feitos', 'valor_servicos', 'embarque', 'abertos', 'agendados', 'a_concluir', 'pago', 'pagamentos'];
/** Total da equipe. Quem deve à cooperativa não diminui o que ela tem a pagar aos outros. */
export function somarPessoas(lista) {
  const t = Object.fromEntries(SOMAM.map((k) => [k, reais(lista.reduce((s, p) => s + cent(p[k]), 0))]));
  const lado = (sinal) => reais(lista.reduce((s, p) => s + Math.max(0, sinal * cent(p.a_receber)), 0));
  return { ...t, a_pagar: lado(1), a_cobrar: lado(-1) };
}

/** Os pagamentos, do mais recente para o mais antigo, com os serviços de cada um. */
export function agruparAcertos(servicos, { inicio, fim } = {}) {
  const por = new Map();
  for (const s of servicos) {
    if (s.situacao !== 'pago' || (inicio && (s.pago_em < inicio || s.pago_em >= fim))) continue;
    const a = por.get(s.acerto) || { id: s.acerto, em: s.pago_em, forma: s.forma || null, nota: s.nota || null, valor: 0, servicos: [], desfaz: false };
    a.valor += cent(s.valor); a.servicos.push(s.chave); if (s.origem !== 'balcao') a.desfaz = true;
    por.set(s.acerto, a);
  }
  return [...por.values()].map((a) => ({ ...a, valor: reais(a.valor) })).sort((a, b) => String(b.em).localeCompare(String(a.em)));
}

// ── Quem fez ────────────────────────────────────────────────────────────────
export const chaveNome = (t) => String(t || '').trim().toLowerCase().replace(/\s+/g, ' ');
export const chaveFone = (t) => String(t || '').replace(/\D/g, '').slice(-8);
/**
 * De quem é o nome (e telefone) escrito no despacho. Vale quem tem os dois iguais;
 * depois, só o telefone; sem telefone nos dois lados, o nome, se for um só.
 */
export function acharPessoa(equipe, { nome: n, fone: f }) {
  const iguais = (l) => (l.length === 1 ? l[0] : null), fo = chaveFone(f), no = chaveNome(n);
  if (fo.length === 8) {
    const mesmos = equipe.filter((p) => chaveFone(p.phone) === fo);
    return mesmos.find((p) => chaveNome(p.nome) === no) || iguais(mesmos) || null;
  }
  return no ? iguais(equipe.filter((p) => chaveNome(p.nome) === no)) : null;
}
/**
 * Reparte as vagas do pedido. `vagas`: [{ id, driver_id }] em ordem; `quem`: id de quem
 * foi no despacho (null = sem despacho; 'fora' = pessoa que não é da equipe). Devolve
 * [{ vaga, pessoa, principal, i }]: quem foi no despacho fica com a vaga dele, com a que
 * sobrou ou, se tomou o lugar de alguém, com a primeira.
 */
export function repartir(vagas, quem) {
  if (!vagas.length) return quem ? [{ vaga: null, pessoa: quem, principal: true, i: 0 }] : [];
  const achar = (f) => vagas.findIndex(f);
  const dele = quem ? [achar((v) => v.driver_id === quem), achar((v) => !v.driver_id), 0].find((i) => i >= 0) : -1;
  return vagas.map((v, i) => ({ vaga: v.id, pessoa: i === dele ? quem : v.driver_id, principal: i === dele, i })).filter((x) => x.pessoa);
}
