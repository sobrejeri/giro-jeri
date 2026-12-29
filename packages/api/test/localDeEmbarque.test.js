// Local de embarque: definido no cadastro, o cliente só vê; sem ele, o cliente escolhe.
import test from 'node:test';
import assert from 'node:assert/strict';
import { colunasDoEmbarque, colunasDosOutros, embarqueDe, embarquesDe, EMBARQUE_SEM_NOME, erroNosEmbarques, linkDoMapa, MAX_EMBARQUES } from '../src/lib/embarque.js';
import { embarqueDaReserva, embarqueDoPedido, embarquesDosPasseios } from '../src/services/embarque.js';
import { embarqueSchema, passeioSchema } from '../src/lib/catalogoAgencia.js';
import { embarqueDoItem, embarqueNoItem, itemComEmbarqueDoCadastro } from '../../turista/src/lib/embarqueFixo.js';
import { draftFromTour } from '../../turista/src/lib/cartDraft.js';
import { itemMissing, requestPayloadFor } from '../../turista/src/lib/cartCheckout.js';
import { precisaDePartida, roteiroDoPasseio } from '../../turista/src/lib/roteiroFixoPasseio.js';

const HELI = { id: 't1', name: 'Voo exemplo', meeting_point_name: ' Heliponto Exemplo ', meeting_latitude: '-2.8', meeting_longitude: '-40.5', meeting_instructions: 'Chegue 30 minutos antes' };
const LIVRE = { id: 't2', name: 'Buggy exemplo', meeting_point_name: '', meeting_latitude: null, meeting_longitude: '' };

test('o que conta como local definido', () => {
  assert.deepEqual(embarqueDe(HELI), { nome: 'Heliponto Exemplo', lat: -2.8, lon: -40.5, orientacao: 'Chegue 30 minutos antes' });
  assert.deepEqual(embarqueDe({ meeting_point_name: 'Portal da vila', meeting_latitude: -2.8 }), { nome: 'Portal da vila', lat: null, lon: null, orientacao: null }, 'só o nome basta; meia coordenada não vale');
  assert.equal(embarqueDe({ meeting_latitude: 0, meeting_longitude: 0 }).nome, EMBARQUE_SEM_NOME);
  for (const t of [null, {}, LIVRE, { meeting_point_name: 'x' }, { meeting_latitude: 95, meeting_longitude: 10 }, { meeting_instructions: 'só orientação' }]) assert.equal(embarqueDe(t), null);
  assert.equal(linkDoMapa(embarqueDe(HELI)), 'https://www.google.com/maps/search/?api=1&query=-2.8,-40.5');
  assert.equal(linkDoMapa({ nome: 'Portal', lat: null, lon: null }), null);
  assert.deepEqual(colunasDoEmbarque(null), { meeting_point_name: null, meeting_latitude: null, meeting_longitude: null, meeting_instructions: null });
  assert.deepEqual(embarqueDe(colunasDoEmbarque(embarqueDe(HELI))), embarqueDe(HELI));
});

test('formulário da agência: aceita endereço, recusa contato', () => {
  const ok = embarqueSchema.parse({ nome: 'Rua Exemplo, 120, BR-402 km 12, 62598-000', lat: -2.8, lon: null, orientacao: 'Chegue às 07:30' });
  assert.deepEqual([ok.lat, ok.lon], [null, null]);
  assert.equal(embarqueSchema.parse(null), null); assert.equal(embarqueSchema.parse(undefined), undefined);
  for (const v of [{ nome: 'a' }, { nome: 'Chame (88) 99999-1234' }, { nome: 'Portal', orientacao: 'fale com @exemplo' }, { nome: 'Portal', lat: 200, lon: 0 }, { nome: 'Portal', outro: 1 }]) assert.equal(embarqueSchema.safeParse(v).success, false, JSON.stringify(v));
});

