// Fila única da cooperativa: regras puras. Banco em services/cooperativa.js.
//
//   • Cada veículo (ou serviço opcional) tem a sua fila. O pedido chama quem está na
//     frente e, sem resposta em N minutos, chama também o próximo.
//   • Quem não respondeu continua na frente para o próximo pedido.
//   • Só vai para o final quem teve o serviço PAGO. O último é quem aceitou o serviço
//     pago mais recente. Cancelado depois de pago, a pessoa volta ao lugar que tinha.
//   • Quem já tem serviço naquela data é pulado sem perder o lugar. Translado ocupa só o
//     horário; passeio ocupa o dia.

export const PADRAO = { minutos_aceite: 3, minutos_pagamento: 60, recusas_max: 3, faltas_max: 3 };
/** Folga entre dois translados da mesma pessoa. */
export const FOLGA_MIN = 60;
const DURACAO_PADRAO = 60;

export const ms = (d) => new Date(d || 0).getTime();
export const FUSO = '-03:00';
export const instante = (data, hora) => Date.parse(`${String(data).slice(0, 10)}T${String(hora || '00:00').slice(0, 5)}:00${FUSO}`);

// ── A vez ───────────────────────────────────────────────────────────────────
/** Serviço que faz a pessoa ir para o final: pago e não cancelado. */
export const contaNaFila = (b) => b?.status_commercial === 'paid' && b.status_operational !== 'cancelled';

/** A hora que ordena a fila (a menor vai na frente). `aceites`: quando aceitou cada serviço pago desta fila. */
export const vezDe = (vezEm, aceites = []) => Math.max(ms(vezEm), ...aceites.map(ms));
/**
 * Quando cada serviço pago conta: Map(vaga → hora). No compartilhado, vários pedidos no
 * mesmo carro são um serviço só, e vale a hora em que a pessoa aceitou o primeiro.
 */
export function aceitesDe(vagas) {
  const carro = new Map();
  for (const v of vagas) carro.set(v.carro || v.id, Math.min(carro.get(v.carro || v.id) ?? Infinity, ms(v.aceito_em)));
  return new Map(vagas.map((v) => [v.id, carro.get(v.carro || v.id)]));
}
const porVez = (a, b) => a.vez - b.vez || String(a.driver_id).localeCompare(String(b.driver_id));
/** Linhas com `vez` → em ordem, com `posicao` a partir de 1. */
export const ordenar = (linhas) => [...linhas].sort(porVez).map((l, i) => ({ ...l, posicao: i + 1 }));
/** Vaga que aceita vários veículos (compartilhado): cada pessoa entra uma vez, pela fila em que está melhor. */
export function juntarFilas(linhas) {
  const melhor = new Map();
  for (const l of [...linhas].sort(porVez)) if (!melhor.has(l.driver_id)) melhor.set(l.driver_id, l);
  return ordenar([...melhor.values()]);
}

// ── Agenda ──────────────────────────────────────────────────────────────────
/** Quando o serviço ocupa a pessoa. Passeio, e o que não tem hora: o dia inteiro. */
export function ocupacao({ service_type, service_date, service_time, duracao_min }) {
  const data = String(service_date || '').slice(0, 10);
  if (service_type !== 'transfer' || !service_time) return { data, dia: true };
  const ini = instante(data, service_time);
  // Ida e volta do motorista até o ponto de saída.
  return { data, dia: false, ini, fim: ini + 2 * (Number(duracao_min) > 0 ? Number(duracao_min) : DURACAO_PADRAO) * 60_000 };
}
export function conflita(a, b) {
  if (a.dia || b.dia) return a.data === b.data;
  const folga = FOLGA_MIN * 60_000;
  return a.ini < b.fim + folga && b.ini < a.fim + folga;
}

// ── Quem é chamado ──────────────────────────────────────────────────────────
/**
 * Por que esta pessoa não pode ser chamada agora para esta vaga. null = pode.
 *   indisponivel   avisou, ou ficou sem responder; guarda o lugar
 *   respondeu      já foi chamada para esta vaga
 *   ocupado        tem serviço naquela data (ou horário, no translado)
 *   segurando      aceitou um pedido que ainda não foi pago
 *   chamado        está com outro pedido na tela
 *   sem_lugar      o carro dela não leva o grupo do compartilhado
 *   fora           não trabalha na cidade do serviço
 */
export function impedimento(m, vaga) {
  if (!m.disponivel) return 'indisponivel';
  if (vaga.chamados?.has(m.driver_id)) return 'respondeu';
  if (m.cidades && !m.cidades.includes(vaga.regiao)) return 'fora';
  if (vaga.pessoas && m.lugares && m.lugares < vaga.pessoas) return 'sem_lugar';
  if ((m.agenda || []).some((c) => vaga.quando.some((q) => conflita(c, q)))) return 'ocupado';
  if ((m.segurando || []).some((p) => p !== vaga.pedido)) return 'segurando';
  if ((m.chamado_em || []).some((v) => v !== vaga.id)) return 'chamado';
  return null;
}
/**
 * O próximo da fila: { pessoa } ou { esperar } (alguém só está com outro pedido na tela)
 * ou {} quando não há mais ninguém.
 */
