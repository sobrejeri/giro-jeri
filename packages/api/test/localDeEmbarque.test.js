// Local de embarque: definido no cadastro, o cliente só vê; sem ele, o cliente escolhe.
import test from 'node:test';
import assert from 'node:assert/strict';
import { colunasDoEmbarque, embarqueDe, EMBARQUE_SEM_NOME, linkDoMapa } from '../src/lib/embarque.js';
import { embarqueDaReserva, embarquesDosPasseios } from '../src/services/embarque.js';
import { embarqueSchema } from '../src/lib/catalogoAgencia.js';
import { embarqueDoItem, embarqueNoItem, itemComEmbarqueDoCadastro } from '../../turista/src/lib/embarqueFixo.js';
import { draftFromTour } from '../../turista/src/lib/cartDraft.js';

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
  assert.equal((await embarquesDosPasseios(['t1', 't2', 't1', null], banco([HELI, LIVRE]))).size, 1);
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