test('carrinho: local do cadastro vem pronto; sem ele, fica a escolha do cliente', () => {
  const d = draftFromTour(HELI);
  assert.deepEqual([d.embarque_fixo, d.origin_text, d.pickup_latitude, d.pickup_place_name, d.embarque_orientacao], [true, 'Heliponto Exemplo', -2.8, 'Heliponto Exemplo', 'Chegue 30 minutos antes']);
  assert.equal(embarqueDoItem(d).nome, 'Heliponto Exemplo');
  assert.deepEqual([draftFromTour(LIVRE).embarque_fixo, draftFromTour(LIVRE).origin_text], [false, '']);
  const dele = { origin_text: 'Pousada Exemplo', pickup_latitude: -2.7, pickup_longitude: -40.4, pickup_place_name: 'Pousada Exemplo' };
  assert.equal(embarqueNoItem(LIVRE, dele).origin_text, 'Pousada Exemplo');
  assert.equal(embarqueNoItem(HELI, dele).origin_text, 'Heliponto Exemplo', 'o cadastro vence');
  assert.equal(embarqueNoItem(LIVRE, d).origin_text, '', 'o heliponto não sobra em passeio que deixou de ter local');
});

test('item antigo no carrinho segue o cadastro de hoje, sem mexer à toa', () => {
  const item = { kind: 'tour', id: 't1', date: '2030-01-01', origin_text: '' };
  const certo = itemComEmbarqueDoCadastro(item, HELI);
  assert.deepEqual([certo.embarque_fixo, certo.origin_text, certo.date], [true, 'Heliponto Exemplo', '2030-01-01']);
  assert.equal(itemComEmbarqueDoCadastro(certo, HELI), null, 'já está certo');
  assert.equal(itemComEmbarqueDoCadastro({ ...item, id: 't2', origin_text: 'Pousada Exemplo' }, LIVRE), null);
  assert.equal(itemComEmbarqueDoCadastro({ ...certo, id: 't2' }, LIVRE).origin_text, '');
  for (const [i, t] of [[item, undefined], [item, LIVRE], [{ ...item, kind: 'transfer' }, HELI]]) assert.equal(itemComEmbarqueDoCadastro(i, t), null);
});

const banco = (tours, quotes = [], falha = () => null) => ({ from: (tabela) => { let campos = ''; const q = {
  select: (c) => { campos = c; return q; }, in: async (_c, ids) => ({ data: tours.filter((t) => ids.includes(t.id)), error: falha(campos) }),
  eq: (_c, id) => ({ maybeSingle: async () => ({ data: quotes.find((x) => tabela === 'tour_quotes' && x.id === id) || null }) }) }; return q; } });

test('servidor: falha na leitura nunca impede a venda', async () => {
  const lidos = await embarquesDosPasseios(['t1', 't2', 't1', null], banco([HELI, LIVRE])); assert.deepEqual([lidos.size, lidos.get('t1').length], [1, 1]);
  assert.equal((await embarquesDosPasseios(['t1'], banco([HELI], [], (c) => (/instructions/.test(c) ? { message: 'coluna' } : null)))).size, 1, 'sem a coluna da orientação ainda vale o nome');
  assert.equal((await embarquesDosPasseios(['t1'], banco([HELI], [], () => ({ message: 'fora do ar' })))).size, 0);
});

test('reserva mostra o local do cadastro só quando embarca nele', async () => {
  const db = banco([HELI, LIVRE], [{ id: 'q1', tour_id: 't1' }]);
  const r = (x) => embarqueDaReserva({ service_type: 'tour', service_id: 't1', pickup_place_name: 'Heliponto Exemplo', ...x }, db);
  assert.equal((await r()).orientacao, 'Chegue 30 minutos antes');
  assert.equal((await r({ service_id: 'q1', pickup_place_name: null, origin_text: 'Heliponto Exemplo' })).lat, -2.8, 'reserva que veio de cotação');
  assert.equal(await r({ pickup_place_name: 'Pousada Exemplo' }), null, 'reserva de antes do cadastro mantém o dela');
  assert.equal(await r({ service_type: 'transfer' }), null); assert.equal(await r({ service_id: 't2' }), null);
});

