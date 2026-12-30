import test from 'node:test';
import assert from 'node:assert/strict';
import { acharPessoa, agruparAcertos, parteDaPessoa, partes, pesos, repartir, resumoDaPessoa, situacaoDoRepasse, somarPessoas } from '../src/lib/repassesCooperativa.js';
import { acessoVendedor } from '../src/lib/vendedores.js';
import { abasDosRepasses, contaDoServico, nomeDoArquivo, saldoDe, semRelatorio, somar, tresPartes } from '../../operador/src/lib/repasses.js';

const c = (total, sinal, comissao) => ({ total, comissao, saldo: total - sinal });

test('as três partes: 5% Turiva, 10% cooperativa e 85% de quem fez, sem ninguém definir nada', () => {
  assert.deepEqual(partes(5), { propria: false, turiva: 5, casa: 10, pessoa: 85 });
  assert.deepEqual(partes(5, 80), { propria: true, turiva: 5, casa: 15, pessoa: 80 });
  assert.deepEqual([partes(7.5).casa, partes(0).casa, partes(20).casa], [7.5, 15, 0]);
});
test('sinal de 15%: a pessoa já recebeu a parte toda no embarque', () => {
  const p = parteDaPessoa(c(30000, 4500, 1500));
  assert.deepEqual([p.bruto, p.turiva, p.casa, p.embarque, p.valor], [30000, 1500, 3000, 25500, 0]);
});
test('sinal de 50% e de 100%: a cooperativa passa o que falta dos 85%', () => {
  assert.equal(parteDaPessoa(c(30000, 15000, 1500)).valor, 10500);
  assert.equal(parteDaPessoa(c(30000, 30000, 1500)).valor, 25500);
});
test('venda sem taxa da Turiva (plano Completo): a diferença é da cooperativa', () => {
  const p = parteDaPessoa(c(30000, 30000, 0));
  assert.deepEqual([p.turiva, p.casa, p.valor], [0, 4500, 25500]);
});
test('parte da cooperativa maior que o sinal: a pessoa ficou com dinheiro dela', () => {
  assert.equal(parteDaPessoa(c(30000, 4500, 1500), 1, 75).valor, -3000);
});
test('arredondamento de centavos não vira dívida', () => {
  assert.equal(parteDaPessoa(c(33333, 5000, 1667)).valor, 0);
  assert.equal(parteDaPessoa(c(30000, 4500, 1500), 1, 95).valor, 3000);
});
test('dois veículos: cada um com a sua parte, pelo preço', () => {
  assert.deepEqual(pesos([300, 100]), [0.75, 0.25]);
  assert.deepEqual(pesos([300, undefined]), [0.5, 0.5]);
  const [a, b] = pesos([300, 100]).map((p) => parteDaPessoa(c(40000, 40000, 2000), p, 90).valor);
  assert.deepEqual([a, b], [27000, 9000]);
});
test('situação de cada serviço', () => {
  const s = (x) => situacaoDoRepasse({ concluido: true, pago: false, valor: 0, embarque: 0, ...x });
  assert.equal(s({ concluido: false, valor: 100 }), 'agendado');
  assert.equal(s({ embarque: 100 }), 'embarque');
  assert.equal(s({ valor: 0 }), 'quitado');
  assert.equal(s({ valor: -100, embarque: 100 }), 'aberto');
  assert.equal(s({ valor: 100, pago: true }), 'pago');
  assert.equal(s({ concluido: false, pago: true }), 'pago');
});
const P = { de: '2026-12-01', ate: '2026-12-31', inicio: '2026-12-01T04:00:00.000Z', fim: '2027-01-01T04:00:00.000Z' };
const linha = (x) => ({ chave: 'v:' + Math.random(), origem: 'site', data: '2026-12-10', bruto: 300, embarque: 0, valor: 100, situacao: 'aberto', ...x });
test('o que falta pagar soma qualquer data; serviços e pagamentos, só o período', () => {
  const l = [linha({ data: '2026-10-01' }), linha({}), linha({ valor: -30, embarque: 255 }), linha({ situacao: 'embarque', valor: 0 }), linha({ situacao: 'agendado', atrasado: true }),
    linha({ situacao: 'pago', acerto: 'a', pago_em: '2026-12-11T10:00:00.000Z' }), linha({ situacao: 'pago', acerto: 'a', pago_em: '2026-12-11T10:00:00.000Z', valor: 50 }), linha({ situacao: 'pago', acerto: 'b', pago_em: '2027-01-02T10:00:00.000Z' })];
  const r = resumoDaPessoa(l, P);
  assert.deepEqual([r.a_receber, r.abertos, r.agendados, r.a_concluir, r.feitos, r.valor_servicos, r.embarque, r.pago, r.pagamentos], [170, 3, 1, 1, 6, 1800, 255, 150, 1]);
  const ac = agruparAcertos(l, P);
  assert.deepEqual(ac.map((a) => [a.id, a.valor, a.servicos.length, a.desfaz]), [['a', 150, 2, true]]);
  assert.equal(agruparAcertos(l).length, 2);
});
test('quem deve à cooperativa não diminui o que ela tem a pagar aos outros', () => {
  const t = somarPessoas([{ a_receber: 100.1, feitos: 2 }, { a_receber: -30, feitos: 1 }, { a_receber: 50.2 }]);
  assert.deepEqual([t.a_pagar, t.a_cobrar, t.feitos], [150.3, 30, 3]);
});
test('de quem é o nome escrito no despacho', () => {
  const e = [{ id: 1, nome: 'Caio Teste', phone: '5588982220001' }, { id: 2, nome: 'Dora Teste', phone: '88982220002' }, { id: 3, nome: 'Edu Teste', phone: '88982220001' }, { id: 4, nome: 'Edu Teste', phone: null }];
  assert.equal(acharPessoa(e, { nome: 'caio  teste', fone: '(88) 98222-0001' }).id, 1);
  assert.equal(acharPessoa(e, { nome: 'Dorinha', fone: '88 98222-0002' }).id, 2); // mudou o nome no cadastro
  assert.equal(acharPessoa(e, { nome: 'Outra', fone: '88 98222-0001' }), null); // número de duas pessoas
  assert.equal(acharPessoa(e, { nome: 'Dora Teste', fone: '' }).id, 2);
  assert.equal(acharPessoa(e, { nome: 'Edu Teste', fone: '' }), null); // dois com o mesmo nome
  assert.equal(acharPessoa(e, { nome: 'Dora Teste', fone: '88 90000-0000' }), null);
});
test('vagas do pedido: cada pessoa com a sua', () => {
  const v = (...d) => d.map((driver_id, i) => ({ id: 'v' + i, driver_id })), r = (vs, q) => repartir(vs, q).map((x) => `${x.vaga}:${x.pessoa}${x.principal ? '*' : ''}`).join(' ');
  assert.equal(r(v('a', 'b'), 'b'), 'v0:a v1:b*');
  assert.equal(r(v('a', null), 'fora-1'), 'v0:a v1:fora-1*');
  assert.equal(r(v('a'), 'c'), 'v0:c*'); // a cooperativa trocou no despacho
  assert.equal(r(v('a', null), null), 'v0:a');
  assert.equal(r([], 'c'), 'null:c*');
  assert.equal(r([], null), '');
});
test('a pessoa da fila vê só os repasses dela', () => {
  assert.deepEqual(acessoVendedor('GET', '/api/operator/meus-repasses?de=2026-12-01'), { modo: 'agencia' });
  for (const [m, u] of [['GET', '/api/operator/cooperativa/repasses'], ['POST', '/api/operator/cooperativa/repasses/pagar'], ['PUT', '/api/operator/cooperativa/repasses/valor'], ['GET', '/api/operator/driver-payouts']]) assert.equal(acessoVendedor(m, u), null);
});
test('tela: saldo, conta do serviço e API antiga', () => {
  const p = (x) => saldoDe({ a_receber: 0, feitos: 0, pagamentos: 0, ...x }).slice(0, 2).map((v) => v?.replace(/\s/g, ' '));
  assert.deepEqual([p({ a_receber: 80 }), p({ a_receber: -30 }), p({ feitos: 1 }), p({})], [['R$ 80,00', 'a pagar'], ['R$ 30,00', 'a receber'], [undefined, 'em dia'], [undefined, '']]);
  assert.equal(somar([{ valor: 0.1 }, { valor: 0.2 }, { valor: -0.3 }]), 0);
  const conta = (x) => contaDoServico({ bruto: 300, turiva: 15, embarque: 150, valor: 105, pela_regra: true, ...x }).map((l) => l.join(' ').replace(/\s/g, ' '));
  assert.deepEqual(conta(), ['Valor do serviço R$ 300,00', 'Taxa da Turiva R$ 15,00', 'Parte da cooperativa R$ 30,00', 'Parte de quem fez R$ 255,00', 'Já recebeu no embarque R$ 150,00']);
  assert.deepEqual(conta({ pela_regra: false, embarque: 0 }), ['Valor do serviço R$ 300,00']);
  assert.deepEqual(tresPartes(partes(5)), [['Turiva', 5], ['Cooperativa', 10], ['Quem fez', 85]]);
  assert.equal(semRelatorio({ status: 404 }), true); assert.equal(semRelatorio({ status: 503, dados: { code: 'indisponivel' } }), true); assert.equal(semRelatorio({ status: 503 }), false);
});
test('planilha: uma linha por pessoa e uma por serviço', () => {
  const pessoa = { nome: 'Caio Teste', categoria: 'Motorista', feitos: 1, valor_servicos: 300, embarque: 0, a_receber: -30, pago: 0 };
  const [equipe, servicos] = abasDosRepasses({ pessoas: [pessoa], total: somarPessoas([pessoa]), servicos: [{ data: '2026-12-10', codigo: 'X1', origem: 'site', servico: 'Passeio', pessoa_nome: 'Caio Teste', bruto: 300, turiva: 15, embarque: 255, valor: 0, situacao: 'embarque', recebeu: 'Dora Teste', pago_em: null }] }, { cooperativa: 'Coop', periodo: { de: '2026-12-01', ate: '2026-12-15' } });
  assert.deepEqual(equipe.linhas[6].map((c) => c?.v ?? c), ['Caio Teste', 'Motorista', 1, 300, 0, 0, 30, 0]);
  assert.deepEqual(servicos.linhas[1].map((c) => c?.v ?? c), ['10/12/2026', 'X1', 'Reserva', 'Passeio', '', 'Caio Teste', 300, 15, 30, 255, 255, 0, 'Saldo com Dora Teste', '', '', '']);
  assert.equal(nomeDoArquivo({ de: '2026-12-01', ate: '2026-12-15' }), 'repasses-2026-12-01-a-2026-12-15.xlsx');
});
