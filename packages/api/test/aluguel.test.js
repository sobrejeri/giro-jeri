import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularAluguel, diasLivres, horariosDoDia, livresDoModelo, livresNoPeriodo, menoresValores, periodoAluguel, prazoDoAceite, prazoDoPagamento, problemaDoCondutor, problemaDoPeriodo, situacaoAluguel } from '../src/lib/aluguel.js';

const V = { preco_hora: 80, preco_dia: 350, min_horas: 2, quantidade: 2, faixas: [{ dias: 3, preco: 320 }, { dias: 7, preco: 280 }],
  especiais: [{ nome: 'Fim de semana', dias_semana: [0, 6], preco_hora: 100, preco_dia: 420 }, { nome: 'Réveillon', de: '2027-12-28', ate: '2028-01-02', preco_dia: 700 }] };
const G = { abre: '08:00:00', fecha: '18:00:00', antecedencia_min: 60, intervalo_min: 30 };
const AGORA = Date.parse('2027-03-01T09:00:00-03:00'); // segunda-feira

test('diária: dia comum, faixa por quantidade e fim de semana', () => {
  assert.equal(calcularAluguel(V, { unidade: 'dia', dia: '2027-03-02', quantidade: 2 }).total, 700);
  const quatro = calcularAluguel(V, { unidade: 'dia', dia: '2027-03-04', quantidade: 4 }); // qui, sex, sáb, dom
  assert.equal(quatro.total, 320 * 2 + 420 * 2);
  assert.deepEqual(quatro.conta.map((c) => [c.texto, c.qtd, c.valor]), [['A partir de 3 diárias', 2, 320], ['Fim de semana', 2, 420]]);
  assert.equal(calcularAluguel(V, { unidade: 'dia', dia: '2027-12-28', quantidade: 5 }).total, 3500); // a data ganha do fim de semana
});
test('hora: soma as horas e avisa quando a diária sai melhor', () => {
  const tres = calcularAluguel(V, { unidade: 'hora', dia: '2027-03-02', quantidade: 3 });
  assert.equal(tres.total, 240); assert.equal(tres.dica, null);
  assert.equal(calcularAluguel(V, { unidade: 'hora', dia: '2027-03-02', quantidade: 5 }).dica, 350);
  assert.equal(calcularAluguel(V, { unidade: 'hora', dia: '2027-03-06', quantidade: 2 }).total, 200);
  assert.equal(calcularAluguel({ ...V, preco_hora: null }, { unidade: 'hora', dia: '2027-03-02', quantidade: 2 }), null);
  assert.deepEqual(menoresValores(V), { hora: 80, dia: 280 });
  assert.equal(calcularAluguel({ preco_hora: 33.33 }, { unidade: 'hora', dia: '2027-03-02', quantidade: 3 }).total, 99.99);
});
test('período: diária são 24 horas e as regras da agência valem', () => {
  assert.deepEqual(periodoAluguel({ unidade: 'dia', dia: '2027-03-02', hora: '09:00', quantidade: 2 }), { inicio: '2027-03-02T12:00:00.000Z', fim: '2027-03-04T12:00:00.000Z' });
  const p = (x) => problemaDoPeriodo(V, G, { unidade: 'hora', dia: '2027-03-01', hora: '10:00', quantidade: 2, ...x }, AGORA);
  assert.equal(p({}), null);                                         // exatamente 1 hora antes
  assert.match(p({ hora: '09:30' }), /pelo menos 1 hora/);
  assert.match(p({ quantidade: 1 }), /começa em 2 horas/);
  assert.match(p({ hora: '17:00' }), /devolução precisa ser até 18:00/);
  assert.match(p({ hora: '07:00', dia: '2027-03-02' }), /entre 08:00 e 18:00/);
  assert.match(p({ unidade: 'dia', quantidade: 61, dia: '2027-03-02' }), /máximo/);
  assert.match(problemaDoPeriodo({ ...V, preco_dia: null }, G, { unidade: 'dia', dia: '2027-03-02', hora: '10:00', quantidade: 1 }, AGORA), /só por hora/);
});
test('vagas: conta o maior número na rua ao mesmo tempo, com a folga entre clientes', () => {
  const u = (i, f, unidades = 1) => ({ inicio: `2027-03-02T${i}:00-03:00`, fim: `2027-03-02T${f}:00-03:00`, unidades });
  const livres = (usos, i = '10:00', f = '12:00') => livresNoPeriodo(2, usos, `2027-03-02T${i}:00-03:00`, `2027-03-02T${f}:00-03:00`, 30);
  assert.equal(livres([]), 2);
  assert.equal(livres([u('08:00', '09:30')]), 2);   // volta 09:30 + 30 min = 10:00
  assert.equal(livres([u('08:00', '09:45')]), 1);
  assert.equal(livres([u('08:00', '10:30'), u('11:15', '13:00')]), 1); // um sai antes de o outro entrar
  assert.equal(livres([u('08:00', '11:00'), u('11:15', '13:00')]), 0); // a folga encosta nos dois
  assert.equal(livres([u('12:15', '14:00')]), 1);   // sem tempo de preparar para o próximo
  assert.equal(livres([u('08:00', '18:00', 5)]), 0);
});
const frota = (x = {}) => ({ quantidade: 2, regras: G, usos: [], fechados: [], ...x }), um = (frotas, esperando = []) => [{ frotas, esperando }];
test('horários e dias: só aparece o que está livre', () => {
  const usos = [{ inicio: '2027-03-01T08:00:00-03:00', fim: '2027-03-02T18:00:00-03:00', unidades: 2 }], cheia = um([frota({ usos })]);
  const hoje = { unidade: 'hora', dia: '2027-03-01', quantidade: 2 };
  assert.deepEqual(horariosDoDia(V, cheia, hoje, AGORA), []);
  const livre = horariosDoDia(V, um([frota()]), hoje, AGORA);
  assert.equal(livre[0].hora, '10:00'); assert.equal(livre.at(-1).hora, '16:00'); assert.ok(livre.every((h) => h.livres === 2));
  assert.deepEqual(horariosDoDia(V, um([frota({ fechados: ['2027-03-02'] })]), { unidade: 'dia', dia: '2027-03-02', quantidade: 1 }, AGORA), []);
  assert.deepEqual(diasLivres(V, cheia, { unidade: 'hora', quantidade: 2, dias: 3 }, AGORA).map((d) => d.livre), [false, false, true]);
  assert.deepEqual(horariosDoDia(V, um([]), hoje, AGORA), []);
});
test('modelo: soma as agências, cada uma com o seu horário, e tira os pedidos sem resposta', () => {
  const cedo = frota({ quantidade: 1, regras: { ...G, abre: '06:00', fecha: '12:00' } }), noite = frota({ quantidade: 3, regras: { ...G, abre: '10:00', fecha: '20:00' } });
  const p = (hora) => ({ unidade: 'hora', dia: '2027-03-02', hora, quantidade: 2 }), em = (i, f) => ({ inicio: `2027-03-02T${i}:00-03:00`, fim: `2027-03-02T${f}:00-03:00` });
  assert.equal(livresDoModelo(V, um([cedo, noite]), p('06:00'), AGORA), 1);
  assert.equal(livresDoModelo(V, um([cedo, noite]), p('10:00'), AGORA), 4);
  assert.equal(livresDoModelo(V, um([cedo, noite]), p('18:00'), AGORA), 3);
  assert.equal(livresDoModelo(V, um([cedo, noite], [em('10:00', '12:00'), em('11:00', '13:00')]), p('10:00'), AGORA), 2);
  assert.equal(livresDoModelo(V, um([cedo], [em('06:00', '08:00')]), p('06:00'), AGORA), 0); // o último já foi pedido
  // Na loja: a agência tem 3, mas a cidade só tem 1 sem dono; e o pedido direto dela conta nos dois.
  const naLoja = [{ frotas: [noite], esperando: [em('10:00', '12:00')] }, { frotas: [cedo, noite], esperando: [em('10:00', '12:00'), em('10:00', '12:00'), em('10:00', '12:00')] }];
  assert.equal(livresDoModelo(V, naLoja, p('10:00'), AGORA), 1);
  assert.equal(horariosDoDia(V, um([cedo, noite]), { unidade: 'hora', dia: '2027-03-02', quantidade: 2 }, AGORA)[0].hora, '06:00');
});
test('prazos: aceite em 24 horas, pagamento em 2, sem vencer de madrugada', () => {
  const em = (h, d = '02') => Date.parse(`2027-03-${d}T${h}:00-03:00`), local = (iso) => new Date(Date.parse(iso) - 3 * 3600_000).toISOString().slice(8, 16).replace('T', ' ');
  assert.equal(local(prazoDoAceite('2027-03-10T09:00:00-03:00', em('10:00'))), '03 10:00');
  assert.equal(local(prazoDoAceite('2027-03-02T11:00:00-03:00', em('10:00'))), '02 10:30');
  assert.equal(local(prazoDoPagamento('2027-03-10T09:00:00-03:00', em('10:00'))), '02 12:00');
  assert.equal(local(prazoDoPagamento('2027-03-10T09:00:00-03:00', em('21:00'))), '03 09:00');
  assert.equal(local(prazoDoPagamento('2027-03-10T09:00:00-03:00', em('05:00'))), '02 09:00');
  assert.equal(local(prazoDoPagamento('2027-03-03T08:00:00-03:00', em('21:00'))), '03 07:30'); // retirada às 8h
  assert.equal(local(prazoDoPagamento('2027-03-02T10:30:00-03:00', em('10:05'))), '02 10:25');  // sobra pouco: 20 minutos
});
test('situação e documentos', () => {
  const r = { inicio: '2027-03-01T12:00:00Z', fim: '2027-03-01T14:00:00Z' }, pago = { status_commercial: 'paid', status_operational: 'confirmed' };
  assert.equal(situacaoAluguel(r, pago, AGORA), 'reservado');
  assert.equal(situacaoAluguel({ ...r, entregue_em: 'x' }, pago, Date.parse('2027-03-01T15:00:00Z')), 'atrasado');
  assert.equal(situacaoAluguel(r, { status_commercial: 'awaiting_payment' }, AGORA), 'aguardando_pagamento');
  assert.equal(situacaoAluguel(r, { ...pago, status_operational: 'cancelled' }, AGORA), 'cancelado');
  // O Admin encerrou sem retirada: não volta a aparecer como "a entregar".
  assert.equal(situacaoAluguel(r, { ...pago, status_operational: 'completed' }, AGORA), 'devolvido');
  assert.equal(situacaoAluguel(r, { status_commercial: 'awaiting_acceptance', status_operational: 'new' }, AGORA), 'aguardando_aceite');
  const c = { nome: 'Cliente Teste', documento: '01234567890', categoria: 'AB', validade: '2027-03-01' };
  assert.equal(problemaDoCondutor(c, { cnh: 'B', fim: r.fim }), null);
  assert.match(problemaDoCondutor({ ...c, validade: '2027-02-28' }, { cnh: 'B', fim: r.fim }), /vence/);
  assert.match(problemaDoCondutor({ ...c, categoria: 'B' }, { cnh: 'A', fim: r.fim }), /categoria A/);
  assert.equal(problemaDoCondutor({ nome: 'Cliente Teste', documento: '12345' }, { cnh: 'nenhuma' }), null);
});