const LAGOA = { nome: 'Lagoa Exemplo', lat: -2.9, lon: -40.6, orientacao: 'Procure o balcão' };
const VARIOS = { ...HELI, id: 't3', meeting_points_extra: [LAGOA, { nome: ' ' }, { nome: 'heliponto  exemplo' }, { nome: 'Portal Exemplo' }] };

test('vários locais: o principal primeiro, sem nome vazio nem repetido', () => {
  assert.deepEqual(embarquesDe(VARIOS).map((e) => e.nome), ['Heliponto Exemplo', 'Lagoa Exemplo', 'Portal Exemplo']);
  assert.deepEqual(embarquesDe(VARIOS)[1], LAGOA);
  assert.deepEqual([embarquesDe(HELI).length, embarquesDe(LIVRE).length, embarquesDe(null).length, embarquesDe({ ...LIVRE, meeting_points_extra: [LAGOA] }).length], [1, 0, 0, 0], 'sem o principal, quem informa é o cliente');
  for (const v of [null, 'x', {}, 3]) assert.equal(embarquesDe({ ...HELI, meeting_points_extra: v }).length, 1);
  assert.equal(embarquesDe({ ...HELI, meeting_points_extra: Array.from({ length: 30 }, (_, i) => ({ nome: 'Ponto ' + i })) }).length, MAX_EMBARQUES);
  assert.deepEqual(colunasDosOutros(embarqueDe(HELI), undefined), {}, 'tela antiga não apaga os outros');
  assert.deepEqual(colunasDosOutros(null, [LAGOA]), { meeting_points_extra: [] });
  assert.deepEqual(colunasDosOutros(embarqueDe(HELI), [LAGOA, HELI]).meeting_points_extra, [LAGOA]);
  assert.equal(erroNosEmbarques([]), null); assert.equal(erroNosEmbarques([LAGOA]), null);
  assert.match(erroNosEmbarques([LAGOA, { nome: '' }]), /cada local/); assert.match(erroNosEmbarques([LAGOA, { nome: 'lagoa  exemplo' }]), /mesmo nome/);
});

test('vários locais no carrinho: nada vem escolhido, e a escolha fica', () => {
  const d = draftFromTour(VARIOS);
  assert.deepEqual([d.embarque_fixo, d.embarque_opcoes.length, d.origin_text, embarqueDoItem(d)], [false, 3, '', null]);
  assert.ok(itemMissing(d).includes('local de saída'), 'sem escolher, o pedido não sai');
  const c = { ...d, ...embarqueNoItem(VARIOS, { origin_text: 'Lagoa Exemplo' }) };
  assert.deepEqual([c.origin_text, c.pickup_latitude, c.embarque_orientacao], ['Lagoa Exemplo', -2.9, 'Procure o balcão']);
  assert.deepEqual([embarqueDoItem(c).nome, embarqueDoItem(c).escolhido], ['Lagoa Exemplo', true]);
  assert.equal(itemMissing(c).includes('local de saída'), false);
  assert.equal(requestPayloadFor(c).pickup_place_name, 'Lagoa Exemplo');
  const item = { ...c, kind: 'tour', id: 't3' };
  assert.equal(itemComEmbarqueDoCadastro(item, VARIOS), null, 'já está certo');
  assert.equal(itemComEmbarqueDoCadastro({ ...item, origin_text: 'Pousada Exemplo' }, VARIOS).origin_text, '', 'texto livre não vale quando há lista');
  assert.equal(itemComEmbarqueDoCadastro(item, { ...HELI, id: 't3' }).origin_text, 'Heliponto Exemplo', 'voltou a ter um só');
  assert.deepEqual([itemComEmbarqueDoCadastro(item, { ...LIVRE, id: 't3' }).origin_text, itemComEmbarqueDoCadastro(item, { ...LIVRE, id: 't3' }).embarque_opcoes], ['', null]);
  const antes = { ...draftFromTour(HELI), id: 't3' };
  assert.equal(itemComEmbarqueDoCadastro(antes, VARIOS).origin_text, '', 'o que veio pronto quando era o único não é escolha');
});

