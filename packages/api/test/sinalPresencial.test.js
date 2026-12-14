import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularSinalPresencial as calcular, decidirRevisaoCancelamento as cancelar } from '../src/services/sinalPresencial.js';

const item = (totalCentavos = 45000, id = 'transfer', prestadorId = 'prestador-1', momento = 'embarque') =>
  ({ id, prestadorId, momento, totalCentavos });
test('R$ 450: cobra 67,50 online e mostra 382,50 no embarque', () => {
  const p = calcular([item()]);
  assert.deepEqual([p.totalCentavos, p.sinalOnlineCentavos, p.saldoPresencialCentavos], [45000, 6750, 38250]);
  assert.deepEqual(p.itens.map(i => [i.prestadorId, i.momento, i.saldoPresencialCentavos]), [['prestador-1', 'embarque', 38250]]);
});
test('combo arredonda uma vez e conserva cada centavo e prestador', () => {
  const p = calcular([item(101, 't'), item(104, 'p', 'prestador-2', 'saida')]);
  assert.equal(p.sinalOnlineCentavos, 31);
  assert.equal(p.itens.reduce((n, i) => n + i.sinalOnlineCentavos, 0), 31);
  assert.equal(p.itens.reduce((n, i) => n + i.saldoPresencialCentavos, 0), p.saldoPresencialCentavos);
  assert.equal(p.itens[1].momento, 'saida');
  assert.equal(p.itens[1].prestadorId, 'prestador-2');
});
test('aceita parâmetros e não altera os dados originais', () => {
  const entrada = Object.freeze([Object.freeze(item())]);
  const p = calcular(entrada, { taxaBps: 2000, antecedenciaMin: 2880 });
  assert.equal(p.sinalOnlineCentavos, 9000);
  assert.equal(p.antecedenciaMin, 2880);
  assert.equal(entrada[0].totalCentavos, 45000);
});
test('recusa preço indefinido, negativo, fracionado ou em texto', () => {
  for (const valor of [null, -1, 1.5, '45000', 0]) assert.throws(() => calcular([item(valor)]));
});
test('recusa item duplicado, sem executor, momento ausente e configuração inválida', () => {
  assert.throws(() => calcular([item(), item()]));
  assert.throws(() => calcular([item(45000, 't', '')]));
  assert.throws(() => calcular([item(45000, 't', 'p', 'desconhecido')]));
  assert.throws(() => calcular([item()], { taxaBps: 10000 }));
});
test('até a hora exata do prazo é devolução integral; depois é revisão', () => {
  const inicioMs = Date.parse('2026-12-20T12:00:00Z');
  const prazo = inicioMs - 86_400_000;
  assert.equal(cancelar({ inicioMs, solicitadoEmMs: prazo, motivo: 'cliente' }).decisao, 'indicacao_de_estorno_integral');
  assert.equal(cancelar({ inicioMs, solicitadoEmMs: prazo + 1, motivo: 'cliente' }).decisao, 'revisao_manual_sem_retencao_automatica');
});
test('falhas do fornecedor e arrependimento aplicável não entram na retenção', () => {
  const inicioMs = Date.parse('2026-12-20T12:00:00Z');
  for (const motivo of ['falha_prestador', 'falha_turiva']) {
    assert.equal(cancelar({ inicioMs, solicitadoEmMs: inicioMs, motivo }).decisao, 'indicacao_de_estorno_integral');
  }
  assert.equal(cancelar({ inicioMs, solicitadoEmMs: inicioMs, motivo: 'cliente', direitoArrependimentoConfirmado: true }).decisao, 'indicacao_de_estorno_integral');
  assert.equal(cancelar({ inicioMs, solicitadoEmMs: inicioMs, motivo: 'nao_comparecimento' }).decisao, 'revisao_manual_sem_retencao_automatica');
});