export function proximo(fila, vaga) {
  let esperar = false;
  for (const m of fila) {
    const por = impedimento(m, vaga);
    if (!por) return { pessoa: m };
    if (por === 'chamado') esperar = true;
  }
  return esperar ? { esperar: true } : {};
}

/**
 * A ordem de chamar as vagas: a dos pedidos e, dentro do mesmo pedido, primeiro o veículo que
 * menos gente tem. Quem é o único da Hilux é chamado para a Hilux, e o buggy vai para o próximo.
 */
export function porEscassez(vagas, quantos) {
  const pedidos = new Map();
  for (const v of vagas) pedidos.set(v.pedido, [...(pedidos.get(v.pedido) || []), v]);
  return [...pedidos.values()].flatMap((l) => (l.length < 2 ? l : l.map((v) => [quantos(v), v]).sort((a, b) => a[0] - b[0]).map((x) => x[1])));
}

// ── Respostas ───────────────────────────────────────────────────────────────
/** De madrugada (22h às 6h) o silêncio não conta como falta de resposta. */
export function horaDeDescanso(agora = Date.now()) {
  const h = new Date(agora - 3 * 3600_000).getUTCHours();
  return h >= 22 || h < 6;
}
/** Recusou de novo: { recusas, final }. `final` = passou do limite e vai para o fim da fila. */
export function depoisDaRecusa(recusas, max) {
  const n = (Number(recusas) || 0) + 1;
  return max > 0 && n >= max ? { recusas: 0, final: true } : { recusas: n, final: false };
}
/** Ficou sem responder: { faltas, parar }. `parar` = fica indisponível, guardando o lugar. */
export function depoisDaFalta(faltas, max) {
  const n = (Number(faltas) || 0) + 1;
  return max > 0 && n >= max ? { faltas: 0, parar: true } : { faltas: n, parar: false };
}

/** A hora de quem vai para a posição `i` (0 = primeiro) entre as `vezes` dos outros, em ordem. null = não cabe entre os dois. */
export function vezNaPosicao(vezes, i, agora = Date.now()) {
  if (!vezes.length || i >= vezes.length) return Math.max(agora, (vezes.at(-1) || 0) + 1);
  if (i <= 0) return vezes[0] - 1000;
  const meio = Math.floor((vezes[i - 1] + vezes[i]) / 2);
  return meio > vezes[i - 1] && meio < vezes[i] ? meio : null;
}

// ── Motoristas, guias ou outra categoria ────────────────────────────────────
/** Como a cooperativa chama quem está na fila. */
const NOMES = { guide: ['guia', 'guias'], outro: ['profissional', 'profissionais'], driver: ['motorista', 'motoristas'] };
const maiuscula = (t) => t[0].toUpperCase() + t.slice(1);
export const pessoal = (papel) => { const [um, varios] = NOMES[papel] || NOMES.driver; return { um, varios, Um: maiuscula(um), Varios: maiuscula(varios) }; };
const chaveDe = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const PRONTAS = { motorista: 'driver', guia: 'guide', piloto: 'pilot' };
/** 'fotografo' e 'Fotógrafo' são a mesma categoria. */
export const mesmaCategoria = (a, b) => chaveDe(a) === chaveDe(b);
/**
 * A categoria de uma pessoa e como ela entra no despacho: motorista (com placa), guia (sem
 * veículo) ou piloto. `titulo` só existe na categoria que a cooperativa escreveu.
 */
export function categoriaDe(ficha, coop) {
  const nome = ficha?.categoria || pessoal(coop?.papel).Um, pronta = PRONTAS[chaveDe(nome)];
  return { nome, papel: pronta || (ficha?.categoria && ficha.com_veiculo ? 'driver' : 'guide'), com_veiculo: pronta ? pronta !== 'guide' : !!(ficha?.categoria && ficha.com_veiculo), titulo: pronta ? null : nome };
}
/** As categorias da cooperativa: as duas de sempre e as que ela acrescentou. */
export function categorias(fichas) {
  const l = [{ nome: 'Motorista', com_veiculo: true }, { nome: 'Guia', com_veiculo: false }];
  for (const f of fichas) if (f.categoria && !l.some((c) => mesmaCategoria(c.nome, f.categoria))) { const { nome, com_veiculo } = categoriaDe(f); l.push({ nome, com_veiculo, propria: true }); }
  return l;
}

// ── Textos ──────────────────────────────────────────────────────────────────
export const emMinutos = (n) => (n >= 60 && n % 60 === 0 ? `${n / 60} hora${n > 60 ? 's' : ''}` : `${n} minuto${n === 1 ? '' : 's'}`);
export const AINDA_NAO = 'Ainda não é a sua vez neste pedido. Acompanhe a sua posição em Fila.';
export const JA_RECUSOU = 'Você recusou este pedido, e ele seguiu para o próximo da fila.';
export const SEGURANDO = 'Você já aceitou um pedido que espera o pagamento do cliente. Assim que ele for resolvido, você volta a aceitar.';
export const OCUPADO = 'Você já tem um serviço nesta data. O pedido segue para o próximo, e você continua no seu lugar.';
export const OUTRO_ACEITOU = 'Outra pessoa aceitou primeiro. Você continua no seu lugar da fila.';