test('vários locais no servidor: vale o escolhido; sem escolha, recusa em vez de adivinhar', () => {
  const locais = embarquesDe(VARIOS);
  assert.equal(embarqueDoPedido(locais, { origin_text: ' lagoa exemplo ' }).nome, 'Lagoa Exemplo');
  assert.equal(embarqueDoPedido(locais, { pickup_place_name: 'Portal Exemplo', origin_text: 'x' }).nome, 'Portal Exemplo');
  assert.equal(embarqueDoPedido(locais, { origin_place_name: 'Lagoa Exemplo' }).lat, -2.9);
  assert.equal(embarqueDoPedido(embarquesDe(HELI), { origin_text: 'Pousada' }).nome, 'Heliponto Exemplo', 'com um só, sempre ele');
  assert.equal(embarqueDoPedido([], { origin_text: 'Pousada' }), null);
  for (const p of [{}, { origin_text: 'Pousada Exemplo' }, null]) assert.throws(() => embarqueDoPedido(locais, p, 'Voo exemplo'), (e) => e.status === 422 && /Escolha o local de embarque de "Voo exemplo" para continuar\./.test(e.message));
});

test('vários locais: banco sem a coluna nova segue com o principal', async () => {
  const semColuna = (c) => (/meeting_points_extra/.test(c) ? { code: '42703', message: 'coluna' } : null);
  const { meeting_points_extra: _x, ...antigo } = VARIOS;
  assert.deepEqual((await embarquesDosPasseios(['t3'], banco([antigo], [], semColuna))).get('t3').map((e) => e.nome), ['Heliponto Exemplo']);
  const r = (nome) => embarqueDaReserva({ service_type: 'tour', service_id: 't3', pickup_place_name: nome }, banco([VARIOS]));
  assert.equal((await r('Lagoa Exemplo')).orientacao, 'Procure o balcão'); assert.equal((await r('Heliponto Exemplo')).lat, -2.8); assert.equal(await r('Outro'), null);
});

test('vários locais na cotação e no formulário da agência', () => {
  assert.equal(precisaDePartida(VARIOS), false); assert.equal(roteiroDoPasseio(VARIOS, { nome: '' }), null, 'falta escolher');
  assert.deepEqual([roteiroDoPasseio(VARIOS, { nome: 'Lagoa Exemplo' }).origin_place_name, roteiroDoPasseio(VARIOS, { nome: 'Lagoa Exemplo' }).origin_latitude], ['Lagoa Exemplo', -2.9]);
  const base = { name: 'Voo exemplo', short_description: 'Um voo de exemplo', category_id: '11111111-1111-4111-8111-111111111111', sob_cotacao: true, embarque: { nome: 'Heliponto Exemplo' } };
  assert.equal(passeioSchema.parse(base).outros_embarques, undefined);
  assert.equal(passeioSchema.parse({ ...base, outros_embarques: [LAGOA] }).outros_embarques[0].nome, 'Lagoa Exemplo');
  for (const outros of [[{ nome: 'Chame (88) 99999-1234' }], [{ nome: 'heliponto exemplo' }], [LAGOA, LAGOA], [null], Array.from({ length: 10 }, (_, i) => ({ nome: 'Ponto ' + i }))]) assert.equal(passeioSchema.safeParse({ ...base, outros_embarques: outros }).success, false, JSON.stringify(outros).slice(0, 80));
});
